import { describe, expect, it } from 'vitest'
import { fails, newUser, ok } from './helpers'

type Section = { id: number; parent_id: number | null; name: string; is_default: boolean; memo_count: number }

describe('섹션', () => {
  it('가입하면 미분류가 생기고, 미분류는 바꾸거나 지울 수 없다', async () => {
    const { db } = await newUser()
    const list = await ok<Section[]>(db.rpc('list_sections'))
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ name: '미분류', is_default: true, memo_count: 0 })
    const def = list[0].id
    expect(await fails(db.rpc('rename_section', { p_id: def, p_name: '다른 이름' }))).toContain('미분류')
    expect(await fails(db.rpc('delete_section', { p_id: def }))).toContain('미분류')
    expect(await fails(db.rpc('create_section', { p_name: '안', p_parent_id: def }))).toContain('미분류')
    // 표를 직접 고쳐도 막혀요.
    expect(await fails(db.from('sections').delete().eq('id', def))).toContain('미분류')
  })

  it('같은 위치에 같은 이름은 안 되고, 하위 섹션 안으로 옮길 수 없다', async () => {
    const { db } = await newUser()
    const a = await ok<Section>(db.rpc('create_section', { p_name: ' 회사 ', p_parent_id: null }))
    expect(a.name).toBe('회사')
    expect(await fails(db.rpc('create_section', { p_name: '회사', p_parent_id: null }))).toBe('같은 위치에 같은 이름의 섹션이 이미 있어요.')
    const b = await ok<Section>(db.rpc('create_section', { p_name: '회사', p_parent_id: a.id }))
    const c = await ok<Section>(db.rpc('create_section', { p_name: '일지', p_parent_id: b.id }))
    expect(await fails(db.rpc('move_section', { p_id: a.id, p_parent_id: c.id }))).toBe('자기 자신이나 하위 섹션 안으로는 옮길 수 없어요.')
    expect(await fails(db.from('sections').update({ parent_id: c.id }).eq('id', a.id))).toContain('하위 섹션')

    // 순서 바꾸기: c를 최상위 a 위로
    await ok(db.rpc('move_section', { p_id: c.id, p_parent_id: null, p_before_id: a.id }))
    const top = (await ok<Section[]>(db.rpc('list_sections'))).filter(s => s.parent_id === null).map(s => s.name)
    expect(top).toEqual(['미분류', '일지', '회사'])
  })

  it('섹션을 지우면 하위 섹션도 지우고, 안의 메모는 미분류로 옮겨 휴지통에 넣는다', async () => {
    const { db } = await newUser()
    const a = await ok<Section>(db.rpc('create_section', { p_name: 'A', p_parent_id: null }))
    const b = await ok<Section>(db.rpc('create_section', { p_name: 'B', p_parent_id: a.id }))
    await ok(db.rpc('save_memo', { p_id: null, p_section_id: b.id, p_title: '안', p_html: '<p>x</p>', p_text: 'x' }))
    await ok(db.rpc('delete_section', { p_id: a.id }))
    const list = await ok<Section[]>(db.rpc('list_sections'))
    expect(list).toHaveLength(1)
    expect(list[0].memo_count).toBe(0)
    const memos = await ok<{ section_id: number; deleted_at: string | null }[]>(db.from('memos').select('section_id, deleted_at'))
    expect(memos).toHaveLength(1)
    expect(memos[0].section_id).toBe(list[0].id)
    expect(memos[0].deleted_at).not.toBeNull()
  })
})

describe('휴지통과 고정', () => {
  it('지우면 휴지통으로, 되살리기·완전히 지우기, 고치면 휴지통에서 나온다', async () => {
    const { db } = await newUser()
    const save = (id: number | null, title: string) =>
      ok<Memo>(db.rpc('save_memo', { p_id: id, p_section_id: null, p_title: title, p_html: null, p_text: title }))
    const a = await save(null, '가')
    const b = await save(null, '나')
    const count = async () => (await ok<Page>(db.rpc('search_memos', {}))).total
    await ok(db.rpc('delete_memos', { p_ids: [a.id, b.id] }))
    expect(await count()).toBe(0)
    await ok(db.rpc('restore_memos', { p_ids: [a.id] }))
    expect(await count()).toBe(1)
    // 휴지통에 없는 a는 완전히 지워지지 않아요.
    await ok(db.rpc('purge_memos', { p_ids: [a.id, b.id] }))
    expect((await ok<{ id: number }[]>(db.from('memos').select('id'))).map(r => r.id)).toEqual([a.id])
    await ok(db.rpc('delete_memos', { p_ids: [a.id] }))
    await save(a.id, '가 고침')
    expect(await count()).toBe(1)
  })

  it('고정은 수정일을 바꾸지 않고, 남의 메모는 되살리거나 고정하거나 지울 수 없다', async () => {
    const me = await newUser()
    const other = await newUser()
    const memo = await ok<Memo & { updated_at: string; pinned: boolean }>(me.db.rpc('save_memo', { p_id: null, p_section_id: null, p_title: '내 것', p_html: null, p_text: '' }))
    await ok(me.db.rpc('pin_memos', { p_ids: [memo.id], p_pinned: true }))
    const after = (await ok<{ pinned: boolean; updated_at: string }[]>(me.db.from('memos').select('pinned, updated_at')))[0]
    expect(after).toEqual({ pinned: true, updated_at: memo.updated_at })

    await ok(me.db.rpc('delete_memos', { p_ids: [memo.id] }))
    await ok(other.db.rpc('restore_memos', { p_ids: [memo.id] }))
    await ok(other.db.rpc('pin_memos', { p_ids: [memo.id], p_pinned: false }))
    await ok(other.db.rpc('purge_memos', { p_ids: [memo.id] }))
    const still = (await ok<{ pinned: boolean; deleted_at: string | null }[]>(me.db.from('memos').select('pinned, deleted_at')))[0]
    expect(still.pinned).toBe(true)
    expect(still.deleted_at).not.toBeNull()
  })
})

type Memo = { id: number; title: string; title_sort: string; section_id: number; position: number }
type Page = { items: { id: number; title: string; preview: string }[]; total: number; totalCapped: boolean; hasNext: boolean }

describe('메모', () => {
  it('남의 메모와 섹션은 보이지도, 바뀌지도 않는다', async () => {
    const me = await newUser()
    const other = await newUser()
    const memo = await ok<Memo>(me.db.rpc('save_memo', { p_id: null, p_section_id: null, p_title: '비밀', p_html: null, p_text: '내용' }))

    expect(await ok<unknown[]>(other.db.from('memos').select('*'))).toHaveLength(0)
    expect(await ok<Section[]>(other.db.rpc('list_sections'))).toHaveLength(1)
    expect(await fails(other.db.rpc('save_memo', { p_id: memo.id, p_section_id: null, p_title: 'x', p_html: null, p_text: '' })))
      .toBe('메모를 찾을 수 없어요.')
    expect(await fails(other.db.rpc('delete_memos', { p_ids: [memo.id] }))).toBe('메모를 찾을 수 없어요.')
    // 남의 메모가 하나라도 섞이면 아무것도 지우지 않아요.
    const mine = await ok<Memo>(other.db.rpc('save_memo', { p_id: null, p_section_id: null, p_title: '내 것', p_html: null, p_text: '' }))
    expect(await fails(other.db.rpc('delete_memos', { p_ids: [mine.id, memo.id] }))).toBe('메모를 찾을 수 없어요.')
    expect(await ok<unknown[]>(other.db.from('memos').select('id'))).toHaveLength(1)
    // 직접 넣으면서 남의 user_id를 써도 막혀요.
    expect(await fails(other.db.from('memos').insert({ user_id: me.id, section_id: memo.section_id, title: 'x' }))).toBeTruthy()
    expect(await ok<unknown[]>(me.db.from('memos').select('id'))).toHaveLength(1)
  })

  it('제목이 비면 "제목 없음", 숫자는 크기 순서로 정렬된다', async () => {
    const { db } = await newUser()
    for (const title of ['업무 일지 22', '업무 일지 9', '', 'v1.10', 'v1.9']) {
      await ok(db.rpc('save_memo', { p_id: null, p_section_id: null, p_title: title, p_html: null, p_text: '' }))
    }
    const page = await ok<Page>(db.rpc('search_memos', { p_sort: 'TITLE_ASC' }))
    expect(page.items.map(m => m.title)).toEqual(['v1.9', 'v1.10', '업무 일지 9', '업무 일지 22', '제목 없음'])
  })

  it('검색: 모든 단어, 와일드카드 글자, 페이지와 건수', async () => {
    const { db } = await newUser()
    const save = (title: string, text: string) =>
      ok(db.rpc('save_memo', { p_id: null, p_section_id: null, p_title: title, p_html: null, p_text: text }))
    await save('회의록', '예산  100%\n확정')
    await save('회의', '예산 보류')
    await save('일지', '100_000')
    expect((await ok<Page>(db.rpc('search_memos', { p_q: '회의 예산' }))).total).toBe(2)
    expect((await ok<Page>(db.rpc('search_memos', { p_q: '100%' }))).items.map(m => m.title)).toEqual(['회의록'])
    expect((await ok<Page>(db.rpc('search_memos', { p_q: '_' }))).items.map(m => m.title)).toEqual(['일지'])
    const first = await ok<Page>(db.rpc('search_memos', { p_size: 2 }))
    expect(first).toMatchObject({ total: 3, hasNext: true, totalCapped: false })
    expect(first.items).toHaveLength(2)
    expect((await ok<Page>(db.rpc('search_memos', { p_q: '확정' }))).items[0].preview).toBe('예산 100% 확정')
    const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
    expect((await ok<Page>(db.rpc('search_memos', { p_from: today, p_to: today }))).total).toBe(3)
    expect(await fails(db.rpc('search_memos', { p_from: '2026-02-01', p_to: '2026-01-01' }))).toBe('시작일이 종료일보다 늦어요.')
  })

  it('끌어서 순서를 바꾸고, 여러 개를 옮긴다', async () => {
    const { db } = await newUser()
    const ids: number[] = []
    for (const t of ['1', '2', '3']) {
      ids.push((await ok<Memo>(db.rpc('save_memo', { p_id: null, p_section_id: null, p_title: t, p_html: null, p_text: '' }))).id)
    }
    const order = async () => (await ok<Page>(db.rpc('search_memos', { p_sort: 'CUSTOM' }))).items.map(m => m.title)
    expect(await order()).toEqual(['3', '2', '1'])
    await ok(db.rpc('move_memo', { p_id: ids[0], p_after_id: ids[2], p_before_id: ids[1] }))
    expect(await order()).toEqual(['3', '1', '2'])
    await ok(db.rpc('move_memo', { p_id: ids[2], p_after_id: ids[1], p_before_id: null }))
    expect(await order()).toEqual(['1', '2', '3'])

    const s = await ok<Section>(db.rpc('create_section', { p_name: 'S', p_parent_id: null }))
    await ok(db.rpc('move_memos', { p_ids: ids.slice(0, 2), p_section_id: s.id }))
    expect((await ok<Page>(db.rpc('search_memos', { p_section_id: s.id }))).total).toBe(2)
  })
})

describe('새 메모 다시 보내기', () => {
  it('같은 임시 번호로 두 번 보내면 메모는 하나이고, 나중 내용으로 바뀐다', async () => {
    const { db } = await newUser()
    const other = await newUser()
    const key = -123456789
    const send = (c: typeof db, title: string) =>
      ok<{ id: number; title: string }>(c.rpc('save_memo', { p_id: null, p_section_id: null, p_title: title, p_html: null, p_text: '', p_client_key: key }))
    const first = await send(db, '처음')
    const again = await send(db, '다시')
    expect(again.id).toBe(first.id)
    expect(again.title).toBe('다시')
    expect(await ok<unknown[]>(db.from('memos').select('id'))).toHaveLength(1)
    // 다른 사람이 같은 번호를 써도 그 사람 메모가 따로 생겨요.
    expect((await send(other.db, '남의 것')).id).not.toBe(first.id)
    // 번호 없이 보내면 예전처럼 매번 새 메모예요.
    await ok(db.rpc('save_memo', { p_id: null, p_section_id: null, p_title: 'a', p_html: null, p_text: '' }))
    await ok(db.rpc('save_memo', { p_id: null, p_section_id: null, p_title: 'a', p_html: null, p_text: '' }))
    expect(await ok<unknown[]>(db.from('memos').select('id'))).toHaveLength(3)
  })
})
