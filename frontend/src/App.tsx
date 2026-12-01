import { lazy, Suspense, useEffect, useState } from 'react'
import { currentUser, type User } from './api'
import AuthScreen from './AuthScreen'
import ConfirmProvider from './ConfirmDialog'
import { DEMO_USER } from './demo'
import { isDesktopApp } from './DesktopDownload'
import { store } from './store'
import { supabase } from './supabase'
import Workspace from './Workspace'

// 소개 화면은 처음 오는 사람만 봐서 따로 받아요.
const Landing = lazy(() => import('./Landing'))
// 운영 현황(/admin)은 관리자만 열어요.
const Admin = lazy(() => import('./Admin'))

/** 주소를 바꾸되 페이지는 다시 열지 않아요. 로그인 화면은 /login, 메모 화면과 소개 화면은 / 예요. */
function goTo(path: string) {
  if (window.location.pathname !== path) window.history.replaceState(null, '', path)
}

/** 메일의 재설정 링크(?reset=토큰)로 들어왔으면 토큰을 꺼내고, 주소창에서는 바로 지워요(기록·공유에 남지 않게). */
function takeResetToken(): string | undefined {
  const url = new URL(window.location.href)
  const token = url.searchParams.get('reset') ?? undefined
  if (token) {
    url.searchParams.delete('reset')
    window.history.replaceState(null, '', url.pathname + url.search + url.hash)
  }
  return token
}

export default function App() {
  const [resetToken, setResetToken] = useState(takeResetToken)
  // 가입 없는 체험(/demo)은 로그인을 확인하지 않고 예시 메모로 바로 열어요.
  const demo = window.location.pathname === '/demo'
  const admin = window.location.pathname === '/admin'
  // 소개 화면(/about)은 로그인했어도 볼 수 있어요.
  const about = window.location.pathname === '/about'
  const home = admin ? '/admin' : about ? '/about' : '/'
  // undefined: 아직 확인 중, null: 로그인 안 됨
  const [user, setUser] = useState<User | null | undefined>(demo ? DEMO_USER : undefined)
  // 로그인하지 않았으면 /에서는 소개 화면, 그 밖의 주소(/login)에서는 로그인 화면을 보여요.
  // PC 앱과 재설정 링크는 소개 없이 바로 로그인 화면이에요.
  const [showLogin, setShowLogin] = useState(() => window.location.pathname !== '/' || isDesktopApp || resetToken !== undefined)
  const signup = new URLSearchParams(window.location.search).get('mode') === 'signup'

  useEffect(() => {
    if (demo) return
    // 재설정 링크로 왔으면 로그인돼 있어도 새 패스워드 화면부터 보여줘요. (처음 한 번만 확인해요)
    const viaResetLink = resetToken !== undefined
    currentUser().then(u => {
      if (u && !viaResetLink) goTo(home)
      setUser(viaResetLink ? null : u)
    }, () => setUser(null))
    // 다른 탭에서 로그아웃했거나 로그인이 만료되면 로그인 화면으로 가요.
    const { data } = supabase.auth.onAuthStateChange(event => {
      if (event !== 'SIGNED_OUT') return
      // 로그인이 끝나면(만료, 다른 기기·탭에서 로그아웃, 패스워드 변경) 이 기기에 남긴 메모도 지워요.
      // 아직 보내지 못한 변경이 있으면 쓴 내용이 사라지지 않게 남겨 두고, 다시 로그인하면 보내요.
      if (store.pending() === 0) void store.destroy()
      toLogin()
    })
    return () => data.subscription.unsubscribe()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function toLogin() {
    goTo('/login')
    setShowLogin(true)
    setUser(null)
  }

  return (
    <ConfirmProvider>
      {user === undefined
        ? <p className="boot" role="status">불러오는 중</p>
        : about
          ? <Suspense fallback={null}><Landing signedIn={user !== null} email={user?.email} /></Suspense>
        : user === null
          ? showLogin
            ? <AuthScreen resetToken={resetToken} initialMode={signup ? 'signup' : 'login'}
                          onLogin={u => { setResetToken(undefined); goTo(home); setUser(u) }} />
            : <Suspense fallback={null}><Landing /></Suspense>
          : admin
            ? <Suspense fallback={null}><Admin user={user} onLogout={toLogin} /></Suspense>
            : <Workspace user={user} onLogout={toLogin} />}
    </ConfirmProvider>
  )
}
