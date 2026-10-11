-- 013: 冊の追加・差し替えの開始と、版の切り替え（ANS-04）の DB の関数。supabase-js にはトランザクションが無いので、
-- 複数の行・表を一度に変える操作を 1 つの関数（1 トランザクション）にする。repository は supabase-js の rpc で呼ぶ

-- API-26 の手順 5。冊（processing、反映済みの版なし）と取り込み中の版を作る。
-- 同じ物件に同じ冊名があれば uq_books_property_name の違反（23505）になり、呼び出し元が E-VALIDATION にする
create function public.start_book_addition(
  p_property_id uuid,
  p_name text,
  p_file_name text,
  p_file_size integer,
  p_page_count integer,
  p_now timestamptz
)
returns table (book_id uuid, version_id uuid)
language plpgsql
volatile
security invoker
set search_path = public, pg_catalog
as $$
declare
  v_book_id uuid;
  v_version_id uuid;
begin
  insert into public.books (property_id, name, status, created_at, updated_at)
  values (p_property_id, p_name, 'processing', p_now, p_now)
  returning id into v_book_id;

  insert into public.book_versions (book_id, status, file_name, file_size, page_count, uploaded_at)
  values (v_book_id, 'processing', p_file_name, p_file_size, p_page_count, p_now)
  returning id into v_version_id;

  return query select v_book_id, v_version_id;
end;
$$;

-- API-27 の手順 3。この冊の取り込み中・失敗の版を消し（ページ・画像も CASCADE）、新しい取り込み中の版を作って
-- 冊を processing にする。反映済みの版（active_version_id）は変えない（反映が終わるまで前の版で回答する）
create function public.start_book_replacement(
  p_book_id uuid,
  p_file_name text,
  p_file_size integer,
  p_page_count integer,
  p_now timestamptz
)
returns uuid
language plpgsql
volatile
security invoker
set search_path = public, pg_catalog
as $$
declare
  v_version_id uuid;
begin
  delete from public.book_versions
  where book_id = p_book_id and status in ('processing', 'failed');

  insert into public.book_versions (book_id, status, file_name, file_size, page_count, uploaded_at)
  values (p_book_id, 'processing', p_file_name, p_file_size, p_page_count, p_now)
  returning id into v_version_id;

  update public.books set status = 'processing', updated_at = p_now where id = p_book_id;

  return v_version_id;
end;
$$;

-- ANS-04 の成功（API-32 の手順 5）。取り込み中の版を反映済みにし、冊が指す版を差し替え、前の反映済みの版を消す
-- （ページ・画像も CASCADE）。取り込み中でなければ何もせず false
create function public.complete_book_version(p_version_id uuid, p_now timestamptz)
returns boolean
language plpgsql
volatile
security invoker
set search_path = public, pg_catalog
as $$
declare
  v_book_id uuid;
  v_previous uuid;
begin
  select v.book_id, b.active_version_id into v_book_id, v_previous
  from public.book_versions v
  join public.books b on b.id = v.book_id
  where v.id = p_version_id and v.status = 'processing'
  for update of v, b;
  if v_book_id is null then
    return false;
  end if;

  update public.book_versions set status = 'active', finished_at = p_now where id = p_version_id;
  update public.books
  set active_version_id = p_version_id, status = 'ready', updated_at = p_now
  where id = v_book_id;
  if v_previous is not null and v_previous <> p_version_id then
    delete from public.book_versions where id = v_previous;
  end if;
  return true;
end;
$$;

-- ANS-04 の失敗（API-32 の failed、API-31 のページの失敗、30 分の打ち切り）。取り込み中の版を失敗にしてページを消し、
-- 冊を failed にする。反映済みの版はそのまま根拠に使い続ける（R-10-5）。取り込み中でなければ何もせず false
create function public.fail_book_version(p_version_id uuid, p_now timestamptz)
returns boolean
language plpgsql
volatile
security invoker
set search_path = public, pg_catalog
as $$
declare
  v_book_id uuid;
begin
  update public.book_versions
  set status = 'failed', finished_at = p_now
  where id = p_version_id and status = 'processing'
  returning book_id into v_book_id;
  if v_book_id is null then
    return false;
  end if;

  delete from public.pages where version_id = p_version_id;
  update public.books set status = 'failed', updated_at = p_now where id = v_book_id;
  return true;
end;
$$;

-- 30 分の打ち切り（API-21・API-23 の手順 2、のちに JOB-01）。uploaded_at が p_before より前の取り込み中の版を
-- すべて失敗にする。p_property_id があればその物件の版だけ。失敗にした版の数を返す
create function public.fail_stale_book_versions(
  p_property_id uuid,
  p_before timestamptz,
  p_now timestamptz
)
returns integer
language plpgsql
volatile
security invoker
set search_path = public, pg_catalog
as $$
declare
  v_id uuid;
  v_count integer := 0;
begin
  for v_id in
    select v.id
    from public.book_versions v
    join public.books b on b.id = v.book_id
    where v.status = 'processing'
      and v.uploaded_at < p_before
      and (p_property_id is null or b.property_id = p_property_id)
  loop
    if public.fail_book_version(v_id, p_now) then
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

-- DB の関数は既定で誰でも実行できるので、公開キーなどからは呼べないようにし、サーバーのキー（service_role）にだけ許す
revoke execute on function public.start_book_addition(uuid, text, text, integer, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.start_book_addition(uuid, text, text, integer, integer, timestamptz) to service_role;
revoke execute on function public.start_book_replacement(uuid, text, integer, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.start_book_replacement(uuid, text, integer, integer, timestamptz) to service_role;
revoke execute on function public.complete_book_version(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.complete_book_version(uuid, timestamptz) to service_role;
revoke execute on function public.fail_book_version(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.fail_book_version(uuid, timestamptz) to service_role;
revoke execute on function public.fail_stale_book_versions(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.fail_stale_book_versions(uuid, timestamptz, timestamptz) to service_role;
