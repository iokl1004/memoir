import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from './api'

const linkOf = (memoId: number, key: string) => `${window.location.origin}/s#m=${memoId}&k=${key}`

/**
 * 메모의 읽기 전용 공유 링크를 켜고 끄는 창. 링크를 가진 사람은 로그인 없이 이 메모를 볼 수 있어요.
 * 끄면 바로 막히고, 다시 켜면 새 링크가 생겨요(예전 링크는 계속 막혀요). 인터넷이 있어야 해요.
 */
export default function ShareDialog({ memoId, onClose }: { memoId: number; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  // undefined: 불러오는 중, null: 꺼짐
  const [key, setKey] = useState<string | null>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  useEffect(() => {
    api.shareKey(memoId).then(setKey, () => { setKey(null); setMessage('공유 상태를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.') })
  }, [memoId])

  async function run(job: () => Promise<string | null>, done: string) {
    setBusy(true)
    setMessage('')
    try {
      setKey(await job())
      setMessage(done)
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : '바꾸지 못했어요. 잠시 뒤 다시 시도해 주세요.')
    } finally {
      setBusy(false)
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(linkOf(memoId, key!))
      setMessage('링크를 복사했어요.')
    } catch {
      setMessage('복사하지 못했어요. 링크 칸을 눌러 직접 복사해 주세요.')
    }
  }

  return (
    <dialog ref={ref} className="dialog share" aria-labelledby="share-title"
            onCancel={e => { e.preventDefault(); onClose() }}
            onClick={e => { if (e.target === ref.current) onClose() }}>
      <div className="account__head">
        <h2 id="share-title" className="dialog__title">공유 링크</h2>
        <button type="button" className="collapse-btn" onClick={onClose}>
          <span aria-hidden="true">✕</span><span className="sr-only">공유 창 닫기</span>
        </button>
      </div>
      <p className="account__note">링크를 가진 사람은 로그인 없이 이 메모를 읽을 수 있어요. 고칠 수는 없어요. 링크를 끄면 바로 못 봐요.</p>

      {key === undefined ? <p className="field__hint" role="status">불러오는 중</p>
        : key === null ? (
          <div className="btn-row">
            <button type="button" className="btn btn--primary" disabled={busy}
                    onClick={() => run(() => api.share(memoId), '링크를 만들었어요.')}>
              {busy ? '만드는 중' : '링크 만들기'}
            </button>
          </div>
        ) : (
          <>
            <div className="field field--full">
              <label htmlFor="share-link">읽기 전용 링크</label>
              <input id="share-link" readOnly value={linkOf(memoId, key)} onFocus={e => e.currentTarget.select()} />
            </div>
            <div className="btn-row">
              <button type="button" className="textbtn textbtn--danger" disabled={busy}
                      onClick={() => run(async () => { await api.unshare(memoId); return null }, '링크를 껐어요. 이제 아무도 이 링크로 못 봐요.')}>
                링크 끄기
              </button>
              <button type="button" className="btn btn--primary" onClick={copy}>링크 복사</button>
            </div>
          </>
        )}
      <p className="form__status" role="status">{message}</p>
    </dialog>
  )
}
