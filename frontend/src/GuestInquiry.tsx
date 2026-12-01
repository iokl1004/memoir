import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError } from './api'
import { Compose, Conversation } from './InquiryDialog'
import type { MyMessage } from './inquiries'
import ThemeToggle from './ThemeToggle'

type Thread = { id: number; email: string; status: 'open' | 'done'; created_at: string; messages: MyMessage[] }

/** 메일 링크의 #id=1&k=열쇠. 열쇠는 주소의 # 뒤라 서버로 가지 않아요. */
function readLink(): { id: number; key: string } | null {
  const p = new URLSearchParams(window.location.hash.slice(1))
  const id = Number(p.get('id'))
  const key = p.get('k') ?? ''
  return id > 0 && key ? { id, key } : null
}

/**
 * 비회원 문의 화면(/inquiry). 접수·답장 메일의 링크로 들어와 대화를 보고 이어서 써요.
 * 실시간 연결은 없어서, 보고 있는 동안 30초마다 새 답장이 있는지 확인해요.
 */
export default function GuestInquiry() {
  const [link] = useState(readLink)
  const [thread, setThread] = useState<Thread>()
  const [error, setError] = useState<string | undefined>(() => (link ? undefined : '링크가 올바르지 않아요. 메일의 링크를 다시 눌러 주세요.'))
  const listRef = useRef<HTMLOListElement>(null)

  const load = useCallback(async (body?: string) => {
    if (!link) return
    const t = await api.guestInquiry(link.id, link.key, body)
    setThread(t)
  }, [link])

  // 같은 탭에서 다른 문의 메일의 링크를 누르면 # 뒤만 바뀌어요. 그 문의로 새로 열어요.
  useEffect(() => {
    const reopen = () => window.location.reload()
    window.addEventListener('hashchange', reopen)
    return () => window.removeEventListener('hashchange', reopen)
  }, [])

  useEffect(() => {
    if (!link) return
    load().catch(e => setError(e instanceof ApiError ? e.message : '문의를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.'))
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load().catch(() => undefined) }, 30_000)
    return () => window.clearInterval(timer)
  }, [link, load])

  const lastId = thread?.messages.at(-1)?.id
  useEffect(() => { listRef.current?.lastElementChild?.scrollIntoView({ block: 'nearest' }) }, [lastId])

  return (
    <main className="auth guest-inquiry">
      <div className="auth__theme"><ThemeToggle /></div>
      <div className="auth__panel guest-inquiry__panel">
        <a className="brand" href="/"><span className="brand__mark" aria-hidden="true">m</span> memoir</a>
        <h1 className="auth__title">{thread ? `문의 #${thread.id}` : '내 문의'}</h1>
        {error ? <p className="admin__error" role="alert">{error}</p>
          : !thread ? <p className="auth__lead" role="status">불러오는 중</p>
          : <>
            <p className="auth__lead">답장은 <strong className="auth__email">{thread.email}</strong>(으)로도 보내 드려요. 이 링크는 이 문의만 열 수 있어요.</p>
            <Conversation listRef={listRef} status={thread.status} createdAt={thread.created_at} messages={thread.messages} />
            <Compose label="이어서 쓰기" submitLabel="보내기" send={body => load(body)} />
          </>}
      </div>
    </main>
  )
}
