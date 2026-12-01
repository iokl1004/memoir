import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, ApiError } from './api'
import { useCaptcha } from './captcha'
import { inquiryStatus, type MyMessage, type useMyInquiries } from './inquiries'

const MAX = 2000
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const when = (t: string) => new Date(t).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })

/**
 * 문의하기 창. 관리자 이메일은 보여 주지 않고, 여기서 보낸 글이 관리자 화면과 관리자 메일로 가요.
 * 로그인했으면(mine) 내 문의 목록과 대화를 보고 이어서 쓸 수 있어요. 운영자 답장은 웹소켓으로 바로 와요.
 * 가입하지 않았으면 답장 받을 이메일을 적어요(보이지 않는 캡차를 거쳐요). 답장은 메일로 가요.
 */
export default function InquiryDialog({ email, mine, onClose }: {
  email?: string
  mine?: ReturnType<typeof useMyInquiries>
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // list: 내 문의 목록, new: 새 문의, 숫자: 그 문의의 대화
  const [view, setView] = useState<'list' | 'new' | number>(mine?.rows.length ? 'list' : 'new')
  const [sentTo, setSentTo] = useState<string>()

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  const thread = typeof view === 'number' ? mine?.rows.find(q => q.id === view) : undefined
  // 대화를 열어 두면 새 답장도 읽은 것으로 쳐요.
  const markSeen = mine?.markSeen
  const lastId = thread?.messages.at(-1)?.id
  useEffect(() => { if (lastId !== undefined) markSeen?.() }, [lastId, markSeen])
  // 새 글이 오면 대화 맨 아래(가장 최근 글)를 보여 줘요.
  const listRef = useRef<HTMLOListElement>(null)
  useEffect(() => { listRef.current?.lastElementChild?.scrollIntoView({ block: 'nearest' }) }, [lastId])

  return (
    <dialog ref={ref} className="dialog inquiry" aria-labelledby="inquiry-title"
            onCancel={e => { e.preventDefault(); onClose() }}
            onClick={e => { if (e.target === ref.current) onClose() }}>
      <div className="account__head">
        <h2 id="inquiry-title" className="dialog__title">{thread ? `문의 #${thread.id}` : view === 'list' ? '내 문의' : '문의하기'}</h2>
        <button type="button" className="collapse-btn" onClick={onClose}>
          <span aria-hidden="true">✕</span><span className="sr-only">문의 창 닫기</span>
        </button>
      </div>

      {mine && view !== 'list' && mine.rows.length > 0 && (
        <button type="button" className="textbtn inquiry__back" onClick={() => setView('list')}>← 내 문의 목록</button>
      )}

      {sentTo ? (
        <div className="inquiry__done" role="status">
          <p>문의를 보냈어요. 답장은 <strong className="auth__email">{sentTo}</strong>(으)로 보내 드릴게요.</p>
          <p className="account__note">방금 보낸 접수 메일에 문의 번호와 링크가 있어요. 그 링크에서 대화를 보고 이어서 쓸 수 있어요.</p>
          <button type="button" className="btn btn--primary auth__submit" onClick={onClose}>닫기</button>
        </div>
      ) : thread ? (
        <>
          <Conversation listRef={listRef} status={thread.status} createdAt={thread.created_at} messages={thread.messages} />
          <Compose label="이어서 쓰기" submitLabel="보내기"
                   send={async body => { await api.continueInquiry(thread.id, body); await mine!.refresh() }} />
        </>
      ) : view === 'list' && mine ? (
        <>
          <ul className="inquiry__list">{mine.rows.map(q => {
            const status = inquiryStatus(q.status, q.messages.at(-1)?.from_admin)
            return (
              <li key={q.id}>
                <button type="button" className="admin-inquiry" onClick={() => setView(q.id)}>
                  <span className="admin-inquiry__head">
                    <span className="inquiry-no">문의 #{q.id}</span>
                    <span className="status-chip" data-tone={status.tone}>{status.label}</span>
                  </span>
                  <span className="admin-inquiry__body">{q.messages[0]?.body}</span>
                  <span className="field__hint">{when(q.updated_at)}</span>
                </button>
              </li>
            )
          })}</ul>
          <div className="btn-row">
            <button type="button" className="btn btn--secondary auth__submit" onClick={() => setView('new')}>새 문의 쓰기</button>
          </div>
        </>
      ) : (
        <NewInquiry email={email} onSent={async (to, id) => {
          if (mine && id) { await mine.refresh(); setView(id) } else setSentTo(to)
        }} />
      )}
    </dialog>
  )
}

/** 문의 상태와 대화 글들. 회원의 문의 창과 비회원 링크 화면이 같이 써요. */
export function Conversation({ status, createdAt, messages, listRef }: {
  status: 'open' | 'done'; createdAt: string; messages: MyMessage[]; listRef?: React.Ref<HTMLOListElement>
}) {
  const s = inquiryStatus(status, messages.at(-1)?.from_admin)
  return (
    <>
      <p className="admin-thread__meta">
        <span className="status-chip" data-tone={s.tone}>{s.label}</span>
        <span className="field__hint">{when(createdAt)}에 보냄</span>
      </p>
      <ol ref={listRef} className="inquiry__messages" aria-live="polite">{messages.map(m => (
        <li key={m.id} data-admin={m.from_admin || undefined}>
          <p className="inquiry__who">{m.from_admin ? '운영자' : '나'} · {when(m.created_at)}</p>
          <p className="inquiry__body">{m.body}</p>
        </li>
      ))}</ol>
    </>
  )
}

/** 새 문의. 로그인했으면 계정 이메일로, 아니면 적은 이메일로 답장을 받아요. */
function NewInquiry({ email, onSent }: { email?: string; onSent: (to: string, id?: number) => void }) {
  const captcha = useCaptcha()
  const [error, setError] = useState<string>()
  return (
    <>
      <p className="account__note">불편한 점, 궁금한 점, 바라는 기능을 적어 주세요. 운영자가 읽고 답장해요.</p>
      <Compose label="문의 내용" submitLabel="문의 보내기" rows={6} autoFocus={!!email}
               before={email
                 ? <p className="field__hint">답장 받을 곳: <span className="auth__email">{email}</span></p>
                 : (
                   <div className="field field--full">
                     <label htmlFor="inquiry-email">답장 받을 이메일</label>
                     <input id="inquiry-email" name="email" type="email" autoComplete="email" autoFocus
                            aria-invalid={!!error} aria-describedby={error ? 'inquiry-email-error' : undefined} />
                     {error && <p id="inquiry-email-error" className="field__error">{error}</p>}
                   </div>
                 )}
               after={email ? null : captcha.widget}
               check={form => {
                 const to = email ?? String(form.get('email') ?? '').trim()
                 const bad = !email && !EMAIL.test(to)
                 setError(bad ? '답장 받을 이메일을 확인해 주세요.' : undefined)
                 return !bad
               }}
               send={async (body, form) => {
                 const to = email ?? String(form.get('email') ?? '').trim()
                 const id = await api.sendInquiry(body, email ? undefined : { email: to, captchaToken: await captcha.take() })
                 onSent(to, id)
               }} />
    </>
  )
}

/** 글 쓰는 칸 하나와 보내기 버튼. 보내고 나면 칸을 비워요. */
export function Compose({ label, submitLabel, rows = 3, autoFocus = true, before, after, check, send }: {
  label: string; submitLabel: string; rows?: number; autoFocus?: boolean
  before?: React.ReactNode; after?: React.ReactNode
  check?: (form: FormData) => boolean
  send: (body: string, form: FormData) => Promise<void>
}) {
  const [error, setError] = useState<string>()
  const [formError, setFormError] = useState<string>()
  const [length, setLength] = useState(0)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const el = e.currentTarget
    const form = new FormData(el)
    const body = String(form.get('body') ?? '').trim()
    const okOther = check ? check(form) : true
    setError(body ? undefined : '내용을 적어 주세요.')
    if (!body || !okOther) return
    setBusy(true)
    setFormError(undefined)
    try {
      await send(body, form)
      el.reset()
      setLength(0)
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : '보내지 못했어요. 잠시 뒤 다시 시도해 주세요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="form inquiry__form" onSubmit={submit} noValidate>
      {before}
      <div className="field field--full">
        <label htmlFor="inquiry-body">{label}</label>
        <textarea id="inquiry-body" name="body" rows={rows} maxLength={MAX} autoFocus={autoFocus}
                  onChange={e => setLength(e.currentTarget.value.length)}
                  aria-invalid={!!error} aria-describedby={error ? 'inquiry-body-error' : 'inquiry-body-count'} />
        {error
          ? <p id="inquiry-body-error" className="field__error">{error}</p>
          : <p id="inquiry-body-count" className="field__hint inquiry__count">{length.toLocaleString('ko-KR')} / {MAX.toLocaleString('ko-KR')}자</p>}
      </div>
      {after}
      <div className="btn-row">
        <button className="btn btn--primary auth__submit" type="submit" disabled={busy}>{busy ? '보내는 중' : submitLabel}</button>
      </div>
      <p className="form__status" role="status">{formError}</p>
    </form>
  )
}
