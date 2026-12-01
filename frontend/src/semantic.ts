import { useSyncExternalStore } from 'react'
import { supabase } from './supabase'
import { store } from './store'
import type { EmbedRequest, EmbedResponse } from './embedWorker'

/**
 * 의미 검색. 켠 기기에서만 모델(약 120MB)을 받아, 메모와 검색어를 뜻을 담은 숫자 384개(임베딩)로 바꿔요.
 * 메모의 임베딩은 서버(memo_embeddings, pgvector)에 올려 두고, 검색은 서버의 match_memos가 해요.
 * 메모 내용은 외부 AI 회사로 가지 않아요. 모델을 받을 때만 Hugging Face에 접속해요.
 */
const KEY = 'memoir-semantic'
/** 모델을 바꾸면 이 값을 바꿔요. 해시에 섞여 있어서 모든 메모를 새로 만들어요. */
const MODEL_TAG = 'multilingual-e5-small-q8'
const MAX_CHARS = 2000
const BATCH = 8

export type SemanticState =
  | { phase: 'off' }
  | { phase: 'loading'; percent: number }
  | { phase: 'indexing'; done: number; total: number }
  | { phase: 'ready' }
  | { phase: 'error'; message: string }

let state: SemanticState = localStorage.getItem(KEY) === '1' ? { phase: 'loading', percent: 0 } : { phase: 'off' }
const listeners = new Set<() => void>()
function set(next: SemanticState) { state = next; for (const l of listeners) l() }

export const semanticOn = () => state.phase !== 'off'
export function useSemantic(): SemanticState {
  return useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l) }, () => state)
}

// ------------------------------------------------------------------ 워커

let worker: Worker | undefined
let nextId = 1
const waiting = new Map<number, { resolve: (v: number[][]) => void; reject: (e: Error) => void }>()

function startWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./embedWorker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (e: MessageEvent<EmbedResponse>) => {
    const m = e.data
    if (m.type === 'progress' && state.phase === 'loading') set({ phase: 'loading', percent: m.total ? Math.floor((m.loaded / m.total) * 100) : 0 })
    else if (m.type === 'ready' && state.phase === 'loading') set({ phase: 'ready' })
    else if (m.type === 'result') { waiting.get(m.id)?.resolve(m.vectors); waiting.delete(m.id) }
    else if (m.type === 'error') {
      if (m.id === undefined) set({ phase: 'error', message: '모델을 받지 못했어요. 인터넷 연결을 확인하고 다시 켜 주세요.' })
      else { waiting.get(m.id)?.reject(new Error(m.message)); waiting.delete(m.id) }
    }
  }
  worker.postMessage('load')
  return worker
}

function embed(kind: EmbedRequest['kind'], texts: string[]): Promise<number[][]> {
  const w = startWorker()
  const id = nextId++
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    w.postMessage({ id, kind, texts: texts.map(t => t.slice(0, MAX_CHARS)) } satisfies EmbedRequest)
  })
}

// ------------------------------------------------------------------ 켜기·끄기

/** 켜면 모델을 받고 메모 색인을 만들어요. */
export function enableSemantic() {
  localStorage.setItem(KEY, '1')
  set({ phase: 'loading', percent: 0 })
  startWorker()
  void indexMemos()
}

/** 끄면 이 기기에서 모델을 내려놓아요. 서버의 임베딩은 다른 기기가 쓸 수 있게 남겨요. */
export function disableSemantic() {
  localStorage.setItem(KEY, '0')
  worker?.terminate()
  worker = undefined
  for (const w of waiting.values()) w.reject(new Error('꺼짐'))
  waiting.clear()
  known = undefined
  set({ phase: 'off' })
}

/** 로그인한 사람이 바뀌면 서버 해시를 새로 받아요. */
export function resetSemanticIndex() { known = undefined }

// ------------------------------------------------------------------ 색인

async function sha256(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('')
}

/** 서버에 있는 임베딩의 해시(메모 번호 → 해시). 처음 한 번 받고, 올릴 때마다 고쳐요. */
let known: Map<number, string> | undefined
let indexing: Promise<void> | undefined
let again = false

/**
 * 바뀐 메모만 임베딩을 다시 만들어 올려요. 메모를 고칠 때마다 불러도 돼요(돌고 있으면 끝난 뒤 한 번 더 돌아요).
 */
export function indexMemos(): Promise<void> {
  if (!semanticOn()) return Promise.resolve()
  startWorker()
  if (indexing) { again = true; return indexing }
  indexing = (async () => {
    do {
      again = false
      await indexOnce()
    } while (again && semanticOn())
  })().catch(err => {
    // 다음에 메모가 바뀌면 다시 해요. 모델 오류는 워커가 상태로 알려요.
    console.warn('의미 검색 색인을 만들지 못했어요.', err)
  }).finally(() => { indexing = undefined })
  return indexing
}

async function indexOnce() {
  if (!navigator.onLine) return
  // 도는 중에 로그인이 바뀌어 known이 비워질 수 있어서, 이번 차례에 쓸 표를 따로 붙잡아요.
  let map = known
  if (!map) {
    map = new Map()
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from('memo_embeddings').select('memo_id, source_hash').order('memo_id').range(from, from + 999)
      if (error) throw error
      for (const r of data) map.set(r.memo_id, r.source_hash)
      if (data.length < 1000) break
    }
    known = map
  }
  const memos = await store.serverTexts()
  const todo: { id: number; text: string; hash: string }[] = []
  for (const m of memos) {
    const hash = await sha256(`${MODEL_TAG}\n${m.text}`)
    if (map.get(m.id) !== hash) todo.push({ ...m, hash })
  }
  if (!todo.length) { if (state.phase !== 'error' && state.phase !== 'loading') set({ phase: 'ready' }); return }
  for (let i = 0; i < todo.length; i += BATCH) {
    if (!semanticOn()) return
    const part = todo.slice(i, i + BATCH)
    const vectors = await embed('passage', part.map(m => m.text))
    if (state.phase === 'ready' || state.phase === 'indexing') set({ phase: 'indexing', done: i, total: todo.length })
    const { error } = await supabase.from('memo_embeddings').upsert(part.map((m, j) => ({
      memo_id: m.id, embedding: JSON.stringify(vectors[j]), source_hash: m.hash, updated_at: new Date().toISOString(),
    })))
    // 그 사이 지워진 메모면 올리지 못해요. 다음 번에 다시 봐요.
    if (error) continue
    for (const m of part) map.set(m.id, m.hash)
  }
  if (semanticOn() && state.phase !== 'error') set({ phase: 'ready' })
}

// ------------------------------------------------------------------ 찾기

export type SemanticHit = { memoId: number; score: number }

/** 이 점수보다 낮으면 뜻이 비슷하다고 보지 않아요. scripts/semantic-eval.mjs에서 정답 메모의 가장 낮은 점수(0.78)에 맞췄어요.
 * e5 모델은 엉뚱한 메모도 0.8 안팎이 나와서 점수로 정답을 가를 수는 없어요. 그래서 순위대로 몇 개만 보여 줘요. */
export const MIN_SCORE = 0.78

/** 검색어와 뜻이 가까운 내 메모 */
export async function searchSemantic(q: string, count = 8): Promise<SemanticHit[]> {
  const [vector] = await embed('query', [q])
  const { data, error } = await supabase.rpc('match_memos', { p_embedding: JSON.stringify(vector), p_count: count })
  if (error) throw error
  return (data as { memo_id: number; score: number }[]).map(r => ({ memoId: r.memo_id, score: r.score })).filter(r => r.score >= MIN_SCORE)
}

/** 이 메모와 뜻이 가까운 다른 메모. 모델 없이 서버에 있는 임베딩만 써요. */
export async function relatedMemos(memoId: number, count = 3): Promise<SemanticHit[]> {
  const { data, error } = await supabase.rpc('related_memos', { p_id: memoId, p_count: count })
  if (error) throw error
  return (data as { memo_id: number; score: number }[]).map(r => ({ memoId: r.memo_id, score: r.score })).filter(r => r.score >= MIN_SCORE)
}
