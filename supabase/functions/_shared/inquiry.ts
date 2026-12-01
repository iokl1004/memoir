// 문의 메일과 비회원 링크에 함께 쓰는 것들.
import { admin } from './common.ts'

export const SITE = Deno.env.get('SITE_URL') ?? 'https://memoir-note.vercel.app'

/** 비회원 문의 열쇠: 무작위 32바이트(base64url). */
export function newGuestKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** 비회원이 대화를 보고 이어 쓰는 링크. 열쇠는 주소의 # 뒤에 둬서 서버 기록(접속 로그)에 남지 않아요. */
export const guestLink = (id: number, key: string) => `${SITE}/inquiry#id=${id}&k=${key}`

/** 비회원 문의의 열쇠를 꺼내요. 아직 없으면(예전 문의) 만들어 저장해요. */
export async function guestKeyOf(id: number): Promise<string> {
  const { data } = await admin.from('inquiries').select('guest_key').eq('id', id).single()
  if (data?.guest_key) return data.guest_key
  const key = newGuestKey()
  await admin.from('inquiries').update({ guest_key: key }).eq('id', id)
  return key
}

/** 두 문자열을 걸리는 시간이 같게 비교해요(열쇠를 한 글자씩 맞혀 보지 못하게). */
export function sameKey(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a)
  const y = new TextEncoder().encode(b)
  let diff = x.length ^ y.length
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}
