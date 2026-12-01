import { useCallback, useEffect, useState } from 'react'
import { notify } from './notify'
import { supabase } from './supabase'

export type MyMessage = { id: number; from_admin: boolean; body: string; created_at: string }
export type MyInquiry = { id: number; status: 'open' | 'done'; created_at: string; updated_at: string; messages: MyMessage[] }

const SEEN_KEY = 'memoir-inquiry-seen'
const seenId = () => Number(localStorage.getItem(SEEN_KEY) ?? 0)
const lastAdminId = (rows: MyInquiry[]) => Math.max(0, ...rows.flatMap(q => q.messages.filter(m => m.from_admin).map(m => m.id)))

/**
 * 내 문의와 대화. 비공개 채널 inquiry:<내 번호>로 "새 글" 신호(웹소켓, 내용 없음)를 받으면 다시 읽어요.
 * 운영자의 새 답장이 오면 알림을 띄우고, 읽기 전까지 unread가 true예요(읽은 위치는 이 기기에만 저장해요).
 */
export function useMyInquiries(userId: string | undefined) {
  const [rows, setRows] = useState<MyInquiry[]>([])
  const [seen, setSeen] = useState(seenId)

  const refresh = useCallback(async () => {
    const { data } = await supabase.from('inquiries')
      .select('id, status, created_at, updated_at, messages:inquiry_messages(id, from_admin, body, created_at)')
      .order('updated_at', { ascending: false })
      .order('id', { referencedTable: 'inquiry_messages' })
    if (data) setRows(data as MyInquiry[])
    return (data ?? []) as MyInquiry[]
  }, [])

  useEffect(() => {
    if (!userId) return
    let known = 0
    void refresh().then(r => { known = lastAdminId(r) })
    const check = () => {
      void refresh().then(r => {
        const last = lastAdminId(r)
        if (last > known && last > seenId()) notify('운영자가 문의에 답장했어요. 위쪽의 "문의"에서 볼 수 있어요.')
        known = last
      })
    }
    // 오래 숨겨 둔 탭은 웹소켓이 조용히 끊길 수 있어서, 탭으로 돌아오면 한 번 다시 읽어요.
    const back = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', back)
    // 같은 이름의 채널은 하나만 있어요. 화면이 거둬진 뒤에 만들지 않게, 만들기 직전에 확인해요.
    let stale = false
    let joined = false
    let channel: ReturnType<typeof supabase.channel> | undefined
    void supabase.realtime.setAuth().then(() => {
      if (stale) return
      channel = supabase.channel(`inquiry:${userId}`, { config: { private: true } })
        .on('broadcast', { event: 'changed' }, check)
        // 끊겼다 다시 이어지면 그 사이 온 답장도 받아요.
        .subscribe(status => { if (status === 'SUBSCRIBED') { if (joined) check(); joined = true } })
    })
    return () => {
      stale = true
      document.removeEventListener('visibilitychange', back)
      if (channel) void supabase.removeChannel(channel)
    }
  }, [userId, refresh])

  const markSeen = useCallback(() => {
    const last = lastAdminId(rows)
    localStorage.setItem(SEEN_KEY, String(last))
    setSeen(last)
  }, [rows])

  return { rows, refresh, unread: lastAdminId(rows) > seen, markSeen }
}

/** 문의 상태 이름(관리자 화면, 회원, 비회원 링크가 같게 써요). */
export function inquiryStatus(status: 'open' | 'done', lastFromAdmin: boolean | undefined): { label: string; tone: 'wait' | 'answered' | 'done' } {
  if (status === 'done') return { label: '해결됨', tone: 'done' }
  return lastFromAdmin ? { label: '답변 완료', tone: 'answered' } : { label: '답변 대기', tone: 'wait' }
}
