-- 관리자 화면(/admin)이 보는 합계와 회원 목록. 메모 내용과 제목은 돌려주지 않아요.
-- 이메일은 회원 목록(admin_users)에만 나오고, 두 함수 모두 관리자만 불러요.
-- 관리자 명단은 admins 표에 있어요. 이 표는 API로 읽거나 고칠 수 없고(정책·권한 없음),
-- 관리자 추가는 Supabase 대시보드 SQL 편집기에서 직접 해요:
--   insert into public.admins (user_id) select id from auth.users where email = '관리자 이메일';

create table public.admins (
  user_id     uuid        primary key references auth.users on delete cascade,
  created_at  timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on public.admins from public, anon, authenticated;
grant all on public.admins to service_role;

create function public.require_admin()
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.admins where user_id = (select auth.uid())) then
    raise exception '관리자만 볼 수 있어요.' using errcode = '42501';
  end if;
end $$;

-- security definer: 모든 사용자의 줄을 세야 해서 RLS를 넘어요. 그래서 첫 줄에서 관리자인지 꼭 확인해요.
create function public.admin_stats()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
begin
  perform public.require_admin();

  return jsonb_build_object(
    'users',         (select count(*) from auth.users),
    -- 최근 30일 하루하루의 가입자 수(한국 시간 기준, 오래된 날부터)
    'signups',       (select jsonb_agg(coalesce(n, 0) order by d)
                        from generate_series(today - 29, today, interval '1 day') d
                        left join (select (created_at at time zone 'Asia/Seoul')::date as day, count(*) as n
                                     from auth.users group by 1) s on s.day = d::date),
    -- 메모를 쓰거나 고친 사람(로그인만 한 사람은 세지 않아요)
    'active_1d',     (select count(distinct user_id) from public.memos where updated_at > now() - interval '1 day'),
    'active_7d',     (select count(distinct user_id) from public.memos where updated_at > now() - interval '7 days'),
    'memos',         (select count(*) from public.memos where deleted_at is null),
    'trashed',       (select count(*) from public.memos where deleted_at is not null),
    'sections',      (select count(*) from public.sections),
    'images',        (select count(*) from public.memo_images),
    'image_bytes',   (select coalesce(sum(byte_size), 0) from public.memo_images),
    'db_bytes',      pg_database_size(current_database()),
    -- 그림 저장 공간(한 사람 50MB)의 80%를 넘게 쓴 사람 수
    'near_quota',    (select count(*) from (select 1 from public.memo_images group by user_id
                                             having sum(byte_size) >= 40 * 1024 * 1024) q)
  );
end $$;

-- 숫자 칸·그래프·막대를 누르면 보이는 회원 목록(최대 500명).
--   all: 모든 회원(최근 가입 순)   active_1d / active_7d: 24시간·7일 안에 메모를 쓴 회원
--   day: p_day(한국 날짜)에 가입한 회원   images / data: 그림 용량·글 용량이 큰 순
create function public.admin_users(p_filter text, p_day date default null)
returns table (email text, joined_at timestamptz, last_write timestamptz, memos bigint, data_bytes bigint, image_bytes bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform public.require_admin();
  if p_filter not in ('all', 'active_1d', 'active_7d', 'day', 'images', 'data') or (p_filter = 'day' and p_day is null) then
    raise exception '알 수 없는 목록이에요.';
  end if;

  return query
  with m as (select user_id, max(updated_at) as last_write, count(*) filter (where deleted_at is null) as memos,
                    sum(octet_length(content) + coalesce(octet_length(content_html), 0)) as data_bytes
               from public.memos group by user_id),
       i as (select user_id, sum(byte_size) as image_bytes from public.memo_images group by user_id)
  select u.email::text, u.created_at, m.last_write, coalesce(m.memos, 0),
         coalesce(m.data_bytes, 0)::bigint, coalesce(i.image_bytes, 0)::bigint
    from auth.users u
    left join m on m.user_id = u.id
    left join i on i.user_id = u.id
   where case p_filter
           when 'active_1d' then m.last_write > now() - interval '1 day'
           when 'active_7d' then m.last_write > now() - interval '7 days'
           when 'day'       then (u.created_at at time zone 'Asia/Seoul')::date = p_day
           when 'images'    then i.image_bytes > 0
           when 'data'      then m.data_bytes > 0
           else true end
   order by case p_filter when 'images' then i.image_bytes when 'data' then m.data_bytes
                          when 'active_1d' then extract(epoch from m.last_write)
                          when 'active_7d' then extract(epoch from m.last_write) end desc nulls last,
            u.created_at desc
   limit 500;
end $$;

revoke execute on function public.require_admin(), public.admin_stats(), public.admin_users(text, date) from public, anon;
revoke execute on function public.require_admin() from authenticated;
grant execute on function public.admin_stats(), public.admin_users(text, date) to authenticated;
