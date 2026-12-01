import { describe, expect, it } from 'vitest'
import { admin, anon, fails, newUser, ok, URL } from './helpers'

type Memo = { id: number }
type Shared = { title: string; html: string | null; images: Record<string, string> }

const view = (id: number, key: string) => anon().functions.invoke<Shared>('shared-memo', { body: { id, key } })
const status = (r: { error: unknown }) => (r.error as { context?: Response } | null)?.context?.status

async function upload(db: Awaited<ReturnType<typeof newUser>>['db']): Promise<number> {
  const b = new Uint8Array(100)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const form = new FormData()
  form.append('file', new Blob([b], { type: 'image/png' }), 'a.png')
  const { data, error } = await db.functions.invoke<{ id: number }>('upload-image', { body: form })
  if (error || !data) throw error
  return data.id
}

describe('읽기 전용 공유 링크', () => {
  it('주인이 켠 링크로 로그인 없이 보고, 끄면 바로 막힌다', async () => {
    const me = await newUser()
    const img = await upload(me.db)
    const memo = await ok<Memo>(me.db.rpc('save_memo', {
      p_id: null, p_section_id: null, p_title: '여행 계획', p_html: `<p>짐</p><img src="/img/${img}">`, p_text: '짐',
    }))
    // 남이 만든 그림 번호를 본문에 적어도 그 그림 주소는 주지 않아요.
    const other = await newUser()
    const otherImg = await upload(other.db)
    await ok(me.db.rpc('save_memo', {
      p_id: memo.id, p_section_id: null, p_title: '여행 계획', p_html: `<p>짐</p><img src="/img/${img}"><img src="/img/${otherImg}">`, p_text: '짐',
    }))

    expect(status(await view(memo.id, 'x'.repeat(64)))).toBe(404)
    const { key } = await ok<{ key: string }>(me.db.from('memo_shares').insert({ memo_id: memo.id }).select('key').single())
    expect(key).toMatch(/^[0-9a-f]{64}$/)

    const { data } = await view(memo.id, key)
    expect(data).toMatchObject({ title: '여행 계획' })
    expect(Object.keys(data!.images)).toEqual([String(img)])
    expect((await fetch(URL + data!.images[img])).ok).toBe(true)
    expect(status(await view(memo.id, key.slice(0, -1) + (key.endsWith('0') ? '1' : '0')))).toBe(404)

    // 휴지통에 있으면 안 보여요. 되살리면 다시 보여요.
    await ok(me.db.rpc('delete_memos', { p_ids: [memo.id] }))
    expect(status(await view(memo.id, key))).toBe(404)
    await ok(me.db.rpc('restore_memos', { p_ids: [memo.id] }))
    expect((await view(memo.id, key)).error).toBeNull()

    // 끄면 막히고, 다시 켜면 새 열쇠라 예전 링크는 계속 막혀요.
    await ok(me.db.from('memo_shares').delete().eq('memo_id', memo.id))
    expect(status(await view(memo.id, key))).toBe(404)
    const again = await ok<{ key: string }>(me.db.from('memo_shares').insert({ memo_id: memo.id }).select('key').single())
    expect(again.key).not.toBe(key)
    expect(status(await view(memo.id, key))).toBe(404)
  }, 30_000)

  it('남의 메모는 공유할 수 없고, 열쇠는 주인만 읽는다', async () => {
    const me = await newUser()
    const memo = await ok<Memo>(me.db.rpc('save_memo', { p_id: null, p_section_id: null, p_title: '비밀', p_html: null, p_text: '' }))
    const other = await newUser()
    expect(await fails(other.db.from('memo_shares').insert({ memo_id: memo.id }))).toBeTruthy()
    // 열쇠를 직접 정하거나 남의 이름으로 넣지 못해요.
    expect(await fails(me.db.from('memo_shares').insert({ memo_id: memo.id, key: 'a'.repeat(64) }))).toBeTruthy()
    expect(await fails(me.db.from('memo_shares').insert({ memo_id: memo.id, user_id: other.id }))).toBeTruthy()

    await ok(me.db.from('memo_shares').insert({ memo_id: memo.id }))
    expect(await ok(other.db.from('memo_shares').select('key'))).toEqual([])
    expect(await fails(anon().from('memo_shares').select('key'))).toBeTruthy()
    // 다른 사람이 지우려 해도 그대로예요.
    await other.db.from('memo_shares').delete().eq('memo_id', memo.id)
    expect(await ok(admin.from('memo_shares').select('memo_id').eq('memo_id', memo.id))).toHaveLength(1)
  })
})

describe('공유 링크 실시간', () => {
  it('주인이 고치거나 링크를 끄면, 링크를 보는 화면이 열쇠로 만든 공개 채널에서 신호를 받는다', async () => {
    const me = await newUser()
    const memo = await ok<Memo>(me.db.rpc('save_memo', { p_id: null, p_section_id: null, p_title: '공지', p_html: null, p_text: '' }))
    const { key } = await ok<{ key: string }>(me.db.from('memo_shares').insert({ memo_id: memo.id }).select('key').single())
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))]
      .map(b => b.toString(16).padStart(2, '0')).join('')

    let got = 0
    const viewer = anon()
    const ch = viewer.channel(`share:${hash}`).on('broadcast', { event: 'changed' }, () => { got++ })
    expect(await new Promise(resolve => ch.subscribe(st => { if (st !== 'CLOSED') resolve(st) }))).toBe('SUBSCRIBED')
    const until = async (n: number) => { for (let i = 0; i < 50 && got < n; i++) await new Promise(r => setTimeout(r, 100)) }
    // 들어간 직후 잠깐은 DB에서 보낸 신호를 못 받을 수 있어요(실제 화면은 링크를 연 뒤 한참 있다가 고쳐요).
    await new Promise(r => setTimeout(r, 1500))

    await ok(me.db.rpc('save_memo', { p_id: memo.id, p_section_id: null, p_title: '공지(고침)', p_html: null, p_text: '' }))
    await until(1)
    expect(got).toBeGreaterThanOrEqual(1)

    const before = got
    await ok(me.db.from('memo_shares').delete().eq('memo_id', memo.id))
    await until(before + 1)
    expect(got).toBeGreaterThan(before)
    await viewer.removeAllChannels()
  }, 20_000)
})
