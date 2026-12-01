-- 새 메모가 두 개 생기지 않게 해요.
-- 새 메모를 저장하다 응답을 받기 전에 연결이 끊기면, 화면은 다시 연결된 뒤 같은 저장을 한 번 더 보내요.
-- 화면이 새 메모마다 정한 번호(client_key, 기기에서 만든 임시 번호)를 함께 보내고,
-- 서버는 같은 번호의 메모가 이미 있으면 새로 만들지 않고 그 메모를 고쳐요.

alter table public.memos add column client_key bigint;
create unique index memos_user_client_key on public.memos (user_id, client_key);

drop function public.save_memo(bigint, bigint, text, text, text);
create function public.save_memo(p_id bigint, p_section_id bigint, p_title text, p_html text, p_text text,
                                 p_client_key bigint default null)
returns public.memos
language plpgsql set search_path = '' as $$
declare
  row public.memos;
  section bigint := coalesce(p_section_id, (select id from public.sections where is_default));
begin
  if not exists (select 1 from public.sections where id = section) then
    raise exception '섹션을 찾을 수 없어요.';
  end if;
  if length(coalesce(p_text, '')) > 20000 then
    raise exception '본문은 20,000자까지 쓸 수 있어요.';
  end if;
  if length(coalesce(p_title, '')) > 100 then
    raise exception '제목은 100자까지 쓸 수 있어요.';
  end if;

  if p_id is null then
    insert into public.memos (section_id, position, title, content, content_html, client_key)
    values (section, coalesce((select min(position) from public.memos), 0) - 1024,
            coalesce(p_title, ''), coalesce(p_text, ''), p_html, p_client_key)
    on conflict (user_id, client_key) do update
       set section_id = excluded.section_id, title = excluded.title, content = excluded.content,
           content_html = excluded.content_html, updated_at = now(), deleted_at = null
    returning * into row;
  else
    update public.memos
       set section_id = section, title = coalesce(p_title, ''), content = coalesce(p_text, ''),
           content_html = p_html, updated_at = now(), deleted_at = null
     where id = p_id
    returning * into row;
    if row.id is null then
      raise exception '메모를 찾을 수 없어요.';
    end if;
  end if;
  perform public.sync_memo_images(row.id, p_html);
  return row;
end $$;
revoke execute on function public.save_memo(bigint, bigint, text, text, text, bigint) from public, anon;
grant execute on function public.save_memo(bigint, bigint, text, text, text, bigint) to authenticated;
