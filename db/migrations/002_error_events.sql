-- 002: T-15 error_events（データモデル設計書 §3・§4、インフラ・実行環境設計書 §7）

create table public.error_events (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  request_id text not null check (char_length(request_id) between 1 and 64),
  operation text not null check (char_length(operation) between 1 and 32),
  code text not null check (code in ('E-INTERNAL', 'E-UPSTREAM', 'E-MAIL-FAILED', 'E-JOB-FAILED')),
  message text not null check (char_length(message) between 1 and 500)
);

create index ix_error_events_occurred_at on public.error_events (occurred_at);

alter table public.error_events enable row level security;
