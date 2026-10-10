-- 003: T-01 properties と T-02 tenants（データモデル設計書 §2・§3・§4）

-- T-01 物件と、安全制約の断りに出す連絡先（F-09, R-09-1, R-03-3）
create table public.properties (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 100),
  emergency_name text not null check (char_length(emergency_name) between 1 and 100),
  -- 電話番号は数字とハイフンだけで、ハイフンを除いた数字が 10〜11 桁（API・IPO 契約「共通の入力規則」）
  emergency_tel text not null check (
    emergency_tel ~ '^[0-9-]+$'
    and char_length(replace(emergency_tel, '-', '')) between 10 and 11
  ),
  office_name text not null check (char_length(office_name) between 1 and 100),
  office_tel text not null check (
    office_tel ~ '^[0-9-]+$'
    and char_length(replace(office_tel, '-', '')) between 10 and 11
  ),
  status text not null default 'active' check (status in ('active', 'inactive')),
  deactivated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ck_properties_deactivated check ((status = 'inactive') = (deactivated_at is not null))
);

-- T-02 テナントとテナントコード（F-08, F-01, R-08-1, R-08-2）
create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  -- 物件は消さない（無効化）。誤って消すとテナントと履歴を失うので RESTRICT
  property_id uuid not null references public.properties (id) on delete restrict,
  name text not null check (char_length(name) between 1 and 100),
  code_hmac text not null,
  code_version integer not null default 1 check (code_version >= 1),
  code_issued_at timestamptz not null default now(),
  status text not null default 'active' check (status in ('active', 'inactive')),
  deactivated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_tenants_code_hmac unique (code_hmac),
  constraint ck_tenants_deactivated check ((status = 'inactive') = (deactivated_at is not null))
);

-- T-02 の (code_hmac) は uq_tenants_code_hmac の一意索引が兼ねる（API-01）
create index ix_tenants_property_name on public.tenants (property_id, name);

alter table public.properties enable row level security;
alter table public.tenants enable row level security;
