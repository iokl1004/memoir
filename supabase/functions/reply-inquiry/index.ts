// 관리자가 문의에 답장해요. 인증 앱 2단계 로그인(aal2)을 마친 관리자만 보낼 수 있어요(require_admin과 같은 규칙).
// 답장은 문의 대화에 저장하고(회원은 바로 보여요), 문의한 사람의 이메일로도 보내요.
import { admin, cors, currentUser, fail, json } from '../_shared/common.ts'
import { sendMail } from '../_shared/mail.ts'
import { guestKeyOf, guestLink, SITE } from '../_shared/inquiry.ts'

/** getUser로 확인된 토큰의 aal(1단계/2단계). */
function aal(req: Request): string | undefined {
  try {
    const part = req.headers.get('Authorization')!.replace(/^Bearer /, '').split('.')[1]
    return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))).aal
  } catch {
    return undefined
  }
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return fail(405, '지원하지 않는 요청이에요.')
  const user = await currentUser(req)
  if (!user) return fail(401, '로그인이 필요해요.')
  const { data: boss } = await admin.from('admins').select('user_id').eq('user_id', user.id).maybeSingle()
  if (!boss) return fail(403, '관리자만 볼 수 있어요.')
  if (aal(req) !== 'aal2') return fail(403, '인증 앱 코드로 한 번 더 확인해야 해요.')

  const input = await req.json().catch(() => ({})) as { inquiryId?: unknown; body?: unknown }
  const body = typeof input.body === 'string' ? input.body.trim() : ''
  if (typeof input.inquiryId !== 'number') return fail(400, '문의를 찾을 수 없어요.')
  if (!body) return fail(400, '답장 내용을 적어 주세요.')
  if (body.length > 2000) return fail(400, '답장은 2,000자까지 쓸 수 있어요.')

  const { data: inquiry } = await admin.from('inquiries').select('id, email, user_id').eq('id', input.inquiryId).maybeSingle()
  if (!inquiry) return fail(404, '문의를 찾을 수 없어요.')
  const { error } = await admin.from('inquiry_messages').insert({ inquiry_id: inquiry.id, from_admin: true, body })
  if (error) return fail(500, '답장을 저장하지 못했어요.')

  // 비회원은 메일에 바로 답장하면 운영자 화면에 남지 않아서, 대화를 보고 이어 쓸 링크를 넣어요.
  const more = inquiry.user_id
    ? `memoir에 로그인한 뒤 위쪽의 "문의"에서 대화를 보고 이어서 쓸 수 있어요.\n${SITE}`
    : `아래 링크에서 대화를 보고 이어서 쓸 수 있어요.\n${guestLink(inquiry.id, await guestKeyOf(inquiry.id))}\n\n`
      + '이 메일에 바로 답장하면 운영자 화면에 남지 않아요. 위 링크에서 이어서 써 주세요.\n'
      + '링크는 이 문의만 열 수 있어요. 다른 사람에게 전달하지 마세요.'
  const mailed = await sendMail({
    to: inquiry.email,
    subject: `[memoir] 문의 #${inquiry.id}에 답장이 왔어요`,
    text: `${body}\n\n──\n${more}`,
  })
  return json({ ok: true, mailed })
})
