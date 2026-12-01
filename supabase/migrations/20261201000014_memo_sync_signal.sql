-- 여러 기기 실시간 동기화: 메모나 섹션이 바뀌면 그 회원의 비공개 채널 sync:<내 번호>로 "바뀌었어요" 신호를 보내요.
-- 신호에는 내용이 없어요. 신호를 받은 기기는 지금 하는 동기화(보내지 않은 변경 보내기 → 바뀐 메모만 받기)를 한 번 해요.
-- 한 번에 여러 줄이 바뀌어도(섹션 옮기기, 휴지통 비우기) 회원마다 신호는 하나예요.

create policy "내 동기화 신호만 받아요" on realtime.messages
  for select to authenticated
  using (realtime.topic() = 'sync:' || (select auth.uid())::text);

create function public.signal_owner_sync()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
begin
  for owner in select distinct user_id from changed loop
    begin
      perform realtime.send('{}'::jsonb, 'changed', 'sync:' || owner::text, true);
    exception when others then null;
    end;
  end loop;
  return null;
end $$;
revoke execute on function public.signal_owner_sync() from public, anon, authenticated;

-- 바뀐 줄 묶음(transition table)은 이벤트마다 따로 정해야 해서 트리거를 셋으로 나눠요.
create trigger sync_insert after insert on public.memos referencing new table as changed
  for each statement execute function public.signal_owner_sync();
create trigger sync_update after update on public.memos referencing new table as changed
  for each statement execute function public.signal_owner_sync();
create trigger sync_delete after delete on public.memos referencing old table as changed
  for each statement execute function public.signal_owner_sync();
create trigger sync_insert after insert on public.sections referencing new table as changed
  for each statement execute function public.signal_owner_sync();
create trigger sync_update after update on public.sections referencing new table as changed
  for each statement execute function public.signal_owner_sync();
create trigger sync_delete after delete on public.sections referencing old table as changed
  for each statement execute function public.signal_owner_sync();
