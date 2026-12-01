-- 문의 답장 대화: 관리자가 답장하고, 회원은 자기 문의의 대화를 보고 이어서 써요(웹소켓으로 바로 보여요).
-- 가입하지 않은 사람에게는 답장이 메일로만 가요.
-- 쓰기는 지금처럼 함수(send-inquiry, reply-inquiry)만 해요. 회원은 자기 문의만 읽을 수 있어요.

grant select on public.inquiries, public.inquiry_messages to authenticated;
create policy "내 문의만 읽어요" on public.inquiries
  for select to authenticated using (user_id = (select auth.uid()));
create policy "내 문의의 글만 읽어요" on public.inquiry_messages
  for select to authenticated
  using (exists (select 1 from public.inquiries q where q.id = inquiry_id and q.user_id = (select auth.uid())));

-- 회원마다 비공개 채널 inquiry:<내 번호>. 새 글이 오면 내용 없는 신호가 와요.
create policy "내 문의 신호만 받아요" on realtime.messages
  for select to authenticated
  using (realtime.topic() = 'inquiry:' || (select auth.uid())::text);

-- 새 글이 달리면 문의의 마지막 시각을 바꾸고, 사용자가 쓴 글이면 다시 "답을 기다려요"로 열어요.
-- 회원의 문의면 그 회원에게 신호를 보내요(신호를 못 보내도 글은 저장돼요).
create function public.on_inquiry_message()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
begin
  update public.inquiries
     set updated_at = now(), status = case when new.from_admin then status else 'open' end
   where id = new.inquiry_id
  returning user_id into owner;
  if owner is not null then
    begin
      perform realtime.send('{}'::jsonb, 'changed', 'inquiry:' || owner::text, true);
    exception when others then null;
    end;
  end if;
  return null;
end $$;
revoke execute on function public.on_inquiry_message() from public, anon, authenticated;
create trigger on_inquiry_message after insert on public.inquiry_messages
  for each row execute function public.on_inquiry_message();
