import { describe, expect, it } from 'vitest'
import { admin, anon, CAPTCHA, enrollTotp, fails, newUser, ok } from './helpers'

async function errorOf(r: { error: unknown }): Promise<{ status: number; message: string }> {
  const res = (r.error as { context?: Response }).context
  if (!res) throw new Error('오류가 아니에요')
  return { status: res.status, message: (await res.json()).message }
}

/** 로컬 메일 확인 서버(Mailpit)에서 받은 사람과 내용으로 메일을 찾아요. */
async function mails(text: string): Promise<{ ID: string; To: { Address: string }[]; ReplyTo: { Address: string }[]; Subject: string }[]> {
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

    // 회원은 자기 문의만 읽어요(다른 사람 것은 안 보여요).
    expect(await ok<{ email: string }[]>(me.db.from('inquiries').select('email'))).toEqual([{ email: me.email }])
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

  it('관리자가 답장하면 회원은 신호를 받고 대화를 읽고, 이어 쓸 수 있다. 메일도 간다', async () => {
    const me = await newUser()
    const other = await newUser()
    const text = `대화 시작 ${crypto.randomUUID()}`
    const sent = await me.db.functions.invoke<{ inquiryId: number }>('send-inquiry', { body: { body: text } })
    const inquiryId = sent.data!.inquiryId

    // 자기 문의만 읽어요.
    expect(await ok<{ id: number }[]>(me.db.from('inquiries').select('id'))).toEqual([{ id: inquiryId }])
    expect(await ok<unknown[]>(other.db.from('inquiries').select('id'))).toEqual([])
    expect(await ok<unknown[]>(other.db.from('inquiry_messages').select('id'))).toEqual([])

    // 내 채널에만 들어가요.
    await me.db.realtime.setAuth()
    await other.db.realtime.setAuth()
    let signals = 0
    const join = (c: typeof me.db, topic: string, on?: () => void) => {
      const ch = c.channel(topic, { config: { private: true } }).on('broadcast', { event: 'changed' }, () => on?.())
      return Promise.race([
        new Promise<string>(resolve => ch.subscribe(st => { if (st !== 'CLOSED') resolve(st) })),
        new Promise<string>(resolve => setTimeout(() => resolve('NO_ANSWER'), 5000)),
      ])
    }
    expect(await join(me.db, `inquiry:${me.id}`, () => { signals++ })).toBe('SUBSCRIBED')
    expect(await join(other.db, `inquiry:${me.id}`)).not.toBe('SUBSCRIBED')

    const reply = (c: typeof me.db, body: string) => c.functions.invoke('reply-inquiry', { body: { inquiryId, body } })
    expect((await errorOf(await reply(me.db, '내가 운영자'))).status).toBe(403)
    const boss = await newUser()
    await ok(admin.from('admins').insert({ user_id: boss.id }))
    expect(await errorOf(await reply(boss.db, '코드 전'))).toMatchObject({ status: 403, message: expect.stringContaining('인증 앱') })
    await enrollTotp(boss.db)
    const answer = `답장이에요 ${crypto.randomUUID()}`
    expect((await reply(boss.db, answer)).error).toBeNull()

    for (let i = 0; i < 50 && signals === 0; i++) await new Promise(r => setTimeout(r, 100))
    expect(signals).toBeGreaterThan(0)
    const thread = await ok<{ body: string; from_admin: boolean }[]>(me.db.from('inquiry_messages').select('body, from_admin').eq('inquiry_id', inquiryId).order('id'))
    expect(thread).toEqual([{ body: text, from_admin: false }, { body: answer, from_admin: true }])
    const [mail] = await mails(answer)
    expect(mail.To[0].Address).toBe(me.email)

    // 회원은 이어서 쓰고, 남의 문의에는 못 써요.
    expect((await me.db.functions.invoke('send-inquiry', { body: { body: '고마워요', inquiryId } })).error).toBeNull()
    expect((await errorOf(await other.db.functions.invoke('send-inquiry', { body: { body: '끼어들기', inquiryId } }))).status).toBe(404)
    expect((await errorOf(await anon().functions.invoke('send-inquiry', { body: { body: '끼어들기', inquiryId } }))).status).toBe(401)
    expect(await ok<unknown[]>(me.db.from('inquiry_messages').select('id').eq('inquiry_id', inquiryId))).toHaveLength(3)
    await me.db.removeAllChannels()
    await other.db.removeAllChannels()
  }, 30_000)

  it('가입하지 않은 사람에게는 답장이 메일로 간다', async () => {
    const email = `g${crypto.randomUUID().slice(0, 8)}@guest.test`
    const sent = await send(anon(), { body: '비회원 질문', email, captchaToken: CAPTCHA })
    const inquiryId = (sent.data as { inquiryId: number }).inquiryId
    const boss = await newUser()
    await ok(admin.from('admins').insert({ user_id: boss.id }))
    await enrollTotp(boss.db)
    const answer = `비회원 답장 ${crypto.randomUUID()}`
    expect((await boss.db.functions.invoke('reply-inquiry', { body: { inquiryId, body: answer } })).error).toBeNull()
    const [mail] = await mails(answer)
    expect(mail.To[0].Address).toBe(email)
  })

  it('비회원은 접수·답장 메일의 링크로 대화를 보고 이어 쓴다. 열쇠가 틀리면 못 본다', async () => {
    const email = `g${crypto.randomUUID().slice(0, 8)}@guest.test`
    const text = `링크 문의 ${crypto.randomUUID()}`
    const sent = await send(anon(), { body: text, email, captchaToken: CAPTCHA })
    const id = (sent.data as { inquiryId: number }).inquiryId

    // 접수 메일: 문의 번호와 링크
    const receipt = (await mails(`문의를 받았어요 (#${id})`)).find(m => m.To[0].Address === email)!
    expect(receipt).toBeTruthy()
    const full = await (await fetch(`http://127.0.0.1:54324/api/v1/message/${receipt.ID}`)).json() as { Text: string }
    const link = full.Text.match(/\/inquiry#id=(\d+)&k=([\w-]+)/)!
    expect(Number(link[1])).toBe(id)
    // 적은 이메일이 그 사람 것인지 모르니, 접수 메일에는 적은 내용을 싣지 않아요.
    expect(full.Text).not.toContain(text)
    const key = link[2]

    const guest = (body: Record<string, unknown>) => anon().functions.invoke<{ id: number; status: string; messages: { body: string; from_admin: boolean }[] }>('guest-inquiry', { body })
    // 열쇠가 틀리거나, 다른 문의 번호면 못 봐요.
    expect((await errorOf(await guest({ id, key: key.slice(0, -2) + 'xx' }))).status).toBe(404)
    expect((await errorOf(await guest({ id: id + 999, key }))).status).toBe(404)
    // 회원의 열쇠 칸은 회원도 못 읽어요.
    const me = await newUser()
    expect(await fails(me.db.from('inquiries').select('guest_key'))).toBeTruthy()

    const seen = await guest({ id, key })
    expect(seen.data).toMatchObject({ id, status: 'open', messages: [{ body: text, from_admin: false }] })

    // 관리자 답장 메일에도 같은 링크가 들어가요.
    const boss = await newUser()
    await ok(admin.from('admins').insert({ user_id: boss.id }))
    await enrollTotp(boss.db)
    const answer = `링크 답장 ${crypto.randomUUID()}`
    expect((await boss.db.functions.invoke('reply-inquiry', { body: { inquiryId: id, body: answer } })).error).toBeNull()
    const [replyMail] = await mails(answer)
    expect(replyMail.Subject).toBe(`[memoir] 문의 #${id}에 답장이 왔어요`)
    const replyText = (await (await fetch(`http://127.0.0.1:54324/api/v1/message/${replyMail.ID}`)).json() as { Text: string }).Text
    expect(replyText).toContain(`/inquiry#id=${id}&k=${key}`)

    // 링크에서 이어 쓰면 관리자 화면에 들어가요.
    const more = `이어 쓰기 ${crypto.randomUUID()}`
    const after = await guest({ id, key, body: more })
    expect(after.data!.messages.map(m => m.body)).toEqual([text, answer, more])
    const rows = await ok<{ id: number; last_body: string; status: string }[]>(boss.db.rpc('admin_inquiries'))
    expect(rows.find(r => r.id === id)).toMatchObject({ last_body: more, status: 'open' })
  }, 30_000)

  it('비회원 링크 화면은 열쇠로 만든 채널에서 새 답장 신호를 받는다', async () => {
    const email = `g${crypto.randomUUID().slice(0, 8)}@guest.test`
    const sent = await send(anon(), { body: '실시간 비회원', email, captchaToken: CAPTCHA })
    const id = (sent.data as { inquiryId: number }).inquiryId
    const receipt = (await mails(`문의를 받았어요 (#${id})`)).find(m => m.To[0].Address === email)!
    const full = await (await fetch(`http://127.0.0.1:54324/api/v1/message/${receipt.ID}`)).json() as { Text: string }
    const key = full.Text.match(/k=([\w-]+)/)![1]
    const hex = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('')

    let right = 0
    let wrong = 0
    const listen = async (topic: string, on: () => void) => {
      const c = anon()
      const ch = c.channel(topic).on('broadcast', { event: 'changed' }, on)
      await new Promise<void>(resolve => ch.subscribe(st => { if (st === 'SUBSCRIBED') resolve() }))
      return c
    }
    const a = await listen(`guest:${await hex(key)}`, () => { right++ })
    const b = await listen(`guest:${await hex(key + 'x')}`, () => { wrong++ })

    const boss = await newUser()
    await ok(admin.from('admins').insert({ user_id: boss.id }))
    await enrollTotp(boss.db)
    expect((await boss.db.functions.invoke('reply-inquiry', { body: { inquiryId: id, body: '바로 보이나요' } })).error).toBeNull()
    for (let i = 0; i < 50 && right === 0; i++) await new Promise(r => setTimeout(r, 100))
    expect(right).toBeGreaterThan(0)
    expect(wrong).toBe(0)
    await a.removeAllChannels()
    await b.removeAllChannels()
  }, 30_000)
})
