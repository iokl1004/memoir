import { useEffect, useState } from 'react'
import type { MemoSummary } from './api'
import { disableSemantic, enableSemantic, relatedMemos, searchSemantic, useSemantic, type SemanticHit } from './semantic'
import { store } from './store'

/** 찾은 번호들을 목록에 보여 줄 메모로. 이 기기에 없는 메모(다른 기기에서 막 만든 것)는 빼요. */
async function summaries(hits: SemanticHit[]): Promise<MemoSummary[]> {
  const rows = await Promise.all(hits.map(h => store.memo(h.memoId).catch(() => null)))
  return rows.filter(m => m && !m.deletedAt).map(m => ({
    id: m!.id, sectionId: m!.sectionId, title: m!.title, createdAt: m!.createdAt, updatedAt: m!.updatedAt,
    pinned: m!.pinned, deletedAt: m!.deletedAt, preview: m!.content.replace(/\s+/g, ' ').trim().slice(0, 100),
  }))
}

const SIZE = '약 160MB'

/**
 * 검색 결과 아래 "뜻이 비슷한 메모". 글자 검색에 이미 나온 메모는 빼고 보여 줘요.
 * 꺼져 있으면 켜는 버튼을 보여 줘요. 켜면 이 기기에서 처음 한 번 모델을 받아요.
 */
export function SemanticSearch({ q, exclude, onOpen }: { q: string; exclude: number[]; onOpen: (memo: MemoSummary) => void }) {
  const state = useSemantic()
  const [found, setFound] = useState<{ q: string; memos: MemoSummary[] } | { q: string; error: true }>()
  const usable = state.phase === 'ready' || state.phase === 'indexing'

  useEffect(() => {
    if (!usable || !q) return
    let stale = false
    // 글자를 치는 동안 매번 계산하지 않게 잠깐 기다려요.
    const timer = setTimeout(() => {
      searchSemantic(q).then(summaries).then(
        memos => { if (!stale) setFound({ q, memos }) },
        () => { if (!stale) setFound({ q, error: true }) },
      )
    }, 300)
    return () => { stale = true; clearTimeout(timer) }
  }, [q, usable])

  if (state.phase === 'off') {
    return (
      <div className="semantic">
        <p className="semantic__note">
          낱말이 달라도 뜻이 비슷한 메모를 찾을 수 있어요. 처음 한 번 이 기기에 AI 모델({SIZE})을 받아요. 메모 내용은 외부 AI 회사로 보내지 않아요.
        </p>
        <button type="button" className="btn btn--secondary btn--sm" onClick={enableSemantic}>의미 검색 켜기</button>
      </div>
    )
  }
  const shown = found?.q === q && 'memos' in found ? found.memos.filter(m => !exclude.includes(m.id)).slice(0, 3) : []
  return (
    <section className="semantic" aria-labelledby="semantic-title">
      <h3 id="semantic-title" className="semantic__title">뜻이 비슷한 메모</h3>
      <p className="semantic__note" role="status">
        {state.phase === 'loading' ? `AI 모델을 받는 중 ${state.percent}% (처음 한 번만 받아요)`
          : state.phase === 'error' ? state.message
          : found?.q === q && 'error' in found ? '지금은 찾지 못했어요. 인터넷 연결을 확인해 주세요.'
          : found?.q !== q ? '찾는 중'
          : shown.length === 0 ? '뜻이 비슷한 다른 메모가 없어요.'
          : state.phase === 'indexing' ? `메모 ${state.total}개 중 ${state.done}개를 색인했어요. 다 끝나면 더 정확해져요.` : ''}
      </p>
      {shown.length > 0 && (
        <ul className="memo-list semantic__list">{shown.map(m => (
          <li key={m.id}>
            <button type="button" className="memo-item" onClick={() => onOpen(m)}>
              <span className="memo-item__title">{m.title}</span>
              {m.preview && <span className="memo-item__preview">{m.preview}</span>}
            </button>
          </li>
        ))}</ul>
      )}
      {state.phase === 'error' && <button type="button" className="btn btn--secondary btn--sm" onClick={enableSemantic}>다시 켜기</button>}
      <button type="button" className="textbtn semantic__off" onClick={disableSemantic}>의미 검색 끄기</button>
    </section>
  )
}

/** 편집기 아래 "비슷한 메모". 의미 검색을 켠 기기에서만, 서버에 있는 임베딩으로 찾아요(모델은 안 써요). */
export function RelatedMemos({ memoId, onOpen }: { memoId: number; onOpen: (memo: MemoSummary) => void }) {
  const state = useSemantic()
  const [related, setRelated] = useState<{ id: number; memos: MemoSummary[] }>()
  const on = state.phase !== 'off'

  useEffect(() => {
    if (!on || memoId <= 0) return
    let stale = false
    relatedMemos(memoId).then(summaries).then(memos => { if (!stale) setRelated({ id: memoId, memos }) }, () => undefined)
    return () => { stale = true }
  }, [memoId, on])

  const memos = related?.id === memoId ? related.memos : []
  if (!on || !memos.length) return null
  return (
    <nav className="related" aria-label="뜻이 비슷한 메모">
      <span className="related__label">비슷한 메모</span>
      {memos.map(m => <button key={m.id} type="button" className="textbtn related__item" onClick={() => onOpen(m)}>{m.title}</button>)}
    </nav>
  )
}
