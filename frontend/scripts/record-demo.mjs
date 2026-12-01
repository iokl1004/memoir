// 소개 화면의 사용 영상(public/media/memoir-demo-<해시>.mp4)을 다시 찍는 스크립트예요.
// 로컬 개발 서버(npm run dev -- --port 5174)와 로컬 Supabase(npx supabase start)를 켠 뒤, frontend 폴더에서:
//   node scripts/record-demo.mjs
// 하는 일: 로컬에만 있는 새 테스트 계정을 만들고(매번 새로 만들어서 예전 녹화의 데이터가 섞이지 않아요), 헤드리스 Chrome으로
// 예시 데이터를 넣은 뒤 기능 12가지를 차례로 조작하며 녹화해요. ffmpeg로 MP4와 첫 장면 사진을 만들고, 내용 해시를 붙여
// public/media에 넣어요(같은 이름이면 브라우저가 예전 영상을 틀어요). 마지막에 Landing.tsx의 CHAPTERS에 넣을 시작 시각을 알려 줘요.
// 필요: Node 22+, Chrome(다른 곳에 있으면 CHROME=경로), ffmpeg. 실제 서비스(운영 Supabase)에는 절대 쓰지 않아요.
import { execSync, spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const FRONTEND = fileURLToPath(new URL('..', import.meta.url))
const OUT = join(FRONTEND, '.record')
// Chrome 프로필은 프로젝트 밖(임시 폴더)에 둬요. 안에 두면 Chrome이 쓰는 파일 때문에 개발 서버가 페이지를 새로 고쳐요.
const PROFILE = join(tmpdir(), 'memoir-record-profile')
const BASE = 'http://localhost:5174'
const W = 1280, H = 800, PORT = 9341
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const sleep = ms => new Promise(r => setTimeout(r, ms))

// 로컬 Supabase 주소와 키(로컬 전용 값)를 읽어서 녹화용 계정을 새로 만들어요. 계정 정보는 이 실행 안에서만 써요.
const status = execSync('npx supabase status -o env', { cwd: join(FRONTEND, '..') }).toString()
const env = Object.fromEntries(status.split(/\r?\n/).filter(l => l.includes('='))
  .map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).trim().replace(/^"|"$/g, '')] }))
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(env.API_URL ?? '')) throw new Error('로컬 Supabase가 아니에요: ' + env.API_URL)
const { createClient } = createRequire(join(FRONTEND, 'package.json'))('@supabase/supabase-js')
const cred = { email: `video-demo-${randomBytes(3).toString('hex')}@example.com`, password: 'Vd-' + randomBytes(12).toString('base64url') }
const made = await createClient(env.API_URL, env.SECRET_KEY, { auth: { persistSession: false } }).auth.admin.createUser({ ...cred, email_confirm: true })
if (made.error) throw made.error

rmSync(OUT, { recursive: true, force: true })
rmSync(PROFILE, { recursive: true, force: true })
mkdirSync(join(OUT, 'frames'), { recursive: true })
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, `--window-size=${W},${H}`,
  '--hide-scrollbars', '--force-device-scale-factor=1', '--no-first-run', 'about:blank'], { stdio: 'ignore' })

let list
for (let i = 0; i < 150 && !list; i++) { await sleep(200); list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then(r => r.json()).catch(() => null) }
const page = list.find(t => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise(r => ws.addEventListener('open', r, { once: true }))
let nextId = 1
const handlers = new Map()
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data)
  if (m.id && handlers.has(m.id)) { handlers.get(m.id)(m); handlers.delete(m.id) }
  else if (m.method) onEvent(m)
})
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = nextId++
  handlers.set(id, m => m.error ? rej(new Error(method + ': ' + m.error.message)) : res(m.result))
  ws.send(JSON.stringify({ id, method, params }))
})
const evaluate = async expr => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
  return r.result.value
}
const waitFor = async (expr, ms = 10000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await evaluate(expr)) return
  throw new Error('timeout: ' + expr)
}

const frames = []
const dragWaiters = []
function onEvent(m) {
  if (m.method === 'Input.dragIntercepted') { dragWaiters.shift()?.(m.params.data); return }
  if (m.method !== 'Page.screencastFrame') return
  const { data, metadata, sessionId } = m.params
  const file = `f${String(frames.length).padStart(5, '0')}.jpg`
  writeFileSync(join(OUT, 'frames', file), Buffer.from(data, 'base64'))
  frames.push({ file, t: metadata.timestamp })
  send('Page.screencastFrameAck', { sessionId })
}

await send('Page.enable')
await send('Runtime.enable')
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false })
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] })
const go = async url => { await send('Page.navigate', { url }); await sleep(1500) }

// 로그인 (로컬 Supabase의 테스트 계정)
await go(`${BASE}/login`)
await evaluate(`localStorage.setItem('memoir-theme', 'dark'); localStorage.setItem('memoir-autosave', '1')`)
await go(`${BASE}/login`)
await waitFor(`!!document.getElementById('email')`)
await evaluate(`(() => {
  const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }
  set(document.getElementById('email'), ${JSON.stringify(cred.email)})
  set(document.getElementById('password'), ${JSON.stringify(cred.password)})
  document.querySelector('.auth__submit').click()
})()`)
await waitFor(`!!document.querySelector('.app .sections')`, 20000)
await sleep(1500)

// 예시 데이터 (처음 한 번만)
await evaluate(`(async () => {
  const { store } = await import('/src/store.ts')
  if ((await store.sections()).some(s => s.name === 'A회사')) return
  const find = async name => (await store.sections()).find(s => s.name === name).id
  const p = t => t.split('\\n').map(l => '<p>' + l + '</p>').join('')
  const memo = async (section, title, text) => { await store.createMemo({ sectionId: await find(section), title, contentHtml: p(text), content: text }); await new Promise(r => setTimeout(r, 40)) }
  await store.createSection('A회사', null); const a = await find('A회사')
  await store.createSection('회의록', a); await store.createSection('주간 보고', a)
  await store.createSection('공부', null); await store.createSection('영어', await find('공부'))
  await store.createSection('생활', null)
  await memo('생활', '공유기 설정 메모', '관리 화면 주소는 공유기 뒷면 스티커에 있음\\n펌웨어는 한 달에 한 번 확인')
  await memo('생활', '장 볼 것', '우유, 달걀, 두부\\n세제 리필')
  await memo('영어', '영어 단어 3주차', 'deploy, schedule, agenda, minutes')
  const loose = (await store.sections()).find(s => s.isDefault).name
  await memo(loose, '영어 단어 4주차', 'release, review, estimate, priority')
  await memo(loose, '영어 단어 5주차', 'feedback, follow-up, deadline, draft')
  await memo('주간 보고', '11월 3주차 주간 보고', '이번 주: 휴지통 기능\\n다음 주: 자동 저장')
  await memo('주간 보고', '11월 4주차 주간 보고', '이번 주: 로그인 화면 정리, 휴지통 기능\\n다음 주: 배포')
  await memo('A회사', '배포 체크리스트', '배포 전에 환경 변수를 확인\\n배포 뒤 로그인과 저장을 한 번씩 확인')
  await memo('회의록', '10월 결산 회의', '10월 목표 달성률 정리\\n11월 목표는 다음 회의에서 확정')
  await memo('회의록', '11월 1일 회의록', '참석: 기획 2명, 개발 3명\\n1. 11월 목표 확정')
  await memo('회의록', '11월 8일 회의록', '참석: 기획 2명, 개발 3명\\n1. 검색에 작성일 기간 추가')
  await memo('회의록', '11월 15일 회의록', '참석: 기획 2명, 개발 3명\\n1. 휴지통 보관 기간은 30일로 정함')
  await memo('회의록', '11월 22일 회의록', '참석: 기획 2명, 개발 3명\\n1. 자동 저장은 켜고 끌 수 있게')
  await memo('회의록', '11월 29일 회의록', '참석: 기획 2명, 개발 3명\\n1. 다음 주 배포 일정은 수요일 오후로 정함\\n2. 로그인 화면 문구는 금요일까지 다시 정리\\n3. 다음 회의는 12월 6일 10시')
  for (let i = 0; i < 100 && store.pending() > 0; i++) { store.sync(); await new Promise(r => setTimeout(r, 200)) }
})()`)
await go(`${BASE}/`)
await waitFor(`!!document.querySelector('.editor__title') && document.querySelector('.editor__title').value.length > 0`, 20000)
await sleep(800)

// 테스트 계정 주소는 영상에서 일반 주소로 보여요. 나중에 열리는 창(계정)에 나와도 바로 바꿔요.
await evaluate(`(() => {
  const swap = () => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) if (n.nodeValue.includes(${JSON.stringify(cred.email)})) n.nodeValue = n.nodeValue.replace(${JSON.stringify(cred.email)}, 'me@memoir.example') }
  swap(); new MutationObserver(swap).observe(document.body, { childList: true, subtree: true, characterData: true })
})()`)
// 내보내기로 받는 zip은 영상에 필요 없어서 받지 않아요(알림만 보여요).
await send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => undefined)

// 가짜 마우스 커서 (헤드리스 화면에는 커서가 없어요)
await evaluate(`(() => {
  const c = document.createElement('div'); c.id = 'fake-cursor'
  c.innerHTML = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2l14 9-6.2 1.3L7 19z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>'
  Object.assign(c.style, { position: 'fixed', left: '900px', top: '500px', zIndex: 99999, pointerEvents: 'none', transition: 'left .55s cubic-bezier(.4,0,.2,1), top .55s cubic-bezier(.4,0,.2,1)' })
  document.body.append(c)
})()`)
// sel.frame: 마지막 두 장면에서 나란히 띄운 두 창(pc, phone) 안의 요소. 창의 위치와 줄인 비율을 더해 화면 좌표로 바꿔요.
const center = sel => evaluate(`(() => { const f = ${sel.frame ? `document.getElementById(${JSON.stringify(sel.frame)})` : 'null'}; const doc = f ? f.contentDocument : document; let el = [...doc.querySelectorAll(${JSON.stringify(sel.css)})].find(e => ${sel.text ? `e.textContent.includes(${JSON.stringify(sel.text)})` : 'true'}); if (!el) return null; ${sel.inner ? 'const t = el.querySelector(' + JSON.stringify(sel.inner) + '); if (t) el = t;' : ''} el.scrollIntoView({ block: 'nearest', behavior: 'instant' }); const r = el.getBoundingClientRect(); if (!f) return [r.x + r.width / 2, r.y + r.height / 2]; const fr = f.getBoundingClientRect(), k = fr.width / f.offsetWidth; return [fr.x + (r.x + r.width / 2) * k, fr.y + (r.y + r.height / 2) * k] })()`)
// 두 창 중 하나의 문서에서 식을 계산해요(식 안의 document가 그 창의 문서예요).
const inFrame = (frame, expr) => `((document) => (${expr}))(document.getElementById(${JSON.stringify(frame)})?.contentDocument)`
async function click(sel) {
  const p = await center(sel)
  if (!p) throw new Error('no element ' + JSON.stringify(sel))
  const [x, y] = p
  await evaluate(`Object.assign(document.getElementById('fake-cursor').style, { left: '${x - 3}px', top: '${y - 2}px' })`)
  await sleep(650)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await sleep(60)
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
}
async function point(sel) {
  const p = await center(sel)
  if (!p) throw new Error('no element ' + JSON.stringify(sel))
  await evaluate(`Object.assign(document.getElementById('fake-cursor').style, { left: '${p[0] - 3}px', top: '${p[1] - 2}px' })`)
  await sleep(650)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p[0], y: p[1] })
  return p
}
async function clickWith(sel, { button = 'left', modifiers = 0 } = {}) {
  const [x, y] = await point(sel)
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: 1, modifiers })
  await sleep(60)
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: 1, modifiers })
}
async function drag(from, to) {
  const [x1, y1] = await point(from)
  const [x2, y2] = await center(to)
  await send('Input.setInterceptDrags', { enabled: true })
  const got = new Promise(r => dragWaiters.push(r))
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', clickCount: 1 })
  for (let i = 1; i <= 5; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1 + i * 4, y: y1 + i * 2, button: 'left', buttons: 1 }); await sleep(30) }
  const data = await Promise.race([got, sleep(3000).then(() => { throw new Error('drag not intercepted') })])
  await evaluate(`Object.assign(document.getElementById('fake-cursor').style, { left: '${x2 - 3}px', top: '${y2 - 2}px' })`)
  await send('Input.dispatchDragEvent', { type: 'dragEnter', x: x2, y: y2, data })
  for (let i = 0; i < 6; i++) { await send('Input.dispatchDragEvent', { type: 'dragOver', x: x2, y: y2, data }); await sleep(110) }
  await send('Input.dispatchDragEvent', { type: 'drop', x: x2, y: y2, data })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', clickCount: 1 })
  await send('Input.setInterceptDrags', { enabled: false })
}
// 그림 넣기: 그림 파일을 만들어 본문에 붙여 넣어요(캡처한 그림을 Ctrl+V 한 것과 같아요)
async function pasteChart() {
  await evaluate(`(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 720, height: 400 })
    const g = c.getContext('2d')
    g.fillStyle = '#f7f7f4'; g.fillRect(0, 0, 720, 400)
    g.fillStyle = '#0f0f0f'; g.font = '600 28px "Noto Sans KR", sans-serif'; g.fillText('12월 배포 일정', 40, 64)
    const days = [['월', 120], ['화', 180], ['수', 300], ['목', 150], ['금', 90]]
    days.forEach(([d, h], i) => {
      g.fillStyle = i === 2 ? '#b5d86a' : '#d9d9d4'; g.fillRect(70 + i * 130, 340 - h, 80, h)
      g.fillStyle = '#5f5f5f'; g.font = '400 20px "Noto Sans KR", sans-serif'; g.fillText(d, 100 + i * 130, 376)
    })
    const blob = await new Promise(r => c.toBlob(r, 'image/png'))
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'schedule.png', { type: 'image/png' }))
    document.querySelector('.editor__body .ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  })()`)
}

// 누른 채로 천천히 끌어요(그림 크기 손잡이처럼 마우스로 움직이는 것)
async function dragBy(sel, dx, dy, steps = 24) {
  const [x, y] = await point(sel)
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  for (let i = 1; i <= steps; i++) {
    const nx = x + dx * i / steps, ny = y + dy * i / steps
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: nx, y: ny, button: 'left', buttons: 1 })
    await evaluate(`Object.assign(document.getElementById('fake-cursor').style, { transition: 'none', left: '${nx - 3}px', top: '${ny - 2}px' })`)
    await sleep(40)
  }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + dx, y: y + dy, button: 'left', clickCount: 1 })
  await evaluate(`document.getElementById('fake-cursor').style.transition = 'left .55s cubic-bezier(.4,0,.2,1), top .55s cubic-bezier(.4,0,.2,1)'`)
}

async function type(text, gap = 70) { for (const ch of text) { await send('Input.insertText', { text: ch }); await sleep(gap) } }
const key = (key, code, vk, extra = {}) => send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, ...extra })
  .then(() => send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers: extra.modifiers ?? 0 }))
const enter = () => key('Enter', 'Enter', 13, { text: '\r' })

// 녹화. 기능마다 시작 시각을 남겨서 소개 화면의 기능 버튼이 그 자리로 가요.
const marks = []
const mark = name => marks.push({ name, at: Date.now() / 1000 })
mark('start')
await send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: W, maxHeight: H, everyNthFrame: 1 })
await sleep(1600)

// 1) 새 메모: + 를 누르면 제목에 커서가 가요. 제목과 본문을 쓰면 1초 뒤 자동 저장돼요.
mark('new')
await click({ css: '.list__new' })
await sleep(500)
await type('12월 6일 회의 안건')
await sleep(300)
await click({ css: '.editor__body .ProseMirror' })
await sleep(200)
await type('1. 배포 결과 공유', 60)
await enter()
await type('로그인 화면 문구 확정', 60)
await sleep(2000)

// 2) 할 일 목록: 버튼(또는 줄 앞에 "[ ] ")으로 체크리스트를 만들고, 끝낸 일은 체크해요
mark('todo')
await enter(); await enter()
await sleep(300)
await click({ css: '.editor__bar button', text: '할 일 목록' })
await sleep(400)
await type('배포 공지 올리기', 60)
await enter()
await type('회고 일정 잡기', 60)
await sleep(500)
await click({ css: '.editor__content ul[data-type="taskList"] > li', text: '배포 공지', inner: 'input' })
await sleep(1800)

// 3) 그림 넣기: 캡처한 그림을 붙여 넣으면 바로 들어가요
mark('image')
await click({ css: '.editor__content ul[data-type="taskList"] > li', text: '회고 일정', inner: 'p' })
await key('End', 'End', 35)
await enter(); await enter()
await sleep(400)
await pasteChart()
await sleep(2200)
// 그림 크기 조정: 그림에 마우스를 올리면 나오는 오른쪽 아래 손잡이를 끌어 줄여요
await point({ css: '.editor__content [data-resize-wrapper]' })
await sleep(500)
await dragBy({ css: '.editor__content [data-resize-handle="bottom-right"]' }, -170, -90)
await sleep(2400)

// 4) 메모 검색: Ctrl + K 로 어디서든 검색해요
mark('search')
await key('k', 'KeyK', 75, { modifiers: 2 })
await sleep(500)
await type('배포', 160)
await sleep(1400)
await click({ css: '.suggest__item', text: '배포 체크리스트' })
await sleep(1600)

// 5) 맨 위에 고정: 메모가 많은 회의록에서 아래쪽 메모를 우클릭해 고정하면 맨 위로 올라가요
mark('pin')
await click({ css: '.section-item', text: '회의록' })
await sleep(1500)
await clickWith({ css: '.memo-item', text: '11월 8일 회의록' }, { button: 'right' })
await sleep(700)
await click({ css: '.ctx-menu__item', text: '맨 위에 고정' })
await sleep(2400)

// 6) 메모 옮기기: Ctrl + 클릭으로 여러 개 고르고 섹션으로 끌어다 놓아요
mark('move')
await click({ css: '.section-item', text: '미분류' })
await sleep(1400)
await clickWith({ css: '.memo-item', text: '영어 단어 5주차' }, { modifiers: 2 })
await sleep(300)
await clickWith({ css: '.memo-item', text: '영어 단어 4주차' }, { modifiers: 2 })
await sleep(500)
await drag({ css: '.memo-item', text: '영어 단어 4주차' }, { css: '.section-item', text: '영어' })
await sleep(1200)
await click({ css: '.section-item', text: '영어' })
await sleep(2200)

// 7) 섹션 만들기: 우클릭 메뉴의 + 하위 섹션
mark('section')
await clickWith({ css: '.section-item', text: '공부' }, { button: 'right' })
await sleep(700)
await click({ css: '.ctx-menu__item', text: '하위 섹션' })
await sleep(500)
await type('자격증', 120)
await sleep(300)
await enter()
await sleep(2000)

// 8) 지우기와 휴지통: 지운 바로 뒤에는 알림의 되돌리기로 살리고, 섹션을 지우면 안의 메모는 휴지통으로 가요
mark('trash')
await click({ css: '.section-item', text: '생활' })
await sleep(1300)
await click({ css: '.editor button', text: '휴지통으로' })
await sleep(1200)
await click({ css: '.toast__undo' })
await sleep(1600)
await click({ css: '.memo-item', text: '장 볼 것' })
await sleep(900)
await click({ css: '.editor button', text: '휴지통으로' })
await sleep(1500)
await clickWith({ css: '.section-item', text: '주간 보고' }, { button: 'right' })
await sleep(700)
await click({ css: '.ctx-menu__item', text: '섹션 지우기' })
await sleep(1600)
await click({ css: '.dialog button', text: '섹션 지우기' })
await sleep(1500)
await click({ css: '.section-item', text: '휴지통' })
await sleep(1800)
await click({ css: '.trash-item', text: '장 볼 것', inner: 'button' })
await sleep(2000)

// 9) 내보내기: 계정 창에서 모든 메모를 섹션 폴더의 Markdown과 그림으로 묶은 zip으로 받아요
mark('export')
await click({ css: '.topbar button', text: '계정' })
await sleep(1200)
await click({ css: '.account button', text: 'zip으로 받기' })
await sleep(2200)
await click({ css: '.account .collapse-btn' })
await sleep(700)

// 10) 단축키: ? 키를 누르면 단축키 안내가 열려요
mark('keys')
await evaluate(`document.activeElement?.blur()`)
await key('?', 'Slash', 191, { text: '?', modifiers: 8 })
await sleep(3200)
await key('Escape', 'Escape', 27)
await sleep(900)

// 11) 여러 기기 동기화: PC 창과 휴대폰 창을 나란히 띄워요. 같은 계정으로 연 두 창이라 다른 기기처럼 웹소켓 신호를 주고받아요.
mark('sync')
const PC_W = 1240, PC_K = 0.665, STAGE_H = 740
await evaluate(`(() => {
  const stage = document.createElement('div'); stage.id = 'stage'
  Object.assign(stage.style, { position: 'fixed', inset: 0, zIndex: 99990, background: '#0b0b0b', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '32px', opacity: 0, transition: 'opacity .4s' })
  const box = (w, radius, ring) => Object.assign(document.createElement('div'), { style: \`width:\${w}px;height:${STAGE_H}px;overflow:hidden;border-radius:\${radius}px;outline:\${ring};flex:none\` })
  const pcBox = box(${PC_W * PC_K}, 10, '1px solid #3a3a3a'), phoneBox = box(360, 30, '8px solid #262626')
  const frame = (id, w, h, k) => { const f = Object.assign(document.createElement('iframe'), { id, src: '/' }); f.style.cssText = \`width:\${w}px;height:\${h}px;border:0;display:block;transform:scale(\${k});transform-origin:0 0\`; return f }
  pcBox.append(frame('pc', ${PC_W}, ${Math.round(STAGE_H / PC_K)}, ${PC_K})); phoneBox.append(frame('phone', 360, ${STAGE_H}, 1))
  stage.append(pcBox, phoneBox); document.body.append(stage)
})()`)
const EMAIL = JSON.stringify(cred.email)
const ready = async f => {
  await waitFor(inFrame(f, `!!document?.querySelector('.app .memo-item')`), 20000)
  await evaluate(inFrame(f, `(() => { const swap = () => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) if (n.nodeValue.includes(${EMAIL})) n.nodeValue = n.nodeValue.replace(${EMAIL}, 'me@memoir.example') }; swap(); new document.defaultView.MutationObserver(swap).observe(document.body, { childList: true, subtree: true, characterData: true }) })()`))
}
await ready('pc'); await ready('phone')
await sleep(2500)
await evaluate(`document.getElementById('stage').style.opacity = 1`)
await sleep(900)
await click({ frame: 'pc', css: '.memo-item', text: '12월 6일 회의 안건' })
await sleep(700)
// 휴대폰은 열면 맨 위 메모를 바로 열어요. 목록으로 나가서 같은 메모를 열어요.
if (await evaluate(inFrame('phone', `!!document.querySelector('.editor__back')?.offsetWidth`))) { await click({ frame: 'phone', css: '.editor__back' }); await sleep(900) }
await click({ frame: 'phone', css: '.memo-item', text: '12월 6일 회의 안건' })
await waitFor(inFrame('phone', `document.querySelector('.editor__title')?.value === '12월 6일 회의 안건'`))
await sleep(1500)
// PC에서 쓰면 휴대폰에 바로 나타나요
await click({ frame: 'pc', css: '.editor__content ul[data-type="taskList"] > li', text: '회고 일정', inner: 'p' })
await key('End', 'End', 35)
await enter()
await type('발표 자료 공유하기', 70)
await waitFor(inFrame('phone', `document.querySelector('.editor__content')?.textContent.includes('발표 자료 공유하기')`), 15000)
await sleep(2200)
// 휴대폰에서 체크하면 PC에 바로 나타나요
await click({ frame: 'phone', css: '.editor__content ul[data-type="taskList"] > li', text: '회고 일정', inner: 'input' })
await waitFor(inFrame('pc', `!![...document.querySelectorAll('.editor__content ul[data-type="taskList"] > li')].find(li => li.textContent.includes('회고 일정') && li.querySelector('input').checked)`), 15000)
await sleep(2200)

// 12) 공유 링크: 읽기 전용 링크를 만들어 휴대폰에서 열어요. 주인이 메모를 고치면 링크로 보던 화면도 바로 바뀌어요.
mark('share')
await send('Browser.grantPermissions', { origin: BASE, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] }).catch(() => undefined)
await click({ frame: 'pc', css: '.editor button', text: '공유' })
await sleep(1000)
await click({ frame: 'pc', css: '.share button', text: '링크 만들기' })
await waitFor(inFrame('pc', `!!document.getElementById('share-link')`))
await sleep(900)
await click({ frame: 'pc', css: '.share button', text: '링크 복사' })
await sleep(1200)
const link = await evaluate(inFrame('pc', `document.getElementById('share-link').value`))
await evaluate(`document.getElementById('phone').src = ${JSON.stringify(link)}`)
await waitFor(inFrame('phone', `!!document?.querySelector('.shared-memo__title')`), 15000)
await sleep(1200)
await click({ frame: 'pc', css: '.share .collapse-btn' })
await sleep(700)
await click({ frame: 'pc', css: '.editor__content p', text: '로그인 화면 문구 확정' })
await key('End', 'End', 35)
await enter()
await type('공유 링크는 읽기 전용으로 보내기', 70)
await waitFor(inFrame('phone', `document.querySelector('.shared-memo__body')?.textContent.includes('읽기 전용으로 보내기')`), 15000)
await sleep(2800)

await send('Page.stopScreencast')
await sleep(300)
const end = frames.at(-1).t + 1.2
const lines = frames.map((f, i) => `file 'frames/${f.file}'\nduration ${((frames[i + 1]?.t ?? end) - f.t).toFixed(4)}`)
lines.push(`file 'frames/${frames.at(-1).file}'`)
writeFileSync(join(OUT, 'frames.txt'), lines.join('\n') + '\n')
ws.close()
chrome.kill()

// MP4(소리 없음, 받는 즉시 재생되게 faststart)와 첫 장면 사진
const ff = args => execSync(`ffmpeg -y -loglevel error ${args}`, { cwd: OUT, stdio: 'inherit' })
ff('-f concat -safe 0 -i frames.txt -vf "fps=30,format=yuv420p" -c:v libx264 -crf 24 -preset slow -tune stillimage -movflags +faststart -an demo.mp4')
ff(`-i frames/${frames[0].file} -q:v 4 poster.jpg`)
const hash = createHash('sha256').update(readFileSync(join(OUT, 'demo.mp4'))).digest('hex').slice(0, 8)
const media = join(FRONTEND, 'public', 'media')
for (const f of readdirSync(media)) if (f.startsWith('memoir-demo-')) rmSync(join(media, f))
copyFileSync(join(OUT, 'demo.mp4'), join(media, `memoir-demo-${hash}.mp4`))
copyFileSync(join(OUT, 'poster.jpg'), join(media, `memoir-demo-${hash}.jpg`))

const start = frames[0].t
console.log(`${frames.length} frames, ${(end - start).toFixed(1)} s -> public/media/memoir-demo-${hash}.mp4`)
console.log(`Landing.tsx: 영상·사진 주소의 해시를 ${hash}(으)로 바꾸고, CHAPTERS의 at과 DURATION을 아래 값으로 맞춰요.`)
for (const m of marks.filter(m => m.name !== 'start')) console.log(`  ${m.name}: ${Math.max(0, m.at - start - 0.15).toFixed(1)}`)
console.log(`  DURATION: ${(end - start).toFixed(1)}`)
