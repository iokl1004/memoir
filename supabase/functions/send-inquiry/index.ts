// 문의 보내기. 회원은 로그인 토큰으로, 가입하지 않은 사람은 이메일과 캡차(Turnstile)로 보내요.
// 저장한 뒤 관리자 메일로 알림을 보내요(관리자 주소는 비밀 값 ADMIN_EMAIL에만 있어요).
import { admin, cors, currentUser, fail, json } from '../_shared/common.ts'
import { sendMail } from '../_shared/mail.ts'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const SITE = Deno.env.get('SITE_URL') ?? 'https://memoir-note.vercel.app'

/** 최근 한 시간 동안 보낸 문의 수 */
async function recent(column: 'user_id' | 'email' | null, value?: string): Promise<number> {
  let q = admin.from('inquiries').select('id', { count: 'exact', head: true }).gt('created_at', new Date(Date.now() - 3600_000).toISOString())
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

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return fail(405, '지원하지 않는 요청이에요.')
  const input = await req.json().catch(() => ({})) as { body?: unknown; email?: unknown; captchaToken?: unknown }
  const body = typeof input.body === 'string' ? input.body.trim() : ''
  if (!body) return fail(400, '문의 내용을 적어 주세요.')
  if (body.length > 2000) return fail(400, '문의는 2,000자까지 쓸 수 있어요.')

  const user = req.headers.get('Authorization') ? await currentUser(req) : null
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

  const { data: inquiry, error } = await admin.from('inquiries').insert({ user_id: user?.id ?? null, email }).select('id').single()
  if (error) return fail(500, '문의를 보내지 못했어요.')
  const { error: msgError } = await admin.from('inquiry_messages').insert({ inquiry_id: inquiry.id, body })
  if (msgError) {
    await admin.from('inquiries').delete().eq('id', inquiry.id)
    return fail(500, '문의를 보내지 못했어요.')
  }

  const to = Deno.env.get('ADMIN_EMAIL')
  if (to) {
    await sendMail({
      to, replyTo: email,
      subject: `[memoir] 새 문의 (${user ? '회원' : '가입 전'})`,
      text: `보낸 사람: ${email}${user ? ' (회원)' : ' (가입하지 않음)'}\n\n${body}\n\n관리자 화면에서 보기: ${SITE}/admin`,
    })
  }
  return json({ ok: true })
})
