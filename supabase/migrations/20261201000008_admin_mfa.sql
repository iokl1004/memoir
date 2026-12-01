-- 관리자 화면 2차 보안: 관리자 함수는 인증 앱(TOTP) 2단계 로그인(aal2)을 마친 토큰에서만 돌아요.
-- 패스워드가 새어도 관리자 휴대폰의 인증 앱 없이는 회원 목록을 볼 수 없어요.
-- 일반 메모 화면은 그대로 패스워드만으로 써요(aal1).

create or replace function public.require_admin()
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.admins where user_id = (select auth.uid())) then
    raise exception '관리자만 볼 수 있어요.' using errcode = '42501';
  end if;
  -- 화면은 hint 'aal2'를 보고 인증 앱 코드 입력 화면을 보여줘요.
  if coalesce((select auth.jwt()) ->> 'aal', '') <> 'aal2' then
    raise exception '인증 앱 코드로 한 번 더 확인해야 해요.' using errcode = '42501', hint = 'aal2';
  end if;
end $$;

-- pg_database_size()가 VOLATILE이라 STABLE 표시가 맞지 않았어요(db lint 경고).
alter function public.admin_stats() volatile;
