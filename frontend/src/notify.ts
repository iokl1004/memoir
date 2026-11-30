// 한 일을 화면 아래에 잠깐 알려요("'단어장' 메모를 휴지통으로 옮겼어요."). 보여 주는 곳은 Workspace의 toast예요.
// undo: 방금 한 일을 되돌리는 함수. 있으면 "되돌리기" 버튼이 나와요.
export type Toast = { text: string; undo?: () => Promise<unknown> }

const events = new EventTarget()

export function notify(text: string, undo?: () => Promise<unknown>) {
  events.dispatchEvent(new CustomEvent<Toast>('toast', { detail: { text, undo } }))
}

export function onToast(fn: (t: Toast) => void): () => void {
  const listener = (e: Event) => fn((e as CustomEvent<Toast>).detail)
  events.addEventListener('toast', listener)
  return () => events.removeEventListener('toast', listener)
}

/** 낱말 끝 글자의 받침에 맞는 조사. 한글이 아니면(영어, 숫자) "을(를)"처럼 둘 다 적어요. */
export function josa(word: string, kind: '을' | '로'): string {
  const c = word.replace(/['"\s]+$/, '').at(-1)?.charCodeAt(0) ?? 0
  const last = c >= 0xac00 && c <= 0xd7a3 ? (c - 0xac00) % 28 : null
  if (kind === '을') return last === null ? '을(를)' : last ? '을' : '를'
  // 받침이 ㄹ(8)이면 "로"예요: 서울로
  return last === null ? '(으)로' : last && last !== 8 ? '으로' : '로'
}
