-- 005: T-07 books・T-08 book_versions・T-09 pages・T-10 page_images（データモデル設計書 §2・§3・§4）

-- T-07 冊（物件に登録したマニュアル PDF 1 つ）と反映状態（F-10）
create table public.books (
  id uuid primary key default gen_random_uuid(),
  -- 物件は消さない（無効化）ので RESTRICT
  property_id uuid not null references public.properties (id) on delete restrict,
  name text not null check (char_length(name) between 1 and 100),
  active_version_id uuid,
  status text not null default 'processing' check (status in ('processing', 'ready', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_books_property_name unique (property_id, name)
);

-- T-08 冊の版（追加・差し替えのたびに 1 つ。R-10-4, R-10-5）
create table public.book_versions (
  id uuid primary key default gen_random_uuid(),
  -- 冊を削除したら全版を消す（R-10-6）
  book_id uuid not null references public.books (id) on delete cascade,
  status text not null default 'processing' check (status in ('processing', 'active', 'failed')),
  file_name text not null check (char_length(file_name) between 1 and 255),
  file_size integer not null check (file_size between 1 and 52428800),
  page_count integer not null check (page_count between 1 and 150),
  uploaded_at timestamptz not null default now(),
  finished_at timestamptz,
  constraint ck_book_versions_finished check ((status = 'processing') = (finished_at is null))
);

-- 反映済みの版を指す。版が消えたら「反映済みの版なし」（T-08 → T-07 は SET NULL）
alter table public.books
  add constraint fk_books_active_version
  foreign key (active_version_id) references public.book_versions (id) on delete set null;

-- T-09 版のページごとの本文テキストと、検索用の言い換え・キーワード（ANS-03, D-2）
create table public.pages (
  id uuid primary key default gen_random_uuid(),
  -- 版を消したらページも消す（Q5）
  version_id uuid not null references public.book_versions (id) on delete cascade,
  page_number integer not null check (page_number >= 1),
  body text not null,
  queries text[] not null default '{}' check (cardinality(queries) <= 20),
  created_at timestamptz not null default now(),
  constraint uq_pages_version_page unique (version_id, page_number)
);

-- 本文と言い換え・キーワードの両方を全文検索の対象にする（ANS-06, D-3）。
-- 検索の SQL は同じ式 (ARRAY[body] || queries) &@~ '…' で書く（式が一致しないとインデックスを使わない）
create index ix_pages_search on public.pages
  using pgroonga ((array[body] || queries));

-- T-10 ページの画像（WebP、幅 1,200px。D-4, Q10）
create table public.page_images (
  -- ページと画像は一緒に消える（Q10）
  page_id uuid primary key references public.pages (id) on delete cascade,
  webp bytea not null,
  width integer not null check (width = 1200),
  height integer not null check (height >= 1)
);

alter table public.books enable row level security;
alter table public.book_versions enable row level security;
alter table public.pages enable row level security;
alter table public.page_images enable row level security;
