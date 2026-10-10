-- 008: T-03 users と T-04 staff_sessions（データモデル設計書 §2・§3・§4）。
-- 007 で先送りした T-11.user_id → T-03 の外部キーもここで足す

-- T-03 職員 1 人 1 アカウントと権限（F-12）
create table public.users (
  id uuid primary key default gen_random_uuid(),
  -- 比較は小文字にそろえて行う（uq_users_email）
  email text not null,
  name text not null check (char_length(name) between 1 and 50),
  -- Argon2id の PHC 形式（API・IPO 契約「認証」）
  password_hash text not null,
  -- 認証アプリの秘密鍵を AES-256-GCM で暗号化した値。NULL は未登録（初回ログインで S-14 に進む）
  totp_secret_enc text,
  is_inquiry boolean not null default false,
  is_maintainer boolean not null default false,
  status text not null default 'active' check (status in ('active', 'inactive')),
  login_fail_count integer not null default 0 check (login_fail_count >= 0),
  login_locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- どちらの権限も持たない職員は作れない（Q7）
  constraint ck_users_has_role check (is_inquiry or is_maintainer)
);

-- 1 人 1 アカウント（R-12-1）。ログインはこの式で探す（API-08）
create unique index uq_users_email on public.users (lower(email));

-- T-04 職員のログイン状態（パスワード確認済みでワンタイムコード待ち / ログイン済み。R-12-2, R-12-4）
create table public.staff_sessions (
  id uuid primary key default gen_random_uuid(),
  -- Cookie に入れるランダムな値の SHA-256（16 進）。値そのものは持たない
  token_hash text not null,
  -- 職員を消したらセッションも消す
  user_id uuid not null references public.users (id) on delete cascade,
  stage text not null default 'pending_mfa' check (stage in ('pending_mfa', 'active')),
  created_at timestamptz not null default now(),
  authenticated_at timestamptz,
  last_active_at timestamptz not null default now(),
  -- S-14 で表示中の、まだ確定していない秘密鍵（AES-256-GCM）。API-11 で T-03 に移して消す
  pending_totp_secret_enc text,
  constraint uq_staff_sessions_token_hash unique (token_hash),
  constraint ck_staff_sessions_authenticated check ((stage = 'active') = (authenticated_at is not null)),
  constraint ck_staff_sessions_pending_secret check (pending_totp_secret_enc is null or stage = 'pending_mfa')
);

-- 試し質問をした職員（T-11.user_id）。職員は消さない（無効化する）ので RESTRICT
alter table public.conversations
  add constraint fk_conversations_user
  foreign key (user_id) references public.users (id) on delete restrict;

alter table public.users enable row level security;
alter table public.staff_sessions enable row level security;
