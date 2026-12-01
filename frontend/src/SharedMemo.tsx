import { useEffect, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { api, ApiError } from './api'
import { MemoImage, textToHtml } from './memoSchema'
import { supabase, SUPABASE_URL } from './supabase'
import ThemeToggle from './ThemeToggle'

/** 서버 트리거(share_topic)와 같은 채널 이름 */
async function channelName(key: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  return `share:${[...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('')}`
}

const timeFmt = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })

/** 링크의 #m=메모 번호&k=열쇠. 열쇠는 주소의 # 뒤라 서버로 가지 않아요. */
function readLink(): { id: number; key: string } | null {
  const p = new URLSearchParams(window.location.hash.slice(1))
  const id = Number(p.get('m'))
  const key = p.get('k') ?? ''
  return id > 0 && key ? { id, key } : null
}

/**
 * 읽기 전용 공유 메모(/s). 본문은 편집기와 같은 규칙(TipTap 스키마)으로 읽기만 하게 그려서,
 * 본문에 스크립트나 허용하지 않은 태그가 있어도 그대로 화면에 들어가지 않아요.
 */
export default function SharedMemo() {
  const [link] = useState(readLink)
  const [memo, setMemo] = useState<{ title: string; updatedAt: string }>()
  const [error, setError] = useState(link ? '' : '링크가 올바르지 않아요. 받은 링크를 다시 확인해 주세요.')
  const editor = useEditor({
    editable: false,
    extensions: [
      StarterKit.configure({ link: { openOnClick: true } }),
      MemoImage,
      TaskList,
      TaskItem.configure({
        nested: true,
        a11y: { checkboxLabel: (node, checked) => `${node.textContent || '빈 할 일'} ${checked ? '끝냄' : '안 끝냄'}` },
      }),
    ],
    editorProps: { attributes: { class: 'editor__content shared-memo__body', 'aria-label': '본문' } },
  })

  useEffect(() => {
    // 공유 메모는 검색에 나오지 않게 해요.
    const robots = Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex' })
    document.head.append(robots)
    return () => robots.remove()
  }, [])

  // 같은 탭에서 다른 공유 링크를 열면 # 뒤만 바뀌어요. 그 메모로 새로 열어요.
  useEffect(() => {
    const reopen = () => window.location.reload()
    window.addEventListener('hashchange', reopen)
    return () => window.removeEventListener('hashchange', reopen)
  }, [])

  // 주인이 메모를 고치거나 링크를 끄면 웹소켓 신호(공개 채널 share:<열쇠의 SHA-256>, 내용 없음)를 받아 바로 다시 읽어요.
  // 웹소켓이 조용히 끊길 수 있어서, 다시 이어지거나 탭으로 돌아올 때도 다시 읽어요.
  useEffect(() => {
    if (!link || !editor) return
    let stale = false
    let shown = ''
    const load = () => api.sharedMemo(link.id, link.key).then(m => {
      if (stale || shown === m.updatedAt) return
      shown = m.updatedAt
      const html = (m.html ?? textToHtml(m.content))
        .replace(/src="\/img\/(-?\d+)"/g, (_, id: string) => `src="${m.images[id] ? SUPABASE_URL + m.images[id] : ''}"`)
      editor.commands.setContent(html)
      setMemo({ title: m.title, updatedAt: m.updatedAt })
      setError('')
      document.title = `${m.title} · memoir`
    }, e => {
      if (stale) return
      shown = ''
      setMemo(undefined)
      setError(e instanceof ApiError ? e.message : '메모를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.')
    })
    void load()
    const back = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', back)
    let joined = false
    let channel: ReturnType<typeof supabase.channel> | undefined
    void channelName(link.key).then(name => {
      // 화면이 거둬진 뒤에 채널을 만들지 않게 만들기 직전에 확인해요(개발 모드는 화면을 두 번 그려요).
      if (stale) return
      channel = supabase.channel(name)
        .on('broadcast', { event: 'changed' }, () => void load())
        .subscribe(status => { if (status === 'SUBSCRIBED') { if (joined) void load(); joined = true } })
    })
    return () => {
      stale = true
      document.removeEventListener('visibilitychange', back)
      if (channel) void supabase.removeChannel(channel)
    }
  }, [link, editor])

  return (
    <main className="auth shared-memo">
      <div className="auth__theme"><ThemeToggle /></div>
      <article className="auth__panel shared-memo__panel">
        <a className="brand" href="/"><span className="brand__mark" aria-hidden="true">m</span> memoir</a>
        {error ? <p className="admin__error" role="alert">{error}</p>
          : !memo && <p className="auth__lead" role="status">불러오는 중</p>}
        {memo && <>
          <h1 className="shared-memo__title">{memo.title}</h1>
          <p className="field__hint">읽기 전용 · 수정 {timeFmt.format(new Date(memo.updatedAt))}</p>
        </>}
        <EditorContent editor={editor} hidden={!memo} />
      </article>
    </main>
  )
}
