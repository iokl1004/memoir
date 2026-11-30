import { useEffect, useRef } from 'react'

const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'

const GROUPS: [title: string, rows: [keys: string[], what: string][]][] = [
  ['어디서나', [
    [[MOD, 'K'], '메모 검색'],
    [['?'], '이 단축키 안내 열기'],
  ]],
  ['메모 목록', [
    [[MOD, '클릭'], '메모 여러 개 고르기'],
    [['Space'], '고르는 중에 메모 고르기·풀기'],
    [['Esc'], '고르기 끝내기'],
    [['Delete'], '메모를 휴지통으로'],
    [['Alt', '↑ / ↓'], '사용자 지정 순서에서 메모·섹션 옮기기'],
  ]],
  ['메모 쓰기', [
    [[MOD, 'S'], '메모 저장'],
    [[MOD, 'B'], '굵게'],
    [[MOD, 'I'], '기울임'],
    [['[ ]', 'Space'], '줄 앞에 적으면 할 일 목록'],
    [['-', 'Space'], '글머리 목록'],
    [['1.', 'Space'], '번호 목록'],
    [['#', 'Space'], '큰 제목'],
  ]],
]

/** 단축키 안내 창. ? 키나 위쪽 줄의 ? 버튼으로 열고, Esc나 바깥을 눌러 닫아요. */
export default function ShortcutHelp({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  return (
    <dialog ref={ref} className="dialog shortcuts" aria-labelledby="shortcuts-title"
            onCancel={e => { e.preventDefault(); onClose() }}
            onClick={e => { if (e.target === ref.current) onClose() }}>
      <div className="account__head">
        <h2 id="shortcuts-title" className="dialog__title">단축키</h2>
        <button type="button" className="collapse-btn" onClick={onClose}>
          <span aria-hidden="true">✕</span><span className="sr-only">단축키 안내 닫기</span>
        </button>
      </div>
      {GROUPS.map(([title, rows]) => (
        <section key={title} className="shortcuts__group">
          <h3 className="account__label">{title}</h3>
          <dl>
            {rows.map(([keys, what]) => (
              <div key={what} className="shortcuts__row">
                <dt>{keys.map((k, i) => <span key={k}>{i > 0 && ' + '}<kbd>{k}</kbd></span>)}</dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </dialog>
  )
}

/** 글을 쓰는 중(입력칸, 편집기)이 아닐 때 누른 ? 키 */
export function isHelpKey(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null
  const typing = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
  return e.key === '?' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey
}
