-- 009: 職員ログイン（API-08・API-09）の DB の関数。repository は supabase-js の rpc で呼ぶ

-- T-03 をメールアドレスで探す。大文字と小文字を区別しない（uq_users_email の式 lower(email) を使う）。
-- PostgREST の ilike ではメールアドレスの _ や * がワイルドカードになるので、関数にする
create function public.find_user_by_email(p_email text)
returns table (
  id uuid,
  name text,
  password_hash text,
  totp_secret_enc text,
  is_inquiry boolean,
  is_maintainer boolean,
  status text,
  login_locked_until timestamptz
)
language sql
stable
security invoker
set search_path = public, pg_catalog
as $$
  select u.id, u.name, u.password_hash, u.totp_secret_enc, u.is_inquiry, u.is_maintainer,
         u.status, u.login_locked_until
  from public.users u
  where lower(u.email) = lower(p_email)
$$;

-- パスワードかワンタイムコードの誤りを 1 回数える（R-12-7）。5 回目なら回数を 0 に戻して 15 分の受付停止を書き、
-- 解除時刻を返す（まだ 5 回に届かなければ null）。同時に誤っても数え漏れないよう、1 つの UPDATE で行う
create function public.record_login_failure(p_user_id uuid, p_now timestamptz)
returns timestamptz
language sql
volatile
security invoker
set search_path = public, pg_catalog
as $$
  update public.users
  set login_fail_count = case when login_fail_count + 1 >= 5 then 0 else login_fail_count + 1 end,
      login_locked_until = case when login_fail_count + 1 >= 5
                                then p_now + interval '15 minutes'
                                else login_locked_until end,
      updated_at = p_now
  where id = p_user_id
  returning case when login_fail_count = 0 then login_locked_until end
$$;

-- DB の関数は既定で誰でも実行できるので、公開キーなどからは呼べないようにし、サーバーのキー（service_role）にだけ許す
revoke execute on function public.find_user_by_email(text) from public, anon, authenticated;
grant execute on function public.find_user_by_email(text) to service_role;
revoke execute on function public.record_login_failure(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.record_login_failure(uuid, timestamptz) to service_role;
