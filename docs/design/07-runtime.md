# インフラ・実行環境設計書: Tenant-Portal

> V モデル: L4 詳細設計・インフラ・実行環境 / 確かめるもの: デプロイ後の疎通確認（検証設計書の前提環境）
> 導出元: 非機能要件（02 §4）。各行がどの N- を満たすか（または、どこで妥協したか）を書く。

決定日: 2026-10-10（frontier-questioning 3 ラウンド。ラウンド 3 の前に、利用者が「個人のポートフォリオとして無料枠で長く動かす」方針に変えた。ADR-010）

**実行の形**: デプロイ型のサービス（Next.js の単一アプリを Vercel の関数で動かし、DB は Supabase）。定期処理は Vercel の Cron
**デプロイ先・実行場所**: アプリは Vercel の Hobby（無料）で `*.vercel.app` の標準の URL。DB は Supabase の Free（無料）。理由: お題の与件（要求定義書 §6: アプリは Vercel・DB は Supabase・Docker なし）と、利用者の方針「個人のポートフォリオ（実績公開用）として、無料枠で長期間低コストに動かす」（ADR-010）。Vercel Hobby は個人の非商用利用に限る規約で、ポートフォリオはそれに合う
**技術スタック**: TypeScript / Next.js（App Router）/ Tailwind CSS v4 / Supabase の PostgreSQL（pgroonga・pgcrypto）/ Claude API（Claude Sonnet 5.5）/ Resend / PDF.js。すべて要求定義書 §6 の与件か、前の段で決めたもの。版は土台作成時に選定し §6「選定した版」とロックファイルに記録する
**運用者**: 開発者 1 名（利用者本人）。デプロイ・リリース・マイグレーション・バックアップ・アラートの受信・DNS や各サービスの設定をすべて担う

## 0. 本番システムとしての理想と、ポートフォリオ環境での妥協

要件定義書の N- は「本番システムとしての理想」として書き換えずに残す。この環境はポートフォリオで、無料枠の制約のために次の妥協と回避策を取る。本番として動かすときは「理想の構成」の列に切り替える。

| 対象 | 本番システムとしての理想（要件・前の推奨） | ポートフォリオ環境での実際 | 妥協の内容と回避策 |
|------|---------------------------------------|------------------------|------------------|
| N-02 可用性（24 時間 365 日、月間稼働率 99.5%） | Vercel Pro（商用可）、Supabase Pro（一時停止なし、毎日のバックアップ 7 日）、UptimeRobot Solo（1 分ごと） | Vercel Hobby、Supabase Free、UptimeRobot Free（5 分ごと） | Supabase Free は 7 日間 DB への問い合わせが少ないと一時停止する。UptimeRobot から 5 分ごとに `GET /api/health`（API-33）を呼び、実際にテーブルを 1 回読ませて止まらないようにする。止まったときは警告メール（約 1 週間前）を受けて、Supabase のダッシュボードから再開する（停止から 1 年以内なら戻せる）。稼働率は測るが、99.5% を約束しない |
| N-02 計画停止の告知 | T-14 に運用者が登録（S5） | 同じ | 変更なし |
| N-03 規模（全物件 200 件・1,200 社） | Supabase Pro（8GB）で約 1GB のページ画像を持つ | Supabase Free（500MB）。デモの物件は 3 件まで | 全物件の規模は持てない。データモデル設計書の容量の見込み（3 物件で約 15MB）の範囲で動かす。全物件の規模の負荷試験は、この環境では行わない |
| N-05 反映（30 分以内、止まった取り込みは 30 分で失敗） | JOB-01 を 10 分ごと | JOB-01 は 1 日 1 回（Hobby の Cron の上限、時刻は ±59 分） | 取り込みの 30 分の打ち切りは、S-11・S-12 を開いたとき（API-21・API-23）にも判定するので、画面の表示は 30 分で「失敗」になる。DB 上の後片づけは翌日の JOB-01 |
| N-08 データの削除（連絡先 1 年・履歴 2 年） | JOB-01 で削除（10 分ごと） | JOB-01 で削除（1 日 1 回） | 期限を過ぎてから最大 1 日（＋1 時間）遅れて消える |
| N-09 費用（年 100 万円以内） | Vercel Pro 月 $20、Supabase Pro 月 $25、UptimeRobot Solo 月 $10、Resend 無料〜月 $20、Claude API 年 約 25 万円 | Vercel・Supabase・UptimeRobot・Resend はすべて無料。Claude API だけ従量（Anthropic の Console で月 $10 の上限） | 月 $10 を超えた月は、質問が S-02.E-21「回答を取得できませんでした…」になる |
| R-05-7 通知メール（問い合わせ担当の全員へ） | 独自ドメインを Resend で確認し、職員全員に送る | 独自ドメインなし。送信元は `onboarding@resend.dev` で、Resend の規約上、アカウントの持ち主のアドレスにしか送れない | 環境変数 `MAIL_REDIRECT_TO`（開発者のアドレス）があるときは、全員の代わりにそのアドレス 1 つにだけ送り、件名の先頭に「【デモ】」を付ける（API-07）。空のときは R-05-7 どおり全員に送る |
| 監視・ログ | Vercel Pro のログ 1 日、ログの転送 | Vercel Hobby のログは 1 時間 | アプリのエラーを T-15 に 90 日残し、JOB-01 が前日のエラーの要約を開発者にメールする（Q12） |
| バックアップ・復元（N-02） | Supabase Pro の毎日のバックアップ（7 日） | 自動のバックアップなし | 開発者の PC から `pg_dump` で、マイグレーションの前と月 1 回に手で取る。失うのは前回のバックアップ以降のデータで、ポートフォリオとして許容する（Q13） |
| ロールバック | Vercel Pro は過去の本番デプロイのどれにでも戻せる | Vercel Hobby は直前の 1 つだけ | それより前に戻すときは、Git で戻したコミットを main に push する（Q15） |
| ドメイン・TLS | 独自ドメイン（Vercel の初年度無料ドメイン） | `〈プロジェクト名〉.vercel.app` | 証明書は Vercel が自動で発行・更新する。メールの送信元ドメインは持たない |
| 公開範囲 | 管理会社のテナントと職員 | デモのテナントコードと職員アカウントは公開せず、見せたい相手に個別に渡す（Q14） | 誰でも質問できる状態にしないことで、Claude API の費用を守る |

## 1. 構成図

```mermaid
flowchart LR
    U1[テナント担当者 U-01] -->|HTTPS| V
    U2[職員 U-02 / U-03] -->|HTTPS| V
    subgraph Vercel["Vercel Hobby（関数は東京 hnd1）"]
      V[Next.js アプリ<br/>画面・Server Actions・Route Handlers]
      C[Cron 1 日 1 回 → JOB-01]
    end
    V -->|SUPABASE_SECRET_KEY / repository 経由| DB[(Supabase Free<br/>PostgreSQL 東京 ap-northeast-1)]
    C --> V
    V -->|ANS-03・05・07| AN[Anthropic Claude API<br/>claude-sonnet-5-5]
    V -->|S-15・エラーの要約| RS[Resend Free<br/>onboarding@resend.dev]
    RS --> DEV[開発者のメール]
    UR[UptimeRobot Free 5 分ごと] -->|GET /api/health| V
    UR -->|停止の通知| DEV
```

| コンポーネント | 役割 | 実行形態 | 対応する N- |
|--------------|------|---------|------------|
| Next.js アプリ | 画面・Server Actions・Route Handlers（API-01〜API-33） | Vercel Functions（Node.js、Fluid compute、関数の地域は `hnd1`、最大 300 秒） | N-01, N-02, N-06, N-07 |
| Cron | JOB-01 を 1 日 1 回呼ぶ | Vercel Cron（Hobby: 1 日 1 回、時刻は ±59 分）。`vercel.json` の `crons` に `0 19 * * *`（Cron の時刻は常に UTC なので、日本時間 4:00。https://vercel.com/docs/cron-jobs 。タスク 31 で補足） | N-05, N-08 |
| データベース | 全テーブル（T-01〜T-15）、全文検索 | Supabase Free（PostgreSQL、東京 ap-northeast-1、500MB） | N-01, N-03, N-06, N-08 |
| Claude API | 取り込みの読み取り・判定・回答 | 外部サービス（Anthropic、従量課金、月 $10 の上限） | N-01, N-04, N-09 |
| Resend | 引き継ぎの通知メール・エラーの要約メール | 外部サービス（無料、月 3,000 通・1 日 100 通） | N-02（運用）, R-05-7 |
| UptimeRobot | 外からの死活監視、Supabase の一時停止の防止 | 外部サービス（無料、5 分ごと） | N-02 |
| 職員のブラウザ | PDF のページ分割・画像化（PDF.js、ADR-008） | Chrome・Edge・Safari・Firefox の現行版 | N-05 |

## 2. 環境

| ID | 環境 | 用途 | URL / 到達方法 | データ | 誰が使う |
|----|------|------|---------------|--------|---------|
| ENV-01 | ローカル | 開発、単体テスト・結合テスト | `http://localhost:3000`（`npm run dev` をバックグラウンドで起動）。DB は検証用の Supabase プロジェクト | 日本語のダミーデータ（シーダー、faker の ja）。デモ用の PDF | 開発者 |
| ENV-02 | 検証（プレビュー） | main に入れる前の確認、マイグレーションの事前確認 | Vercel のプレビュー URL（main 以外のブランチを push すると作られる）。DB は ENV-01 と同じ検証用プロジェクト | ENV-01 と同じ | 開発者 |
| ENV-03 | 本番（ポートフォリオ） | ポートフォリオとして公開するデモ | `https://〈プロジェクト名〉.vercel.app`（main を push すると更新）。DB は本番用の Supabase プロジェクト | デモ用の物件 3 件まで・テナント・職員（日本語のダミー）、見せた相手の質問の履歴 | 開発者、開発者がコードを渡した閲覧者 |

Supabase Free は 2 プロジェクトまでなので、検証用（ENV-01・ENV-02 で共有）と本番用（ENV-03）の 2 つにする。本番のデータを ENV-01・ENV-02 に持ち出さない。検証設計書の結合テストは ENV-01 で、デプロイ後の疎通確認は ENV-02 と ENV-03 で行う。

## 3. ネットワーク・アクセス

| 項目 | 内容 | 対応する N- |
|------|------|------------|
| 公開範囲 | アプリは HTTPS でインターネットに公開。テナント側はテナントコード、職員側はメール・パスワード・ワンタイムコードが無いと使えない。デモのコードとアカウントは公開しない（§0） | N-06 |
| DB への到達 | アプリからは `@supabase/supabase-js` と `SUPABASE_SECRET_KEY`（サーバー側だけ）。マイグレーション・シーダー・バックアップは開発者の PC から `pg`・`pg_dump` で `SUPABASE_DB_URL`（Session pooler の URI） | N-06 |
| 行の保護 | 全テーブルで RLS を有効にしポリシーなし（公開キーでは読み書きできない、データモデル設計書） | N-06 |
| 人の権限 | Vercel・Supabase・Anthropic・Resend・UptimeRobot のアカウントは開発者 1 人。各サービスで 2 段階認証を有効にする | N-06 |
| 応答ヘッダー | 全パスに `next.config.ts` の `headers()` で付ける。CSP（nonce なし。`default-src 'self'`、`script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'`、`img-src 'self' blob: data:`、`font-src 'self' data:`、`object-src 'none'`、`base-uri 'self'`、`form-action 'self'`、`frame-ancestors 'none'`、`upgrade-insecure-requests`）、`X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: same-origin`、`Strict-Transport-Security: max-age=63072000; includeSubDomains`。職員画面を罠サイトの iframe に読み込ませる操作の誘導（クリックジャッキング）を防ぐ。nonce は全画面を動的にするので使わない（Next.js 同梱ドキュメント content-security-policy.md「Without Nonces」。2026-10-14 レビューで補足） | N-06 |
| Cron の保護 | `GET /api/jobs/cleanup` は `Authorization: Bearer {CRON_SECRET}` が一致しないと 401 | N-06 |
| TLS・ドメイン | `*.vercel.app` の証明書を Vercel が自動で管理する。HTTP は HTTPS へ転送される | N-06 |
| 関数の地域 | Vercel の関数の地域を東京（`hnd1`）にする（`vercel.json` の `regions`）。DB と同じ東京に置き、往復の遅れを減らす | N-01 |

## 4. 設定と秘密情報（値は書かない）

| 変数名 | 用途 | 環境ごとに異なるか | 管理場所 | 由来 |
|--------|------|-----------------|---------|------|
| NEXT_PUBLIC_SUPABASE_URL | Supabase のプロジェクト URL | Yes（検証用 / 本番用） | ENV-01: `.env.local`（Git 管理外）、ENV-02・ENV-03: Vercel の環境変数（Preview / Production） | §6 |
| NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY | Supabase の公開キー（§6 の与件として置く。RLS のためアプリのデータ操作には使わない） | Yes | 同上 | §6 |
| SUPABASE_SECRET_KEY | サーバー側の DB 操作（repository） | Yes | 同上（サーバー専用） | §6, データモデル |
| SUPABASE_DB_URL | マイグレーション・シーダー・バックアップ（開発者の PC のスクリプトだけ） | Yes | `.env.local`（検証用）と、開発者の PC の本番用の別ファイル（Git 管理外）。Vercel には置かない。本番用のファイルは `.env.prod-db` のように Next.js が読まない名前にし（`.env.production.local` などは手元のビルドに本番の値が入る）、`npm run db:migrate`・`npm run db:backup`・`npm run notice`・職員のスクリプトに `--env <ファイル>` で渡す。シーダーは検証用だけ（タスク 35 で補足） | §6 |
| ANTHROPIC_API_KEY | Claude API | No（同じキーで、Anthropic の Console で月 $10 の上限） | `.env.local`、Vercel（Preview / Production） | ADR-007, ANS- |
| RESEND_API_KEY | メール送信 | No | 同上 | ADR-009, API-07, JOB-01 |
| MAIL_FROM | 送信元アドレス（この環境では `onboarding@resend.dev`。値は秘密ではないが環境で変えるため変数にする） | No | 同上 | API-07, JOB-01 |
| MAIL_REDIRECT_TO | 通知メールの差し替え先（開発者のアドレス）。空なら R-05-7 どおり全員に送る | No（この環境ではすべて開発者のアドレス） | 同上 | §0, API-07 |
| ALERT_MAIL_TO | エラーの要約メールの宛先（開発者のアドレス） | No | 同上 | JOB-01 |
| APP_BASE_URL | S-15 のリンクの先頭（`https://〈プロジェクト名〉.vercel.app` / プレビュー / `http://localhost:3000`） | Yes | 同上 | S-15, API-07 |
| TENANT_CODE_HMAC_KEY | テナントコードの HMAC の鍵（32 バイト以上のランダム値） | Yes（検証用と本番用で別） | 同上（サーバー専用） | API-01, API-18, API-19 |
| TOTP_ENCRYPTION_KEY | 認証アプリの秘密鍵の暗号化（AES-256-GCM、32 バイトのランダム値を base64 で書いた値。例: `openssl rand -base64 32`） | Yes | 同上（サーバー専用） | API-09〜API-11 |
| CRON_SECRET | Cron の呼び出しの確認（16 文字以上のランダム値） | Production だけ | Vercel（Production） | JOB-01 |
| TEST_SUPABASE_PROJECT_REF | 検証用の Supabase プロジェクトの ref（秘密ではない識別子）。結合テストは、`SUPABASE_DB_URL` と `NEXT_PUBLIC_SUPABASE_URL` がこの ref のプロジェクトを指すときだけ始める（検証設計書 前提環境） | ENV-01 だけ | `.env.local`。Vercel と本番用のファイルには置かない | 検証設計書 前提環境 |

値は設計書・コミット・会話に書かない（§6 の実装上の注意）。鍵を作り直すと、TENANT_CODE_HMAC_KEY は全テナントコードの再発行、TOTP_ENCRYPTION_KEY は全職員の認証アプリの登録のやり直しが要る。

## 5. ビルド・デプロイ・ロールバック

| 項目 | 内容 |
|------|------|
| ブランチ戦略 | main が本番（ENV-03）。作業は main で直接コミットしてよい（このリポジトリのこれまでの運用）。本番の前に確かめたい変更は、別のブランチを push してプレビュー（ENV-02）で確かめてから main に入れる |
| push の前の検査 | 手元で `npm run lint`・`npm run typecheck`（tsc）・`npm test`（Vitest）を通す。CI は使わない（要件定義書 Out of Scope） |
| デプロイのトリガー | Vercel の Git 連携。main への push で本番、それ以外のブランチの push でプレビュー |
| デプロイ手順 | 1. 手元の検査を通す 2. マイグレーションがあれば §6 の手順で検証用の DB に流し、ENV-02 で確かめる 3. 本番の DB のバックアップを取る（§6 データストア運用） 4. 本番の DB にマイグレーションを流す 5. main に push する 6. Vercel のビルドとデプロイが終わったら §8 の疎通確認をする |
| マイグレーション適用 | `npm run db:migrate`（`db/migrations/` の連番 SQL を名前順に、`pg` で `SUPABASE_DB_URL` に流す自作の仕組み、§6）。開発者の PC から、検証用 → 本番の順（本番は `npm run db:migrate -- --env <本番用のファイル>`。タスク 35 で補足）。前のバージョンのアプリでも動く「足すだけ」の変更にし、消す変更は次のリリースで行う（データモデル設計書 §7） |
| ロールバック（アプリ） | Vercel の即時ロールバックで直前の本番デプロイに戻す（Hobby は直前の 1 つだけ。数秒）。それより前に戻すときは、Git で戻したコミットを main に push する（数分） |
| ロールバック（DB） | 戻すマイグレーションは書かない。直す変更を新しいマイグレーションとして足す。データが壊れたときは、手順 3 のバックアップから戻す（それ以降のデータは失う。§0 で許容） |
| リリース承認 | 開発者本人 |

```mermaid
flowchart LR
    Check[手元の検査] --> Mig1[検証用 DB に流す] --> Prev[ENV-02 で確かめる] --> Bk[本番 DB のバックアップ] --> Mig2[本番 DB に流す] --> Push[main に push] --> Deploy[Vercel が本番にデプロイ] --> Smoke[疎通確認]
```

## 6. データストア運用

| 項目 | 内容 | 対応する N- |
|------|------|------------|
| 配置 | Supabase Free、東京（ap-northeast-1）。冗長化は Supabase の標準のまま | N-01, N-02 |
| 一時停止の防止 | UptimeRobot が 5 分ごとに `GET /api/health`（API-33）を呼び、T-14 を 1 回読む（1 日 288 回の問い合わせ） | N-02（§0） |
| 一時停止したとき | 警告メール（停止の約 1 週間前）と停止の通知メールを開発者が受ける。Supabase のダッシュボードで「Resume project」を押して戻す（データは保たれる、停止から 1 年以内） | N-02（§0） |
| バックアップ | 開発者の PC から `npm run db:backup`（`pg_dump` で本番の DB を 1 ファイルに書き出すスクリプト）。マイグレーションの前と、毎月 1 日に手で行う。ファイルは開発者の PC に置き、Git に入れない。直近 3 回分を残す。書き出すのは public の表のデータだけ（スキーマはマイグレーションで作る）で、先頭に「トリガーを止めて public の表を空にする」前置きを付ける。本番は `npm run db:backup -- --env <本番用のファイル>`（既定は `.env.local` の検証用）。ファイルは `backups/{接続先のユーザー名}-{日本時間の日時}.sql`、権限 600。`pg_dump` は DB と同じか新しい版（DB は 17 なので `postgresql-client-18`、PostgreSQL の公式の apt リポジトリ）。パスワードは引数に出さず `PGPASSWORD` で渡す（タスク 33 で補足） | N-02（§0） |
| 復元 | `psql` でバックアップのファイルを本番の DB に流し込む（`psql --single-transaction -v ON_ERROR_STOP=1 -f <ファイル> --dbname <接続先>`。同じマイグレーションを当てた DB に戻す。途中で失敗したら何も変わらない）。復元の手順は、最初のバックアップを取ったときに検証用の DB で一度試す（タスク 33 で補足。https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore 、https://www.postgresql.org/docs/current/app-pgdump.html ） | N-02 |
| 容量 | 500MB まで。デモの物件は 3 件まで（ページ画像 約 15MB）。Supabase のダッシュボードで使用量を月 1 回確かめ、400MB を超えたらデモの冊を減らす | N-03（§0） |

## 7. 監視・ログ・アラート

| 項目 | 内容 | 対応する N- |
|------|------|------------|
| 死活監視 | UptimeRobot Free が 5 分ごとに `GET /api/health` を確かめる。200 以外が続いたら開発者にメール | N-02 |
| 稼働率 | UptimeRobot の月ごとの稼働率の記録で測る（§0 のとおり 99.5% は約束しない） | N-02 |
| ログ | アプリはエラーを Vercel のログ（1 時間保持）に出し、同じ内容を T-15 に書く（API・IPO 契約の共通エラー形式）。T-15 は 90 日で JOB-01 が消す。リクエストごとに ID を振り、ログと T-15 の両方に入れて追えるようにする。個人情報（連絡先・質問の文）はログにも T-15 にも書かない | N-06, N-08 |
| エラーの知らせ | JOB-01 の最後に、前日（日本時間）の T-15 が 1 件以上あれば、件数を種類別に数え、最新 20 件の要約（日時・操作・コード）を ALERT_MAIL_TO にメールする。テキストメールで、件名は「【テナントポータル】前日のエラー {n} 件（{YYYY-MM-DD}）」、本文は記録した件数・種類別の件数・新しい順の各行（日時 操作 コード 要約）・確かめる場所・送信専用の注記。ALERT_MAIL_TO が無ければ送らない。Idempotency-Key は日付ごとに 1 つ（`src/domain/mail/error-digest.ts`。タスク 31 で補足） | N-02 |
| 性能（N-01） | T-12.elapsed_ms から、月ごとの 95 パーセンタイルを SQL で集計する（開発者が月 1 回） | N-01 |
| 反映時間（N-05） | T-08.uploaded_at と finished_at の差を、月ごとに SQL で集計する | N-05 |
| 費用（N-09） | Anthropic の Console の月の上限 $10。Resend・Vercel・Supabase・UptimeRobot は無料枠の使用量をダッシュボードで月 1 回確かめる | N-09 |
| 回答品質（N-04） | 評価用の質問を開発側のテストで実行する（検証設計書） | N-04 |

## 8. 疎通確認（デプロイ後）

| # | 確認 | 期待 | 環境 |
|---|------|------|------|
| 1 | `GET /api/health` | 200 `{ "status": "ok" }` | ENV-02, ENV-03 |
| 2 | `/` を開き、デモのテナントコードで入場し、空調の質問をする | 根拠つきの回答が返り、根拠のタブで S-03 が開く（検証設計書で TC- を割り当てる） | ENV-02, ENV-03 |
| 3 | `/staff` に職員でログインし、引き継ぎの一覧（S-07）を開く | 一覧が出る | ENV-02, ENV-03 |
| 4 | `GET /api/jobs/cleanup` を `CRON_SECRET` なしで呼ぶ | 401 | ENV-03 |
| 5 | `curl -I` で `/` と `/staff` を取る | §3「応答ヘッダー」の 5 つが付いている（TC-100） | ENV-02, ENV-03 |

## 9. コスト概算

| 項目 | 月額の目安 | 前提 |
|------|-----------|------|
| Vercel Hobby | $0 | 個人の非商用利用。関数・転送量は無料枠の範囲 |
| Supabase Free | $0 | 2 プロジェクト、各 500MB |
| Resend Free | $0 | 月 3,000 通・1 日 100 通。宛先は開発者だけ |
| UptimeRobot Free | $0 | 50 モニター・5 分ごと |
| Claude API | $10 以下 | Anthropic の Console の月の上限 |
| 合計 | 月 $10 以下（年 約 1.8 万円以下、1 ドル 150 円） | 本番として動かすときの見込みは §0 の「理想」の列 |

確かめた資料:
- https://vercel.com/docs/plans/hobby
- https://vercel.com/docs/cron-jobs/usage-and-pricing
- https://vercel.com/docs/cron-jobs/manage-cron-jobs
- https://vercel.com/docs/instant-rollback
- https://vercel.com/docs/functions/configuring-functions/region
- https://vercel.com/docs/functions/limitations
- https://supabase.com/pricing
- https://supabase.com/docs/guides/platform/free-project-pausing
- https://resend.com/pricing
- https://resend.com/docs/knowledge-base/403-error-resend-dev-domain
- https://uptimerobot.com/pricing/

## 完了チェック

- [x] デプロイ先と技術スタックは要求定義書 §6 の与件と、利用者が文章で示した方針（ADR-010）から書いた。メニューから選ばせていない
- [x] 実行環境を縛る行は、それが満たす（または妥協した）N- を名指す。N-01・N-02・N-03・N-05・N-06・N-08・N-09 のすべてにどれかの行がある。N-04・N-07 は検証設計書と画面設計書が持つ
- [x] 検証設計書が使う環境（ENV-01〜ENV-03）に、到達方法とデータの方針がある
- [x] 操作とコンポーネントが使う変数を、名前・用途・管理場所で書いた。値は書いていない
- [x] デプロイ手順は順序つきで、状態を変える手順（マイグレーション・デプロイ）に戻し方がある。DB のバックアップ以降のデータを失いうることは §0 で許容と記録した
- [x] ログ・エラーの知らせ・死活監視を N- ごとに決め、リクエスト ID で 1 件を追える
- [x] 要求定義書 §6 の実行場所の行を、この段の決定で書き直した
- [x] 「など」・未定は無い
