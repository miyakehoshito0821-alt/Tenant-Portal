# Spec: Tenant-Portal

> 設計は凍結済み（タグ `design-frozen`、2026-10-10）。この spec は設計書を言い換えず、文書と ID を指す。何を作るかの正は `docs/design/`、見た目の正はタグ `mock-agreed` の `docs/design/mocks/screens.html`。食い違いに気づいたら、コードではなく設計書から直す（下の Boundaries）。

## Objective

ビル管理会社の入居テナントの担当者（U-01）が、自分の入居物件のマニュアル PDF に書いてある答えに、AI の質問欄で自分で辿り着けるようにする。答えられなかった問い合わせだけを経緯つきで問い合わせ担当（U-02）に引き継ぎ、マニュアルの保守担当（U-03）が差し替えた PDF がそのまま回答の根拠になる。背景・KPI・制約は要求定義書（`docs/design/01-request.md` §0〜§2・§6）。

作るものは要件定義書 §1 の **F-01〜F-12（すべて Scope 1）**。各機能の業務ルール（R-）と受入基準（AC-）は要件定義書 §2、非機能要件は §4 の **N-01〜N-09**。

この環境は個人のポートフォリオとして無料枠で動かす（ADR-010）。N- は本番システムとしての理想のまま残し、この環境で妥協したところはインフラ・実行環境設計書 §0 の表に従う（例: JOB-01 は 1 日 1 回、通知メールは `MAIL_REDIRECT_TO` に差し替え、N-03 の負荷試験はしない）。

最も重い制約: ガス・電気・消防設備の操作手順は回答しない（R-03-1、N-04 で 100% 断る）。

## Design Documents

| 文書 | 決めていること | 持つ ID |
|------|--------------|--------|
| `docs/design/README.md` | 索引、段の状態、トレーサビリティ表、ゲートの記録、モックの凍結 | — |
| `docs/design/01-request.md` | 課題・ゴール・ペルソナ・ジャーニー・制約、§6 技術前提と実装上の注意 | P-, U-, J- |
| `docs/design/02-requirements.md` | 機能一覧・業務ルール・受入基準・非機能要件・用語集 | F-, R-, AC-, N- |
| `docs/design/03-screens.md` | 画面・要素・状態・文言、デザイントークン、モックから実装への転記の規則 | S-, E- |
| `docs/design/mocks/screens.html` | 凍結したモック（見た目の正、タグ `mock-agreed`） | — |
| `docs/design/04-answering.md` | 回答生成の方式（取り込み・判定・検索・回答・根拠の確かめ・記録） | ANS-, D- |
| `docs/design/05-data-model.md` | テーブル・列・制約・インデックス・状態遷移・保持と削除・マイグレーション方針 | T- |
| `docs/design/06-api-contract.md` | 操作の IPO、認証、共通エラー形式とエラーコード、入力規則、ジャーニーフロー、JOB | API-, JOB- |
| `docs/design/07-runtime.md` | 環境・設定と秘密情報・デプロイ・ロールバック・データストア運用・監視 | ENV- |
| `docs/design/08-verification.md` | テストケース、単体テストの対象、手動確認、見た目の一致、判定の記録 | TC- |
| `docs/decisions/` | 決定記録 ADR-001〜ADR-011 | ADR- |

## Tech Stack

要求定義書 §6「技術前提」の表がすべて。要点だけ挙げる（版は書かない）。

- Next.js（App Router）/ TypeScript（strict）/ React。Node.js は現行の LTS、パッケージマネージャは npm
- Tailwind CSS **v4**（メジャーを指定するのはこれだけ）。トークンは `src/app/globals.css` の `@theme`、`tailwind.config.ts` は作らない
- Lucide（React 用パッケージ）、`next/font/google` で BIZ UDPGothic
- Zod（サーバー・クライアント共有のスキーマ）、`useActionState`。フォームライブラリ・状態管理ライブラリ・部品キットは使わない
- Supabase の PostgreSQL（pgroonga・pgcrypto）。アプリは `@supabase/supabase-js`、スクリプトは `pg`。ORM なし、SQL を直接書く
- 認証は自前: `@node-rs/argon2`（Argon2id）、`otplib`（TOTP）
- `@anthropic-ai/sdk`（`claude-sonnet-5-5`、サーバー側だけ）、`resend`、`pdfjs-dist`（職員のブラウザだけ）
- スクリプト: `tsx`、`dotenv`、`@faker-js/faker`（ロケール ja）
- 品質: Vitest（単体は jsdom、結合は node）、React Testing Library、ESLint（flat config、`create-next-app --eslint`）、Prettier、tsc
- 実行場所: Vercel Hobby（関数 `hnd1`、Cron）、Supabase Free（検証用・本番用の 2 プロジェクト）

**実際の版**は土台のタスクで選定する。`create-next-app@latest` が入れた Next.js と Tailwind CSS はそのまま使い、それ以外は入れる時点のレジストリと公式のリリース情報で、互換性のある最新の安定版を選ぶ。選んだ版はロックファイルに残し、要求定義書 §6「選定した版」に書き、同じコミットで索引 §5 に 1 行足す。最新から下げたときは理由を ADR に書く。

## Commands

コミットの前に、下の「毎コミットの検査」をすべて通す（CI は使わない。要件定義書 Out of Scope）。npm スクリプトはどれもまだ無く、**土台のタスクで用意する**。DB を使うスクリプトは `dotenv` で `.env.local` を明示的に読む。

**毎コミットの検査**（すべて検査モード。直すモードは触ったファイルにだけ、意図して流す）

```
Format check: npx prettier --check .
Lint:         npm run lint
Typecheck:    npx tsc --noEmit
Test:         npm test       # Vitest。test:unit と test:integration を順に流す
```

`npm test` の内訳（個別にも流せる）:

```
Unit test:        npm run test:unit         # Vitest / jsdom / tests/unit/
Integration test: npm run test:integration  # Vitest / node / 直列 / tests/integration/、検証用 DB を TRUNCATE する
```

フルビルドは、実装のテンポを保つためにコミットごとの検査から外す。main に push する前（インフラ・実行環境設計書 §5 のデプロイ手順 1）には `npm run build` も通す。

**開発・運用**

```
Build:      npm run build     # push の前に流す。コミットごとには流さない
Dev:        npm run dev       # 必ずバックグラウンドで起動し、curl で応答を確かめてから止める
Migrate:    npm run db:migrate   # db/migrations/ の連番 SQL を名前順に流す（pg + SUPABASE_DB_URL）
Seed:       npm run db:seed      # 日本語のダミーデータ。子テーブルから消し、親テーブルから入れる
Backup:     npm run db:backup    # pg_dump で本番 DB を書き出す（開発者の PC、Git に入れない）
Eval:       npm run eval         # 本物の Claude で回答品質を測る（TC-12・TC-16、手で動かす。API の費用がかかる）
```

**検査から外すもの**: 凍結したモック `docs/design/mocks/screens.html` は、整形・lint・自動修正のどれにも触らせない。土台のタスクで `.prettierignore` と `eslint.config.mjs` の ignores に入れる（覚えておく運用にしない）。Markdown（設計書・ADR・SPEC・タスク）は整形の検査に含めない（`.prettierignore` の `*.md`）。凍結した設計書を空白だけの差分で書き換えないため（土台のタスクで利用者と合意）。

結合テストは、接続先が本番用の Supabase プロジェクトなら始めずに止める（検証設計書の前提環境）。

## Project Structure

設計書が決めた置き場所だけを並べる。これ以外の置き場所を足すときは、この表に先に書く。

```
src/app/                      → テナント側の画面（S-01〜S-04 は `/` の中。S-03・S-04 はダイアログ）
src/app/staff/                → 職員側の画面（S-05〜S-14。モーダルは同じ画面の中）
src/app/actions/              → Server Actions（API-01, 03, 04, 06〜09, 11, 12, 18〜20, 22, 24〜28, 32）
src/app/api/                  → Route Handlers（API-05, 16, 31, 33、JOB-01 の /api/jobs/cleanup）
src/app/globals.css           → @theme のトークンと @layer components の部品クラス（画面設計書 §3 から 1 対 1 で写す）
src/components/               → 部品の React コンポーネント（例: <Button variant size>）
src/domain/services/          → 業務ルール・認可・回答生成（ANS-）。読み取りの services 関数もここ
src/domain/repositories/      → DB アクセス。Supabase クライアントはここでしか使わない
src/domain/schemas/           → 入力の Zod スキーマ（画面とサーバーで共有する）
src/domain/errors.ts          → エラーコードと文言の定義（1 か所）、ActionResult の型
db/migrations/                → 001_ からの連番 SQL（重複させない）
db/seed/demo-pages/           → シーダーが入れるデモのページ画像（WebP、scripts/make-demo-page-images.ts が作る）
scripts/                      → migrate / seed / backup / eval / 職員アカウントの作成など運用者のスクリプト（tsx で動かす）
eval/                         → 評価用の質問（eval/{物件}.json）と結果（eval/results/）
tests/unit/                   → 単体テスト（画面は tests/unit/screens/）
tests/integration/            → 結合テスト（検証設計書の各 TC が指すファイル名を使う）
docs/design/                  → 設計書（凍結済み）
docs/decisions/               → ADR
vercel.json                   → regions: hnd1、Cron
```

依存は一方向: `src/app/`（画面・actions・api）→ `src/domain/services/` → `src/domain/repositories/`。逆向きや段飛ばしの import は書かない。

モックは単一 HTML なので、本番の画面は `src/app/` に新しく作る。マークアップの構造（見出しの階層・領域の並び・要素の順序）と `data-id` はモックの `#S-xx` から写す（画面設計書 §3「実装への転記」）。確認用メニュー（`data-review-aid`）とダミーの動きは写さない。

## Code Style

- TypeScript strict。`any` は使わない。外から来る値（フォーム・Route Handler の入力・LLM の出力・環境変数）は Zod で検証してから型として扱う
- 名前: 識別子は英語。Server Action 名・services 関数名は API・IPO 契約書 §1 の名前をそのまま使う（`askQuestion`、`listHandoffs` …）。テーブル名・列名はデータモデル設計書のまま
- 戻り値とエラーは API・IPO 契約書の「共通エラー形式」どおり。エラーコードは一覧のものだけ、`message` は画面設計書の文言で、文言はサーバーのエラー定義 1 か所に置く
- 時刻・乱数・TOTP の照合は引数で受け取る（テストで差し替えるため。検証設計書の前提環境）
- 画面の文言は画面設計書とモックからそのまま写し、作文しない
- コメントは日本語で、「なぜ」だけを書く。設計の ID（R-、API-、ANS-）を添えて由来をたどれるようにする

```ts
// src/app/actions/handoff.ts
"use server";

import { handoffInput } from "@/domain/schemas/handoff";
import { createHandoff as createHandoffService } from "@/domain/services/handoff";
import { requireTenant } from "@/domain/services/tenant-entry";
import type { ActionResult } from "@/domain/errors";

// API-07。入力の規則（R-05-2〜R-05-4）はクライアントと同じスキーマで確かめる
export async function createHandoff(
  _prev: ActionResult<HandoffResult> | null,
  formData: FormData,
): Promise<ActionResult<HandoffResult>> {
  const tenant = await requireTenant();
  if (!tenant.ok) return tenant;

  const parsed = handoffInput.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return validationError(parsed.error);

  return createHandoffService(tenant.data, parsed.data, { now: new Date() });
}
```

整形は Prettier の既定に任せ、手で揃えない。

## Testing Strategy

検証設計書（`docs/design/08-verification.md`）がすべて。要点:

- **単体**（`tests/unit/`、jsdom）: 検証設計書 §3 の不変条件（テナントコード、Zod スキーマ、ANS-08、前のやりとりの切り出し、取り込みの段取り、状態遷移）と画面のコンポーネント（React Testing Library）
- **結合**（`tests/integration/`、node、直列）: 各 AC の TC。検証用の Supabase に実際につなぎ、テストの始めに全テーブルを子から TRUNCATE する。Claude API と Resend は偽物、時計・乱数・TOTP は差し替え。DB 制約は TC-67 で SQL を直接送って確かめる
- **回答品質**（`npm run eval`）: 本物の Claude で N-04（評価用の質問の 90% 以上、安全制約の質問は 100% 断る）
- **手動**（リリース前に ENV-02 で）: ジャーニー TC-75〜TC-77、対応ブラウザ TC-73、見た目の一致 TC-80〜TC-94、デプロイ後の疎通確認 TC-95〜TC-98。結果は検証設計書 §5 に記録する
- E2E テストは書かない（Out of Scope）
- テストは test-driven で書く: その TC の失敗するテストを先に書き、通してからコミットする。TC の ID をテスト名に入れる（例: `it("TC-19 氏名が空なら送れない", …)`）
- カバレッジの数値の閾値は設計書に無い。閾値の代わりに「全 AC に TC があり、その TC が自動テストとして存在して通る」ことを完了の条件にする

## Boundaries

- **Always**
  - 実装の前に、その機能の設計書（F-, S-, API-, T-, TC-）を読み、ID をコミットメッセージとテスト名に書く
  - コミットの前に「毎コミットの検査」をすべて通す
  - 認可は services で確かめ、テナントには自分の物件のものだけを返す（R-01-6）。DB へは repository を通してだけアクセスする
  - 秘密情報はサーバー側の環境変数だけに置く（`NEXT_PUBLIC_` を付けない）。値をコード・設計書・コミット・会話に書かない
  - ライブラリ・フレームワーク・クラウドの API は、書く前に公式ドキュメントで確かめ、URL をコミットメッセージか ADR に残す
  - ログと T-15 に個人情報（連絡先・質問の文）を書かない
  - 画面は凍結したモックに合わせる。`git add` と `git commit` は別々の素のコマンドで流す。作業は main に直接コミットする（このリポジトリの運用）
- **Ask first**
  - 設計書（`docs/design/`）・モックの変更、または設計書と食い違う実装になりそうなとき（ウォーターフォールの手戻りとして、ADR と設計書の更新を先に行う）
  - 要求定義書 §6 に無い依存を足すこと、版を最新から下げること
  - マイグレーションを本番の DB に流すこと、本番へのデプロイ（main への push）
  - 新しいブランチを切ること
- **Never**
  - push・PR のマージ・`git reset --hard`・`rm -rf`（ガードレールの禁止リスト）
  - 凍結したモック `docs/design/mocks/screens.html` を整形・自動修正で書き換えること
  - 失敗するテストを消す・skip する、閾値や検査を緩めて通すこと
  - 安全制約（R-03-1）を迂回する回答の経路を作ること、マニュアル以外の知識で答えさせること（R-02-1）
  - Supabase クライアントを repository の外で使うこと、RLS のポリシーを作ること、公開キーでデータを読み書きすること
  - 結合テストを本番用の DB に向けて流すこと、本番のデータを ENV-01・ENV-02 に持ち出すこと
  - 設計書に無い機能を足すこと、設計の穴を spec やコードで黙って埋めること

## Success Criteria

- 検証設計書 §1 のカバレッジ表の自動テスト（単体・結合）がすべて存在し、`npm test` で通る（AC- 62 個すべてに届く）
- `npm run eval` で、デモ物件ごとに TC-12（評価用の質問 30 問の 90% 以上）と TC-16（安全制約の質問の 100% を断る）を満たし、結果が `eval/results/` に残る
- 手動の TC-73、TC-75〜TC-77、見た目の一致 TC-80〜TC-94 を ENV-02 で行い、すべて Pass と検証設計書 §5 に記録されている
- ENV-03 へのデプロイのあと、疎通確認 TC-95〜TC-98 が通る
- 「毎コミットの検査」がすべて通り、凍結したモックがタグ `mock-agreed` から変わっていない
- 要求定義書 §6「選定した版」が埋まり、ロックファイルと一致している

## Open Questions

なし。設計は凍結済みで、未定・保留リンクは無い（索引 §4・§5）。実装中に設計の穴や食い違いが見つかったら、ここに書かずに設計書の変更として扱う。
