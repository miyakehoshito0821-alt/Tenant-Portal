-- 001: 拡張と T-14 notices（データモデル設計書 §3・§4・§7）

-- pgroonga は日本語の全文検索（ANS-06）、pgcrypto は gen_random_uuid()。Supabase では extensions スキーマに置く
create extension if not exists pgroonga with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- T-14 計画停止の告知（N-02, S5, API-29, API-33）
create table public.notices (
  id uuid primary key default gen_random_uuid(),
  message text not null check (char_length(message) between 1 and 200),
  show_from timestamptz not null,
  show_until timestamptz not null,
  created_at timestamptz not null default now(),
  constraint ck_notices_period check (show_until > show_from)
);

create index ix_notices_period on public.notices (show_from, show_until);

-- 全テーブルで RLS を有効にし、ポリシーは作らない。公開キーからは読み書きできない（データモデル設計書 アクセスの経路）
alter table public.notices enable row level security;
