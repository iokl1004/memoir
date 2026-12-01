-- 의미 검색을 빼요(2026-12-01, 써 보니 별로라 사용자 결정). 18번에서 만든 표와 함수, pgvector를 지워요.
drop function if exists public.related_memos(bigint, int);
drop function if exists public.match_memos(extensions.vector, int);
drop table if exists public.memo_embeddings;
drop extension if exists vector;
