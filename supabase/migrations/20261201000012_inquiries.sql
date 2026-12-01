-- 문의하기: 회원과 가입하지 않은 사람이 관리자에게 보내는 문의. 관리자 이메일은 화면에 드러내지 않아요.
-- 문의 하나(inquiries)에 글이 여러 개(inquiry_messages) 달려요. 관리자의 답장도 글이에요(from_admin).
-- 보내기는 send-inquiry 함수(관리자 키)만 해요. 그 함수가 캡차와 횟수 제한을 확인해요.
-- 관리자는 admin_inquiries()·admin_inquiry()로만 읽어요. 두 표는 API로 직접 읽거나 고칠 수 없어요.

create table public.inquiries (
  id          bigint      generated always as identity primary key,
  -- 회원이 보냈으면 그 회원. 가입하지 않은 사람은 null. 탈퇴해도 문의는 남아요.
  user_id     uuid        references auth.users on delete set null,
  -- 답장을 받을 이메일(회원은 계정 이메일)
  email       text        not null check (length(email) between 3 and 254),
  status      text        not null default 'open' check (status in ('open', 'done')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index inquiries_updated on public.inquiries (updated_at desc);
create index inquiries_user on public.inquiries (user_id);

create table public.inquiry_messages (
  id          bigint      generated always as identity primary key,
  inquiry_id  bigint      not null references public.inquiries on delete cascade,
  from_admin  boolean     not null default false,
  body        text        not null check (length(body) between 1 and 2000),
  created_at  timestamptz not null default now()
);
create index inquiry_messages_inquiry on public.inquiry_messages (inquiry_id, created_at);

alter table public.inquiries enable row level security;
alter table public.inquiry_messages enable row level security;
revoke all on public.inquiries, public.inquiry_messages from public, anon, authenticated;
grant all on public.inquiries, public.inquiry_messages to service_role;

-- 새 글이 오면 관리자 화면에 실시간 신호(내용 없음)
create trigger signal_admin after insert or update on public.inquiry_messages
  for each statement execute function public.signal_admin();
create trigger signal_admin after update on public.inquiries
  for each statement execute function public.signal_admin();

-- 문의 목록(최근 순, 200개). 첫 글과 마지막 글 일부만 보여요.
create function public.admin_inquiries()
returns table (id bigint, email text, member boolean, status text, created_at timestamptz, updated_at timestamptz,
               first_body text, last_body text, last_from_admin boolean, messages bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform public.require_admin();
  return query
  select q.id, q.email, q.user_id is not null, q.status, q.created_at, q.updated_at,
         left(f.body, 200), left(l.body, 200), l.from_admin, c.n
    from public.inquiries q
    cross join lateral (select body from public.inquiry_messages m where m.inquiry_id = q.id order by m.created_at, m.id limit 1) f
    cross join lateral (select body, from_admin from public.inquiry_messages m where m.inquiry_id = q.id order by m.created_at desc, m.id desc limit 1) l
    cross join lateral (select count(*) as n from public.inquiry_messages m where m.inquiry_id = q.id) c
   order by q.status = 'done', q.updated_at desc
   limit 200;
end $$;

-- 문의 하나의 모든 글(오래된 순)
create function public.admin_inquiry(p_id bigint)
returns table (id bigint, from_admin boolean, body text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform public.require_admin();
  return query select m.id, m.from_admin, m.body, m.created_at from public.inquiry_messages m
                where m.inquiry_id = p_id order by m.created_at, m.id;
end $$;

-- 처리 완료 표시(다시 열 수도 있어요)
create function public.admin_set_inquiry_status(p_id bigint, p_status text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  if p_status not in ('open', 'done') then raise exception '알 수 없는 상태예요.'; end if;
  update public.inquiries set status = p_status where id = p_id;
end $$;

revoke execute on function public.admin_inquiries(), public.admin_inquiry(bigint), public.admin_set_inquiry_status(bigint, text) from public, anon;
grant execute on function public.admin_inquiries(), public.admin_inquiry(bigint), public.admin_set_inquiry_status(bigint, text) to authenticated;
