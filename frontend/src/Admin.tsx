import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, type User } from './api'
import { supabase } from './supabase'
import ThemeToggle from './ThemeToggle'
import { inquiryStatus } from './inquiries'

/** admin_stats()가 돌려주는 합계. 메모 내용이나 이메일은 없어요(이메일은 회원 목록에서만 받아요). */
type Stats = {
  users: number; signups: number[]; active_1d: number; active_7d: number
  memos: number; trashed: number; sections: number; images: number
  image_bytes: number; db_bytes: number; near_quota: number
}

/** 회원 목록 창이 보여줄 것. filter는 admin_users()의 p_filter예요. */
type ListQuery = { title: string; filter: 'all' | 'active_1d' | 'active_7d' | 'day' | 'images' | 'data'; day?: string }
type Inquiry = {
  id: number; email: string; member: boolean; status: 'open' | 'done'; created_at: string; updated_at: string
  first_body: string; last_body: string; last_from_admin: boolean; messages: number
}
type InquiryMessage = { id: number; from_admin: boolean; body: string; created_at: string }
type Member = { email: string; joined_at: string; last_write: string | null; memos: number; data_bytes: number; image_bytes: number }

// Supabase 무료 요금제의 한도예요.
const IMAGE_LIMIT = 1024 ** 3
const DB_LIMIT = 500 * 1024 ** 2

const num = (n: number) => n.toLocaleString('ko-KR')
const mb = (b: number) => b < 1024 ** 2
  ? `${Math.ceil(b / 1024).toLocaleString('ko-KR')}KB`
  : `${(b / 1024 ** 2).toLocaleString('ko-KR', { maximumFractionDigits: b < 10 * 1024 ** 2 ? 1 : 0 })}MB`
const when = (t: string | null) => t ? new Date(t).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }) : '-'

/** 오늘(한국 시간)부터 거슬러 n일의 "11월 2일" 이름과 "2026-11-02". 오래된 날부터예요. */
function lastDays(n: number): { label: string; iso: string }[] {
  const label = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' })
  const iso = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' })
  return Array.from({ length: n }, (_, i) => {
    const t = Date.now() - (n - 1 - i) * 86_400_000
    return { label: label.format(t), iso: iso.format(t) }
  })
}

/** 회원 목록 창. 관리자만 받을 수 있는 이메일이 나와요. 읽기만 해요. */
function MemberList({ query, onClose }: { query: ListQuery; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [rows, setRows] = useState<Member[]>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    supabase.rpc('admin_users', { p_filter: query.filter, p_day: query.day ?? null }).then(({ data, error }) => {
      if (error) setError('목록을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.')
      else setRows(data as Member[])
    })
  }, [query])

  return (
    <dialog ref={ref} className="dialog admin-list" aria-labelledby="admin-list-title"
            onCancel={e => { e.preventDefault(); onClose() }}
            onClick={e => { if (e.target === ref.current) onClose() }}>
      <div className="account__head">
        <h2 id="admin-list-title" className="dialog__title">{query.title}{rows && ` · ${num(rows.length)}명`}</h2>
        <button type="button" className="textbtn" onClick={onClose}>닫기</button>
      </div>
      {error ? <p className="admin__error" role="alert">{error}</p>
        : !rows ? <p className="admin-card__sub" role="status">불러오는 중</p>
        : rows.length === 0 ? <p className="admin-card__sub">해당하는 회원이 없어요.</p>
        : <div className="admin-list__scroll">
            <table>
              <thead><tr>
                <th scope="col">이메일</th><th scope="col">가입</th><th scope="col">마지막으로 쓴 때</th>
                <th scope="col" className="num">메모</th><th scope="col" className="num">글</th><th scope="col" className="num">그림</th>
              </tr></thead>
              <tbody>{rows.map(r => (
                <tr key={r.email}>
                  <td>{r.email}</td><td>{when(r.joined_at)}</td><td>{when(r.last_write)}</td>
                  <td className="num">{num(r.memos)}</td><td className="num">{mb(r.data_bytes)}</td><td className="num">{mb(r.image_bytes)}</td>
                </tr>
              ))}</tbody>
            </table>
            {rows.length === 500 && <p className="admin-card__sub">앞의 500명까지만 보여요.</p>}
          </div>}
    </dialog>
  )
}

/** 관리자 2단계 인증. 처음이면 인증 앱에 등록(QR)부터, 등록했으면 6자리 코드만 받아요. 끝나면 로그인이 aal2가 돼요. */
function SecondStep({ onDone }: { onDone: () => void }) {
  const [factorId, setFactorId] = useState<string>()
  const [setup, setSetup] = useState<{ qr: string; secret: string }>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let stale = false
    ;(async () => {
      const { data, error } = await supabase.auth.mfa.listFactors()
      if (error) throw error
      const verified = data.totp[0]
      if (stale) return
      if (verified) { setFactorId(verified.id); return }
      // 지난번에 QR만 보고 끝내지 않은 등록은 지우고 새로 만들어요.
      for (const f of data.all.filter(f => f.factor_type === 'totp' && f.status === 'unverified')) await supabase.auth.mfa.unenroll({ factorId: f.id })
      const enrolled = await supabase.auth.mfa.enroll({ factorType: 'totp', issuer: 'memoir' })
      if (enrolled.error) throw enrolled.error
      // 화면이 두 번 그려져 먼저 시작한 등록은 쓰지 않아요(남은 것은 다음에 들어올 때 지워요).
      if (stale) return
      setSetup({ qr: enrolled.data.totp.qr_code, secret: enrolled.data.totp.secret })
      setFactorId(enrolled.data.id)
    })().catch(() => { if (!stale) setError('인증 앱 정보를 불러오지 못했어요. 새로고침해 주세요.') })
    return () => { stale = true }
  }, [])

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const code = String(new FormData(e.currentTarget).get('code') ?? '').replace(/\s/g, '')
    if (!/^\d{6}$/.test(code)) { setError('인증 앱에 보이는 숫자 6자리를 넣어 주세요.'); return }
    if (!factorId) return
    setBusy(true)
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code })
    setBusy(false)
    if (error) { setError('코드가 맞지 않아요. 인증 앱에 지금 보이는 숫자로 다시 넣어 주세요.'); return }
    onDone()
  }

  return (
    <section className="admin-mfa" aria-labelledby="mfa-title">
      <h2 id="mfa-title">{setup ? '인증 앱 등록' : '인증 앱 코드 확인'}</h2>
      <p className="auth__lead">
        {setup
          ? 'Google Authenticator 같은 인증 앱으로 QR 코드를 찍고, 앱에 뜬 숫자 6자리를 넣어 주세요. 한 번 등록하면 다음부터는 숫자만 넣어요.'
          : '관리자 화면은 패스워드에 더해 인증 앱 코드로 한 번 더 확인해요. 앱에 보이는 숫자 6자리를 넣어 주세요.'}
      </p>
      {setup && (
        <div className="admin-mfa__setup">
          <img src={setup.qr} alt="인증 앱 등록용 QR 코드" width={176} height={176} />
          <p className="field__hint">QR을 찍을 수 없으면 이 키를 직접 넣어요<code className="admin-mfa__secret">{setup.secret.match(/.{1,4}/g)!.join(' ')}</code></p>
        </div>
      )}
      {factorId && (
        <form className="form auth__form" onSubmit={submit} noValidate>
          <div className="field field--full">
            <label htmlFor="mfa-code">인증 앱 코드</label>
            <input id="mfa-code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} autoFocus
                   aria-invalid={!!error} aria-describedby={error ? 'mfa-error' : undefined} />
            {error && <p id="mfa-error" className="field__error">{error}</p>}
          </div>
          <div className="btn-row">
            <button className="btn btn--primary auth__submit" type="submit" disabled={busy}>{setup ? '등록하고 열기' : '확인하고 열기'}</button>
          </div>
        </form>
      )}
      {!factorId && error && <p className="admin__error" role="alert">{error}</p>}
    </section>
  )
}

/** 문의 하나의 글들. 처리 완료로 표시하거나 다시 열 수 있어요. version이 바뀌면(실시간 신호) 다시 받아요. */
function InquiryThread({ inquiry, version, onClose, onChanged }: {
  inquiry: Inquiry; version: number; onClose: () => void; onChanged: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [rows, setRows] = useState<InquiryMessage[]>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])
  useEffect(() => {
    supabase.rpc('admin_inquiry', { p_id: inquiry.id }).then(({ data, error }) => {
      if (error) setError('문의를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.')
      else setRows(data as InquiryMessage[])
    })
  }, [inquiry.id, version])

  const [busy, setBusy] = useState(false)
  const [replyError, setReplyError] = useState<string>()
  async function reply(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const el = e.currentTarget
    const body = String(new FormData(el).get('body') ?? '').trim()
    if (!body) { setReplyError('답장 내용을 적어 주세요.'); return }
    setBusy(true)
    setReplyError(undefined)
    try {
      const r = await api.replyInquiry(inquiry.id, body)
      if (!r.mailed) setReplyError('답장은 저장했지만 메일은 보내지 못했어요.')
      el.reset()
      onChanged()
    } catch (err) {
      setReplyError(err instanceof ApiError ? err.message : '답장을 보내지 못했어요.')
    } finally {
      setBusy(false)
    }
  }

  async function toggle() {
    const { error } = await supabase.rpc('admin_set_inquiry_status', { p_id: inquiry.id, p_status: inquiry.status === 'open' ? 'done' : 'open' })
    if (error) setError('상태를 바꾸지 못했어요.')
    else onChanged()
  }

  return (
    <dialog ref={ref} className="dialog admin-list admin-thread" aria-labelledby="thread-title"
            onCancel={e => { e.preventDefault(); onClose() }}
            onClick={e => { if (e.target === ref.current) onClose() }}>
      <div className="account__head">
        <h2 id="thread-title" className="dialog__title">문의 #{inquiry.id}</h2>
        <button type="button" className="textbtn" onClick={onClose}>닫기</button>
      </div>
      <p className="admin-thread__meta">
        <StatusChip status={inquiry.status} lastFromAdmin={rows?.at(-1)?.from_admin ?? inquiry.last_from_admin} />
        <span className="admin-inquiry__email">{inquiry.email}</span>
        <span className="admin-card__sub">{inquiry.member ? '회원' : '가입하지 않은 사람'} · {when(inquiry.created_at)}에 보냄</span>
      </p>
      {error ? <p className="admin__error" role="alert">{error}</p>
        : !rows ? <p className="admin-card__sub" role="status">불러오는 중</p>
        : <ol className="admin-thread__messages">{rows.map(m => (
            <li key={m.id} data-admin={m.from_admin || undefined}>
              <p className="admin-thread__who">{m.from_admin ? '운영자' : '보낸 사람'} · {when(m.created_at)}</p>
              <p className="admin-thread__body">{m.body}</p>
            </li>
          ))}</ol>}
      <form className="form admin-thread__reply" onSubmit={reply} noValidate>
        <div className="field field--full">
          <label htmlFor="reply-body">답장</label>
          <textarea id="reply-body" name="body" rows={3} maxLength={2000}
                    aria-describedby="reply-hint" aria-invalid={!!replyError} />
          <p id="reply-hint" className={replyError ? 'field__error' : 'field__hint'}>
            {replyError ?? (inquiry.member ? '회원에게는 바로 보이고, 메일로도 가요.' : '가입하지 않은 사람이라 메일로 가요. 메일의 링크에서 대화를 보고 이어 쓸 수 있어요.')}
          </p>
        </div>
        <div className="btn-row">
          <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>{busy ? '보내는 중' : '답장 보내기'}</button>
        </div>
      </form>
      <div className="btn-row">
        <button type="button" className="btn btn--secondary btn--sm" onClick={toggle}>
          {inquiry.status === 'open' ? '처리 완료로 표시' : '다시 열기'}
        </button>
      </div>
    </dialog>
  )
}

function StatusChip({ status, lastFromAdmin }: { status: Inquiry['status']; lastFromAdmin?: boolean }) {
  const s = inquiryStatus(status, lastFromAdmin)
  return <span className="status-chip" data-tone={s.tone}>{s.label}</span>
}

function Inquiries({ rows, onOpen }: { rows: Inquiry[]; onOpen: (q: Inquiry) => void }) {
  const open = rows.filter(r => inquiryStatus(r.status, r.last_from_admin).tone === 'wait').length
  return (
    <section className="card m-nolift admin-card" aria-labelledby="inquiries-title">
      <div className="admin-card__head">
        <h2 id="inquiries-title">받은 문의</h2>
        <p className="admin-card__sub">답을 기다리는 문의 {num(open)}개 · 모두 {num(rows.length)}개</p>
      </div>
      {rows.length === 0 ? <p className="admin-card__sub">아직 받은 문의가 없어요.</p> : (
        <ul className="admin-inquiries">{rows.map(r => (
          <li key={r.id}>
            <button type="button" className="admin-inquiry" data-done={r.status === 'done' || undefined} onClick={() => onOpen(r)}>
              <span className="admin-inquiry__head">
                <span className="admin-inquiry__email"><span className="inquiry-no">#{r.id}</span> {r.email}</span>
                <StatusChip status={r.status} lastFromAdmin={r.last_from_admin} />
              </span>
              <span className="admin-inquiry__body">{r.last_from_admin ? `답장함: ${r.last_body}` : r.last_body}</span>
              <span className="admin-card__sub">{r.member ? '회원' : '가입 전'} · {when(r.updated_at)} · 글 {num(r.messages)}개</span>
            </button>
          </li>
        ))}</ul>
      )}
    </section>
  )
}

function Meter({ label, used, limit, onOpen }: { label: string; used: number; limit: number; onOpen: () => void }) {
  const share = used / limit
  return (
    <button type="button" className="admin-meter" onClick={onOpen}
            aria-label={`${label} ${mb(used)}, 한도의 ${Math.round(share * 100)}%. 많이 쓴 회원 보기`}>
      <span className="admin-meter__head">
        <span>{label}</span>
        <span className="admin-meter__value">{mb(used)} / {mb(limit)} · {Math.round(share * 100)}%</span>
      </span>
      <span className="admin-meter__track" data-level={share >= 0.9 ? 'danger' : share >= 0.7 ? 'warn' : undefined}>
        <span style={{ width: `${Math.min(100, share * 100)}%` }} />
      </span>
    </button>
  )
}

function Signups({ counts, onOpen }: { counts: number[]; onOpen: (q: ListQuery) => void }) {
  const days = lastDays(counts.length)
  const max = Math.max(1, ...counts)
  const week = counts.slice(-7).reduce((a, b) => a + b, 0)
  const month = counts.reduce((a, b) => a + b, 0)
  return (
    <section className="card m-nolift admin-card admin-signups" aria-labelledby="signups-title">
      <div className="admin-card__head">
        <h2 id="signups-title">최근 30일 가입</h2>
        <p className="admin-card__sub">7일 {num(week)}명 · 30일 {num(month)}명</p>
      </div>
      <ol className="admin-bars">
        {counts.map((n, i) => (
          <li key={i} data-tip={`${days[i].label} · ${n}명`}>
            <button type="button" aria-label={`${days[i].label} 가입 ${n}명${n ? ', 목록 보기' : ''}`} disabled={n === 0}
                    onClick={() => onOpen({ title: `${days[i].label} 가입한 회원`, filter: 'day', day: days[i].iso })}>
              <span style={{ height: n === 0 ? 0 : `${Math.max(4, (n / max) * 100)}%` }} />
            </button>
          </li>
        ))}
      </ol>
      <div className="admin-bars__axis" aria-hidden="true"><span>{days[0].label}</span><span>오늘</span></div>
      <details className="admin-table">
        <summary>날짜별 표로 보기</summary>
        <table>
          <thead><tr><th scope="col">날짜</th><th scope="col">가입</th><th scope="col"><span className="sr-only">목록</span></th></tr></thead>
          <tbody>{counts.map((n, i) => (
            <tr key={i}>
              <td>{days[i].label}</td><td>{num(n)}명</td>
              <td>{n > 0 && (
                <button type="button" className="textbtn"
                        onClick={() => onOpen({ title: `${days[i].label} 가입한 회원`, filter: 'day', day: days[i].iso })}>
                  회원 보기<span className="sr-only">: {days[i].label}</span>
                </button>
              )}</td>
            </tr>
          )).reverse()}</tbody>
        </table>
      </details>
    </section>
  )
}

/** 운영 현황(/admin). 관리자 명단(admins 표)에 있는 사람만 숫자와 회원 목록을 받고, 읽기만 해요. */
export default function Admin({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [stats, setStats] = useState<Stats>()
  const [error, setError] = useState<string>()
  const [loadedAt, setLoadedAt] = useState<Date>()
  const [list, setList] = useState<ListQuery>()
  const [needsCode, setNeedsCode] = useState(false)
  const [inquiries, setInquiries] = useState<Inquiry[]>([])
  const [thread, setThread] = useState<number>()
  // 실시간 신호마다 올라가요. 열려 있는 문의 창이 이걸 보고 글을 다시 받아요.
  const [version, setVersion] = useState(0)

  const load = useCallback(() => {
    supabase.rpc('admin_stats').then(({ data, error }) => {
      setNeedsCode(error?.hint === 'aal2')
      if (error?.hint === 'aal2') return
      if (error) { setError(error.code === '42501' ? '관리자만 볼 수 있어요.' : '숫자를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.'); return }
      setError(undefined)
      setStats(data as Stats)
      setLoadedAt(new Date())
      setVersion(v => v + 1)
      void supabase.rpc('admin_inquiries').then(({ data }) => { if (data) setInquiries(data as Inquiry[]) })
    })
  }, [])
  useEffect(load, [load])
  // 오래 숨겨 둔 탭은 웹소켓이 조용히 끊길 수 있어서, 탭으로 돌아오면 숫자와 문의를 한 번 다시 받아요.
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [load])

  // 실시간: 비공개 채널 admin의 "바뀌었어요" 신호(웹소켓)를 받으면 숫자를 다시 받아요. 신호에는 내용이 없어요.
  // 몰려오는 신호는 1.5초 모아서 한 번만 불러요. 끊겼다 다시 이어지면 그 사이 놓친 것까지 한 번 불러요.
  const [live, setLive] = useState<'on' | 'off'>()
  const ready = !!stats && !needsCode
  useEffect(() => {
    if (!ready) return
    let timer: number | undefined
    // 같은 이름의 채널은 하나만 있어요. 화면이 거둬진 뒤에 만들지 않게, 만들기 직전에 확인해요.
    let stale = false
    let channel: ReturnType<typeof supabase.channel> | undefined
    void supabase.realtime.setAuth().then(() => {
      if (stale) return
      channel = supabase.channel('admin', { config: { private: true } })
        .on('broadcast', { event: 'changed' }, () => { window.clearTimeout(timer); timer = window.setTimeout(load, 1500) })
        .subscribe(status => {
          if (status === 'SUBSCRIBED') { setLive(on => { if (on === 'off') load(); return 'on' }) }
          else if (status !== 'CLOSED') setLive('off')
        })
    })
    return () => { stale = true; window.clearTimeout(timer); if (channel) void supabase.removeChannel(channel) }
  }, [ready, load])

  async function logout() {
    await api.logout().catch(() => undefined)
    onLogout()
  }

  const tiles: [label: string, value: number, note?: string, filter?: ListQuery['filter']][] = stats ? [
    ['가입자', stats.users, undefined, 'all'],
    ['오늘 쓴 사람', stats.active_1d, '최근 24시간', 'active_1d'],
    ['이번 주 쓴 사람', stats.active_7d, '최근 7일', 'active_7d'],
    ['메모', stats.memos, `휴지통 ${num(stats.trashed)}개 별도`],
    ['섹션', stats.sections],
    ['그림', stats.images],
  ] : []

  return (
    <div className="admin">
      <header className="topbar">
        <p className="brand"><span className="brand__mark" aria-hidden="true">m</span> memoir <span className="admin__tag">관리자</span></p>
        <div className="topbar__user">
          <ThemeToggle />
          <span className="topbar__email">{user.email}</span>
          <a className="textbtn" href="/">메모로</a>
          <button type="button" className="textbtn" onClick={logout}>로그아웃</button>
        </div>
      </header>

      {/* main 바로 아래 section은 디자인 키트가 한 화면 높이로 늘려서, 한 겹 감싸요. */}
      <main><div className="admin__main">
        <div className="admin__title">
          <div>
            <h1>운영 현황</h1>
            <p className="admin-card__sub">메모 내용은 이 화면에 오지 않아요. 숫자 칸과 막대를 누르면 회원 목록이 보여요.</p>
          </div>
          {stats && !needsCode && (<div className="admin__actions">
            <span className="sync" role="status" data-offline={live === 'off' || undefined}>
              {live === 'on' ? '실시간으로 바뀌어요' : live === 'off' ? '실시간 연결이 끊겨 다시 잇는 중' : ''}
            </span>
            <button type="button" className="btn btn--secondary btn--sm" onClick={load}
                    title={loadedAt && `${loadedAt.toLocaleTimeString('ko-KR')}에 불러옴`}>숫자 새로 불러오기</button>
          </div>)}
        </div>

        {needsCode ? <SecondStep onDone={load} />
          : error ? <p className="admin__error" role="alert">{error} <a className="textbtn" href="/">메모로 돌아가기</a></p>
          : !stats ? <p className="boot" role="status">불러오는 중</p>
          : <>
            <ul className="admin-tiles">
              {tiles.map(([label, value, note, filter]) => {
                const body = <>
                  <span className="admin-tile__label">{label}</span>
                  <strong className="admin-tile__value">{num(value)}</strong>
                  {note && <span className="admin-card__sub">{note}</span>}
                </>
                return (
                  <li key={label}>
                    {filter
                      ? <button type="button" className="card admin-card admin-tile" onClick={() => setList({ title: label, filter })}>{body}</button>
                      : <div className="card m-nolift admin-card admin-tile">{body}</div>}
                  </li>
                )
              })}
            </ul>

            <Signups counts={stats.signups} onOpen={setList} />

            <Inquiries rows={inquiries} onOpen={q => setThread(q.id)} />

            <section className="card m-nolift admin-card" aria-labelledby="storage-title">
              <div className="admin-card__head">
                <h2 id="storage-title">무료 한도</h2>
                <p className="admin-card__sub">그림 저장 공간을 80% 넘게 쓴 사람 {num(stats.near_quota)}명 (한 사람 50MB)</p>
              </div>
              <Meter label="그림 저장 공간" used={stats.image_bytes} limit={IMAGE_LIMIT}
                     onOpen={() => setList({ title: '그림을 많이 쓴 회원', filter: 'images' })} />
              <Meter label="데이터베이스" used={stats.db_bytes} limit={DB_LIMIT}
                     onOpen={() => setList({ title: '글을 많이 쓴 회원', filter: 'data' })} />
            </section>
          </>}
      </div></main>
      {thread !== undefined && inquiries.some(q => q.id === thread) && (
        <InquiryThread inquiry={inquiries.find(q => q.id === thread)!} version={version}
                       onClose={() => setThread(undefined)} onChanged={load} />
      )}
      {list && <MemberList key={JSON.stringify(list)} query={list} onClose={() => setList(undefined)} />}
    </div>
  )
}
