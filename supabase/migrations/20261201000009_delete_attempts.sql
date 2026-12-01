-- 계정 삭제의 패스워드 확인을 15분에 5번 틀리면 막아요.
-- 로그인 토큰을 훔친 사람이 이 확인으로 패스워드를 계속 맞혀 보지 못하게 해요(로그인 화면에는 Auth의 제한이 따로 있어요).

create table public.password_failures (
  user_id  uuid        not null references auth.users on delete cascade,
  at       timestamptz not null default now()
);
create index password_failures_user_at on public.password_failures (user_id, at);
alter table public.password_failures enable row level security;
revoke all on public.password_failures from public, anon, authenticated;
grant all on public.password_failures to service_role;

drop function public.check_password(uuid, text);
create function public.check_password(p_user uuid, p_password text)
returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  ok boolean;
begin
  if (select count(*) from public.password_failures where user_id = p_user and at > now() - interval '15 minutes') >= 5 then
    raise exception 'too_many_attempts';
  end if;
  select coalesce((select encrypted_password = extensions.crypt(p_password, encrypted_password)
                     from auth.users where id = p_user), false) into ok;
  if ok then
    delete from public.password_failures where user_id = p_user;
  else
    -- 오래된 기록은 그때그때 지워요.
    delete from public.password_failures where user_id = p_user and at <= now() - interval '15 minutes';
    insert into public.password_failures (user_id) values (p_user);
  end if;
  return ok;
end $$;
revoke execute on function public.check_password(uuid, text) from public, anon, authenticated;
grant execute on function public.check_password(uuid, text) to service_role;
