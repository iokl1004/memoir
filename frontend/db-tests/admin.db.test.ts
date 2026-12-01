import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { admin, anon, CAPTCHA, enrollTotp, fails, newUser, ok, PASSWORD, totp } from './helpers'

describe('관리자 합계', () => {
  it('관리자만 합계를 보고, 명단은 누구도 API로 읽거나 고칠 수 없다', async () => {
    const me = await newUser()
    const boss = await newUser()
    await ok(admin.from('admins').insert({ user_id: boss.id }))
    await enrollTotp(boss.db)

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
    await enrollTotp(boss.db)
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

  it('관리자도 인증 앱 2단계 로그인(aal2)을 마쳐야 숫자와 목록을 받는다', async () => {
    // RFC 6238 시험값: 59초에 287082
    expect(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59_000)).toBe('287082')

    const boss = await newUser()
    await ok(admin.from('admins').insert({ user_id: boss.id }))
    // 인증 앱을 아직 등록하지 않았거나 패스워드로만 로그인했으면 막혀요(hint로 화면이 코드 입력을 보여 줘요).
    const before = await boss.db.rpc('admin_stats')
    expect(before.error).toMatchObject({ code: '42501', hint: 'aal2' })
    expect((await boss.db.rpc('admin_users', { p_filter: 'all' })).error?.hint).toBe('aal2')

    const secret = await enrollTotp(boss.db)
    await ok(boss.db.rpc('admin_stats'))

    // 다시 패스워드로만 로그인하면 aal1이라 또 막히고, 코드를 넣으면 열려요.
    const again = anon()
    await ok(again.auth.signInWithPassword({ email: boss.email, password: PASSWORD, options: { captchaToken: CAPTCHA } }))
    expect((await again.rpc('admin_stats')).error?.hint).toBe('aal2')
    const { data: factors } = await again.auth.mfa.listFactors()
    const factorId = factors!.totp[0].id
    expect(await fails(again.auth.mfa.challengeAndVerify({ factorId, code: '000000' }))).toBeTruthy()
    // 비밀 키를 모르는 사람(패스워드만 아는 사람)이 인증 앱을 하나 더 등록할 수도 없어요.
    expect(await fails(again.auth.mfa.enroll({ factorType: 'totp', friendlyName: '다른 휴대폰' }))).toBeTruthy()
    await ok(again.auth.mfa.challengeAndVerify({ factorId, code: totp(secret) }))
    await ok(again.rpc('admin_stats'))

    // 일반 회원은 2단계 로그인을 해도 여전히 관리자가 아니에요.
    const me = await newUser()
    await enrollTotp(me.db)
    expect(await fails(me.db.rpc('admin_stats'))).toContain('관리자만')
  })
})

describe('관리자 실시간 신호', () => {
  /** 비공개 채널 admin에 들어가 'changed' 신호를 기다려요. 들어가지 못하면 그 상태를 돌려줘요. */
  async function listen(db: SupabaseClient) {
    await db.realtime.setAuth()
    let signals = 0
    const payloads: unknown[] = []
    const channel = db.channel('admin', { config: { private: true } }).on('broadcast', { event: 'changed' }, m => { signals++; payloads.push(m.payload) })
    const status = await Promise.race([
      new Promise<string>(resolve => channel.subscribe(s => { if (s !== 'CLOSED') resolve(s) })),
      new Promise<string>(resolve => setTimeout(() => resolve('NO_ANSWER'), 5000)),
    ])
    return { status, payloads, count: () => signals, close: () => db.removeChannel(channel) }
  }
  const until = async (ok: () => boolean) => { for (let i = 0; i < 50 && !ok(); i++) await new Promise(r => setTimeout(r, 100)) }

  it('aal2 관리자만 신호를 받고, 신호에는 내용이 없다', async () => {
    const boss = await newUser()
    await ok(admin.from('admins').insert({ user_id: boss.id }))
    await enrollTotp(boss.db)
    const me = await newUser()

    const boss_ = await listen(boss.db)
    expect(boss_.status).toBe('SUBSCRIBED')
    const me_ = await listen(me.db)
    expect(me_.status).not.toBe('SUBSCRIBED')
    // 관리자라도 인증 앱 코드를 넣기 전(aal1)에는 못 들어와요.
    const half = await newUser()
    await ok(admin.from('admins').insert({ user_id: half.id }))
    const half_ = await listen(half.db)
    expect(half_.status).not.toBe('SUBSCRIBED')

    await ok(me.db.rpc('save_memo', { p_id: null, p_section_id: null, p_title: '비밀', p_html: '<p>비밀</p>', p_text: '비밀' }))
    await until(() => boss_.count() > 0)
    expect(boss_.count()).toBeGreaterThan(0)
    // 관리자가 아니면 채널에 들어가도 신호가 오지 않아요.
    expect(me_.count()).toBe(0)
    // 신호에는 메모 내용이 없어요(Realtime이 붙이는 id뿐).
    expect(JSON.stringify(boss_.payloads)).not.toContain('비밀')
    await half_.close()
    await Promise.all([boss_.close(), me_.close()])
  }, 20_000)
})
