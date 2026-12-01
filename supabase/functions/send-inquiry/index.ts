// 문의 보내기. 회원은 로그인 토큰으로, 가입하지 않은 사람은 이메일과 캡차(Turnstile)로 보내요.
// 회원이 inquiryId를 주면 새 문의 대신 자기 문의의 대화에 글을 이어 달아요.
// 저장한 뒤 관리자 메일로 알림을 보내요(관리자 주소는 비밀 값 ADMIN_EMAIL에만 있어요).
import { admin, cors, currentUser, fail, json } from '../_shared/common.ts'
import { sendMail } from '../_shared/mail.ts'
import { guestLink, newGuestKey, SITE } from '../_shared/inquiry.ts'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const hourAgo = () => new Date(Date.now() - 3600_000).toISOString()

/** 최근 한 시간 동안 보낸 문의 수 */
async function recent(column: 'user_id' | 'email' | null, value?: string): Promise<number> {
  let q = admin.from('inquiries').select('id', { count: 'exact', head: true }).gt('created_at', hourAgo())
  if (column === 'email') q = q.is('user_id', null).eq('email', value!)
  else if (column === 'user_id') q = q.eq('user_id', value!)
  else q = q.is('user_id', null)
  const { count, error } = await q
  if (error) throw error
  return count ?? 0
}

async function human(token: unknown, ip: string | null): Promise<boolean> {
  if (typeof token !== 'string' || !token) return false
  const form = new FormData()
  form.set('secret', Deno.env.get('TURNSTILE_SECRET') ?? '')
  form.set('response', token)
  if (ip) form.set('remoteip', ip)
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form })
  return res.ok && (await res.json()).success === true
}

async function notifyAdmin(id: number, email: string, member: boolean, body: string, followUp: boolean) {
  const to = Deno.env.get('ADMIN_EMAIL')
  if (!to) return
  await sendMail({
    to, replyTo: email,
    subject: `[memoir] ${followUp ? `문의 #${id}에 새 글` : `새 문의 #${id}`} (${member ? '회원' : '가입 전'})`,
    text: `보낸 사람: ${email}${member ? ' (회원)' : ' (가입하지 않음)'}\n\n${body}\n\n관리자 화면에서 보기: ${SITE}/admin`,
  })
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return fail(405, '지원하지 않는 요청이에요.')
  const input = await req.json().catch(() => ({})) as { body?: unknown; email?: unknown; captchaToken?: unknown; inquiryId?: unknown }
  const body = typeof input.body === 'string' ? input.body.trim() : ''
  if (!body) return fail(400, '문의 내용을 적어 주세요.')
  if (body.length > 2000) return fail(400, '문의는 2,000자까지 쓸 수 있어요.')

  const user = req.headers.get('Authorization') ? await currentUser(req) : null

  if (input.inquiryId !== undefined) {
    if (!user) return fail(401, '로그인이 필요해요.')
    const { data: mine } = await admin.from('inquiries').select('id').eq('id', input.inquiryId).eq('user_id', user.id).maybeSingle()
    if (!mine) return fail(404, '문의를 찾을 수 없어요.')
    // 이어 쓰기는 한 시간에 20개까지예요.
    const { count } = await admin.from('inquiry_messages').select('id, inquiries!inner(user_id)', { count: 'exact', head: true })
      .eq('inquiries.user_id', user.id).eq('from_admin', false).gt('created_at', hourAgo())
    if ((count ?? 0) >= 20) return fail(429, '글을 많이 보냈어요. 한 시간 뒤에 다시 보내 주세요.')
    const { error } = await admin.from('inquiry_messages').insert({ inquiry_id: mine.id, body })
    if (error) return fail(500, '글을 보내지 못했어요.')
    await notifyAdmin(mine.id, user.email ?? '', true, body, true)
    return json({ ok: true })
  }

  let email: string
  try {
    if (user) {
      email = user.email ?? ''
      if (await recent('user_id', user.id) >= 5) return fail(429, '문의를 많이 보냈어요. 한 시간 뒤에 다시 보내 주세요.')
    } else {
      email = typeof input.email === 'string' ? input.email.trim() : ''
      if (!EMAIL.test(email) || email.length > 254) return fail(400, '답장 받을 이메일을 확인해 주세요.')
      const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? null
      if (!(await human(input.captchaToken, ip))) return fail(400, '로봇이 아닌지 확인하지 못했어요. 새로고침한 뒤 다시 시도해 주세요.')
      // 같은 이메일은 한 시간에 3번, 가입하지 않은 사람 전체는 한 시간에 30번까지 받아요.
      if (await recent('email', email) >= 3 || await recent(null) >= 30) return fail(429, '지금은 문의가 많아요. 한 시간 뒤에 다시 보내 주세요.')
    }
  } catch {
    return fail(500, '문의를 보내지 못했어요.')
  }

  // 비회원 문의는 대화를 보고 이어 쓸 링크의 열쇠를 함께 만들어요.
  const guestKey = user ? null : newGuestKey()
  const { data: inquiry, error } = await admin.from('inquiries').insert({ user_id: user?.id ?? null, email, guest_key: guestKey }).select('id').single()
  if (error) return fail(500, '문의를 보내지 못했어요.')
  const { error: msgError } = await admin.from('inquiry_messages').insert({ inquiry_id: inquiry.id, body })
  if (msgError) {
    await admin.from('inquiries').delete().eq('id', inquiry.id)
    return fail(500, '문의를 보내지 못했어요.')
  }
  await notifyAdmin(inquiry.id, email, !!user, body, false)
  // 비회원에게는 접수 메일로 문의 번호와 링크를 보내요(회원은 메모 화면의 "문의"에서 봐요).
  // 적은 이메일이 정말 그 사람 것인지 모르니, 적은 내용은 싣지 않고 정해진 문장과 링크만 보내요
  // (남의 이메일을 적어 아무 글이나 memoir 이름으로 보내는 데 쓰이지 않게요).
  if (guestKey) {
    await sendMail({
      to: email,
      subject: `[memoir] 문의를 받았어요 (#${inquiry.id})`,
      text: '문의를 잘 받았어요. 운영자가 읽고 답장해 드릴게요.\n\n'
        + `문의 내용과 답장은 아래 링크에서 보고, 이어서 쓸 수 있어요.\n${guestLink(inquiry.id, guestKey)}\n\n`
        + '이 메일에 바로 답장하면 운영자 화면에 남지 않아요. 위 링크에서 이어서 써 주세요.\n'
        + '링크는 이 문의만 열 수 있어요. 다른 사람에게 전달하지 마세요.\n'
        + '문의한 적이 없다면 이 메일은 무시해 주세요.',
    })
  }
  return json({ ok: true, inquiryId: inquiry.id })
})
