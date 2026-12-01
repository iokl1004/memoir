// 메일 보내기(SMTP). 운영은 Gmail(465, 처음부터 암호화 연결), 로컬은 Supabase의 메일 확인 서버(Mailpit, 1025)예요.
// Supabase 함수는 25·587 포트로 나갈 수 없어서 운영은 465를 써요. 설정(SMTP_HOST)이 없으면 보내지 않고 false예요.
// 라이브러리 대신 Deno 기본 연결로 짧게 SMTP를 말해요(라이브러리의 주소 찾기가 로컬 Docker 이름을 못 찾았어요).

const host = Deno.env.get('SMTP_HOST')
const port = Number(Deno.env.get('SMTP_PORT') ?? '465')
const user = Deno.env.get('SMTP_USER')
const pass = Deno.env.get('SMTP_PASS') ?? ''
const from = Deno.env.get('MAIL_FROM') ?? user ?? ''

const enc = new TextEncoder()
const b64 = (s: string) => btoa(String.fromCharCode(...enc.encode(s)))
/** 머리글에 줄바꿈이 들어가 다른 머리글을 끼워 넣지 못하게 해요. */
const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ')
const address = (s: string) => s.match(/<([^>]+)>/)?.[1] ?? s

export function message(m: { to: string; subject: string; text: string; replyTo?: string }): string {
  const lines = b64(m.text.replace(/\r?\n/g, '\r\n')).match(/.{1,76}/g) ?? []
  return [
    `From: ${oneLine(from)}`,
    `To: ${oneLine(m.to)}`,
    ...(m.replyTo ? [`Reply-To: ${oneLine(m.replyTo)}`] : []),
    `Subject: =?UTF-8?B?${b64(oneLine(m.subject))}?=`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@memoir>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    ...lines,
  ].join('\r\n')
}

export async function sendMail(m: { to: string; subject: string; text: string; replyTo?: string }): Promise<boolean> {
  if (!host) return false
  let conn: Deno.Conn | undefined
  try {
    conn = port === 465 ? await Deno.connectTls({ hostname: host, port }) : await Deno.connect({ hostname: host, port })
    const reader = conn.readable.pipeThrough(new TextDecoderStream()).getReader()
    const writer = conn.writable.getWriter()
    let buffer = ''
    /** 응답 끝 줄("250 ...")까지 읽고, 기대한 번호가 아니면 멈춰요. */
    const expect = async (code: string) => {
      for (;;) {
        const end = buffer.match(/^(\d{3}) .*\r?\n/m)
        if (end) {
          const reply = buffer.slice(0, (end.index ?? 0) + end[0].length)
          buffer = buffer.slice(reply.length)
          if (!reply.startsWith(code)) throw new Error(`SMTP ${reply.trim().slice(0, 80)}`)
          return
        }
        const { value, done } = await reader.read()
        if (done) throw new Error('SMTP 연결이 끊겼어요')
        buffer += value
      }
    }
    const say = async (line: string, code: string) => { await writer.write(enc.encode(`${line}\r\n`)); await expect(code) }

    await expect('220')
    await say('EHLO memoir', '250')
    if (user) await say(`AUTH PLAIN ${b64(`\0${user}\0${pass}`)}`, '235')
    await say(`MAIL FROM:<${address(from)}>`, '250')
    await say(`RCPT TO:<${address(m.to)}>`, '250')
    await say('DATA', '354')
    await say(`${message(m)}\r\n.`, '250')
    await say('QUIT', '221').catch(() => undefined)
    return true
  } catch (e) {
    console.error('메일을 보내지 못했어요', e instanceof Error ? e.message : e)
    return false
  } finally {
    try { conn?.close() } catch { /* 이미 닫혔어요 */ }
  }
}
