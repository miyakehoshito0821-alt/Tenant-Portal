-- 006: ANS-06 根拠ページの検索の関数（回答生成の方式 ANS-06・D-3・D-9）
-- PostgREST は PGroonga の演算子を扱えないので、repository は supabase-js の rpc でこの関数を呼ぶ

create function public.search_pages(p_property_id uuid, p_keywords text[], p_limit integer)
returns table (book_id uuid, book_name text, version_id uuid, page_number integer, body text)
language sql
stable
security invoker
-- PGroonga の演算子と関数は extensions スキーマにある
set search_path = public, extensions, pg_catalog
-- PGroonga の関連度（pgroonga_score）はインデックスを使ったときだけ付く。ページが少ないと
-- 順に読む方式が選ばれて関連度が 0 になるので、この関数の中に限って順に読む方式を止める
set enable_seqscan = off
as $$
  with q as (
    -- 検索語ごとに検索文の記号をエスケープし、OR でつなぐ（どれかの検索語に当たるページ）
    select string_agg('(' || pgroonga_query_escape(k) || ')', ' OR ') as query
    from unnest(p_keywords) as k
    where btrim(k) <> ''
  )
  select b.id, b.name, p.version_id, p.page_number, p.body
  from q
  join public.pages p on q.query is not null
  -- 反映済みの版（books.active_version_id）のページだけ。差し替え中は前の版（R-02-5）
  join public.books b on b.active_version_id = p.version_id
  join public.properties pr on pr.id = b.property_id
  where pr.id = p_property_id
    and pr.status = 'active'
    and (array[p.body] || p.queries) &@~ q.query
  order by pgroonga_score(p.tableoid, p.ctid) desc, b.name, p.page_number
  limit p_limit
$$;

-- DB の関数は既定で誰でも実行できるので、公開キーなどからは呼べないようにし、サーバーのキー（service_role）にだけ許す
revoke execute on function public.search_pages(uuid, text[], integer) from public, anon, authenticated;
grant execute on function public.search_pages(uuid, text[], integer) to service_role;
