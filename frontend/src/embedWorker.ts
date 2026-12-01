/// <reference lib="webworker" />
// 의미 검색용 모델을 화면과 따로(워커에서) 돌려요. 계산하는 동안에도 화면이 멈추지 않아요.
// 모델 파일(약 120MB)은 Hugging Face에서 처음 한 번 받고, 브라우저 저장소(Cache Storage)에 남겨 다시 받지 않아요.
// 모델을 돌리는 WebAssembly 파일은 외부 CDN 대신 우리 사이트에서 받아요(보안 정책이 우리 사이트 스크립트만 허용해요).
import { env, pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers'
import ortMjs from '../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs?url'
import ortWasm from '../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm?url'

const MODEL = 'Xenova/multilingual-e5-small'

/** 화면 → 워커: 글들을 임베딩으로. kind는 e5 모델이 요구하는 머리말(검색어는 query, 메모는 passage)이에요. */
export type EmbedRequest = { id: number; kind: 'query' | 'passage'; texts: string[] }
/** 워커 → 화면 */
export type EmbedResponse =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready' }
  | { type: 'result'; id: number; vectors: number[][] }
  | { type: 'error'; id?: number; message: string }

env.allowLocalModels = false
env.backends.onnx.wasm!.wasmPaths = { mjs: ortMjs, wasm: ortWasm }

const post = (m: EmbedResponse) => (self as DedicatedWorkerGlobalScope).postMessage(m)

// 파일마다 받은 양을 더해 전체 진행률을 알려요.
const files = new Map<string, { loaded: number; total: number }>()
let model: Promise<FeatureExtractionPipeline> | undefined
function load() {
  model ??= pipeline('feature-extraction', MODEL, {
    dtype: 'q8',
    progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status !== 'progress' || !p.file) return
      files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 })
      let loaded = 0, total = 0
      for (const f of files.values()) { loaded += f.loaded; total += f.total }
      post({ type: 'progress', loaded, total })
    },
  }).then(m => { post({ type: 'ready' }); return m }, err => { model = undefined; throw err })
  return model
}

self.onmessage = async (e: MessageEvent<EmbedRequest | 'load'>) => {
  if (e.data === 'load') {
    load().catch(err => post({ type: 'error', message: String(err?.message ?? err) }))
    return
  }
  const { id, kind, texts } = e.data
  try {
    const embed = await load()
    const out = await embed(texts.map(t => `${kind}: ${t}`), { pooling: 'mean', normalize: true })
    post({ type: 'result', id, vectors: out.tolist() as number[][] })
  } catch (err) {
    post({ type: 'error', id, message: String((err as Error)?.message ?? err) })
  }
}
