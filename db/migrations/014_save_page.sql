-- 014: ページの受け取り（API-31 の手順 4）の DB の関数。T-09 と T-10 を 1 つのトランザクションで上書きする

-- 版が取り込み中なら、ページ（本文と言い換え・キーワードは空。ANS-03 のあとで書く）と画像を上書きで書き、
-- ページの ID を返す。取り込み中でなければ（反映済み・失敗・無い）何も書かずに null。
-- 版の行を for share で押さえ、同時に走る fail_book_version・complete_book_version と順番にする。
-- 画像は base64 の文字列で受け取る（PostgREST の JSON で bytea を hex で送るより小さい）
create function public.save_page(
  p_version_id uuid,
  p_page_number integer,
  p_webp_base64 text,
  p_width integer,
  p_height integer
)
returns uuid
language plpgsql
volatile
security invoker
set search_path = public, pg_catalog
as $$
declare
  v_status text;
  v_page_id uuid;
begin
  select status into v_status from public.book_versions where id = p_version_id for share;
  if v_status is distinct from 'processing' then
    return null;
  end if;

  insert into public.pages (version_id, page_number, body, queries)
  values (p_version_id, p_page_number, '', '{}')
  on conflict (version_id, page_number) do update set body = '', queries = '{}'
  returning id into v_page_id;

  insert into public.page_images (page_id, webp, width, height)
  values (v_page_id, decode(p_webp_base64, 'base64'), p_width, p_height)
  on conflict (page_id) do update
    set webp = excluded.webp, width = excluded.width, height = excluded.height;

  return v_page_id;
end;
$$;

-- DB の関数は既定で誰でも実行できるので、公開キーなどからは呼べないようにし、サーバーのキー（service_role）にだけ許す
revoke execute on function public.save_page(uuid, integer, text, integer, integer) from public, anon, authenticated;
grant execute on function public.save_page(uuid, integer, text, integer, integer) to service_role;
