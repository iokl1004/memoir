import { describe, expect, it } from 'vitest'
import { anon, fails, newUser, ok } from './helpers'

type Memo = { id: number }
type Hit = { memo_id: number; score: number }

/** i번째 칸만 1인 384차원 벡터(서로 직각이라 점수가 0, 같은 칸끼리는 1) */
const axis = (i: number, j?: number) => JSON.stringify(Array.from({ length: 384 }, (_, k) => (k === i ? 1 : k === j ? 0.5 : 0)))

async function memo(db: Awaited<ReturnType<typeof newUser>>['db'], title: string) {
  return ok<Memo>(db.rpc('save_memo', { p_id: null, p_section_id: null, p_title: title, p_html: null, p_text: title }))
}

describe('의미 검색', () => {
  it('내 메모 중 가까운 순으로 찾고, 휴지통 메모는 빼고, 비슷한 메모를 준다', async () => {
    const me = await newUser()
    const a = await memo(me.db, '회의')
    const b = await memo(me.db, '미팅')
    const c = await memo(me.db, '고양이')
    await ok(me.db.from('memo_embeddings').insert([
      { memo_id: a.id, embedding: axis(0), source_hash: 'a' },
      { memo_id: b.id, embedding: axis(0, 1), source_hash: 'b' },
      { memo_id: c.id, embedding: axis(2), source_hash: 'c' },
    ]))

    const hits = await ok<Hit[]>(me.db.rpc('match_memos', { p_embedding: axis(0), p_count: 3 }))
    expect(hits.map(h => h.memo_id)).toEqual([a.id, b.id, c.id])
    expect(hits[0].score).toBeCloseTo(1)

    expect((await ok<Hit[]>(me.db.rpc('related_memos', { p_id: a.id, p_count: 1 }))).map(h => h.memo_id)).toEqual([b.id])

    await ok(me.db.rpc('delete_memos', { p_ids: [b.id] }))
    expect((await ok<Hit[]>(me.db.rpc('match_memos', { p_embedding: axis(0) }))).map(h => h.memo_id)).toEqual([a.id, c.id])

    // 메모를 고치면 같은 줄을 덮어써요.
    await ok(me.db.from('memo_embeddings').upsert({ memo_id: c.id, embedding: axis(0), source_hash: 'c2' }))
    expect(await ok(me.db.from('memo_embeddings').select('source_hash').eq('memo_id', c.id))).toEqual([{ source_hash: 'c2' }])
  })

  it('남의 메모 임베딩은 넣지도 보지도 찾지도 못한다', async () => {
    const me = await newUser()
    const mine = await memo(me.db, '비밀')
    await ok(me.db.from('memo_embeddings').insert({ memo_id: mine.id, embedding: axis(5), source_hash: 'x' }))

    const other = await newUser()
    const theirs = await memo(other.db, '남의 것')
    expect(await fails(other.db.from('memo_embeddings').insert({ memo_id: mine.id, embedding: axis(5), source_hash: 'y' }))).toBeTruthy()
    expect(await fails(me.db.from('memo_embeddings').insert({ memo_id: theirs.id, embedding: axis(5), source_hash: 'y' }))).toBeTruthy()
    expect(await ok(other.db.from('memo_embeddings').select('memo_id'))).toEqual([])
    expect(await ok(other.db.rpc('match_memos', { p_embedding: axis(5) }))).toEqual([])
    expect(await ok(other.db.rpc('related_memos', { p_id: mine.id }))).toEqual([])
    expect(await fails(anon().rpc('match_memos', { p_embedding: axis(5) }))).toBeTruthy()
    // 384차원이 아니면 받지 않아요.
    expect(await fails(me.db.from('memo_embeddings').upsert({ memo_id: mine.id, embedding: '[1,2,3]', source_hash: 'z' }))).toBeTruthy()
  })
})
