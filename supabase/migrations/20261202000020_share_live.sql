-- 공유 링크도 실시간: 주인이 공유한 메모를 고치거나 휴지통에 넣거나 링크를 끄면,
-- 링크를 보고 있는 화면에 공개 채널 share:<열쇠의 SHA-256>으로 "바뀌었어요" 신호를 보내요.
-- 비회원 문의 링크(16번)와 같은 방식이에요. 채널 이름을 알려면 열쇠가 있어야 하고, 신호에는 내용이 없어요.
-- 신호를 받은 화면은 shared-memo 함수로 다시 읽어요(링크가 꺼졌으면 "찾을 수 없어요"가 떠요).

create function public.share_topic(key text) returns text
language sql immutable set search_path = '' as $$
  select 'share:' || encode(sha256(convert_to(key, 'UTF8')), 'hex')
$$;

-- 메모가 바뀌면(고치기, 휴지통, 되살리기) 그 메모의 공유 링크로 신호를 보내요.
create function public.signal_memo_share()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  k text;
begin
  for k in select s.key from changed c join public.memo_shares s on s.memo_id = c.id loop
    begin
      perform realtime.send('{}'::jsonb, 'changed', public.share_topic(k), false);
    exception when others then null;
    end;
  end loop;
  return null;
end $$;

-- 링크를 끄면 예전 링크로 보던 화면에 알려요.
create function public.signal_share_off()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  k text;
begin
  for k in select key from changed loop
    begin
      perform realtime.send('{}'::jsonb, 'changed', public.share_topic(k), false);
    exception when others then null;
    end;
  end loop;
  return null;
end $$;

revoke execute on function public.signal_memo_share(), public.signal_share_off() from public, anon, authenticated;

create trigger share_signal after update on public.memos referencing new table as changed
  for each statement execute function public.signal_memo_share();
create trigger share_off_signal after delete on public.memo_shares referencing old table as changed
  for each statement execute function public.signal_share_off();
