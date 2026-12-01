-- 비회원 문의 링크도 실시간: 새 글이 달리면 링크의 열쇠로 만든 채널 guest:<열쇠의 SHA-256>으로 신호를 보내요.
-- 비회원은 로그인하지 않아서 공개 채널을 써요. 채널 이름을 알려면 열쇠가 있어야 해서 링크를 가진 사람만 들어와요.
-- 열쇠를 그대로 쓰지 않고 해시를 써서, 채널 이름이 어딘가에 남아도 열쇠는 드러나지 않아요. 신호에는 내용이 없어요.

create or replace function public.on_inquiry_message()
returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
  key text;
begin
  update public.inquiries
     set updated_at = now(), status = case when new.from_admin then status else 'open' end
   where id = new.inquiry_id
  returning user_id, guest_key into owner, key;
  begin
    if owner is not null then
      perform realtime.send('{}'::jsonb, 'changed', 'inquiry:' || owner::text, true);
    elsif key is not null then
      perform realtime.send('{}'::jsonb, 'changed', 'guest:' || encode(sha256(convert_to(key, 'UTF8')), 'hex'), false);
    end if;
  exception when others then null;
  end;
  return null;
end $$;
