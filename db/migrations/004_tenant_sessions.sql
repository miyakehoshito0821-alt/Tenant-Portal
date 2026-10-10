-- 004: T-05 tenant_sessions と T-06 code_attempts（データモデル設計書 §3・§4）

-- T-05 テナントの入場状態（ブラウザ 1 つにつき 1 行。R-01-4, R-01-5）
create table public.tenant_sessions (
  id uuid primary key default gen_random_uuid(),
  -- Cookie に入れるランダムな値の SHA-256（16 進）。値そのものは持たない
  token_hash text not null,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  code_version integer not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint uq_tenant_sessions_token_hash unique (token_hash),
  constraint ck_tenant_sessions_expires check (expires_at = created_at + interval '90 days')
);

-- T-06 テナントコードの入力誤り（接続元ごと。R-01-3）
create table public.code_attempts (
  ip inet primary key,
  fail_count integer not null default 0 check (fail_count >= 0),
  locked_until timestamptz,
  last_failed_at timestamptz not null default now()
);

alter table public.tenant_sessions enable row level security;
alter table public.code_attempts enable row level security;
