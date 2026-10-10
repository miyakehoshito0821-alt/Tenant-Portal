-- 007: T-11 conversations と T-12 questions（データモデル設計書 §2・§3・§4）
-- T-11.user_id → T-03 と T-12.handoff_id → T-13 の外部キーは、指す表を作るマイグレーション（タスク 17・21）で足す

-- T-11 やりとり（同じ画面にいるあいだの一続きの質問。R-02-4）
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('tenant', 'trial')),
  property_id uuid not null references public.properties (id) on delete restrict,
  tenant_id uuid references public.tenants (id) on delete restrict,
  user_id uuid,
  created_at timestamptz not null default now(),
  last_question_at timestamptz not null default now(),
  -- 質問した主体は種類に応じてちょうど 1 つ（R-11-2）
  constraint ck_conversations_actor check (
    (kind = 'tenant' and tenant_id is not null and user_id is null)
    or (kind = 'trial' and user_id is not null and tenant_id is null)
  )
);

create index ix_conversations_property_created on public.conversations (property_id, created_at);

-- T-12 質問 1 件ごとの記録（R-02-6, ANS-10）
create table public.questions (
  id uuid primary key default gen_random_uuid(),
  -- やりとりを期限で消したら質問も消す（N-08）
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  seq integer not null check (seq >= 1),
  body text not null check (char_length(body) between 1 and 500),
  result text not null check (result in ('answered', 'no_evidence', 'refused', 'timeout', 'failed')),
  answer text,
  sources jsonb not null default '[]' check (jsonb_typeof(sources) = 'array'),
  elapsed_ms integer not null check (elapsed_ms >= 0),
  unresolved_at timestamptz,
  handoff_id uuid,
  created_at timestamptz not null default now(),
  constraint uq_questions_conversation_seq unique (conversation_id, seq),
  constraint ck_questions_answer check ((result = 'answered') = (answer is not null)),
  -- 「解決しなかった」は回答した質問にだけ付く（R-04-1）
  constraint ck_questions_unresolved check (unresolved_at is null or result = 'answered'),
  -- 「引き継がれた」は根拠なし・断り・解決しなかった質問にだけ付く（R-05-8）
  constraint ck_questions_handoff check (
    handoff_id is null or result in ('no_evidence', 'refused') or unresolved_at is not null
  )
);

-- 答えられなかった質問だけを新しい順に（API-15, API-16）
create index ix_questions_unanswered on public.questions (created_at desc)
  where result in ('no_evidence', 'refused') or unresolved_at is not null or handoff_id is not null;
create index ix_questions_handoff on public.questions (handoff_id);

alter table public.conversations enable row level security;
alter table public.questions enable row level security;
