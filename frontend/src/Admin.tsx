import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type User } from './api'
import { supabase } from './supabase'
import ThemeToggle from './ThemeToggle'

/** admin_stats()가 돌려주는 합계. 메모 내용이나 이메일은 없어요(이메일은 회원 목록에서만 받아요). */
type Stats = {
  users: number; signups: number[]; active_1d: number; active_7d: number
  memos: number; trashed: number; sections: number; images: number
  image_bytes: number; db_bytes: number; near_quota: number
}

/** 회원 목록 창이 보여줄 것. filter는 admin_users()의 p_filter예요. */
type ListQuery = { title: string; filter: 'all' | 'active_1d' | 'active_7d' | 'day' | 'images' | 'data'; day?: string }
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

  const load = useCallback(() => {
    supabase.rpc('admin_stats').then(({ data, error }) => {
      if (error) { setError(error.code === '42501' ? '관리자만 볼 수 있어요.' : '숫자를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.'); return }
      setError(undefined)
      setStats(data as Stats)
      setLoadedAt(new Date())
    })
  }, [])
  useEffect(load, [load])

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
          {stats && (
            <button type="button" className="btn btn--secondary btn--sm" onClick={load}
                    title={loadedAt && `${loadedAt.toLocaleTimeString('ko-KR')}에 불러옴`}>숫자 새로 불러오기</button>
          )}
        </div>

        {error ? <p className="admin__error" role="alert">{error} <a className="textbtn" href="/">메모로 돌아가기</a></p>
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
      {list && <MemberList key={JSON.stringify(list)} query={list} onClose={() => setList(undefined)} />}
    </div>
  )
}
