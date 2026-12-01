// 읽기 전용 공유 링크로 메모를 보여 줘요. 로그인 없이 메모 번호와 열쇠로 확인해요.
// 그림은 비공개 Storage에 있어서, 이 메모에 붙은 주인의 그림만 한 시간짜리 서명 주소(/storage/v1/... 뒤쪽만)로 줘요.
import { admin, cors, fail, json } from '../_shared/common.ts'
import { sameKey } from '../_shared/inquiry.ts'

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return fail(405, '지원하지 않는 요청이에요.')
  const input = await req.json().catch(() => ({})) as { id?: unknown; key?: unknown }
  const notFound = () => fail(404, '메모를 찾을 수 없어요. 링크가 꺼졌거나 바뀌었을 수 있어요.')
  if (typeof input.id !== 'number' || typeof input.key !== 'string' || input.key.length < 20) return notFound()

  const { data: share } = await admin.from('memo_shares').select('key, user_id').eq('memo_id', input.id).maybeSingle()
  if (!share || !sameKey(share.key, input.key)) return notFound()
  const { data: memo } = await admin.from('memos').select('title, content, content_html, updated_at')
    .eq('id', input.id).eq('user_id', share.user_id).is('deleted_at', null).maybeSingle()
  if (!memo) return notFound()

  const ids = [...new Set([...(memo.content_html ?? '').matchAll(/src="\/img\/(\d+)"/g)].map(m => Number(m[1])))]
  const images: Record<string, string> = {}
  if (ids.length) {
    const { data: mine } = await admin.from('memo_images').select('id').in('id', ids).eq('user_id', share.user_id).eq('memo_id', input.id)
    const paths = (mine ?? []).map(r => `${share.user_id}/${r.id}`)
    if (paths.length) {
      const { data: signed } = await admin.storage.from('images').createSignedUrls(paths, 3600)
      // 함수 안의 Supabase 주소는 로컬에서 내부 이름(kong)이라, 주소 뒤쪽만 주고 화면이 자기 Supabase 주소를 붙여요.
      for (const s of signed ?? []) {
        if (s.signedUrl && s.path) { const u = new URL(s.signedUrl); images[s.path.split('/')[1]] = u.pathname + u.search }
      }
    }
  }
  return json({ title: memo.title, content: memo.content, html: memo.content_html, updatedAt: memo.updated_at, images })
})
