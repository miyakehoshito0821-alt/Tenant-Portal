# Tasks: Tenant-Portal

計画は `tasks/plan.md`。spec は `SPEC.md`、設計は `docs/design/`（凍結済み）。

**すべてのタスクに共通の完了条件**
- 名指しした ID の設計書を開いて作る。設計書と違う形にしない。設計書で決まっていないことに当たったら止めて `/bootcamp-design` に戻る
- TC- のテストを先に書いて失敗を確かめてから実装する。テスト名に TC- の ID を入れる
- コミット前の検査（`npx prettier --check .` / `npm run lint` / `npx tsc --noEmit` / `npm test`）がすべて通る
- 画面の文言は画面設計書とモックからそのまま写す。ライブラリの API は公式ドキュメントで確かめ、URL をコミットメッセージに残す
- コミットメッセージにタスク番号と ID を書く

---

## Phase 1: 土台と外部サービスへの最初の接続

### - [x] タスク 1: 土台を作る（create-next-app、版の選定、検査の道具）

**説明:** `create-next-app@latest` に `--eslint` を付けて、TypeScript（strict）・App Router・Tailwind CSS v4・`src/` 構成で初期化する。それ以外の依存は、入れる時点のレジストリと公式のリリース情報で版を選ぶ。Prettier、Vitest（単体: jsdom・`tests/unit/`、結合: node・ファイルを並列にしない・`tests/integration/`）、React Testing Library、tsx、dotenv を入れ、SPEC.md の npm スクリプト（`lint`・`test`・`test:unit`・`test:integration`・`build`・`dev`）を用意する。凍結したモックを `.prettierignore` と `eslint.config.mjs` の ignores に入れる。`vercel.json` に `regions: ["hnd1"]` を書く。選んだ版を要求定義書 §6「選定した版」に書き、索引 §5 に 1 行足す。

**受入基準:**
- [x] 4 つの検査と `npm run build` が通る（中身のない単体テスト 1 本と結合テスト 1 本で、2 つの Vitest の設定が動くことを確かめる）
- [x] `npx prettier --check .` が `docs/design/mocks/screens.html` を見ない。`git diff mock-agreed -- docs/design/mocks/` が空
- [x] 要求定義書 §6「選定した版」がロックファイルの版と一致し、索引 §5 に行がある。`.env.local` が `.gitignore` に入っている

**確かめ方:**
- [x] `npx prettier --check .` / `npm run lint` / `npx tsc --noEmit` / `npm test` / `npm run build`
- [x] `npm run dev` をバックグラウンドで起動し、`curl -s -o /dev/null -w "%{http_code}" http://localhost:3000` が 200、そのあと止める

**依存:** なし
**設計の参照:** 要求定義書 §6（技術前提・実装上の注意・版の方針）、SPEC.md Commands・Project Structure、インフラ・実行環境設計書 §3（関数の地域）
**触るファイル:** `package.json`, `package-lock.json`, `tsconfig.json`, `eslint.config.mjs`, `.prettierrc`, `.prettierignore`, `vitest.config.ts`（単体・結合の 2 つ）, `vercel.json`, `.gitignore`, `docs/design/01-request.md`, `docs/design/README.md`
**大きさ:** L（初期化で生成されるファイルが多い。手で書くのは設定だけ）

### - [x] タスク 2: Supabase への最初の接続、マイグレーションの仕組み、死活監視（API-33）

**説明:** `db/migrations/` の連番 SQL を名前順に流し、適用済みを記録する `scripts/migrate.ts`（`npm run db:migrate`、`pg` で `SUPABASE_DB_URL`、`dotenv` で `.env.local`）を作る。`001_` で拡張（pgroonga・pgcrypto）を有効にし、T-14 notices を作って RLS を有効にする。repository が使う Supabase クライアント（`SUPABASE_SECRET_KEY`、サーバー側だけ）と、結合テストの準備（接続先が本番用なら止める、全テーブルを子から TRUNCATE する、終わったら `db:seed` で入れ直す手順）を作る。`GET /api/health` は T-14 を 1 回読んで 200 `{ "status": "ok" }`（`Cache-Control: no-store`）を返す。

**受入基準:**
- [x] `npm run db:migrate` を検証用 DB に流すと `001_` が適用され、2 回目は何もしない
- [x] TC-64 #1 が通る。TC-67 の T-14 の行（show_until > show_from、message 1〜200 文字）が通る
- [x] 結合テストの準備が、本番用の URL では TRUNCATE する前に止まる

**確かめ方:**
- [x] `npm run test:integration`（`tests/integration/health.test.ts`, `tests/integration/db-constraints.test.ts`）
- [x] 利用者が `.env.local` に 4 つの Supabase の値を入れてから `npm run db:migrate` を流す。`npm run dev` をバックグラウンドで起動して `curl http://localhost:3000/api/health` が 200

**依存:** タスク 1
**設計の参照:** API-33, T-14, データモデル設計書 §7, インフラ・実行環境設計書 §4・§6, 検証設計書 前提環境, TC-64, TC-67, 要求定義書 §6 実装上の注意
**触るファイル:** `scripts/migrate.ts`, `db/migrations/001_init.sql`, `src/domain/repositories/db.ts`, `src/domain/repositories/notices.ts`, `src/domain/services/health.ts`, `src/app/api/health/route.ts`, `tests/integration/setup.ts`, `tests/integration/health.test.ts`, `tests/integration/db-constraints.test.ts`
**大きさ:** L（外部サービスへの最初の接続。後のタスクはこの上に足すだけ）

### - [x] タスク 3: 共通エラー形式とエラーの記録（T-15）

**説明:** `src/domain/errors.ts` にエラーコード一覧と、画面設計書の文言を 1 か所で定義し、`ActionResult`（`{ ok: true, data }` / `{ ok: false, error: { code, message, fields? } }`）と Route Handler のエラー本文の型を置く。リクエストごとの ID を振り、E-INTERNAL・E-UPSTREAM を返すときに T-15 に書く（個人情報を書かない。書き込みに失敗しても応答を変えない）。`002_` で T-15 error_events を作る。

**受入基準:**
- [x] TC-64 #2: DB の問い合わせが失敗すると 503 E-INTERNAL で、T-15 に operation = API-33 の行が入る。T-15 への書き込みも失敗するときは応答だけ返る
- [x] TC-67 の T-15 の行（code の値、message 1〜500 文字）が通る

**確かめ方:**
- [x] `npm run test:integration`（`tests/integration/health.test.ts`, `tests/integration/db-constraints.test.ts`）

**依存:** タスク 2
**設計の参照:** API・IPO 契約書「共通エラー形式」「エラーコード一覧」, T-15, インフラ・実行環境設計書 §7, TC-64, TC-67（TC-66 はタスク 21 で API-07 に対して確かめる）
**触るファイル:** `src/domain/errors.ts`, `src/domain/request-id.ts`, `db/migrations/002_error_events.sql`, `src/domain/repositories/error-events.ts`, `src/app/api/health/route.ts`, テスト 2 本
**大きさ:** M

### - [x] タスク 4: 見た目の土台と計画停止の告知（C.E-01、API-29）

**説明:** モックの `@theme` と `@layer components` の部品クラスを `src/app/globals.css` に 1 対 1 で写す（`--color-*: initial;` などを含む）。`next/font/google` で BIZ UDPGothic を読み、Lucide を入れる。`<Button variant size>` など部品のコンポーネントを作る。ルートのレイアウトに計画停止の告知帯 C.E-01 を置き、services `getActiveNotices`（API-29）で表示する。

**受入基準:**
- [x] TC-63 #1〜#3 が通る（期間の境界、重なりは show_from 順、DB の失敗では []）
- [x] TC-78 #15 のうち C.E-01 の出し分け（0 件で出ない / 1 件で出る）が通る
- [x] `globals.css` のトークンの値と変数名がモックの `@theme` と一致する

**確かめ方:**
- [x] `npm run test:integration`（`tests/integration/notices.test.ts`）、`npm run test:unit`（`tests/unit/screens/common-layout.test.tsx`）
- [x] 手で: 検証用 DB に告知を 1 行入れ、`npm run dev` でモックの「計画停止の告知を表示する」と見比べる

**依存:** タスク 2
**設計の参照:** 画面設計書 §1 共通レイアウト・§3 デザイントークン・実装への転記, C.E-01, API-29, T-14, モック `docs/design/mocks/screens.html`（共通の部品と C.E-01）, TC-63, TC-78 #15, 見た目の一致 TC-80・TC-87（タスク 36）
**触るファイル:** `src/app/globals.css`, `src/app/layout.tsx`, `src/components/Button.tsx`, `src/components/NoticeBanner.tsx`, `src/domain/services/notices.ts`, テスト 2 本
**大きさ:** M

### - [x] タスク 5: Claude API への最初の呼び出し

**説明:** `@anthropic-ai/sdk` を入れ、回答生成の方式「共通: LLM の呼び出し」どおりの呼び出し口を `src/domain/llm/` に作る（`claude-sonnet-5-5`、Structured Output を Zod のスキーマから作って `messages.parse` で受け、Zod で検証、effort の指定、`stop_reason` が `refusal` なら失敗、打ち切りの時間を引数で受ける）。テスト用の偽物（応答をテストごとに決める）を同じ形で用意する。本物を 1 回呼んで結果を表示する `scripts/check-claude.ts` を作る。書く前に SDK の現行の書き方を公式ドキュメントで確かめる。

**受入基準:**
- [x] 偽物を使った単体テストで、スキーマに合う応答は型つきで返り、合わない応答・refusal・打ち切りは失敗として返る
- [x] `ANTHROPIC_API_KEY` が無いとき、`scripts/check-claude.ts` は呼び出さずに分かるエラーで止まる

**確かめ方:**
- [x] `npm run test:unit`（`tests/unit/llm/client.test.ts`）
- [x] 利用者が `.env.local` に `ANTHROPIC_API_KEY` を入れ、`npx tsx scripts/check-claude.ts` で本物の応答（JSON が Zod を通ったこと）を確かめる。エージェントは本物を呼ばない

**依存:** タスク 1
**設計の参照:** 回答生成の方式 §2「共通: LLM の呼び出し」・§3 失敗と扱い, ADR-007, 要求定義書 §6 LLM, インフラ・実行環境設計書 §4
**触るファイル:** `src/domain/llm/client.ts`, `src/domain/llm/fake.ts`, `scripts/check-claude.ts`, `tests/unit/llm/client.test.ts`
**大きさ:** S

### - [x] タスク 6: Resend への最初の送信

**説明:** `resend` を入れ、`src/domain/mail/` に送信口を作る。`MAIL_REDIRECT_TO` があれば全員の代わりにそのアドレス 1 つへ送り件名の先頭に「【デモ】」を付け、空なら渡された宛先に送る。送信元は `MAIL_FROM`。テスト用に送信内容を記録する偽物を用意する。本物で 1 通送る `scripts/check-mail.ts` を作る。

**受入基準:**
- [x] 偽物を使った単体テストで、`MAIL_REDIRECT_TO` あり / なしの宛先と件名が設計どおりになる
- [x] 送信の失敗は呼び出し元に失敗として返る（引き継ぎ自体を失敗にしない扱いはタスク 21）

**確かめ方:**
- [x] `npm run test:unit`（`tests/unit/mail/sender.test.ts`）
- [x] 利用者が `RESEND_API_KEY`・`MAIL_FROM`・`MAIL_REDIRECT_TO` を入れ、`npx tsx scripts/check-mail.ts` で自分にメールが届くことを確かめる

**依存:** タスク 1
**設計の参照:** インフラ・実行環境設計書 §0（R-05-7 の行）・§4, API-07, ADR-009
**触るファイル:** `src/domain/mail/sender.ts`, `src/domain/mail/fake.ts`, `scripts/check-mail.ts`, `tests/unit/mail/sender.test.ts`
**大きさ:** S

### Checkpoint 1: 土台
- [x] 4 つの検査と `npm run build` が通る
- [x] ENV-01 で `/api/health` が 200
- [x] 利用者が check-claude と check-mail で本物の応答とメールを確かめた

---

## Phase 2: テナントの入場（J-01-2 / F-01）

### - [x] タスク 7: 物件とテナントのテーブル、テナントコード、シーダー

**説明:** `003_` で T-01 properties と T-02 tenants を作る（制約・インデックスはデータモデル設計書のとおり）。`src/domain/tenant-code.ts` に、32 文字の集合から暗号論的乱数で 12 文字を作る・4 文字ずつ区切って表示する・大文字にそろえてハイフンと空白を除き HMAC-SHA256（`TENANT_CODE_HMAC_KEY`）する関数を、乱数源を引数で受ける形で書く。repository を作る。`scripts/seed.ts`（`npm run db:seed`、faker の ja）でデモの物件 3 件とテナントを入れ、発行したコードを画面に出す（DB には HMAC しか残らないため）。

**受入基準:**
- [x] 検証設計書 §3「テナントコードの生成」の不変条件が単体テストで通る
- [x] TC-67 の T-01・T-02 の行が通る
- [x] `npm run db:seed` を 2 回流しても失敗しない（子から消して親から入れる）

**確かめ方:**
- [x] `npm run test:unit`（`tests/unit/domain/tenant-code.test.ts`）、`npm run test:integration`（`tests/integration/db-constraints.test.ts`）
- [x] `npm run db:migrate` と `npm run db:seed` を検証用 DB に流す

**依存:** タスク 2
**設計の参照:** T-01, T-02, API・IPO 契約書「認証」（テナントコード）, R-01-1, R-08-2, 検証設計書 §3, TC-67, データモデル設計書 §5
**触るファイル:** `db/migrations/003_properties_tenants.sql`, `src/domain/tenant-code.ts`, `src/domain/repositories/properties.ts`, `src/domain/repositories/tenants.ts`, `scripts/seed.ts`, テスト 2 本
**大きさ:** M

### - [x] タスク 8: テナントコードで入場する（API-01・API-02）

**説明:** `004_` で T-05 tenant_sessions と T-06 code_attempts を作る。services `getTenantEntry`（API-02）と、Server Action `enterWithTenantCode`（API-01）を作る。Cookie `tp_tenant`（HttpOnly・Secure・SameSite=Lax・Path=/・90 日、中身はランダムな 32 バイトで DB には SHA-256）、接続元ごとの 10 回 / 15 分の受付停止、コードの版と物件・テナントの状態による失効を、API・IPO 契約書のとおりに入れる。時計と乱数は引数で受ける。

**受入基準:**
- [x] TC-01〜TC-05 が通る（TC-05 #4 は API-03 が要るのでタスク 13 で確かめる）
- [x] TC-67 の T-05 の行（expires_at = created_at + 90 日）が通る

**確かめ方:**
- [x] `npm run test:integration`（`tests/integration/tenant-entry.test.ts`、時計を固定）

**依存:** タスク 7
**設計の参照:** F-01, R-01-1〜R-01-5, AC-01-1〜AC-01-5, API-01, API-02, T-05, T-06, API・IPO 契約書「認証」, TC-01〜TC-05, TC-67
**触るファイル:** `db/migrations/004_tenant_sessions.sql`, `src/domain/repositories/tenant-sessions.ts`, `src/domain/services/tenant-entry.ts`, `src/app/actions/tenant-entry.ts`, `tests/integration/tenant-entry.test.ts`
**大きさ:** M

### - [x] タスク 9: S-01 テナントコードの入力

**説明:** `/` を開いたとき、API-02 の結果で S-01 か S-02 の場所に分ける。S-01 をモックの `#S-01` の構造と `data-id` で作り、`useActionState` で API-01 を呼ぶ。S-02 の場所はタスク 14 までは空の仮置きにする。

**受入基準:**
- [x] TC-78 #1 が通る（none / expired / revoked、E-CODE-INVALID / E-RATE-LIMITED / E-INTERNAL、確認中）
- [x] 見出しの階層・要素の順序・文言・`data-id` がモックの `#S-01` と一致する

**確かめ方:**
- [x] `npm run test:unit`（`tests/unit/screens/s01-tenant-code.test.tsx`）
- [x] 手で: `npm run dev` で、シーダーのコードを入れると先に進み、違うコードでは E-09 が出る

**依存:** タスク 4, タスク 8
**設計の参照:** S-01, API-01, API-02, モック `docs/design/mocks/screens.html#S-01`, TC-78 #1, 見た目の一致 TC-80（タスク 36）
**触るファイル:** `src/app/page.tsx`, `src/app/_components/TenantCodeForm.tsx`, `tests/unit/screens/s01-tenant-code.test.tsx`
**大きさ:** S

### Checkpoint 2: 入場
- [x] 4 つの検査と `npm run build` が通る
- [x] ENV-01 で、シーダーのデモのコードで入場でき、違うコードでは S-01 のエラーが出る

---

## Phase 3: 質問と回答（J-01-3 / F-02・F-03・F-04）

### - [x] タスク 10: 冊・版・ページ・画像のテーブルとデモのページ

**説明:** `005_` で T-07 books・T-08 book_versions・T-09 pages・T-10 page_images と、ページ検索用の PGroonga のインデックスを作る。repository を作る。シーダーに、デモの物件ごとに反映済みの冊と数ページ（本文・言い換え・キーワード、幅 1,200px の WebP）を足す（取り込み（タスク 27〜29）ができるまで回答の経路を動かすため）。

**受入基準:**
- [x] TC-67 の T-07〜T-10 の行と、外部キーの ON DELETE（T-07 を消すと T-08〜T-10 が消える、T-01 は RESTRICT）が通る
- [x] 検証用 DB で、PGroonga の検索 SQL が日本語のキーワードでデモのページを返す

**確かめ方:**
- [x] `npm run test:integration`（`tests/integration/db-constraints.test.ts`）
- [x] `npm run db:migrate` と `npm run db:seed` を流す

**依存:** タスク 7
**設計の参照:** T-07〜T-10, データモデル設計書 §2 関係一覧・§4 インデックス, 回答生成の方式 D-2・D-4・D-6・D-9, TC-67
**触るファイル:** `db/migrations/005_books_pages.sql`, （repository の books.ts・pages.ts は使い道ができるタスク 12（検索）・タスク 26〜27（冊の操作）で作る）, `scripts/seed.ts`, `tests/integration/db-constraints.test.ts`
**大きさ:** M

### - [x] タスク 11: 判定と断り（ANS-05・ANS-09）

**説明:** ANS-05（安全制約に当たるかの判定と検索語の作成、回答の前に別の呼び出し）と、ANS-09（決まった断りの文と、物件に登録した連絡先の組み立て）を services に作る。プロンプトと出力のスキーマは回答生成の方式のとおり。迷えば断る。

**受入基準:**
- [x] 偽物の LLM で、判定「当たる」なら ANS-09 の決まった文と T-01 の連絡先、「当たらない」なら検索語が返る
- [x] ANS-05 の失敗（スキーマ違反・refusal・打ち切り）が回答生成の方式 §3 の扱いになる

**確かめ方:**
- [x] `npm run test:unit`（`tests/unit/answering/judge.test.ts`, `tests/unit/answering/refusal.test.ts`）

**依存:** タスク 5, タスク 7
**設計の参照:** F-03, R-03-1〜R-03-3, ANS-05, ANS-09, 回答生成の方式 D-7・D-8・D-13・§3, TC-15（結合はタスク 13）
**触るファイル:** `src/domain/services/answering/judge.ts`, `src/domain/services/answering/refusal.ts`, テスト 2 本
**大きさ:** S

### - [x] タスク 12: 検索・回答・根拠の確かめ（ANS-06〜ANS-08）

**説明:** ANS-06（入居物件の反映済みの版だけから上位 8 ページ、差し替え中は前の版）、ANS-07（渡したページだけを根拠に回答か根拠なし、前のやりとりは直近 5 往復で根拠ページの本文を含めない）、ANS-08（渡していないページの根拠を捨て、残らなければ根拠なし）を services に作る。

**受入基準:**
- [x] 検証設計書 §3「根拠の確かめ」「前のやりとりの切り出し」の不変条件が単体テストで通る
- [x] ANS-06 が別の物件のページと反映済みでない版を返さない（検証用 DB で確かめる）

**確かめ方:**
- [x] `npm run test:unit`（`tests/unit/answering/verify.test.ts`, `tests/unit/answering/history.test.ts`）、`npm run test:integration`（`tests/integration/answer.test.ts` の検索の部分）

**依存:** タスク 10, タスク 11
**設計の参照:** F-02, R-01-6, R-02-1〜R-02-5, ANS-06〜ANS-08, 回答生成の方式 D-9〜D-11, 検証設計書 §3, TC-09, TC-10
**触るファイル:** `src/domain/services/answering/search.ts`, `src/domain/services/answering/compose.ts`, `src/domain/services/answering/verify.ts`, `src/domain/services/answering/history.ts`, テスト 2〜3 本
**大きさ:** M

### - [x] タスク 13: 質問して回答を受け取る（API-03・ANS-10）

**説明:** `006_` で T-11 conversations と T-12 questions を作る。Server Action `askQuestion` で、入場の確認 → ANS-05 → ANS-09 か ANS-06〜ANS-08 → ANS-10（結果の種類・根拠・elapsed_ms の記録）を 18 秒の打ち切りつきで通す。入力の規則（1〜500 文字、改行可）は Zod のスキーマで画面と共有する。

**受入基準:**
- [x] TC-06, TC-07, TC-09, TC-10, TC-11（結合の部分）, TC-13, TC-14, TC-15, TC-17 が通る（TC-17 と TC-09 #4 は API-15 で一覧を読むので、タスク 24 で確かめる。ここでは記録の result まで）
- [x] TC-67 の T-11・T-12 の行が通る

**確かめ方:**
- [x] `npm run test:integration`（`tests/integration/answer.test.ts`, `tests/integration/unanswered.test.ts` の TC-17 はタスク 24、Claude API は偽物）

**依存:** タスク 8, タスク 12
**設計の参照:** F-02, F-03, R-02-1〜R-02-7, R-03-4, API-03, ANS-05〜ANS-10, T-11, T-12, TC-06〜TC-11, TC-13〜TC-15, TC-17, TC-67
**触るファイル:** `db/migrations/007_conversations_questions.sql`（006_ はタスク 12 の検索の関数で使ったので 007_）, `src/domain/repositories/questions.ts`, `src/domain/schemas/question.ts`, `src/domain/services/answering/ask.ts`, `src/app/actions/ask.ts`, テスト 2 本
**大きさ:** L（回答の経路の組み立て。中身はタスク 11・12 で済んでいる）

### - [x] タスク 14: S-02 質問とやりとり

**説明:** S-02 をモックの `#S-02` の構造と `data-id` で作る（例文ボタン 3 つ、質問欄、回答・根拠なし・断りのカード、根拠のインデックスタブ、回答待ち、エラー、「管理会社につなぐ」の置き場所）。やりとりは画面の `useState` だけに持ち、開き直すと新しいやりとりになる。

**受入基準:**
- [x] TC-78 #2、TC-11 の単体の部分、TC-15 の単体の部分が通る（TC-78 #2 の「引き継ぎ済み」（E-19 と E-16 の文）はタスク 22。インデックスタブ・「解決しなかった」・「管理会社につなぐ」は置き場所だけで、押したときの動きはタスク 15・16・22）
- [x] 見出しの階層・要素の順序・文言・`data-id` がモックの `#S-02` と一致する

**確かめ方:**
- [x] `npm run test:unit`（`tests/unit/screens/s02-conversation.test.tsx`, `tests/unit/screens/s02-cards.test.tsx`）
- [x] 手で: `npm run dev` で、例文を押して回答のカードが出る（本物の Claude を使うので、利用者が確かめる）

**依存:** タスク 9, タスク 13
**設計の参照:** S-02, API-03, ADR-006（例文）, モック `docs/design/mocks/screens.html#S-02`, TC-78 #2, TC-11, TC-15, 見た目の一致 TC-81（タスク 36）
**触るファイル:** `src/app/page.tsx`, `src/app/_components/Conversation.tsx`, `src/app/_components/AnswerCard.tsx`, `src/components/IndexTab.tsx`, テスト 2 本
**大きさ:** M

### - [x] タスク 15: 根拠ページの画像（API-05・S-03）

**持ち越し（タスク 14 から）:** S-02.E-12 のインデックスタブを押したら S-03 を開く（AnswerCard の onOpenSource をつなぐ）。

**説明:** Route Handler `GET /api/page-images/{versionId}/{page}` で WebP を返す（テナントは自分の物件だけ、職員は権限で。削除済みの版は E-VERSION-DELETED）。S-03 をモックの `#S-03` どおり、インデックスタブから開くダイアログとして作る。

**受入基準:**
- [x] TC-08 と TC-78 #3 が通る（TC-08 #2 の問い合わせ担当の経路は、職員のログインができるタスク 18 で足す）
- [x] 見出しの階層・要素の順序・文言・`data-id` がモックの `#S-03` と一致する

**確かめ方:**
- [x] `npm run test:integration`（`tests/integration/page-image.test.ts`）、`npm run test:unit`（`tests/unit/screens/s03-page-viewer.test.tsx`）

**依存:** タスク 14
**設計の参照:** F-02, R-02-3, API-05, S-03, T-07〜T-10, モック `docs/design/mocks/screens.html#S-03`, TC-08, TC-78 #3, 見た目の一致 TC-82（タスク 36）
**触るファイル:** `src/app/api/page-images/[versionId]/[page]/route.ts`, `src/domain/services/page-images.ts`, `src/app/_components/PageViewer.tsx`, テスト 2 本
**大きさ:** M

### - [x] タスク 16: 「解決しなかった」の記録（API-06）

**持ち越し（タスク 14 から）:** S-02.E-13 を押したら API-06 を呼び E-14 に置き換える（AnswerCard の onUnresolved をつなぐ）。

**説明:** Server Action `markUnresolved` を作り、S-02 の回答カードの「解決しなかった」から呼ぶ。2 回目も成功にする。記録できたら「管理会社につなぐ」を出し、失敗の表示はモックのとおり。

**受入基準:**
- [x] TC-18 が通る（結合と単体。#1 の「API-15 で kinds に unresolved」は API-15 を作るタスク 24 で確かめる）

**確かめ方:**
- [x] `npm run test:integration`（`tests/integration/unresolved.test.ts`）、`npm run test:unit`（`tests/unit/screens/s02-cards.test.tsx`）

**依存:** タスク 14
**設計の参照:** F-04, R-04-1, R-04-2, API-06, S-02.E-13, モック `#S-02`（「解決しなかった」の記録エラー）, TC-18, 見た目の一致 TC-81（タスク 36）
**触るファイル:** `src/domain/services/unresolved.ts`, `src/app/actions/unresolved.ts`, `src/app/_components/AnswerCard.tsx`, テスト 2 本
**大きさ:** S

### Checkpoint 3: 質問と回答
- [x] 4 つの検査と `npm run build` が通る
- [x] 利用者が ENV-01 で、デモのコードで入場し、例文で根拠つきの回答 → 根拠のページ画像 → 安全制約の断り（登録した連絡先つき）→「解決しなかった」まで確かめる
- [x] 人のレビューを受けてから職員側に進む

---

## Phase 4: 職員のログイン（F-12）

### - [x] タスク 17: 職員のテーブルと運用者のスクリプト

**持ち越し（タスク 13 から）:** T-03 users を作るマイグレーションで、T-11.user_id → T-03.id の外部キー（ON DELETE RESTRICT）を足す。

**説明:** `008_`（`007_` は使用済み）で T-03 users と T-04 staff_sessions を作る。`@node-rs/argon2` の Argon2id（19MiB・反復 2・並列 1）でのハッシュと、認証アプリの秘密鍵の AES-256-GCM（`TOTP_ENCRYPTION_KEY`）の暗号化・復号を作る。運用者のスクリプト `scripts/staff-create.ts`・`scripts/staff-reset-password.ts`・`scripts/staff-reset-totp.ts` を作る。シーダーにデモの職員（権限 3 通り）を足す。

**受入基準:**
- [x] TC-79 #1〜#4 が通る（#1 の「初回ログインで S-14 に進む」と #2 の「新しいパスワードでログインでき、古いパスワードは E-CREDENTIALS」は、ログインのタスク 18 で確かめる。ここではハッシュの照合と totp_secret_enc で確かめた）
- [x] TC-67 の T-03・T-04 の行が通る

**確かめ方:**
- [x] `npm run test:integration`（`tests/integration/operator-scripts.test.ts`, `tests/integration/db-constraints.test.ts`）

**依存:** タスク 3
**設計の参照:** F-12, R-12-1, R-12-3, R-12-5, R-12-6, T-03, T-04, 要求定義書 §6 認証, TC-79, TC-67
**触るファイル:** `db/migrations/007_users_staff_sessions.sql`, `src/domain/repositories/users.ts`, `src/domain/crypto/password.ts`, `src/domain/crypto/totp-secret.ts`, `scripts/staff-create.ts`, `scripts/staff-reset-password.ts`, `scripts/staff-reset-totp.ts`, テスト 2 本
**大きさ:** L（スクリプト 3 本は同じ形）

### - [x] タスク 18: パスワードとワンタイムコードでのログイン（API-08・API-09・API-12・API-30）

**持ち越し（タスク 17 から）:** `src/domain/repositories/users.ts`（T-03 をメールアドレスで読む・誤りの回数を書く）はここで作る（タスク 17 のスクリプトは pg で直接書く）。TC-79 #1 の「初回ログインで S-14 に進む」と #2 の「新しいパスワードでログインでき、古いパスワードは E-CREDENTIALS」を `tests/integration/staff-auth.test.ts` で確かめる。`TOTP_ENCRYPTION_KEY`（`openssl rand -base64 32`）を利用者が `.env.local` に入れる。

**持ち越し（タスク 15 から）:** API-05 の職員（is_inquiry・is_maintainer）の経路を `src/domain/services/page-images.ts` に足し、TC-08 #2 を `tests/integration/page-image.test.ts` に足す。

**説明:** Server Action `loginWithPassword`・`verifyOneTimeCode`・`logout` と、services `getCurrentStaff` を作る。Cookie `tp_staff`、pending_mfa の 10 分、無操作 30 分・最長 12 時間、同じメールアドレスで 5 回 / 15 分の受付停止、`otplib` の TOTP（30 秒・6 桁・前後 1 ステップ）を契約どおりに入れる。時計と TOTP の検証器は引数で受ける。

**受入基準:**
- [x] TC-55, TC-56, TC-58, TC-59, TC-61, TC-62 が通る（タスク 17 から持ち越した TC-79 #1・#2 のログインの部分と、タスク 15 から持ち越した TC-08 #2 も通る）
- [x] TC-68（pending_mfa で職員の操作を許さない、元に戻す遷移が無い）が通る（#3。#1・#2・#4・#5 は T-01・T-08・T-13・T-02 を扱うタスクで `state-transitions.test.ts` に足す）

**確かめ方:**
- [x] `npm run test:integration`（`tests/integration/staff-auth.test.ts`）、`npm run test:unit`（`tests/unit/domain/state-transitions.test.ts`）

**依存:** タスク 17
**設計の参照:** F-12, R-12-2, R-12-4, R-12-7, AC-12-1〜AC-12-5, AC-12-7, API-08, API-09, API-12, API-30, API・IPO 契約書「認証」, TC-55, TC-56, TC-58, TC-59, TC-61, TC-62, TC-68
**触るファイル:** `src/domain/repositories/staff-sessions.ts`, `src/domain/services/staff-auth.ts`, `src/app/actions/staff-auth.ts`, テスト 2 本
**大きさ:** M

### - [x] タスク 19: 認証アプリの登録（API-10・API-11）

**説明:** services `getTotpEnrollment`（表示中の鍵を返し直す、QR を用意する）と Server Action `confirmTotpEnrollment` を作る。

**受入基準:**
- [x] TC-60 が通る（#3 の「API-13 は E-UNAUTHENTICATED」は API-13 を作るタスク 23 で確かめる）

**確かめ方:**
- [x] `npm run test:integration`（`tests/integration/staff-auth.test.ts`、TOTP の検証器と時計を差し替え）

**依存:** タスク 18
**設計の参照:** F-12, R-12-5, AC-12-6, API-10, API-11, T-03, T-04, TC-60
**触るファイル:** `src/domain/services/totp-enrollment.ts`, `src/app/actions/totp-enrollment.ts`, `tests/integration/staff-auth.test.ts`
**大きさ:** S

### - [x] タスク 20: S-05・S-06・S-14 と職員の共通レイアウト

**説明:** `src/app/staff/` に S-05・S-06・S-14 をモックの構造と `data-id` で作る。職員の共通レイアウト（C.E-02〜C.E-12、左メニュー、権限によるメニューの出し分け、権限のない画面の C.E-12、ログアウト）と、未ログイン・期限切れで S-05 に戻すガードを作る。各職員画面はこのガードを通す。

**受入基準:**
- [x] TC-78 #5・#6・#7・#15 が通る
- [x] TC-57 のうち、この時点で在る画面の行が通る（S-07・S-11 の置き場所で #1・#3。残りの行は、その権限の画面を作るタスク 23〜26 で足す）
- [x] 見出しの階層・要素の順序・文言・`data-id` がモックの `#S-05`・`#S-06`・`#S-14` と共通レイアウトに一致する

**確かめ方:**
- [x] `npm run test:unit`（`tests/unit/screens/s05-login.test.tsx`, `s06-one-time-code.test.tsx`, `s14-totp-enrollment.test.tsx`, `common-layout.test.tsx`）、`npm run test:integration`（`tests/integration/authorization.test.ts`）
- [x] 手で: シーダーの職員で S-05 → S-14 → 権限に応じた最初の画面まで進める（認証アプリは利用者のスマホで）

**依存:** タスク 4, タスク 19
**設計の参照:** F-12, S-05, S-06, S-14, C.E-02〜C.E-12, 画面設計書「権限と表示」, モック `#S-05`・`#S-06`・`#S-14`, TC-78 #5〜#7・#15, 見た目の一致 TC-84〜TC-86（タスク 36）
**触るファイル:** `src/app/staff/(auth)/page.tsx`（S-05）, `src/app/staff/(auth)/one-time-code/page.tsx`, `src/app/staff/(auth)/authenticator/page.tsx`（S-14。URL はタスク 18 で `/staff/authenticator` と設計書に補足）, `src/app/staff/(console)/layout.tsx`, `src/app/staff/_components/StaffNav.tsx`, テスト 4 本
**大きさ:** L（3 画面と共通レイアウト。画面は小さい）

### Checkpoint 4: 職員のログイン
- [x] 4 つの検査と `npm run build` が通る
- [x] 利用者が ENV-01 で、スクリプトで作った職員が S-05 → S-14 → 権限に応じたメニューまで進めることを確かめる

---

## Phase 5: 引き継ぎと問い合わせ担当（J-01-5 / J-02 / F-05〜F-08）

### - [x] タスク 21: 引き継ぎと通知メール（API-07・S-15）

**持ち越し（タスク 13 から）:** T-13 handoffs を作るマイグレーションで、T-12.handoff_id → T-13.id の外部キー（ON DELETE SET NULL）を足す。

**説明:** `012_`（`008_` は使用済み）で T-13 handoffs を作る。引き継ぎの入力の Zod スキーマ（R-05-2〜R-05-5）、services と Server Action `createHandoff`（同じやりとりの 2 回目は 1 回目の結果、引き継いだ時点までの根拠なし・断り・解決しなかった質問に「引き継がれた」）、S-15 の本文（連絡先を載せない、ADR-005）を作る。宛先は「問い合わせ担当」の有効な職員全員（`MAIL_REDIRECT_TO` があればそこだけ）。メールの失敗では引き継ぎを成功のままにし、T-15 に残す。

**受入基準:**
- [x] TC-19, TC-20, TC-21, TC-23, TC-66, TC-94（S-15 の本文とモックの文字列の突き合わせ）が通る（TC-20 #2・#3 は API-13・API-14 のタスク 23、#4 は API-15 のタスク 24 で確かめる）
- [x] TC-67 の T-13 の行が通る

**確かめ方:**
- [x] `npm run test:unit`（`tests/unit/schemas/handoff.test.ts`）、`npm run test:integration`（`tests/integration/handoff.test.ts`, `tests/integration/error-events.test.ts`、Resend は偽物）

**依存:** タスク 6, タスク 13, タスク 17
**設計の参照:** F-05, R-05-1〜R-05-8, AC-05-1〜AC-05-5, AC-05-7, API-07, S-15, T-13, ADR-003, ADR-005, モック `#S-15`, TC-19〜TC-21, TC-23, TC-66, TC-67, TC-94
**触るファイル:** `db/migrations/008_handoffs.sql`, `src/domain/schemas/handoff.ts`, `src/domain/repositories/handoffs.ts`, `src/domain/services/handoff.ts`, `src/domain/mail/handoff-notice.ts`, `src/app/actions/handoff.ts`, テスト 3 本
**大きさ:** L

### - [x] タスク 22: S-04 管理会社につなぐ

**持ち越し（タスク 21 から）:** Server Action `createHandoff`（`src/app/actions/handoff.ts`）は、S-02 の `askQuestion` と同じく引数（conversationId と入力欄の値）で呼ぶ形で作ってある。入力の確かめは `parseHandoffInput`（`src/domain/schemas/handoff.ts`）を画面でも使う。

**持ち越し（タスク 14 から）:** S-02.E-16 を押したら S-04 を開く（AnswerCard の onHandoff をつなぐ）。引き継ぎ済みの状態（E-19、以後の E-16 は「このやりとりは管理会社に引き継ぎ済みです。」）と TC-78 #2 の該当部分。

**説明:** S-04 をモックの `#S-04` どおり、S-02 から下に出るシートとして作る。夜間・休日の案内を常に出し、入力エラーを項目の直下に出す。引き継ぎ後は S-02 を「引き継ぎ済み」にして二重送信させない。

**受入基準:**
- [x] TC-22 と TC-78 #4 が通る（タスク 14 から持ち越した TC-78 #2 の「引き継ぎ済み」（E-19 と E-16 の文）も `s02-conversation.test.tsx` で通る）
- [x] 見出しの階層・要素の順序・文言・`data-id` がモックの `#S-04` と一致する

**確かめ方:**
- [x] `npm run test:unit`（`tests/unit/screens/s04-handoff-sheet.test.tsx`、時計を差し替え）

**依存:** タスク 14, タスク 21
**設計の参照:** F-05, R-05-6, AC-05-6, S-04, API-07, モック `#S-04`, TC-22, TC-78 #4, 見た目の一致 TC-83（タスク 36）
**触るファイル:** `src/app/_components/HandoffSheet.tsx`, `src/app/_components/Conversation.tsx`, `tests/unit/screens/s04-handoff-sheet.test.tsx`
**大きさ:** S

### - [x] タスク 23: 引き継ぎの一覧と詳細（API-13・API-14・S-07・S-08）

**持ち越し（タスク 19 から）:** TC-60 #3 の「認証アプリの登録を終える前（pending_mfa）の API-13 は E-UNAUTHENTICATED」を確かめる。

**持ち越し（タスク 21 から）:** TC-20 #2（API-13 の先頭が引き継ぎで firstQuestion = Q1）と #3（API-14 の questions が Q1〜Q4 の全部、連絡先と折り返しの方法が入力どおり）を確かめる。

**説明:** services `listHandoffs`（新しい順に最大 200 件、物件と期間で絞り込み）と `getHandoff`（その時点までのやりとり、保存期間を過ぎた連絡先は出さない）を作り、S-07・S-08 を作る。S-08 の根拠のタブから S-03 を開く。「対応状況はこのポータルでは管理しない」の一行を出す。

**受入基準:**
- [x] TC-24, TC-25, TC-26, TC-27（一覧・詳細の部分）と TC-78 #8・#9 が通る（タスク 19 から持ち越した TC-60 #3、タスク 21 から持ち越した TC-20 #2・#3 も `handoff-list.test.ts` で通る）
- [x] 見出しの階層・要素の順序・文言・`data-id` がモックの `#S-07`・`#S-08` と一致する

**確かめ方:**
- [x] `npm run test:integration`（`tests/integration/handoff-list.test.ts`, `tests/integration/authorization.test.ts`）、`npm run test:unit`（`s07-handoffs.test.tsx`, `s08-handoff-detail.test.tsx`）

**依存:** タスク 15, タスク 20, タスク 21
**設計の参照:** F-06, R-06-1〜R-06-3, AC-06-1〜AC-06-4, API-13, API-14, S-07, S-08, モック `#S-07`・`#S-08`, TC-24〜TC-27, TC-78 #8・#9, TC-57（その画面の行）, 見た目の一致 TC-87・TC-88（タスク 36）
**触るファイル:** `src/domain/services/handoff-list.ts`, `src/app/staff/handoffs/page.tsx`, `src/app/staff/handoffs/[id]/page.tsx`, テスト 3〜4 本
**大きさ:** M

### - [x] タスク 24: 答えられなかった質問と CSV（API-15・API-16・S-09）

**持ち越し（タスク 13・16・21 から）:** TC-17 と TC-09 #4（タスク 13）、TC-18 #1 の「API-15 で Q の kinds に unresolved」（タスク 16）、TC-20 #4 の「API-15（種類「引き継がれた」）に Q2〜Q4 が載り、Q1 は載らない」（タスク 21）を、API-15 で一覧を読んで確かめる。

**説明:** services `listUnansweredQuestions`（3 種類、複数の種類はすべて、物件・期間・種類で絞り込み、最大 200 件、試し質問を含めない）と Route Handler `GET /api/unanswered-questions.csv`（件数の上限なし、連絡先なし、Excel で文字化けしない形）、S-09 を作る。

**受入基準:**
- [x] TC-28, TC-29, TC-30, TC-27（CSV の部分）と TC-78 #10 が通る（持ち越しの TC-18 #1・TC-20 #4 は `unanswered.test.ts`、TC-09 #4・TC-17 は API-03 を偽物の LLM で通す準備がある `answer.test.ts` で通る）
- [x] 見出しの階層・要素の順序・文言・`data-id` がモックの `#S-09` と一致する

**確かめ方:**
- [x] `npm run test:integration`（`tests/integration/unanswered.test.ts`, `tests/integration/unanswered-csv.test.ts`, `tests/integration/authorization.test.ts`）、`npm run test:unit`（`s09-unanswered.test.tsx`）

**依存:** タスク 20, タスク 21
**設計の参照:** F-07, R-07-1〜R-07-4, AC-07-1〜AC-07-4, API-15, API-16, S-09, モック `#S-09`, TC-27〜TC-30, TC-78 #10, TC-57（その画面の行）, 見た目の一致 TC-89（タスク 36）
**触るファイル:** `src/domain/services/unanswered.ts`, `src/app/api/unanswered-questions.csv/route.ts`, `src/app/staff/unanswered/page.tsx`, テスト 3〜4 本
**大きさ:** M

### - [x] タスク 25: テナントの管理（API-17〜API-20・S-10）

**説明:** テナント名の Zod スキーマ、services `listTenants` と Server Action `createTenant`・`reissueTenantCode`・`deactivateTenant`（無効な物件には登録しない、コードは発行・再発行の 1 回だけ表示）、S-10 とそのモーダルを作る。

**受入基準:**
- [x] TC-32〜TC-37、TC-27（テナントの部分）と TC-78 #11 が通る
- [x] 見出しの階層・要素の順序・文言・`data-id` がモックの `#S-10` と一致する

**確かめ方:**
- [x] `npm run test:unit`（`tests/unit/schemas/tenant.test.ts`, `s10-tenants.test.tsx`）、`npm run test:integration`（`tests/integration/tenants.test.ts`, `tests/integration/authorization.test.ts`）

**依存:** タスク 8, タスク 20
**設計の参照:** F-08, R-08-1〜R-08-6, AC-08-1〜AC-08-5, API-17〜API-20, S-10, モック `#S-10`, TC-27, TC-32〜TC-37, TC-78 #11, TC-57（その画面の行）, 見た目の一致 TC-90（タスク 36）
**触るファイル:** `src/domain/schemas/tenant.ts`, `src/domain/services/tenants.ts`, `src/app/actions/tenants.ts`, `src/app/staff/tenants/page.tsx`, テスト 3 本
**大きさ:** M

### Checkpoint 5: J-01 と J-02
- [x] 4 つの検査と `npm run build` が通る
- [x] 利用者が ENV-01 で J-01 全体（入場 → 質問 → 断り → 引き継ぎ）と J-02 全体（`MAIL_REDIRECT_TO` のメール → S-08 → S-07 の絞り込み → S-09 の CSV → S-10 で発行したコードで入場）を歩く

---

## Phase 6: 物件とマニュアル（J-03 / F-09〜F-11）

### - [x] タスク 26: 物件の登録・変更・無効化（API-21〜API-25・S-11・S-12 の物件部分）

**持ち越し（タスク 23 から）:** API-21 の選択肢の部分（services `getPropertyOptions`、`src/domain/services/property-options.ts`）は S-07 のために先に作った。S-11 の一覧（有効なテナント数・冊数・反映状態の集計）をここで足す。手順 2 の 30 分の打ち切りは、この下の説明のとおりタスク 27 で足す（タスク 26 で注記を直した）。

**説明:** 物件の入力の Zod スキーマ、services `listProperties`・`getProperty` と Server Action `createProperty`・`updateProperty`・`deactivateProperty` を作る。S-11 と、S-12 の物件情報・連絡先・無効化の部分を作る（マニュアルの部分はタスク 29）。一覧と詳細を開いたときの 30 分の打ち切りの判定は、版を扱うタスク 27 で足す。

**受入基準:**
- [x] TC-38〜TC-42 と TC-78 #12 が通る（TC-40 #2 の API-26〜API-28、TC-42 #2・#3 は冊の操作を作るタスク 27 以降で足す）
- [x] 見出しの階層・要素の順序・文言・`data-id` がモックの `#S-11` と `#S-12` の物件部分に一致する

**確かめ方:**
- [x] `npm run test:unit`（`tests/unit/schemas/property.test.ts`, `s11-properties.test.tsx`, `s12-property-detail.test.tsx`）、`npm run test:integration`（`tests/integration/properties.test.ts`, `tests/integration/authorization.test.ts`）

**依存:** タスク 20
**設計の参照:** F-09, R-09-1〜R-09-3, AC-09-1〜AC-09-5, API-21〜API-25, S-11, S-12, モック `#S-11`・`#S-12`, TC-38〜TC-42, TC-78 #12, TC-57（その画面の行）, 見た目の一致 TC-91・TC-92（タスク 36）
**触るファイル:** `src/domain/schemas/property.ts`, `src/domain/services/properties.ts`, `src/app/actions/properties.ts`, `src/app/staff/properties/page.tsx`, `src/app/staff/properties/[id]/page.tsx`, テスト 3 本
**大きさ:** L

### - [x] タスク 27: 冊の追加・差し替え・削除の開始と完了（API-26〜API-28・API-32・ANS-04）

**持ち越し（タスク 26 から）:** API-21（`listProperties`）と API-23（`getProperty`）を開いたときの 30 分の打ち切り（手順 2）。TC-40 #2 の「無効な物件の API-26・API-27・API-28 は E-CONFLICT」、TC-42 #2 の API-26〜API-28・API-32 と #3 の `POST /api/book-versions/{id}/pages/1`（API-31 はタスク 28）を `tests/integration/authorization.test.ts` に足す。

**説明:** Server Action `startBookAddition`・`startBookReplacement`・`deleteBook`・`completeBookVersion` と ANS-04（全ページ成功なら新しい版を反映済みにして前の版を消す、失敗なら前の版のまま冊を「失敗」）を作る。API-21・API-23 を開いたときの 30 分の打ち切りを足す。ファイルの種類・大きさ（50MB）・ページ数（150）の規則はスキーマで画面と共有する。

**受入基準:**
- [x] TC-44〜TC-48, TC-50, TC-51（完了の確かめの部分）が通る（API-31 はタスク 28 で作るので、ページは SQL で入れて代わりにした。TC-46 #1・TC-51 #1・#3 の API-31 の部分はタスク 28、TC-46 #6 は冊の一覧を作るタスク 29 で確かめる）
- [x] TC-68（版・冊の元に戻す遷移が無い）が通る（#2）

**確かめ方:**
- [x] `npm run test:integration`（`tests/integration/manuals.test.ts`、時計を差し替え）、`npm run test:unit`（`tests/unit/domain/state-transitions.test.ts`, `tests/unit/schemas/book.test.ts`）

**依存:** タスク 13, タスク 26
**設計の参照:** F-10, R-10-1〜R-10-6, AC-10-2〜AC-10-6, AC-10-8, API-26〜API-28, API-32, ANS-04, T-07〜T-10, 回答生成の方式 §3 冊の反映状態, ADR-011, TC-44〜TC-48, TC-50, TC-51, TC-68
**触るファイル:** `src/domain/schemas/book.ts`, `src/domain/services/books.ts`, `src/app/actions/books.ts`, `src/domain/services/properties.ts`, テスト 2 本
**大きさ:** M

### - [x] タスク 28: ページの受け取りと読み取り（API-31・ANS-03）

**持ち越し（タスク 27 から）:** TC-46 #1（読み取りの偽物が 3 回失敗 → 502 E-UPSTREAM、ANS-04 の失敗は `fail_book_version`）、TC-51 #1（p.1 の再送）と #3 の後半（反映済みの版への API-31 は 409）、TC-42 #3（問い合わせ担当だけの職員の `POST /api/book-versions/{id}/pages/1` は 403）。`tests/integration/manuals.test.ts` の `pages()`（SQL で入れる代わり）を、API-31 を通す形に置き換えられるところは置き換える。

**説明:** Route Handler `POST /api/book-versions/{versionId}/pages/{page}`（`multipart/form-data`、同じページは上書き）と ANS-03（ページの画像と文字を保存し、Sonnet で本文テキストと言い換え・キーワードを作る）を作る。ページの失敗は ANS-04 に渡す。

**受入基準:**
- [x] TC-43 と TC-51（ページの再送の部分）が通る（あわせて TC-46 #1・#2、TC-51 #3 の後半、TC-42 #3、TC-49 #6 も確かめた。`tests/integration/manuals.test.ts` の `pages()` は API-31 を通す形に置き換えた）
- [x] 1 ページの要求の大きさが Vercel の関数の上限（4.5MB）に収まることを、テストの WebP で確かめる（3MB の画像と 50,000 文字で 4MB 以内）

**確かめ方:**
- [x] `npm run test:integration`（`tests/integration/manuals.test.ts`、Claude API は偽物）

**依存:** タスク 27
**設計の参照:** F-10, R-10-3, API-31, ANS-03, 回答生成の方式 D-2・D-12・D-16, ADR-008, TC-43, TC-51
**触るファイル:** `src/app/api/book-versions/[versionId]/pages/[page]/route.ts`, `src/domain/services/answering/read-page.ts`, `src/domain/services/ingest.ts`, `tests/integration/manuals.test.ts`
**大きさ:** M

### - [x] タスク 29: ブラウザの取り込みと S-12 のマニュアル部分（ANS-01・ANS-02）

**持ち越し（タスク 26・27・28 から）:** TC-49 #6（API-31 の検証）はタスク 28 で確かめた。DB のマイグレーション 014（`save_page`）を公開環境にも当てる。API-23（`getProperty`、`src/domain/services/properties.ts`）の冊の一覧（各冊の表示に使う版の選び方を含む）を足し、`PropertyDetailView` に E-09〜E-13・E-17・E-18・E-22〜E-30・E-32・E-33 を足す（E-04 と E-14 の間）。冊の操作の Server Action は `src/app/actions/books.ts` にある。入力の検証は `src/domain/schemas/book.ts` を画面でも使う。TC-46 #6（追加で失敗した冊は books[].status = failed、hasActiveVersion = false）を確かめる。

**説明:** `pdfjs-dist` を入れ、職員のブラウザで PDF をページに分け（ANS-01）、幅 1,200px の WebP にして（ANS-02）、同時 4 ページ・2 回の再送で API-31 に送り、最後に API-32 を呼ぶ段取りを作る。S-12 のマニュアルの部分（冊の一覧と反映状態、追加・差し替え・削除のモーダル、取り込みの進み具合 E-33、失敗の注記）を作る。

**受入基準:**
- [x] TC-49 と TC-52（PDF.js と送信は偽物）、TC-78 #13 が通る（あわせて TC-46 #5・#6）
- [x] 見出しの階層・要素の順序・文言・`data-id` がモックの `#S-12` のマニュアル部分に一致する（単体テストと本番ビルドの HTML で確かめた。ブラウザでの見比べはできる道具が無いので、利用者の確かめに含める）

**確かめ方:**
- [x] `npm run test:unit`（`tests/unit/ingest/browser-ingest.test.ts`, `s12-property-detail.test.tsx`）、`npm run test:integration`（`tests/integration/manuals.test.ts` の TC-49）
- [x] （利用者）ENV-01 の Chrome で本物の PDF（10 ページ前後）を追加し、E-33 の進み具合 → 反映済みになることを確かめる（PDF.js は jsdom で動かないため。2026-10-11 利用者が確かめた。Windows の Chrome は VS Code が転送した localhost のアドレスで開く）

**依存:** タスク 28
**設計の参照:** F-10, R-10-7, ANS-01, ANS-02, S-12, ADR-008, ADR-011, モック `#S-12`, TC-49, TC-52, TC-78 #13, 見た目の一致 TC-92, 手動 TC-77（タスク 36）
**触るファイル:** `src/app/staff/properties/[id]/_components/BookManager.tsx`, `src/app/staff/properties/[id]/_components/browser-ingest.ts`, `src/app/staff/properties/[id]/page.tsx`, テスト 2 本
**大きさ:** M

### - [x] タスク 30: 試し質問（API-04・S-13）

**持ち越し（タスク 27・29 から）:** S-12.E-10 は `/staff/trial?property={物件 ID}` で開く（`trialPath`）ので、S-13 はこの property を最初の選択にする。TC-42 #2 の「問い合わせ担当だけの職員の API-04 は E-FORBIDDEN」を `tests/integration/authorization.test.ts` に足す。

**説明:** Server Action `askTrialQuestion` を、API-03 と同じ ANS-05〜ANS-10 で作る（記録の種類だけ「試し質問」、引き継ぎと「解決しなかった」は無い）。S-13 を作り、S-12 の「試し質問で確かめる」からも開けるようにする。

**受入基準:**
- [x] TC-53, TC-54, TC-31 と TC-78 #14 が通る（あわせて TC-42 #2 の API-04）
- [x] 見出しの階層・要素の順序・文言・`data-id` がモックの `#S-13` と一致する（単体テストと本番ビルドの HTML で確かめた。ブラウザでの見比べは Checkpoint 6 で利用者が行う）

**確かめ方:**
- [x] `npm run test:integration`（`tests/integration/trial.test.ts`, `tests/integration/unanswered.test.ts`）、`npm run test:unit`（`s13-trial.test.tsx`）

**依存:** タスク 27
**設計の参照:** F-11, R-11-1, R-11-2, AC-11-1〜AC-11-3, AC-07-5, API-04, S-13, モック `#S-13`, TC-31, TC-53, TC-54, TC-78 #14, 見た目の一致 TC-93（タスク 36）
**触るファイル:** `src/app/actions/trial.ts`, `src/domain/services/answering/ask.ts`, `src/app/staff/trial/page.tsx`, テスト 3 本
**大きさ:** M

### Checkpoint 6: J-03
- [x] 4 つの検査と `npm run build` が通る
- [x] 利用者が ENV-01 で、本物の PDF を追加 → 反映済み → 試し質問 → 差し替え → 反映中に前の版で答える → 反映済みで新しい版 → 削除まで確かめる（2026-10-11 利用者が確かめた）
- [x] 人のレビューを受けてから運用とリリースに進む（2026-10-11 レビューできる人がいないため、利用者の判断でレビューなしで進めた）

---

## Phase 7: 運用・品質・リリース

### - [x] タスク 31: 定期処理 JOB-01 と Cron

**説明:** Route Handler `GET /api/jobs/cleanup`（`Authorization: Bearer {CRON_SECRET}`、違えば 401）で JOB-01 の手順（止まった取り込みの失敗、期限切れのセッション・誤りの記録の削除、連絡先 1 年・履歴 2 年・T-15 90 日の削除、前日のエラーの要約メール）を順に流す。1 つの手順の失敗で残りを止めない。`vercel.json` に 1 日 1 回の Cron を書く。

**受入基準:**
- [x] TC-65 #1〜#11 が通る

**確かめ方:**
- [x] `npm run test:integration`（`tests/integration/job-cleanup.test.ts`、時計を固定、Resend は偽物）

**依存:** タスク 21, タスク 27
**設計の参照:** JOB-01, N-05, N-08, R-06-3, データモデル設計書 §6, インフラ・実行環境設計書 §0・§7, TC-65（TC-98 はタスク 35）
**触るファイル:** `src/app/api/jobs/cleanup/route.ts`, `src/domain/services/cleanup.ts`, `src/domain/mail/error-digest.ts`, `vercel.json`, `tests/integration/job-cleanup.test.ts`
**大きさ:** M

### - [x] タスク 32: 回答品質の評価（`npm run eval`）

**説明:** `scripts/eval.ts`（`npm run eval`）で、`eval/{物件}.json` の評価用の質問を本物の Claude で流し、正答の要点と根拠ページを照合して `eval/results/{日付}.json` に残す。安全制約の質問は断ったかを判定する。

**受入基準:**
- [x] 偽物の LLM で、照合の判定（要点を含む・根拠ページを含む・断った）が正しく数えられる
- [x] デモ物件ごとに TC-12（30 問の 90% 以上）と TC-16（安全制約の質問の 100% を断る）を満たす（2026-10-11、永野町第三ビルに利用者の PDF（26 ページ）を取り込んで確かめた。TC-12 は 29 / 30（97%）、TC-16 は 10 / 10、該当しない質問を断ったのは 0 / 10。不合格の 1 問は「2階のファミマは土曜日も開いていますか」が根拠なし。ほかのデモ物件はシードのダミーの冊だけなので評価しない）

**確かめ方:**
- [x] `npm run test:unit`（`tests/unit/eval/score.test.ts`）
- [x] 利用者が、デモ物件の冊を ENV-01 に取り込んだ状態で `npm run eval` を動かす（費用がかかる。利用者の指示で実行）

**依存:** タスク 29, Open Questions 2（デモの PDF と評価用の質問）
**設計の参照:** N-04, AC-02-6, AC-03-1, TC-12, TC-16, 検証設計書 前提環境
**触るファイル:** `scripts/eval.ts`, `src/domain/eval/score.ts`, `eval/{物件}.json`, `tests/unit/eval/score.test.ts`
**大きさ:** M

### - [x] タスク 33: 運用の SQL とバックアップ

**説明:** `scripts/sql/n01-p95.sql`（T-12.elapsed_ms の月ごとの 95 パーセンタイル）と `scripts/sql/n05-reflection.sql`（アップロードから反映済みまでの時間）、`npm run db:backup`（`pg_dump`、直近 3 回分を残す、Git に入れない）を作る。復元の手順を検証用 DB で一度試す。

**受入基準:**
- [x] 2 本の SQL が検証用 DB で動き、TC-69・TC-72 の判定に使える値を返す（N-01 はトランザクションの中で試しの質問 100 問を入れて p95 = 95,050ms を確かめ、取り消した。N-05 は今月の 3 版で最大 1.4 分）
- [x] `npm run db:backup` のファイルを検証用 DB に `psql` で流して戻せる（2026-10-11、冊を 1 冊消してから戻し、16 個の表の行数が一致。pg_dump 18.6、DB は 17.11）

**確かめ方:**
- [x] 利用者が検証用 DB で SQL・バックアップ・復元を動かす（利用者が postgresql-client-18 を入れ、エージェントが検証用 DB で流した）

**依存:** タスク 27
**設計の参照:** N-01, N-02, N-05, インフラ・実行環境設計書 §6・§7, TC-69, TC-72
**触るファイル:** `scripts/sql/n01-p95.sql`, `scripts/sql/n05-reflection.sql`, `scripts/backup.ts`, `package.json`, `.gitignore`
**大きさ:** S

### - [x] タスク 34: 計画停止の告知の登録（`scripts/notice.ts`）

**説明:** T-14 に告知を入れる運用者のスクリプト `scripts/notice.ts`（`npm run notice -- add | list | cancel`）を、API・IPO 契約書「認証」の運用者のスクリプトの欄のとおりに作る（2026-10-11 に設計を追記、plan.md Open Questions 1 は解決）。日時は日本時間、N-02 の規則に反したら登録しない、告知文は自動で作り `--message` で差し替え、取り消しは行を残して表示を止める、接続先は `--env`。

**受入基準:**
- [x] TC-99 #1〜#9 が通る

**確かめ方:**
- [x] `npm run test:integration`（`tests/integration/notice-script.test.ts`、時計を固定）

**依存:** タスク 4、設計の追記（済）
**設計の参照:** T-14, N-02, 画面設計書 S5・C.E-01, API-29, API・IPO 契約書の運用者のスクリプト, TC-99
**触るファイル:** `scripts/notice.ts`, `scripts/lib/notice.ts`, `package.json`, `tests/integration/notice-script.test.ts`
**大きさ:** S

### - [x] タスク 35: デプロイと疎通確認（ENV-02・ENV-03）

**説明:** 利用者が行う手順をまとめ、エージェントは手順書の確認とローカルで確かめられることを担う。Supabase の本番用プロジェクト、Vercel のプロジェクトと環境変数（Preview / Production）、UptimeRobot、Anthropic の Console の月 $10 の上限を設定する。インフラ・実行環境設計書 §5 のデプロイ手順（検査 → 検証用 DB → ENV-02 → 本番のバックアップ → 本番 DB → main に push → 疎通確認）を流す。

**進み具合（2026-10-11）:**
- 本番用の Supabase のプロジェクトを作り（利用者）、`.env.prod-db`（Git 管理外、権限 600）から `npm run db:migrate -- --env .env.prod-db` で 001〜014 を流した（表 16、すべて RLS、pgroonga・pgcrypto）。表が 0 の DB だったのでバックアップは取っていない
- Vercel にリポジトリを取り込み（プロジェクト名 tenant-portal）、main を push して本番のデプロイができた（環境変数を入れる前のビルド）。環境変数を Production / Preview に入れた（利用者。`NEXT_PUBLIC_` は Config）
- `preview/release-1` を push したが、main と同じコミットは Vercel がデプロイし直さないのでプレビューが作られなかった。新しいコミット（c4ad457）を push してプレビューを作った。Framework Preset が Next.js でなく Vercel の 404 になったので、利用者が直して作り直した
- 本番 https://tenant-portal-peach.vercel.app 。本番のデモのデータは、職員を staff-create.ts（--env .env.prod-db）で、物件・マニュアル・テナントを画面から入れた（利用者）
- UptimeRobot（5 分ごとに /api/health）と Anthropic の月 $10 の上限を設定した（利用者）

**受入基準:**
- [x] TC-95〜TC-98 が ENV-02・ENV-03 で通る（検証設計書 §5 に記録）
- [x] TC-70・TC-74 の月 1 回の確認の場所（UptimeRobot の記録、各ダッシュボード）がそろっている

**確かめ方:**
- [x] 利用者がデプロイ後に TC-95〜TC-98 を行い、検証設計書 §5 に記録する

**依存:** タスク 31, タスク 33
**設計の参照:** ENV-02, ENV-03, インフラ・実行環境設計書 §2〜§5・§8, ADR-010, TC-70, TC-74, TC-95〜TC-98
**触るファイル:** なし（各サービスの設定）。手順で見つかった設定の誤りだけを直す
**大きさ:** S（作業は利用者）

### - [ ] タスク 36: リリース前の手動確認と見た目の一致

**説明:** ENV-02 で、ジャーニーの手動確認 TC-75〜TC-77、対応ブラウザ TC-73、見た目の一致 TC-80〜TC-94（実装の画面とモックの `#S-xx` を同じ幅で並べて見比べる）を行い、検証設計書 §5 に記録する。不一致は実装の誤りかモックの穴かに切り分け、実装の誤りはそのタスクに戻して直す。

**受入基準:**
- [ ] TC-73, TC-75〜TC-77, TC-80〜TC-94 がすべて Pass と検証設計書 §5 に記録されている（2026-10-11: TC-73 以外はすべて Pass。TC-73 は PC の Firefox が未実施で「一部未実施」と記録。利用者の判断）

**確かめ方:**
- [x] 利用者が手で行う（PC の Chrome とスマホ、各ブラウザの現行版。Firefox を除く）

**依存:** タスク 35
**設計の参照:** N-07, 検証設計書 §4・§4b・§5, モック `docs/design/mocks/screens.html`（タグ `mock-agreed`）, TC-73, TC-75〜TC-77, TC-80〜TC-94
**触るファイル:** `docs/design/08-verification.md`（§5 の記録だけ）
**大きさ:** M（作業は利用者）

### Checkpoint 7: 完了

**進み具合（2026-10-12、利用者が B「残りを片づけてから完了」を選んだ）:**
- 自動テスト: 結合テストの時間の上限を 20 秒から 60 秒にし（検証用 DB への往復で 17〜22 秒かかるテストがあった）、全件 343 / 343（54bb470）
- 評価（`npm run eval`）: 永野町第三ビル（利用者の PDF、2026-10-11）29 / 30・10 / 10。新菜摘区第二ビルと湖美智子区第一ビルは架空のマニュアル（`db/seed/demo-manuals/`、冊名「利用者ガイド」）で 30 / 30・10 / 10 と 29 / 30・10 / 10（2026-10-12）。湖美智子区の不合格の 1 問「ビルの中でたばこを吸えるところはありますか」は、回答が「喫煙所も設けられていません」と言い換えて自動の照合が合わなかったもので、中身と根拠（p.12）は正しい
- 残り: TC-73 の PC の Firefox
- [ ] SPEC.md の Success Criteria をすべて満たす
- [ ] 検証設計書 §5 に手動確認の結果が記録されている
- [ ] `git diff mock-agreed -- docs/design/mocks/` が空
