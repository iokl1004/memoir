import { describe, expect, it } from 'vitest'
import { admin, anon, fails, newUser, ok } from './helpers'

describe('관리자 합계', () => {
  it('관리자만 합계를 보고, 명단은 누구도 API로 읽거나 고칠 수 없다', async () => {
    const me = await newUser()
    const boss = await newUser()
    await ok(admin.from('admins').insert({ user_id: boss.id }))

    expect(await fails(me.db.rpc('admin_stats'))).toContain('관리자만')
    expect(await fails(anon().rpc('admin_stats'))).toBeTruthy()
    // 일반 사용자가 스스로 관리자가 되거나 명단을 볼 수 없어요.
    expect(await fails(me.db.from('admins').insert({ user_id: me.id }))).toBeTruthy()
    expect(await fails(me.db.from('admins').select('user_id'))).toBeTruthy()

    await ok(me.db.rpc('save_memo', { p_id: null, p_section_id: null, p_title: '비밀', p_html: '<p>비밀</p>', p_text: '비밀' }))
    const s = await ok<Record<string, unknown>>(boss.db.rpc('admin_stats'))
    expect(s.users).toBeGreaterThanOrEqual(2)
    expect(s.active_1d).toBeGreaterThanOrEqual(1)
    expect(s.memos).toBeGreaterThanOrEqual(1)
    expect(s.signups).toHaveLength(30)
    expect((s.signups as number[])[29]).toBeGreaterThanOrEqual(2)
    expect(s.db_bytes).toBeGreaterThan(0)
    // 숫자만 돌려줘요. 메모 내용이나 이메일은 없어요.
    expect(JSON.stringify(s)).not.toMatch(/비밀|@/)
  })

  it('회원 목록은 관리자만 보고, 조건에 맞는 회원만 돌려준다', async () => {
    const me = await newUser()
    const quiet = await newUser()
    const boss = await newUser()
    await ok(admin.from('admins').insert({ user_id: boss.id }))
    await ok(me.db.rpc('save_memo', { p_id: null, p_section_id: null, p_title: '글', p_html: '<p>글</p>', p_text: '글' }))

    expect(await fails(me.db.rpc('admin_users', { p_filter: 'all' }))).toContain('관리자만')
    expect(await fails(me.db.rpc('require_admin'))).toBeTruthy()
    expect(await fails(boss.db.rpc('admin_users', { p_filter: '아무거나' }))).toContain('알 수 없는')

    type Row = { email: string; memos: number; data_bytes: number }
    const emails = async (p_filter: string, p_day?: string) =>
      (await ok<Row[]>(boss.db.rpc('admin_users', { p_filter, p_day }))).map(r => r.email)
    expect(await emails('all')).toEqual(expect.arrayContaining([me.email, quiet.email, boss.email]))
    expect(await emails('active_1d')).toContain(me.email)
    expect(await emails('active_1d')).not.toContain(quiet.email)
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date())
    expect(await emails('day', today)).toContain(quiet.email)
    expect(await emails('day', '2000-01-01')).toEqual([])
    const data = await ok<Row[]>(boss.db.rpc('admin_users', { p_filter: 'data' }))
    expect(data.find(r => r.email === me.email)).toMatchObject({ memos: 1 })
    expect(data.map(r => r.email)).not.toContain(quiet.email)
    // 목록에도 메모 내용은 없어요.
    expect(JSON.stringify(data)).not.toContain('글')
  })
})
