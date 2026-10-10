-- 012: T-13 handoffs（データモデル設計書 §2・§3・§4）。007 で先送りした T-12.handoff_id → T-13 の外部キーと、
-- API-07 の手順 6（T-13 の記録と質問への「引き継がれた」）を 1 トランザクションで行う DB の関数もここで足す

-- T-13 テナントからの引き継ぎと連絡先（F-05, F-06, ADR-003）
create table public.handoffs (
  id uuid primary key default gen_random_uuid(),
  -- やりとりと一緒に期限で消す
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete restrict,
  property_id uuid not null references public.properties (id) on delete restrict,
  callback text not null check (callback in ('tel', 'mail')),
  contact_name text check (char_length(contact_name) between 1 and 50),
  contact_dept text check (char_length(contact_dept) between 1 and 50),
  -- 数字とハイフンだけで、数字が 10〜11 桁（R-05-3）
  contact_tel text check (
    contact_tel ~ '^[0-9-]+$'
    and char_length(replace(contact_tel, '-', '')) between 10 and 11
  ),
  contact_email text check (char_length(contact_email) <= 254),
  contact_purged_at timestamptz,
  created_at timestamptz not null default now(),
  -- 1 つのやりとりの引き継ぎは 1 回だけ（S-02 の二重送信なし）
  constraint uq_handoffs_conversation unique (conversation_id),
  -- 連絡先があるあいだは R-05-2〜R-05-4 を満たす
  constraint ck_handoffs_contact check (
    contact_purged_at is not null
    or (
      contact_name is not null
      and (contact_tel is not null or contact_email is not null)
      and (callback <> 'tel' or contact_tel is not null)
      and (callback <> 'mail' or contact_email is not null)
    )
  ),
  -- 消したあとは 4 列とも空（N-08）
  constraint ck_handoffs_purged check (
    contact_purged_at is null
    or (contact_name is null and contact_dept is null and contact_tel is null and contact_email is null)
  )
);

-- 引き継ぎの一覧（新しい順、物件で絞る。API-13）
create index ix_handoffs_created on public.handoffs (created_at desc);
create index ix_handoffs_property_created on public.handoffs (property_id, created_at desc);

-- 「引き継がれた」の印（R-05-8）。引き継ぎだけが先に消えても質問は残す
alter table public.questions
  add constraint fk_questions_handoff
  foreign key (handoff_id) references public.handoffs (id) on delete set null;

alter table public.handoffs enable row level security;

-- API-07 の手順 6。T-13 に書き、引き継いだ時点までの根拠なし・断り・解決しなかった質問に handoff_id を付ける。
-- 同じやりとりがすでに引き継がれていれば何も書かず、その引き継ぎの ID と created = false を返す
create function public.create_handoff(
  p_conversation_id uuid,
  p_tenant_id uuid,
  p_property_id uuid,
  p_callback text,
  p_name text,
  p_dept text,
  p_tel text,
  p_email text,
  p_now timestamptz
)
returns table (handoff_id uuid, created boolean)
language plpgsql
volatile
security invoker
set search_path = public, pg_catalog
as $$
declare
  v_id uuid;
begin
  insert into public.handoffs (
    conversation_id, tenant_id, property_id, callback,
    contact_name, contact_dept, contact_tel, contact_email, created_at
  )
  values (
    p_conversation_id, p_tenant_id, p_property_id, p_callback,
    p_name, p_dept, p_tel, p_email, p_now
  )
  on conflict (conversation_id) do nothing
  returning id into v_id;

  if v_id is null then
    return query
      select h.id, false from public.handoffs h where h.conversation_id = p_conversation_id;
    return;
  end if;

  update public.questions q
  set handoff_id = v_id
  where q.conversation_id = p_conversation_id
    and q.handoff_id is null
    and (q.result in ('no_evidence', 'refused') or q.unresolved_at is not null);

  return query select v_id, true;
end;
$$;

-- DB の関数は既定で誰でも実行できるので、公開キーなどからは呼べないようにし、サーバーのキー（service_role）にだけ許す
revoke execute on function public.create_handoff(uuid, uuid, uuid, text, text, text, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.create_handoff(uuid, uuid, uuid, text, text, text, text, text, timestamptz)
  to service_role;
