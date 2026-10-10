-- 011: API-10 の手順 2 の DB の関数。表示中の鍵が無ければ書き、今の鍵を返す（1 つの文で行う）。
-- Next.js は Server Component の描画の中の同じ GET の fetch をメモ化するので、supabase-js で書いてから
-- 読み直すと、書く前の結果（鍵なし）が返る。rpc（POST）で書くことと読むことを 1 回にする（タスク 20 で補足）
create function public.ensure_pending_totp_secret(p_session_id uuid, p_secret_enc text)
returns text
language plpgsql
volatile
security invoker
set search_path = public, pg_catalog
as $$
declare
  v_secret text;
begin
  -- 同時に呼ばれても、先に書かれた鍵が残る
  update public.staff_sessions
  set pending_totp_secret_enc = p_secret_enc
  where id = p_session_id and stage = 'pending_mfa' and pending_totp_secret_enc is null;

  select pending_totp_secret_enc into v_secret
  from public.staff_sessions
  where id = p_session_id and stage = 'pending_mfa';
  return v_secret;
end;
$$;

-- DB の関数は既定で誰でも実行できるので、公開キーなどからは呼べないようにし、サーバーのキー（service_role）にだけ許す
revoke execute on function public.ensure_pending_totp_secret(uuid, text) from public, anon, authenticated;
grant execute on function public.ensure_pending_totp_secret(uuid, text) to service_role;
