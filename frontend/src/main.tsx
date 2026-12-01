import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// 비회원 문의 링크(/inquiry#id=..&k=..)는 로그인과 상관없이 그 화면만 열어요.
const GuestInquiry = lazy(() => import('./GuestInquiry'))
// 읽기 전용 공유 링크(/s#m=..&k=..)도 로그인과 상관없이 그 메모만 보여 줘요.
const SharedMemo = lazy(() => import('./SharedMemo'))

// 인터넷이 없어도 앱이 열리게 해요(public/sw.js). 개발 서버에서는 바뀐 코드가 바로 보이게 쓰지 않아요.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {window.location.pathname === '/inquiry' ? <Suspense fallback={null}><GuestInquiry /></Suspense>
      : window.location.pathname === '/s' ? <Suspense fallback={null}><SharedMemo /></Suspense>
      : <App />}
  </StrictMode>,
)
