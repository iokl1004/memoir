import { describe, expect, it } from 'vitest'
import { admin, anon, CAPTCHA, enrollTotp, fails, newUser, ok } from './helpers'

async function errorOf(r: { error: unknown }): Promise<{ status: number; message: string }> {
  const res = (r.error as { context?: Response }).context
  if (!res) throw new Error('오류가 아니에요')
  return { status: res.status, message: (await res.json()).message }
}

/** 로컬 메일 확인 서버(Mailpit)에서 받은 사람과 내용으로 메일을 찾아요. */
async function mails(text: string): Promise<{ To: { Address: string }[]; ReplyTo: { Address: string }[]; Subject: string }[]> {
  for (let i = 0; i < 30; i++) {
    const res = await fetch(`http://127.0.0.1:54324/api/v1/search?query=${encodeURIComponent(`"${text}"`)}`)
    const found = (await res.json()).messages
    if (found.length) return found
    await new Promise(r => setTimeout(r, 200))
  }
  return []
}

const send = (db: ReturnType<typeof anon>, body: Record<string, unknown>) => db.functions.invoke('send-inquiry', { body })

describe('문의하기', () => {
  it('가입하지 않은 사람은 이메일과 캡차로 보내고, 관리자에게 메일이 간다', async () => {
    const email = `g${crypto.randomUUID().slice(0, 8)}@guest.test`
    const text = `불편해요 ${crypto.randomUUID()}`
    expect(await errorOf(await send(anon(), { body: text, email }))).toMatchObject({ status: 400 })
    expect(await errorOf(await send(anon(), { body: text, email: '이메일아님', captchaToken: CAPTCHA }))).toMatchObject({ status: 400 })
    expect(await errorOf(await send(anon(), { body: '  ', email, captchaToken: CAPTCHA }))).toMatchObject({ status: 400 })
    expect((await send(anon(), { body: text, email, captchaToken: CAPTCHA })).error).toBeNull()

    const [mail] = await mails(text)
    expect(mail.To[0].Address).toBe('admin@memoir.test')
    expect(mail.ReplyTo[0].Address).toBe(email)
    // 같은 이메일은 한 시간에 3번까지예요.
    for (let i = 0; i < 2; i++) expect((await send(anon(), { body: `${i}`, email, captchaToken: CAPTCHA })).error).toBeNull()
    expect((await errorOf(await send(anon(), { body: '또', email, captchaToken: CAPTCHA }))).status).toBe(429)
  })

  it('회원은 캡차 없이 계정 이메일로 보내고, 문의는 aal2 관리자만 읽는다', async () => {
    const me = await newUser()
    const text = `회원 문의 ${crypto.randomUUID()}`
    // 다른 이메일을 적어도 계정 이메일로 저장해요.
    expect((await send(me.db, { body: text, email: 'fake@x.test' })).error).toBeNull()

    expect(await fails(me.db.from('inquiries').select('id'))).toBeTruthy()
    expect(await fails(anon().from('inquiry_messages').select('id'))).toBeTruthy()
    expect(await fails(me.db.rpc('admin_inquiries'))).toContain('관리자만')

    const boss = await newUser()
    await ok(admin.from('admins').insert({ user_id: boss.id }))
    expect((await boss.db.rpc('admin_inquiries')).error?.hint).toBe('aal2')
    await enrollTotp(boss.db)
    type Row = { id: number; email: string; member: boolean; first_body: string; status: string }
    const row = (await ok<Row[]>(boss.db.rpc('admin_inquiries'))).find(r => r.first_body === text)!
    expect(row).toMatchObject({ email: me.email, member: true, status: 'open' })
    expect(await ok<{ body: string }[]>(boss.db.rpc('admin_inquiry', { p_id: row.id }))).toMatchObject([{ body: text, from_admin: false }])
    await ok(boss.db.rpc('admin_set_inquiry_status', { p_id: row.id, p_status: 'done' }))
    expect((await ok<Row[]>(boss.db.rpc('admin_inquiries'))).find(r => r.id === row.id)!.status).toBe('done')
    expect(await fails(me.db.rpc('admin_set_inquiry_status', { p_id: row.id, p_status: 'open' }))).toContain('관리자만')
  })
})
