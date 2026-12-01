-- 관리자 화면 실시간: 가입·메모·섹션·그림이 바뀌면 웹소켓(Supabase Realtime)으로 "바뀌었어요" 신호를 보내요.
-- 신호에는 내용이 없어요(빈 payload). 화면은 신호를 받으면 admin_stats()로 숫자를 다시 받아요.
-- 신호를 받는 비공개 채널 'admin'은 인증 앱 2단계 로그인(aal2)을 마친 관리자만 들어와요.

-- 정책 안에서 부를 수 있게, 나 자신이 aal2 관리자인지만 알려 줘요(admins 표는 그대로 API로 못 읽어요).
create function public.is_admin_aal2()
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()))
     and coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2'
$$;
revoke execute on function public.is_admin_aal2() from public, anon;
grant execute on function public.is_admin_aal2() to authenticated;

create policy "aal2 관리자만 admin 신호를 받아요" on realtime.messages
  for select to authenticated
  using (realtime.topic() = 'admin' and (select public.is_admin_aal2()));

-- 문장 하나에 한 번만 보내요(여러 줄을 한꺼번에 바꿔도 신호는 하나). 신호를 못 보내도 저장은 그대로 돼요.
create function public.signal_admin()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb, 'changed', 'admin', true);
  return null;
exception when others then
  return null;
end $$;
revoke execute on function public.signal_admin() from public, anon, authenticated;

create trigger signal_admin after insert or update or delete on public.memos
  for each statement execute function public.signal_admin();
create trigger signal_admin after insert or delete on public.sections
  for each statement execute function public.signal_admin();
create trigger signal_admin after insert or delete on public.memo_images
  for each statement execute function public.signal_admin();
create trigger signal_admin after insert or delete on auth.users
  for each statement execute function public.signal_admin();
