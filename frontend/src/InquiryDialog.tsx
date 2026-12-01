import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, ApiError } from './api'
import { useCaptcha } from './captcha'

const MAX = 2000
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * 문의하기 창. 관리자 이메일은 보여 주지 않고, 여기서 보낸 글이 관리자 화면과 관리자 메일로 가요.
 * 로그인했으면 계정 이메일로 답장을 받고, 가입하지 않았으면 답장 받을 이메일을 적어요(보이지 않는 캡차를 거쳐요).
 */
export default function InquiryDialog({ email, onClose }: { email?: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const captcha = useCaptcha()
  const [errors, setErrors] = useState<{ email?: string; body?: string; form?: string }>({})
  const [length, setLength] = useState(0)
  const [busy, setBusy] = useState(false)
  const [sentTo, setSentTo] = useState<string>()

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const replyTo = email ?? String(form.get('email') ?? '').trim()
    const body = String(form.get('body') ?? '').trim()
    const next: typeof errors = {}
    if (!email && !EMAIL.test(replyTo)) next.email = '답장 받을 이메일을 확인해 주세요.'
    if (!body) next.body = '문의 내용을 적어 주세요.'
    setErrors(next)
    if (next.email || next.body) return
    setBusy(true)
    try {
      await api.sendInquiry(body, email ? undefined : { email: replyTo, captchaToken: await captcha.take() })
      setSentTo(replyTo)
    } catch (err) {
      setErrors({ form: err instanceof ApiError ? err.message : '문의를 보내지 못했어요. 잠시 뒤 다시 시도해 주세요.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog ref={ref} className="dialog inquiry" aria-labelledby="inquiry-title"
            onCancel={e => { e.preventDefault(); onClose() }}
            onClick={e => { if (e.target === ref.current) onClose() }}>
      <div className="account__head">
        <h2 id="inquiry-title" className="dialog__title">문의하기</h2>
        <button type="button" className="collapse-btn" onClick={onClose}>
          <span aria-hidden="true">✕</span><span className="sr-only">문의 창 닫기</span>
        </button>
      </div>
      {sentTo ? (
        <div className="inquiry__done" role="status">
          <p>문의를 보냈어요. 답장은 <strong className="auth__email">{sentTo}</strong>(으)로 보내 드릴게요.</p>
          <button type="button" className="btn btn--primary auth__submit" onClick={onClose}>닫기</button>
        </div>
      ) : (
        <form className="form inquiry__form" onSubmit={submit} noValidate>
          <p className="account__note">불편한 점, 궁금한 점, 바라는 기능을 적어 주세요. 운영자가 읽고 답장해요.</p>
          {email
            ? <p className="field__hint">답장 받을 곳: <span className="auth__email">{email}</span></p>
            : (
              <div className="field field--full">
                <label htmlFor="inquiry-email">답장 받을 이메일</label>
                <input id="inquiry-email" name="email" type="email" autoComplete="email" autoFocus
                       aria-invalid={!!errors.email} aria-describedby={errors.email ? 'inquiry-email-error' : undefined} />
                {errors.email && <p id="inquiry-email-error" className="field__error">{errors.email}</p>}
              </div>
            )}
          <div className="field field--full">
            <label htmlFor="inquiry-body">문의 내용</label>
            <textarea id="inquiry-body" name="body" rows={6} maxLength={MAX} autoFocus={!!email}
                      onChange={e => setLength(e.currentTarget.value.length)}
                      aria-invalid={!!errors.body} aria-describedby={errors.body ? 'inquiry-body-error' : 'inquiry-body-count'} />
            {errors.body
              ? <p id="inquiry-body-error" className="field__error">{errors.body}</p>
              : <p id="inquiry-body-count" className="field__hint inquiry__count">{length.toLocaleString('ko-KR')} / {MAX.toLocaleString('ko-KR')}자</p>}
          </div>
          {!email && captcha.widget}
          <div className="btn-row">
            <button className="btn btn--primary auth__submit" type="submit" disabled={busy}>{busy ? '보내는 중' : '문의 보내기'}</button>
          </div>
          <p className="form__status" role="status">{errors.form}</p>
        </form>
      )}
    </dialog>
  )
}
