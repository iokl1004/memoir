-- 비회원 문의 링크: 가입하지 않은 사람이 메일의 링크로 자기 문의 대화를 보고 이어서 써요.
-- 링크에는 문의마다 만든 길고 무작위인 열쇠가 들어가요. 열쇠는 함수(관리자 키)만 읽고 비교해요.
-- (메일 링크에 다시 넣어야 해서 원래 값으로 둬요. 표는 회원에게도 열쇠 칸을 보여 주지 않아요.)

alter table public.inquiries add column guest_key text;

-- 회원은 자기 문의를 읽을 수 있지만(마이그레이션 13), 열쇠 칸은 읽지 못하게 칸 단위로 권한을 다시 줘요.
revoke select on public.inquiries from authenticated;
grant select (id, user_id, email, status, created_at, updated_at) on public.inquiries to authenticated;
