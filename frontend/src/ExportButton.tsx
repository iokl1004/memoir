import { useState } from 'react'
import { makeZip, memoFiles } from './exportMemos'
import { notify } from './notify'
import { store } from './store'

/** 내 메모 전부를 zip(섹션 폴더 + Markdown + 그림)으로 받는 버튼. 휴지통의 메모는 빼요. */
export default function ExportButton({ className = 'textbtn', label = '메모 내보내기', inline = false }: { className?: string; label?: string; inline?: boolean }) {
  const [busy, setBusy] = useState(false)
  // 계정 창(모달) 위에서는 화면 아래 알림이 창 뒤에 가려서, 결과를 버튼 옆에도 적어요.
  const [done, setDone] = useState('')

  async function run() {
    setBusy(true)
    try {
      const [memos, sections] = await Promise.all([store.allMemos(), store.sections()])
      const files = await memoFiles(memos, sections, async id => {
        const url = await store.imageSrc(id)
        return url ? (await fetch(url)).blob() : undefined
      })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(makeZip(files))
      a.download = `memoir-메모-${new Date().toLocaleDateString('sv-SE')}.zip`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
      const text = `메모 ${memos.length}개를 zip 파일로 내보냈어요.`
      notify(text)
      setDone(text)
    } catch {
      const text = '메모를 내보내지 못했어요. 잠시 뒤 다시 해 주세요.'
      notify(text)
      setDone(text)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className={className} onClick={run} disabled={busy}>
        {busy ? '내보내는 중' : label}
      </button>
      {inline && done && <span className="export__done" role="status">{done}</span>}
    </>
  )
}
