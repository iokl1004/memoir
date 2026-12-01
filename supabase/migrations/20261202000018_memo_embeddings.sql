-- 의미 검색: 메모의 뜻을 숫자 384개(임베딩)로 바꿔 두고, 검색어와 뜻이 가까운 메모를 찾아요.
-- 임베딩은 사용자 기기의 브라우저가 다국어 모델(multilingual-e5-small)로 만들어 올려요. 메모 내용은 외부 AI 회사로 가지 않아요.
-- 여기에는 숫자만 있고, 주인만 읽고 써요(RLS). 휴지통에 있는 메모는 찾지 않고, 메모를 완전히 지우면 함께 지워져요.
-- source_hash: 임베딩을 만든 제목·본문의 해시. 메모가 바뀌면 화면이 다시 만들어 올려요.

create extension if not exists vector with schema extensions;

create table public.memo_embeddings (
  memo_id      bigint      primary key references public.memos on delete cascade,
  user_id      uuid        not null default auth.uid() references auth.users on delete cascade,
  embedding    extensions.vector(384) not null,
  source_hash  text        not null check (length(source_hash) <= 64),
  updated_at   timestamptz not null default now()
);
-- 근사 색인(HNSW)은 쓰지 않아요. 색인은 모든 사람의 벡터에서 가까운 것 몇십 개만 꺼낸 뒤 "내 것"을 거르기 때문에,
-- 사람이 많아지면 내 메모가 빠질 수 있어요. 한 사람의 메모는 많아야 수천 개라 내 줄만 모두 비교(정확 검색)해도 빨라요.
create index memo_embeddings_user on public.memo_embeddings (user_id);

alter table public.memo_embeddings enable row level security;
create policy "내 임베딩" on public.memo_embeddings for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.memos m where m.id = memo_id and m.user_id = (select auth.uid()))
  );
revoke all on public.memo_embeddings from public, anon, authenticated;
grant select, insert, update, delete on public.memo_embeddings to authenticated;
grant all on public.memo_embeddings to service_role;

-- 검색어 임베딩과 뜻이 가까운 내 메모. score는 코사인 유사도(1에 가까울수록 비슷해요).
create function public.match_memos(p_embedding extensions.vector(384), p_count int default 10)
returns table (memo_id bigint, score float8)
language sql stable set search_path = '' as $$
  select e.memo_id, 1 - (e.embedding operator(extensions.<=>) p_embedding)
    from public.memo_embeddings e
    join public.memos m on m.id = e.memo_id and m.deleted_at is null
   where e.user_id = (select auth.uid())
   order by e.embedding operator(extensions.<=>) p_embedding
   limit least(greatest(p_count, 1), 50)
$$;

-- 이 메모와 뜻이 가까운 다른 내 메모. 모델 없이 저장된 임베딩만 써요.
create function public.related_memos(p_id bigint, p_count int default 3)
returns table (memo_id bigint, score float8)
language sql stable set search_path = '' as $$
  select r.memo_id, r.score
    from public.memo_embeddings me
   cross join lateral public.match_memos(me.embedding, p_count + 1) r
   where me.memo_id = p_id and r.memo_id <> p_id
   limit least(greatest(p_count, 1), 20)
$$;

revoke execute on function public.match_memos(extensions.vector, int), public.related_memos(bigint, int) from public, anon;
grant execute on function public.match_memos(extensions.vector, int), public.related_memos(bigint, int) to authenticated;
