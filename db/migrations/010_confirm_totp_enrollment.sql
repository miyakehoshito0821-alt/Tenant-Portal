-- 010: API-11 認証アプリの登録の確定の DB の関数。supabase-js にはトランザクションが無いので、
-- T-03 と T-04 の更新を 1 つの関数（1 トランザクション）で行う。repository は supabase-js の rpc で呼ぶ

-- T-04 の表示中の鍵を T-03 に移し、誤りの回数を 0 にし、T-04 を active にして表示中の鍵を消す。
-- コード待ちで表示中の鍵があるセッションでなければ何もせず false を返す
create function public.confirm_totp_enrollment(p_session_id uuid, p_now timestamptz)
returns boolean
language plpgsql
volatile
security invoker
set search_path = public, pg_catalog
as $$
declare
  v_user_id uuid;
  v_secret text;
begin
  select s.user_id, s.pending_totp_secret_enc into v_user_id, v_secret
  from public.staff_sessions s
  where s.id = p_session_id and s.stage = 'pending_mfa'
  for update;
  if v_secret is null then
    return false;
  end if;

  update public.users
  set totp_secret_enc = v_secret, login_fail_count = 0, updated_at = p_now
  where id = v_user_id;

  update public.staff_sessions
  set stage = 'active', authenticated_at = p_now, last_active_at = p_now, pending_totp_secret_enc = null
  where id = p_session_id;

  return true;
end;
$$;

-- DB の関数は既定で誰でも実行できるので、公開キーなどからは呼べないようにし、サーバーのキー（service_role）にだけ許す
revoke execute on function public.confirm_totp_enrollment(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.confirm_totp_enrollment(uuid, timestamptz) to service_role;
