import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { CAPTCHA, newUser, ok, PASSWORD, URL } from './helpers'

async function join(db: SupabaseClient, topic: string, on: () => void) {
  await db.realtime.setAuth()
  const ch = db.channel(topic, { config: { private: true } }).on('broadcast', { event: 'changed' }, on)
  return Promise.race([
    new Promise<string>(resolve => ch.subscribe(st => { if (st !== 'CLOSED') resolve(st) })),
    new Promise<string>(resolve => setTimeout(() => resolve('NO_ANSWER'), 5000)),
  ])
}
const until = async (ok: () => boolean) => { for (let i = 0; i < 50 && !ok(); i++) await new Promise(r => setTimeout(r, 100)) }

describe('여러 기기 동기화 신호', () => {
  it('한 기기에서 메모를 바꾸면 같은 회원의 다른 기기만 신호를 받는다', async () => {
    const me = await newUser()
    const other = await newUser()
    // 같은 계정으로 로그인한 두 번째 기기
    const key = (me.db as unknown as { supabaseKey: string }).supabaseKey
    const laptop = createClient(URL, key, { auth: { persistSession: false, autoRefreshToken: false } })
    await ok(laptop.auth.signInWithPassword({ email: me.email, password: PASSWORD, options: { captchaToken: CAPTCHA } }))

    let mine = 0
    let theirs = 0
    expect(await join(laptop, `sync:${me.id}`, () => { mine++ })).toBe('SUBSCRIBED')
    expect(await join(other.db, `sync:${me.id}`, () => { theirs++ })).not.toBe('SUBSCRIBED')

    const memo = await ok<{ id: number }>(me.db.rpc('save_memo', { p_id: null, p_section_id: null, p_title: '폰에서', p_html: null, p_text: '' }))
    await until(() => mine > 0)
    expect(mine).toBeGreaterThan(0)

    // 지우기(휴지통)와 섹션 만들기도 신호가 가요.
    const before = mine
    await ok(me.db.rpc('delete_memos', { p_ids: [memo.id] }))
    await until(() => mine > before)
    expect(mine).toBeGreaterThan(before)
    const before2 = mine
    await ok(me.db.rpc('create_section', { p_name: '새 섹션', p_parent_id: null }))
    await until(() => mine > before2)
    expect(mine).toBeGreaterThan(before2)

    // 다른 회원이 바꾼 것은 내 기기에 오지 않아요.
    const before3 = mine
    await ok(other.db.rpc('save_memo', { p_id: null, p_section_id: null, p_title: '남의 것', p_html: null, p_text: '' }))
    await new Promise(r => setTimeout(r, 1000))
    expect(mine).toBe(before3)
    expect(theirs).toBe(0)
    await laptop.removeAllChannels()
    await other.db.removeAllChannels()
  }, 30_000)
})
