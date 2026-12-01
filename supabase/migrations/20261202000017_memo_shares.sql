-- 읽기 전용 공유 링크: 메모 주인이 링크를 만들면, 링크를 가진 사람은 로그인 없이 그 메모를 볼 수 있어요.
-- 링크는 /s#m=<메모 번호>&k=<열쇠>예요. 열쇠는 # 뒤라 서버 기록에 남지 않아요.
-- 보는 쪽은 shared-memo 함수(관리자 키)가 열쇠를 확인하고 내용과 그림 주소를 줘요. 이 표는 주인만 읽고 써요.
-- 링크를 끄면(줄을 지우면) 바로 못 봐요. 다시 켜면 새 열쇠가 생겨서 예전 링크는 계속 막혀요.
-- 메모가 휴지통에 있으면 함수가 보여 주지 않고, 완전히 지우면 줄도 함께 지워져요.

create table public.memo_shares (
  memo_id     bigint      primary key references public.memos on delete cascade,
  user_id     uuid        not null default auth.uid() references auth.users on delete cascade,
  key         text        not null default encode(extensions.gen_random_bytes(32), 'hex'),
  created_at  timestamptz not null default now()
);

alter table public.memo_shares enable row level security;

-- 내 메모만 공유할 수 있어요(메모 번호만 알면 남의 메모를 걸 수 있으니 주인을 함께 확인해요).
create policy "내 공유 링크" on public.memo_shares for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.memos m where m.id = memo_id and m.user_id = (select auth.uid()))
  );

-- 열쇠는 서버가 만들어요. 화면은 메모 번호만 넣어요(기본으로 열린 권한을 먼저 닫아요).
revoke all on public.memo_shares from public, anon, authenticated;
grant select, delete on public.memo_shares to authenticated;
grant insert (memo_id) on public.memo_shares to authenticated;
grant all on public.memo_shares to service_role;
