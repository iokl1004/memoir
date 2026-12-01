import { useEffect, useRef, useState } from 'react'
import { DOWNLOAD_URL } from './DesktopDownload'
import InquiryDialog from './InquiryDialog'
import ThemeToggle from './ThemeToggle'

/* taste-skill deal: kind software | palette soot-pale-lime (the app's own: a near-black ground keeps long writing
   easy on the eyes, one lime accent marks the action) | type outfit + Noto Sans KR | radius soft | hero centred |
   nav-centre | footer-columns | close-type | rhythm dark-band | buttons arrow (kept: <html data-buttons> is shared
   with the app, which was dealt arrow) | mark: the app's own "m" | moment cursor-spotlight on the hero frame (line-carries-colour dropped: its white panel read as a glitch) |
   ground: the lit frame in the hero, no shader effect. Sections take their content's height plus padding,
   not one screen each (the user asked for less space between sections) */

// 소개 화면에서만 쓰는 디자인 키트 파일(public/assets). 앱 화면에는 섞이지 않게 여기서만 붙여요.
const STYLES = ['/assets/ui/base.css', '/assets/ui/cards.css', '/assets/backgrounds/backgrounds.css',
  '/assets/layout/layout.css', '/assets/landing.css']
const SCRIPTS = ['/assets/system.js', '/assets/motion/motion.js', '/assets/layout/layout.js']
const SIGNUP = '/login?mode=signup'
const MAIN_ACTION = '무료로 계정 만들기'

function addStyle(href: string) {
  return new Promise<void>(done => {
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href })
    link.onload = link.onerror = () => done()
    document.head.append(link)
  })
}

/** Windows 로고(네 칸). 글자색을 따라가요. */
function WindowsLogo() {
  return (
    <svg className="lp-win__logo" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
      <path d="M0 0h7.5v7.5H0zM8.5 0H16v7.5H8.5zM0 8.5h7.5V16H0zM8.5 8.5H16V16H8.5z" />
    </svg>
  )
}

// 섹션 안의 덩어리들이 화면에 들어올 때 아래에서 스르륵 나타나요. 같은 줄의 카드는 조금씩 늦게 나와요.
const REVEAL = ['main > section:not(.hero) .section-head', 'main > section:not(.hero) h2:not(.section-head h2)',
  '.lp-name__word', '.lp-name__def > p', '.lp-cards > .card', '.lp-split__text > *', '.lp-sync-frame', '.lp-demo', '#faq .lp-lead', '.faq__item',
  '.closing__cta', '.closing__links'].join(', ')

function revealOnScroll(): () => void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return () => {}
  const items = [...document.querySelectorAll<HTMLElement>(REVEAL)]
  items.forEach(el => {
    const siblings = [...(el.parentElement?.children ?? [])].filter(c => items.includes(c as HTMLElement))
    el.style.setProperty('--lp-delay', `${Math.min(siblings.indexOf(el), 4) * 90}ms`)
    el.classList.add('lp-reveal')
  })
  const io = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (!e.isIntersecting) continue
      const el = e.target as HTMLElement
      el.classList.add('is-in')
      io.unobserve(el)
      // 다 나타나면 표시를 지워서, 마우스를 올렸을 때의 움직임(motion.css)과 겹치지 않게 해요.
      el.addEventListener('transitionend', () => el.classList.remove('lp-reveal', 'is-in'), { once: true })
    }
  }, { rootMargin: '0px 0px -12% 0px' })
  items.forEach(el => io.observe(el))
  return () => io.disconnect()
}

// 영상 속 기능과 시작 시각(초). 녹화 스크립트가 남긴 표시에서 왔어요. 영상을 다시 찍으면 함께 바꾸고, 파일 이름(내용 해시)도 바꿔서 브라우저가 예전 영상을 틀지 않게 해요.
const CHAPTERS = [
  { at: 0, name: '새 메모 쓰기', icon: 'M8 3v10M3 8h10', text: '+를 누르면 제목에 바로 커서가 가고, 쓰기를 멈추면 1초 뒤 저장돼요.' },
  { at: 8.8, name: '할 일 목록', icon: 'M3 3h10v10H3zM5.5 8l2 2 3-3.5', text: '"할 일 목록" 버튼이나 줄 앞의 [ ]로 체크리스트를 만들고, 끝낸 일은 체크해요.' },
  { at: 14.6, name: '그림 넣기', icon: 'M2 3h12v10H2zM2 11l4-4 3 3 2-2 3 3', text: '캡처한 그림을 붙여 넣으면 바로 들어가고, 모서리를 끌어 크기를 바꿔요.' },
  { at: 23.6, name: '메모 검색', icon: 'M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM10.6 10.6 14 14', text: '어디서든 Ctrl+K를 누르고 키워드를 적으면 제목과 본문에서 바로 찾아요.' },
  { at: 28.2, name: '맨 위에 고정', icon: 'M6 2h4l-.5 4 2.5 2.5H4L6.5 6zM8 8.5V14', text: '메모를 우클릭해 고정하면 정렬과 상관없이 목록 맨 위로 올라가요.' },
  { at: 35.1, name: '메모 옮기기', icon: 'M2 8h10M9 5l3 3-3 3', text: 'Ctrl+클릭으로 여러 메모를 고르고, 왼쪽 섹션에 끌어다 놓으면 옮겨져요. 잘못 옮겼으면 알림에서 되돌려요.' },
  { at: 45.3, name: '섹션 만들기', icon: 'M2 4.5h4l1.5 1.5H14V13H2zM8 8v3.5M6.25 9.75h3.5', text: '섹션을 우클릭해 하위 섹션을 만들어요. 이름 바꾸기와 섹션 지우기도 같은 메뉴에 있어요.' },
  { at: 50.7, name: '휴지통', icon: 'M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.7 9h5.6l.7-9', text: '지운 바로 뒤에는 알림의 되돌리기로 살리고, 30일 동안은 휴지통에서 되살려요. 섹션을 지우면 안의 메모도 휴지통으로 가요.' },
  { at: 72.3, name: '내보내기', icon: 'M8 2v8M5 7l3 3 3-3M3 13h10', text: '모든 메모를 섹션별 폴더의 Markdown 파일과 그림으로 묶어 zip 하나로 받아요.' },
  { at: 78.7, name: '단축키', icon: 'M2 4h12v8H2zM4.5 6.5h1M7.5 6.5h1M10.5 6.5h1M5 9.5h6', text: '? 키를 누르면 검색, 저장, 목록 정리 단축키를 한눈에 봐요.' },
  { at: 82.8, name: '기기 동기화', icon: 'M3 7a5 5 0 0 1 9-3M13 9a5 5 0 0 1-9 3M12 1.5V4H9.5M4 14.5V12h2.5', text: 'PC에서 고치면 휴대폰에, 휴대폰에서 체크하면 PC에 바로 나타나요. 새로 고칠 필요가 없어요.' },
  { at: 101.3, name: '공유 링크', icon: 'M7 9a3 3 0 0 0 4.2 0l2-2A3 3 0 0 0 9 2.8l-1 1M9 7a3 3 0 0 0-4.2 0l-2 2A3 3 0 0 0 7 13.2l1-1', text: '메모의 읽기 전용 링크를 만들어 보내요. 받은 사람은 로그인 없이 보고, 고친 내용도 바로 보여요.' },
]
const DURATION = 118.7

/**
 * 실제 memoir를 쓰는 모습(public/media, 로컬 앱을 녹화한 118초 영상). 소리는 없어요.
 * 화면에 들어오면 재생하고 나가면 멈춰요. 동작 줄이기 설정이면 저절로 재생하지 않아요.
 * 아래 기능 버튼은 지금 영상이 보여 주는 기능을 표시하고, 누르면 그 장면으로 가요.
 */
function DemoVideo() {
  const ref = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [chapter, setChapter] = useState(0)
  /** 지금 기능 안에서 얼마나 지났는지(0~1). 고른 버튼 아래 막대가 차올라요. */
  const [progress, setProgress] = useState(0)
  const userPaused = useRef(false)
  const frame = useRef<HTMLDivElement>(null)
  /** 영상 틀(재생·멈춤 표시 포함)을 화면 가득. 끌 때는 Esc예요. 틀을 못 키우는 iPhone은 영상만 키워요. */
  function fullscreen() {
    const video = ref.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null
    if (!video || !frame.current) return
    userPaused.current = false
    void video.play().catch(() => undefined)
    if (frame.current.requestFullscreen) void frame.current.requestFullscreen().catch(() => video.webkitEnterFullscreen?.())
    else video.webkitEnterFullscreen?.()
  }

  useEffect(() => {
    const video = ref.current
    if (!video || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !userPaused.current) void video.play().catch(() => undefined)
      else if (!e.isIntersecting) video.pause()
    }, { threshold: 0.4 })
    io.observe(video)
    return () => io.disconnect()
  }, [])

  /** 영상을 누르면 가운데에 재생·멈춤 표시가 잠깐 떠요. n이 바뀔 때마다 애니메이션이 다시 돌아요. */
  const [flash, setFlash] = useState<{ n: number; play: boolean } | null>(null)

  function toggle() {
    const video = ref.current
    if (!video) return
    const play = video.paused
    userPaused.current = !play
    if (play) void video.play().catch(() => undefined)
    else video.pause()
    setFlash(f => ({ n: (f?.n ?? 0) + 1, play }))
  }

  function jump(i: number) {
    const video = ref.current
    if (!video) return
    video.currentTime = CHAPTERS[i].at
    setChapter(i)
    setProgress(0)
    userPaused.current = false
    void video.play().catch(() => undefined)
  }

  function onTime() {
    const t = ref.current?.currentTime ?? 0
    const i = Math.max(0, CHAPTERS.findLastIndex(c => t >= c.at))
    const end = CHAPTERS[i + 1]?.at ?? DURATION
    if (i !== chapter) setChapter(i)
    setProgress(Math.min(1, (t - CHAPTERS[i].at) / (end - CHAPTERS[i].at)))
  }

  return (
    <div className="lp-demo">
      <div ref={frame} className="lp-demo__frame">
        <video ref={ref} onClick={toggle} title={playing ? '눌러서 멈추기' : '눌러서 재생'} className="lp-demo__video" src="/media/memoir-demo-44ed5ecf.mp4" poster="/media/memoir-demo-44ed5ecf.jpg"
               muted loop playsInline preload="none" width={1280} height={800}
               onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onTimeUpdate={onTime}
               aria-label="memoir 사용 영상: 새 메모 쓰기와 자동 저장, 할 일 목록, 그림 넣기, 메모 검색, 맨 위에 고정, 메모 옮기기, 섹션 만들기, 지우기와 되돌리기, 휴지통, 내보내기, 단축키, 여러 기기 동기화, 공유 링크" />
        {flash && (
          <div key={flash.n} className="lp-demo__flash" aria-hidden="true">
            <span className="lp-demo__flash-icon">
              {flash.play
                ? <svg viewBox="0 0 16 16"><path d="M5 3l8 5-8 5z" fill="currentColor" /></svg>
                : <svg viewBox="0 0 16 16"><path d="M4 3h3v10H4zM9 3h3v10H9z" fill="currentColor" /></svg>}
            </span>
            {flash.play ? '재생' : '멈춤'}
          </div>
        )}
        <p className="sr-only" aria-live="polite">{flash ? (flash.play ? '영상을 재생해요' : '영상을 멈췄어요') : ''}</p>
      </div>
      <div className="lp-demo__controls">
        <button type="button" className="lp-demo__toggle" onClick={toggle} aria-pressed={!playing}>
          <span className="lp-demo__icon" aria-hidden="true">
            {playing
              ? <svg viewBox="0 0 16 16"><path d="M4 3h3v10H4zM9 3h3v10H9z" fill="currentColor" /></svg>
              : <svg viewBox="0 0 16 16"><path d="M5 3l8 5-8 5z" fill="currentColor" /></svg>}
          </span>
          {playing ? '영상 멈추기' : '영상 재생'}
        </button>
        <button type="button" className="lp-demo__toggle" onClick={fullscreen}>
          <span className="lp-demo__icon" aria-hidden="true">
            <svg viewBox="0 0 16 16"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
          </span>
          전체 화면
        </button>
      </div>
      <div className="lp-demo__chapters" role="group" aria-label="영상 속 기능으로 가기">
        {CHAPTERS.map((c, i) => (
          <button key={c.name} type="button" className="lp-chip" aria-pressed={i === chapter} onClick={() => jump(i)}>
            <svg className="lp-chip__icon" viewBox="0 0 16 16" aria-hidden="true"><path d={c.icon} /></svg>
            {c.name}
            {i === chapter && <span className="lp-chip__bar" aria-hidden="true" style={{ transform: `scaleX(${progress})` }} />}
          </button>
        ))}
      </div>
      <p key={chapter} className="lp-demo__caption" aria-live="polite">{CHAPTERS[chapter].text}</p>
    </div>
  )
}

function Arrow() {
  return (
    <svg className="m-arrow" viewBox="0 0 12 12" aria-hidden="true">
      <path className="m-arrow__stem" d="M1 6h8" /><path className="m-arrow__head" d="M4.5 2.5 8 6l-3.5 3.5" />
    </svg>
  )
}

/**
 * 소개 화면. 로그인하지 않은 사람은 /에서, 로그인한 사람은 /about에서 봐요.
 * 로그인했으면 가입 버튼 대신 "메모로 가기"를 보여요. 로그인과 가입은 /login에서 해요.
 */
export default function Landing({ signedIn = false, email }: { signedIn?: boolean; email?: string }) {
  const action = signedIn ? { href: '/', label: '메모로 가기' } : { href: SIGNUP, label: MAIN_ACTION }
  const [ready, setReady] = useState(false)
  const [inquiry, setInquiry] = useState(false)

  useEffect(() => {
    const html = document.documentElement
    html.classList.add('lp-page', 'm-enter', 'mo-js')
    void Promise.all(STYLES.map(addStyle)).then(() => setReady(true))
  }, [])

  useEffect(() => {
    if (!ready) return
    const html = document.documentElement
    const enterDone = window.setTimeout(() => html.classList.add('m-enter-done'), 700)
    const safe = window.setTimeout(() => html.classList.add('mo-safe'), 2500)
    // 키트 스크립트는 불러올 때 한 번 화면을 훑어요. 소개 화면은 다른 화면으로 갈 때 페이지를 새로 열어서 한 번이면 돼요.
    for (const src of SCRIPTS) {
      document.head.append(Object.assign(document.createElement('script'), { type: 'module', src }))
    }
    const stopReveal = revealOnScroll()
    return () => { window.clearTimeout(enterDone); window.clearTimeout(safe); stopReveal() }
  }, [ready])

  if (!ready) return null

  return (
    <>
      <header className="nav nav--centre">
        <div className="wrap nav__bar">
          <a className="skip-link" href="#top">본문으로 건너뛰기</a>
          <a className="nav__logo" href="#top"><span className="brand__mark" aria-hidden="true">m</span>memoir</a>
          <nav className="nav__links" aria-label="주요 메뉴">
            <div className="nav__item"><a className="nav__link" href="#features">기능</a></div>
            <div className="nav__item"><a className="nav__link" href="#offline">오프라인</a></div>
            <div className="nav__item"><a className="nav__link" href="#faq">질문</a></div>
          </nav>
          <div className="nav__actions">
            <ThemeToggle />
            {!signedIn && <a className="nav__link" href="/login">로그인</a>}
            <a className="nav__link lp-win" href={DOWNLOAD_URL} aria-label="Windows용 PC 앱 다운로드"><WindowsLogo />다운로드</a>
            <a className="btn btn--primary" href={action.href}>{action.label}</a>
          </div>
          <button className="nav__toggle" type="button" aria-expanded="false" aria-label="메뉴">
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M2 5h14M2 13h14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          </button>
        </div>
      </header>

      <main id="top">
        <section className="hero hero--centred" data-enter aria-labelledby="hero-h">
          <div className="wrap"><div className="hero-text">
            <div className="hero__c">
              <a className="pill" href="#offline"><span>Windows PC 앱 v1.0.1</span><span className="muted">오프라인 편집 지원</span></a>
              <h1 id="hero-h">섹션별로 나눠 쓰고 다시 찾는 메모 앱</h1>
              <p className="hero__lead">회사, 공부, 생활처럼 섹션을 나눠 메모를 쓰고, 키워드와 작성일로 다시 찾아요. 가입은 무료이고 이메일 하나면 돼요.</p>
              <div className="btn-row">
                <a className="btn btn--primary" href={action.href}>{action.label}<Arrow /></a>
                <a className="btn btn--secondary lp-win-btn" href={DOWNLOAD_URL}><WindowsLogo />Windows용 다운로드</a>
              </div>
              <p className="lp-try"><a className="link" href="/demo">가입 없이 예시 메모로 체험해 보기</a></p>
            </div>
            <div className="hero__window bg-topglow" data-moment="cursor-spotlight" role="img"
                 aria-label="memoir 화면: 왼쪽에 섹션, 가운데에 A회사 회의록 메모 목록, 오른쪽에 11월 29일 회의록이 열려 있어요">
              <div className="ly-piece ui lp-app" aria-hidden="true">
                <div className="lp-app__bar"><span className="lp-dots"><i /><i /><i /></span><b>A회사 · 회의록</b><span className="lp-app__sync">저장됨</span></div>
                <div className="lp-app__body">
                  <div className="lp-app__nav">
                    <span>전체 메모</span>
                    <span className="is-on">A회사</span>
                    <span className="lp-sub is-sub-on">회의록</span>
                    <span className="lp-sub">주간 보고</span>
                    <span>공부</span>
                    <span>생활</span>
                    <span className="lp-muted">휴지통</span>
                  </div>
                  <div className="lp-app__list">
                    <div className="lp-row is-on"><b>11월 29일 회의록</b><small>고정 · 오늘</small></div>
                    <div className="lp-row"><b>11월 22일 회의록</b><small>11월 22일</small></div>
                    <div className="lp-row"><b>11월 15일 회의록</b><small>11월 15일</small></div>
                    <div className="lp-row"><b>분기 계획 회의</b><small>11월 8일</small></div>
                  </div>
                  <div className="lp-app__doc">
                    <b className="lp-doc__title">11월 29일 회의록</b>
                    <p>참석: 기획 2명, 개발 3명</p>
                    <p>1. 다음 주 배포 일정은 수요일 오후로 정함</p>
                    <p>2. 로그인 화면 문구는 금요일까지 다시 정리</p>
                    <p>3. 다음 회의는 12월 6일 10시</p>
                  </div>
                </div>
              </div>
            </div>
          </div></div>
        </section>

        {/* 이름의 뜻: 사전 항목처럼. 마지막 줄이 뜻과 앱(섹션별로 나눠 쓰기)을 이어 줘요 */}
        <section className="section" id="name" aria-labelledby="name-h">
          <div className="wrap">
            <div className="grid lp-name">
              <div className="span-5 lp-name__word">
                <h2 id="name-h" lang="en">memoir</h2>
                <p className="lp-name__say"><span lang="en">/ˈmem.wɑːr/</span> 메모아 · 명사</p>
              </div>
              <div className="span-6 start-7 lp-name__def">
                <p className="lp-name__origin">프랑스어 <i lang="fr">mémoire</i>(기억)에서 온 말이에요.</p>
                <p>일생을 처음부터 끝까지 적는 자서전과 달리, 한 시기나 한 주제, 한 경험에 집중해서 남긴 기억의 기록이에요.</p>
                <p className="lp-name__app">memoir도 그렇게 써요. 회사, 공부, 생활을 섹션으로 나누고, 그 주제의 기억을 그 자리에 남겨요.</p>
              </div>
            </div>
          </div>
        </section>

        <section className="section" id="demo" aria-labelledby="demo-h">
          <div className="wrap">
            <h2 id="demo-h" className="sr-only">memoir 사용 영상</h2>
            <DemoVideo />
          </div>
        </section>

        <section className="section" id="features" aria-labelledby="features-h">
          <div className="wrap">
              <div className="section-head">
                <h2 id="features-h">섹션, 검색, 고정, 휴지통. <span className="muted">가입하면 모두 무료로 써요.</span></h2>
              </div>
              <div className="grid lp-cards">
                <article className="card card--row span-6">
                  <h3>섹션 안에 하위 섹션을 만들어요</h3>
                  <p>A회사 안에 회의록과 주간 보고를 두듯 섹션을 나눠요. 섹션을 누르면 마지막으로 고친 메모가 열려요.</p>
                  <div className="panel panel--flush" role="img" aria-label="A회사 섹션 아래에 회의록과 주간 보고 섹션이 있어요">
                    <div className="stage stage--fade-b"><div className="at-rise fit"><div className="ui lp-mini" aria-hidden="true">
                      <div className="lp-tree"><span>A회사<small>12</small></span><span className="lp-sub is-sub-on">회의록<small>8</small></span><span className="lp-sub">주간 보고<small>4</small></span><span>공부<small>21</small></span><span className="lp-sub">영어<small>9</small></span><span>생활<small>6</small></span></div>
                    </div></div></div>
                  </div>
                </article>
                <article className="card card--row span-6">
                  <h3>키워드와 작성일로 찾아요</h3>
                  <p>제목과 본문에서 키워드를 찾고 작성일 범위로 좁혀요. Ctrl+K를 누르면 바로 검색 칸으로 가요.</p>
                  <div className="panel panel--flush" role="img" aria-label="배포라는 키워드와 11월 작성일로 찾은 메모 두 개">
                    <div className="stage stage--fade-b"><div className="at-rise fit"><div className="ui lp-mini" aria-hidden="true">
                      <div className="lp-search"><span className="lp-field">배포</span><span className="lp-field lp-field--date">11월 1일 ~ 11월 30일</span></div>
                      <div className="lp-row"><b>11월 29일 회의록</b><small>…다음 주 <strong>배포</strong> 일정은 수요일 오후로…</small></div>
                      <div className="lp-row"><b>배포 체크리스트</b><small>…<strong>배포</strong> 전에 환경 변수를 확인…</small></div>
                    </div></div></div>
                  </div>
                </article>
              <article className="card card--row span-6">
                <h3>자주 보는 메모를 맨 위에 고정해요</h3>
                <p>고정한 메모는 정렬 순서와 상관없이 목록 맨 위에 있어요. 고정은 메모마다 한 번 눌러 켜고 꺼요.</p>
                <div className="panel panel--flush" role="img" aria-label="고정한 메모 두 개가 목록 맨 위에 있어요">
                  <div className="stage stage--fade-b"><div className="at-rise fit"><div className="ui lp-mini" aria-hidden="true">
                    <div className="lp-row"><b>와이파이 비밀번호 바꾸는 법</b><small className="lp-pin">고정</small></div>
                    <div className="lp-row"><b>11월 29일 회의록</b><small className="lp-pin">고정</small></div>
                    <div className="lp-row"><b>장 볼 것</b><small>11월 27일</small></div>
                    <div className="lp-row"><b>영어 단어 3주차</b><small>11월 25일</small></div>
                  </div></div></div>
                </div>
              </article>
              <article className="card card--row span-6">
                <h3>지운 메모는 30일 동안 보관해요</h3>
                <p>지운 뒤 3초 안에는 바로 되돌리고, 그 뒤에도 30일 안에는 휴지통에서 복원해요.</p>
                <div className="panel panel--flush" role="img" aria-label="휴지통에 있는 메모 두 개와 남은 보관 기간">
                  <div className="stage stage--fade-b"><div className="at-rise fit"><div className="ui lp-mini" aria-hidden="true">
                    <div className="lp-row lp-row--act"><span><b>주간 보고 초안</b><small>29일 뒤에 완전히 지워져요</small></span><i>복원</i></div>
                    <div className="lp-row lp-row--act"><span><b>지난달 장 볼 것</b><small>12일 뒤에 완전히 지워져요</small></span><i>복원</i></div>
                    <div className="lp-toast">주간 보고 초안을 휴지통으로 옮겼어요 <i>되돌리기</i></div>
                  </div></div></div>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section className="section ground-inverse" id="offline" aria-labelledby="offline-h">
          <div className="wrap">
            <div className="grid">
              <div className="span-5 lp-split__text">
                <h2 id="offline-h">인터넷이 끊겨도 메모를 써요</h2>
                <p className="lp-lead">연결이 끊긴 동안 쓴 메모는 이 기기에 남았다가, 다시 연결되면 쓴 순서대로 저장돼요. 다른 기기에서 같은 메모를 고쳤다면 덮어쓰지 않고 둘 다 남겨요.</p>
                <ul className="lp-facts">
                  <li>입력을 멈추고 1초 뒤에 자동 저장, 끌 수도 있어요</li>
                  <li>자동 로그인을 켠 기기는 창을 닫아도 대기 중인 변경을 남겨요</li>
                  <li>Windows PC 앱도 같은 계정으로 써요</li>
                </ul>
                <a className="link" href={DOWNLOAD_URL}>Windows PC 앱 받기</a>
              </div>
              <div className="frame frame--split span-6 start-7 lp-sync-frame" role="img"
                   aria-label="오프라인 상태에서 보낼 변경 두 개가 기다리고, 충돌 사본 하나가 함께 남아 있어요">
                <div className="stage stage--fade-br"><div className="at-corner to-edge"><div className="ui lp-app lp-sync" aria-hidden="true">
                  <div className="lp-app__bar"><span className="lp-dots"><i /><i /><i /></span><b>A회사 · 회의록</b><span className="lp-app__sync is-off">오프라인 · 보낼 변경 2개</span></div>
                  <div className="lp-app__list">
                    <div className="lp-row"><b>11월 29일 회의록</b><small>고친 내용, 연결되면 저장</small></div>
                    <div className="lp-row"><b>12월 6일 회의 안건</b><small>새 메모, 연결되면 저장</small></div>
                    <div className="lp-row is-on"><b>11월 29일 회의록 (충돌 사본)</b><small>다른 기기에서 고친 내용도 남겼어요</small></div>
                    <div className="lp-row"><b>11월 22일 회의록</b><small>저장됨</small></div>
                    <div className="lp-row"><b>11월 15일 회의록</b><small>저장됨</small></div>
                    <div className="lp-row"><b>분기 계획 회의</b><small>저장됨</small></div>
                    <div className="lp-row"><b>11월 8일 회의록</b><small>저장됨</small></div>
                    <div className="lp-row"><b>11월 1일 회의록</b><small>저장됨</small></div>
                    <div className="lp-row"><b>10월 결산 회의</b><small>저장됨</small></div>
                  </div>
                </div></div></div>
              </div>
            </div>
          </div>
        </section>

        <section className="section" id="faq" aria-labelledby="faq-h">
          <div className="wrap">
            <div className="grid">
              <div className="span-5">
                <h2 id="faq-h">자주 묻는 질문</h2>
                <p className="lp-lead lp-muted">가입, 저장 위치, 지운 메모, 쓸 수 있는 기기에 대한 답이에요.</p>
              </div>
              <div className="faq span-6 start-7">
                <div className="faq__item"><h3>돈을 내야 하나요?</h3><p>아니요. 가입하면 모든 기능을 무료로 써요. 개인 프로젝트로 만든 서비스예요.</p></div>
                <div className="faq__item"><h3>메모는 어디에 저장되나요?</h3><p>Supabase 서버에 계정별로 저장돼요. 다른 계정은 내 메모를 읽을 수 없어요.</p></div>
                <div className="faq__item"><h3>지운 메모를 되살릴 수 있나요?</h3><p>네. 휴지통에서 30일 안에 복원해요. 30일이 지나면 그림까지 완전히 지워져요.</p></div>
                <div className="faq__item"><h3>Mac이나 휴대폰에서도 쓸 수 있나요?</h3><p>네. 브라우저에서 이 사이트를 열면 돼요. 설치하는 PC 앱은 Windows용만 있어요.</p></div>
                <div className="faq__item"><h3>패스워드를 잊었어요</h3><p>로그인 화면에서 "패스워드를 잊었어요"를 누르면, 새로 정하는 링크를 메일로 보내 드려요.</p></div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="footer closing" id="contact" aria-labelledby="close-h">
        <div className="wrap">
          <div className="closing__cta close--type">
            <div className="section-head">
              <h2 id="close-h">memoir 계정은 이메일 하나로 만들어요</h2>
              <p>가입하면 바로 첫 섹션과 메모를 쓸 수 있어요.</p>
            </div>
            <a className="btn btn--primary btn--xl btn--wide" href={action.href}>{action.label}<Arrow /></a>
          </div>
          <div className="closing__links">
            <div className="grid">
              <div className="span-4 stack-4">
                <a className="nav__logo" href="#top"><span className="brand__mark" aria-hidden="true">m</span>memoir</a>
                <p className="footer__lede">섹션별 메모와 검색</p>
              </div>
              <div className="span-2 footer__col"><h3>둘러보기</h3><ul><li><a href="#features">기능</a></li><li><a href="#offline">오프라인</a></li><li><a href="#faq">질문</a></li></ul></div>
              <div className="span-2 footer__col"><h3>계정</h3><ul><li>{signedIn ? <a href="/">메모로 가기</a> : <a href="/login">로그인</a>}</li><li><button type="button" className="lp-footer-btn" onClick={() => setInquiry(true)}>문의하기</button></li></ul></div>
              <div className="span-2 footer__col"><h3>PC 앱</h3><ul><li><a href={DOWNLOAD_URL}>Windows 설치 파일</a></li></ul></div>
              <div className="span-2 footer__col"><h3>소스 코드</h3><ul><li><a href="https://github.com/iokl1004/memoir">GitHub 저장소</a></li></ul></div>
            </div>
            <div className="footer__legal">
              <span>&copy; 2026 memoir</span>
              <div className="socials" />
            </div>
          </div>
        </div>
      </footer>
      {inquiry && <InquiryDialog email={email} onClose={() => setInquiry(false)} />}
    </>
  )
}
