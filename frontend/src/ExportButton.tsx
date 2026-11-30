import { useState } from 'react'
import { makeZip, memoFiles } from './exportMemos'
import { notify } from './notify'
import { store } from './store'

/** 내 메모 전부를 zip(섹션 폴더 + Markdown + 그림)으로 받는 버튼. 휴지통의 메모는 빼요. */
export default function ExportButton({ className = 'textbtn', label = '메모 내보내기' }: { className?: string; label?: string }) {
  const [busy, setBusy] = useState(false)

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
      notify(`메모 ${memos.length}개를 zip 파일로 내보냈어요.`)
    } catch {
      notify('메모를 내보내지 못했어요. 잠시 뒤 다시 해 주세요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <button type="button" className={className} onClick={run} disabled={busy}>
      {busy ? '내보내는 중' : label}
    </button>
  )
}
