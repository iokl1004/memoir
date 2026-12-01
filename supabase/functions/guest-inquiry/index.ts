// 비회원 문의 링크로 대화를 보고(body 없이) 이어서 써요(body). 로그인 없이 문의 번호와 열쇠로 확인해요.
import { admin, cors, fail, json } from '../_shared/common.ts'
import { sendMail } from '../_shared/mail.ts'
import { sameKey, SITE } from '../_shared/inquiry.ts'

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return fail(405, '지원하지 않는 요청이에요.')
  const input = await req.json().catch(() => ({})) as { id?: unknown; key?: unknown; body?: unknown }
  const notFound = () => fail(404, '문의를 찾을 수 없어요. 메일의 링크를 다시 눌러 주세요.')
  if (typeof input.id !== 'number' || typeof input.key !== 'string' || input.key.length < 20) return notFound()

  const { data: q } = await admin.from('inquiries').select('id, email, status, created_at, updated_at, guest_key, user_id').eq('id', input.id).maybeSingle()
  if (!q || q.user_id || !q.guest_key || !sameKey(q.guest_key, input.key)) return notFound()

  if (input.body !== undefined) {
    const body = typeof input.body === 'string' ? input.body.trim() : ''
    if (!body) return fail(400, '내용을 적어 주세요.')
    if (body.length > 2000) return fail(400, '2,000자까지 쓸 수 있어요.')
    // 이어 쓰기는 문의 하나에 한 시간 20개까지예요.
    const { count } = await admin.from('inquiry_messages').select('id', { count: 'exact', head: true })
      .eq('inquiry_id', q.id).eq('from_admin', false).gt('created_at', new Date(Date.now() - 3600_000).toISOString())
    if ((count ?? 0) >= 20) return fail(429, '글을 많이 보냈어요. 한 시간 뒤에 다시 보내 주세요.')
    const { error } = await admin.from('inquiry_messages').insert({ inquiry_id: q.id, body })
    if (error) return fail(500, '글을 보내지 못했어요.')
    const to = Deno.env.get('ADMIN_EMAIL')
    if (to) {
      await sendMail({
        to, replyTo: q.email,
        subject: `[memoir] 문의 #${q.id}에 새 글 (가입 전)`,
        text: `보낸 사람: ${q.email} (가입하지 않음)\n\n${body}\n\n관리자 화면에서 보기: ${SITE}/admin`,
      })
    }
  }

  const { data: fresh } = await admin.from('inquiries').select('status, updated_at').eq('id', q.id).single()
  const { data: messages } = await admin.from('inquiry_messages').select('id, from_admin, body, created_at').eq('inquiry_id', q.id).order('id')
  return json({ id: q.id, email: q.email, status: fresh?.status ?? q.status, created_at: q.created_at, updated_at: fresh?.updated_at ?? q.updated_at, messages: messages ?? [] })
})
