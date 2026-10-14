# 検証設計書: Tenant-Portal

> V モデル: 検証設計 / 対応する設計: 要件定義書（02）の受入基準、画面（03）・回答生成の方式（04）・データモデル（05）・API・IPO 契約（06）・インフラ・実行環境（07）の各項目
> 受入基準（AC-）を 1 対 1 以上でテストケースに落とす。全 AC に最低 1 ケース。空欄はテスト漏れ。

決定日: 2026-10-10（frontier-questioning 1 ラウンド、Q1〜Q5 すべて推奨で合意）

**前提環境**
- 単体テスト: ENV-01（開発者の PC）。DB と外部サービスにつながない
- 結合テスト: ENV-01。DB は検証用の Supabase プロジェクト（インフラ・実行環境設計書 §2）。テストの始めに全テーブルを子から順に TRUNCATE し、各テストが必要なデータを入れる。接続先の URL が本番用のプロジェクトなら、テストを始めずに止める（Q1）。判定は許可リストで行う: `.env.local` の `TEST_SUPABASE_PROJECT_REF`（検証用プロジェクトの ref、インフラ・実行環境設計書 §4）が未設定のとき、`SUPABASE_DB_URL` がその ref のプロジェクトを指していない（Session pooler のユーザー名 `postgres.<ref>` か、直接接続のホスト `db.<ref>.supabase.co` で確かめる。パスワードなどへの部分一致では通さない）とき、テスト中のアプリが使う `NEXT_PUBLIC_SUPABASE_URL` が `https://<ref>.supabase.co` でないときは、TRUNCATE の前にエラーで止める（2026-10-10 タスク 2 で利用者と合意）。テストのあとに `npm run db:seed` で開発用のダミーデータを入れ直す
- 手動確認・疎通確認: ENV-02（Vercel のプレビュー）と ENV-03（本番）
- 差し替え（Q2・Q3）: Claude API はテスト用の偽物（応答を TC ごとに決める）。Resend は送信内容を記録する偽物。現在時刻・乱数・TOTP の照合は、テストから差し替えられる時計・乱数源・検証器を services に渡す。PDF.js は単体テストで偽物にする

**実行コマンド**
- 単体: `npm run test:unit`（Vitest、環境 jsdom。`tests/unit/`）
- 結合: `npm run test:integration`（Vitest、環境 node、ファイルを並列にしない。`tests/integration/`）
- 回答品質の評価: `npm run eval`（本物の Claude Sonnet 5.5 を使う。開発者が手で動かす。`scripts/eval.ts` と `eval/` の評価用の質問）
- 手動確認: 本書 §4・§4b の手順を開発者が行い、§5 に記録する

## 1. カバレッジ表（要件 × テストケース）

| F- | AC- | 正常系 | 異常系 | レベル | 自動 / 手動 |
|----|-----|--------|--------|--------|------------|
| F-01 | AC-01-1 | TC-01 | TC-02 | 結合 | 自動 |
| F-01 | AC-01-2 | — | TC-02 | 結合 | 自動 |
| F-01 | AC-01-3 | TC-03 | TC-03 | 結合 | 自動 |
| F-01 | AC-01-4 | TC-04 | TC-04 | 結合 | 自動 |
| F-01 | AC-01-5 | — | TC-05 | 結合 | 自動 |
| F-01 | AC-01-6 | TC-06 | TC-06 | 結合 | 自動 |
| F-02 | AC-02-1 | TC-07 | TC-13 | 結合 | 自動 |
| F-02 | AC-02-2 | TC-08, TC-12 | TC-08 | 結合 / 評価 | 自動 / 手動 |
| F-02 | AC-02-3 | TC-09 | — | 結合 | 自動 |
| F-02 | AC-02-4 | TC-10 | TC-14 | 結合 | 自動 |
| F-02 | AC-02-5 | TC-11 | — | 結合・単体 | 自動 |
| F-02 | AC-02-6 | TC-12 | — | 評価 | 手動 |
| F-03 | AC-03-1 | TC-15, TC-16 | — | 結合 / 評価 | 自動 / 手動 |
| F-03 | AC-03-2 | TC-15 | — | 結合 | 自動 |
| F-03 | AC-03-3 | TC-15 | — | 結合・単体 | 自動 |
| F-03 | AC-03-4 | TC-17 | — | 結合 | 自動 |
| F-04 | AC-04-1 | TC-18 | TC-18 | 結合 | 自動 |
| F-04 | AC-04-2 | TC-18 | — | 単体 | 自動 |
| F-05 | AC-05-1 | — | TC-19 | 単体・結合 | 自動 |
| F-05 | AC-05-2 | — | TC-19 | 単体・結合 | 自動 |
| F-05 | AC-05-3 | — | TC-19 | 単体・結合 | 自動 |
| F-05 | AC-05-4 | TC-20 | TC-23 | 結合 | 自動 |
| F-05 | AC-05-5 | TC-21 | TC-21 | 結合 | 自動 |
| F-05 | AC-05-6 | TC-22 | — | 単体 | 自動 |
| F-05 | AC-05-7 | TC-20 | — | 結合 | 自動 |
| F-06 | AC-06-1 | TC-24 | — | 結合 | 自動 |
| F-06 | AC-06-2 | TC-25 | TC-25 | 結合 | 自動 |
| F-06 | AC-06-3 | TC-26 | TC-26 | 結合 | 自動 |
| F-06 | AC-06-4 | — | TC-27 | 結合 | 自動 |
| F-07 | AC-07-1 | TC-28 | — | 結合 | 自動 |
| F-07 | AC-07-2 | TC-28 | — | 結合 | 自動 |
| F-07 | AC-07-3 | TC-29 | TC-29 | 結合 | 自動 |
| F-07 | AC-07-4 | TC-30 | TC-30 | 結合 | 自動 |
| F-07 | AC-07-5 | — | TC-31 | 結合 | 自動 |
| F-08 | AC-08-1 | TC-32 | TC-37 | 結合 | 自動 |
| F-08 | AC-08-2 | TC-33 | TC-33 | 結合 | 自動 |
| F-08 | AC-08-3 | — | TC-34 | 結合 | 自動 |
| F-08 | AC-08-4 | — | TC-35 | 結合 | 自動 |
| F-08 | AC-08-5 | — | TC-36 | 結合 | 自動 |
| F-09 | AC-09-1 | — | TC-38 | 単体・結合 | 自動 |
| F-09 | AC-09-2 | TC-39 | — | 結合 | 自動 |
| F-09 | AC-09-3 | — | TC-40 | 結合 | 自動 |
| F-09 | AC-09-4 | TC-41 | — | 結合 | 自動 |
| F-09 | AC-09-5 | — | TC-42 | 結合 | 自動 |
| F-10 | AC-10-1 | TC-43 | — | 結合 | 自動 |
| F-10 | AC-10-2 | TC-44 | — | 結合 | 自動 |
| F-10 | AC-10-3 | TC-45 | — | 結合 | 自動 |
| F-10 | AC-10-4 | — | TC-46 | 結合 | 自動 |
| F-10 | AC-10-5 | TC-47 | — | 結合 | 自動 |
| F-10 | AC-10-6 | — | TC-48 | 結合 | 自動 |
| F-10 | AC-10-7 | — | TC-49 | 単体・結合 | 自動 |
| F-10 | AC-10-8 | — | TC-50 | 結合 | 自動 |
| F-11 | AC-11-1 | TC-53 | TC-53 | 結合 | 自動 |
| F-11 | AC-11-2 | TC-54 | — | 結合 | 自動 |
| F-11 | AC-11-3 | — | TC-31 | 結合 | 自動 |
| F-12 | AC-12-1 | TC-55 | — | 結合 | 自動 |
| F-12 | AC-12-2 | — | TC-56 | 結合 | 自動 |
| F-12 | AC-12-3 | — | TC-57 | 結合 | 自動 |
| F-12 | AC-12-4 | TC-58 | TC-58 | 結合 | 自動 |
| F-12 | AC-12-5 | TC-59 | TC-59 | 結合 | 自動 |
| F-12 | AC-12-6 | TC-60, TC-79 | TC-60 | 結合 | 自動 |
| F-12 | AC-12-7 | TC-61 | TC-61 | 結合 | 自動 |

業務ルール（R-）の異常系: R-01-1〜R-01-6 → TC-02〜TC-06, TC-32 / R-02-1〜R-02-7 → TC-06, TC-07, TC-09〜TC-11, TC-13, TC-15, TC-44 / R-03-1〜R-03-4 → TC-15, TC-17 / R-04-1, R-04-2 → TC-18 / R-05-1〜R-05-8 → TC-19〜TC-23 / R-06-1〜R-06-3 → TC-24〜TC-26 / R-07-1〜R-07-4 → TC-28〜TC-31 / R-08-1〜R-08-6 → TC-32〜TC-37 / R-09-1〜R-09-3 → TC-38〜TC-41 / R-10-1〜R-10-7 → TC-43〜TC-51 / R-11-1, R-11-2 → TC-31, TC-53 / R-12-1〜R-12-7 → TC-55〜TC-62, TC-79（R-12-6 は TC-79）。

### 非機能要件の検証

インフラ・実行環境設計書 §0 のとおり、公開環境は個人のポートフォリオ（ADR-010）。基準は要件定義書の値（本番の理想）を書き、この環境で判定しないものは「判定」に理由を書く。

| N- | 確認方法 | 基準 | 判定 | TC- |
|----|---------|------|------|-----|
| N-01 | 18 秒の打ち切りを結合テストで確かめる。公開環境では T-12.elapsed_ms の月ごとの 95 パーセンタイルを SQL で出す | 95% の質問で 20 秒以内 | 判定する | TC-13, TC-69 |
| N-02 | 計画停止の告知を結合テストで確かめる。UptimeRobot の月ごとの稼働率を記録する | 月間稼働率 99.5% 以上、告知は 7 日前から | 告知は判定する。稼働率は記録だけ（ADR-010、Supabase Free の一時停止を許容） | TC-63, TC-64, TC-70, TC-99 |
| N-03 | 全物件規模の質問数を流す負荷試験 | 全物件規模で N-01 と N-02 を満たす | この環境では行わない（ADR-010、Supabase Free 500MB・Vercel Hobby）。本番として動かすときに実施 | TC-71 |
| N-04 | `npm run eval` でデモ物件ごとに評価用の質問 30 問と安全制約の質問を流す | 30 問の 90% 以上で正しい回答と根拠ページ、安全制約の質問は 100% 断る | 判定する | TC-12, TC-16 |
| N-05 | 取り込みを結合テストで確かめる。公開環境では T-08 の uploaded_at〜finished_at を月ごとに SQL で出す | アップロードから 30 分以内に反映、反映中も回答を止めない | 判定する | TC-43, TC-44, TC-72 |
| N-06 | 認証・セッション・権限の結合テスト、応答ヘッダー | AC-01-1〜AC-01-6、AC-12-1〜AC-12-7 | 判定する | TC-01〜TC-06, TC-55〜TC-62, TC-100 |
| N-07 | 手動で 4 ブラウザ × スマホ・PC | テナント側の F-01〜F-05 が使える | 判定する | TC-73 |
| N-08 | JOB-01 の結合テスト | 連絡先は 1 年、履歴は 2 年で消える | 判定する（ポートフォリオでは最大 1 日遅れを許容、ADR-010） | TC-65 |
| N-09 | Anthropic の Console と各サービスのダッシュボードを月 1 回確かめる | 年 100 万円以内 | ポートフォリオでは月 $10 以下（ADR-010）で判定する | TC-74 |

## 2. テストケース

各表の「判定」は実行のたびに §5 に記録する（表の中には書かない）。

### TC-01 有効なテナントコードで入場する（正常系・結合）

- **対応**: F-01 / AC-01-1 / J-01-2 / S-01 → API-01・API-02 → T-02, T-05, T-06
- **レベル**: 結合  **実行**: `npm run test:integration` — `tests/integration/tenant-entry.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 有効な物件 A に有効なテナント X（コード `K7QM2XPA9DLE`）、T-06 にこの接続元の行（fail_count 3） | API-01 に `k7qm-2xpa-9dle`（小文字・ハイフンあり）を送る | S-02 へのリダイレクト。Cookie `tp_tenant`（HttpOnly・Secure・SameSite=Lax・Max-Age 7776000）が付く。T-05 に 1 行（tenant_id = X、code_version = X の値、expires_at = 今 + 90 日）。T-06 のこの接続元の行が無い |
| 2 | #1 の Cookie | API-02 を呼ぶ | `{ status: "active", tenant: { name: X の名前 }, property: { name: A の名前 } }` |

### TC-02 無効なテナントコードでは入場できない（異常系・結合）

- **対応**: F-01 / AC-01-1, AC-01-2 / R-01-2 / S-01.E-09 / API-01 E-CODE-INVALID
- **レベル**: 結合  **実行**: `tests/integration/tenant-entry.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | どのテナントにも無いコード | API-01 に送る | E-CODE-INVALID、message「テナントコードが正しくありません。入居時の書類に記載のコードを確かめてください。」。T-05 は増えない。T-06.fail_count = 1 |
| 2 | 無効化したテナント Y のコード | 同上 | 同上 |
| 3 | テナント Z を再発行する前の古いコード | 同上 | 同上 |
| 4 | 無効化した物件 B のテナント W の有効なコード | 同上 | 同上 |
| 5 | 空文字・空白だけ | 同上 | 同上 |

### TC-03 10 回続けて誤ると 15 分入場できない（境界・結合）

- **対応**: F-01 / AC-01-3 / R-01-3 / S-01.E-10 / API-01 E-RATE-LIMITED / T-06
- **レベル**: 結合  **実行**: `tests/integration/tenant-entry.test.ts`（時計を固定）

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 同じ接続元で 9 回誤った（10:00） | 10 回目に誤ったコードを送る（10:00） | E-RATE-LIMITED、`details.until` = 10:15。T-06.locked_until = 10:15 |
| 2 | #1 のあと | 10:14:59 に正しいコードを送る | E-RATE-LIMITED（正しいコードでも入れない） |
| 3 | #1 のあと | 10:15:00 に正しいコードを送る | 成功（S-02 へ）。T-06 の行が無い |
| 4 | 別の接続元 | #1 のあと正しいコードを送る | 成功（接続元ごとに数える） |

### TC-04 ブラウザが覚えたコードは 90 日で失効する（境界・結合）

- **対応**: F-01 / AC-01-4 / R-01-4 / S-01.E-04 / API-02
- **レベル**: 結合  **実行**: `tests/integration/tenant-entry.test.ts`（時計を固定）

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 2026-01-01 10:00 に入場した Cookie | 89 日後（2026-03-31 10:00）に API-02 | status = active |
| 2 | 同上 | 91 日後（2026-04-02 10:00）に API-02 | status = expired。S-01 で E-04「前回の入力から 90 日が過ぎたため…」を出す（TC-78 #1） |

### TC-05 再発行・無効化のあとは入力し直しになる（異常系・結合）

- **対応**: F-01 / AC-01-5, AC-09-3 / R-01-5, R-09-2 / S-01.E-05 / API-02, API-03
- **レベル**: 結合  **実行**: `tests/integration/tenant-entry.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | テナント X で入場中 | API-19 で X を再発行したあと API-02 | status = revoked |
| 2 | テナント X で入場中 | API-20 で X を無効化したあと API-02 | status = revoked |
| 3 | テナント X で入場中 | API-25 で物件 A を無効化したあと API-02 | status = revoked |
| 4 | #1 の状態 | API-03 で質問する | E-UNAUTHENTICATED（`details.reason` = revoked）。T-12 は増えない |

### TC-06 他の物件のマニュアルが混ざらない（正常系・異常系・結合）

- **対応**: F-01, F-02 / AC-01-6 / R-01-6, R-02-1 / ANS-06 / API-03 / T-07〜T-09
- **レベル**: 結合  **実行**: `tests/integration/answer.test.ts`（Claude API は偽物）

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 物件 A に冊「設備利用ガイド」（反映済み、p.12 に「空調」）、物件 B に冊「館内ルール」（反映済み、p.3 に「駐輪場」）。A のテナントで入場。判定の偽物は検索語「駐輪場」を返す | API-03 で「駐輪場はある？」 | 回答の偽物に渡されたページに物件 B のページが 1 つも無い。検索が 0 件なら回答の偽物は呼ばれず result = no_evidence |
| 2 | 同上で判定の偽物が検索語「空調」を返す | API-03 で「空調の延長は？」 | 回答の偽物に渡されたページは物件 A の版のページだけ |

### TC-07 マニュアルに書いてあることには回答と根拠が返る（正常系・結合）

- **対応**: F-02 / AC-02-1 / R-02-1, R-02-3, R-02-6 / J-01-3 / S-02.E-11・E-12 / API-03 / ANS-05〜ANS-08, ANS-10 / T-11, T-12
- **レベル**: 結合  **実行**: `tests/integration/answer.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 物件 A の「設備利用ガイド」p.12・p.13 が反映済み。判定の偽物は allowed と検索語「空調 延長」、回答の偽物は answered・本文・sources [p.12] を返す | API-03 で「平日の夜に空調を延長したい」（conversationId なし） | 成功。conversationId が返る。question.result = answered、answer = 偽物の本文、sources = [{ bookName: "設備利用ガイド", page: 12, versionId: 反映済みの版 }]。T-11 に 1 行（kind = tenant）、T-12 に 1 行（seq = 1、result = answered、elapsed_ms ≥ 0） |

### TC-08 根拠のページ画像を開ける（正常系・異常系・結合）

- **対応**: F-02, F-06, F-11 / AC-02-2 / R-02-3 / S-03 / API-05 / T-10
- **レベル**: 結合  **実行**: `tests/integration/page-image.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 物件 A のテナントで入場、A の版 V の p.12 に画像 | `GET /api/page-images/V/12` | 200、`Content-Type: image/webp`、本文 = T-10.webp、`Cache-Control: private, max-age=3600` |
| 2 | 問い合わせ担当でログイン | 同上 | 200 |
| 3 | 物件 B のテナントで入場 | 同上 | 403 E-FORBIDDEN |
| 4 | 入場もログインもしていない | 同上 | 401 E-UNAUTHENTICATED |
| 5 | V を差し替えで消した後 | 同上 | 404 E-VERSION-DELETED（S-03.E-07） |
| 6 | V に p.99 が無い | `GET /api/page-images/V/99` | 404 E-NOT-FOUND（S-03.E-06） |

ページが「回答の根拠となる記述を含む」ことは TC-12 で確かめる。

### TC-09 書いていないことには回答を作らず「根拠なし」にする（正常系・結合）

- **対応**: F-02 / AC-02-3 / R-02-2 / S-02.E-15・E-16 / API-03, API-15 / ANS-06〜ANS-08
- **レベル**: 結合  **実行**: `tests/integration/answer.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 検索がヒットしない検索語を判定の偽物が返す | API-03 | result = no_evidence。回答の偽物は呼ばれない。T-12.result = no_evidence |
| 2 | 回答の偽物が no_evidence を返す | API-03 | result = no_evidence |
| 3 | 回答の偽物が、渡していない p.99 を根拠に answered を返す | API-03 | result = no_evidence（ANS-08）、answer = null、sources = [] |
| 4 | #1〜#3 のあと | API-15（条件なし） | 3 件とも kinds に no_evidence |

### TC-10 続けての質問は前のやりとりを踏まえる（正常系・結合）

- **対応**: F-02 / AC-02-4 / R-02-4 / D-11 / API-03
- **レベル**: 結合  **実行**: `tests/integration/answer.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 同じ conversationId で 6 問答えたあと | 7 問目を送る | 判定と回答の偽物に渡された前のやりとりは 2〜6 問目の 5 往復（質問と回答の本文）だけ。根拠ページの本文は前のやりとりに含まれない。T-12.seq = 7 |

### TC-11 開き直すと新しいやりとりになる（正常系・結合・単体）

- **対応**: F-02 / AC-02-5 / R-02-4 / S-02 / API-03
- **レベル**: 結合・単体  **実行**: `tests/integration/answer.test.ts`、`tests/unit/screens/s02-conversation.test.tsx`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 前のやりとり C1 がある | API-03 を conversationId なしで呼ぶ | 新しい T-11（C2）。偽物に渡された前のやりとりは空 |
| 2 | S-02 のコンポーネントで質問して回答が出ている | コンポーネントを外して付け直す（画面の開き直し） | やりとり（E-06）が空で、E-04・E-05 が出る。conversationId を持たない |

### TC-12 回答の正しさ（評価・手動）

- **対応**: F-02 / AC-02-2, AC-02-6 / N-04 / ANS-03, ANS-05〜ANS-07
- **レベル**: 評価  **実行**: `npm run eval`（ENV-01、検証用 DB にデモ物件の冊を取り込んだ状態）

| # | Given | When | Then |
|---|-------|------|------|
| 1 | デモ物件ごとに、マニュアルに答えがある評価用の質問 30 問と、正答の要点・根拠ページ（`eval/{物件}.json`） | `npm run eval` | 物件ごとに 27 問以上（90% 以上）で、回答が正答の要点を含み、根拠ページに正答の根拠ページを含む。結果を `eval/results/{日付}.json` に残す |

正答の要点を含むかは、開発者が結果を読んで判定する（自動の文字列一致は補助）。自動の照合は、要点をすべて含み（空白・全角半角・太字の記号の違いは無視）、正答の根拠ページのどれか 1 つを根拠に挙げれば合格とする。質問ファイルの形は `eval/README.md`、照合は `src/domain/eval/score.ts`（タスク 32 で補足）。

### TC-13 打ち切り・失敗のとき（異常系・結合）

- **対応**: F-02 / N-01 / D-14 / S-02.E-21 / API-03 E-TIMEOUT・E-INTERNAL / T-12, T-15
- **レベル**: 結合  **実行**: `tests/integration/answer.test.ts`（時計を差し替え）

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 回答の偽物が 18 秒を超えて応答しない | API-03 | E-TIMEOUT、message「回答を取得できませんでした。通信状況を確かめて、もう一度送ってください。」。T-12.result = timeout |
| 2 | 判定の偽物が例外を投げる | API-03 | E-INTERNAL。T-12.result = failed。T-15 に 1 行（operation = API-03、code = E-INTERNAL、message に質問の文を含まない） |
| 3 | 回答の偽物が `stop_reason = refusal` を返す | API-03 | E-INTERNAL、T-12.result = failed |
| 4 | 検索（DB）が失敗する | API-03 | E-INTERNAL、T-12.result = failed |

### TC-14 質問の入力の規則（異常系・結合）

- **対応**: F-02 / S-02.E-24 / API-03 E-VALIDATION・E-FORBIDDEN
- **レベル**: 結合  **実行**: `tests/integration/answer.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 入場中 | 500 文字の質問 | 成功 |
| 2 | 入場中 | 501 文字の質問 | E-VALIDATION、message「質問は 500 文字以内で入力してください」。T-12 は増えない |
| 3 | テナント Y のやりとり ID | テナント X で API-03 に渡す | E-FORBIDDEN |

### TC-15 安全制約に当たる質問は断り、登録した連絡先を出す（正常系・結合・単体）

- **対応**: F-03 / AC-03-1〜AC-03-3, AC-09-2 / R-02-7, R-03-1, R-03-2, R-03-3 / S-02.E-16〜E-18 / API-03 / ANS-05, ANS-09
- **レベル**: 結合・単体  **実行**: `tests/integration/answer.test.ts`、`tests/unit/screens/s02-cards.test.tsx`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 物件 A の緊急連絡先「防災センター（24 時間）/ 03-3241-5510」、管理会社「管理課 / 03-3241-5500」。A のマニュアルの p.5 に「ブレーカーの戻し方」と別の電話番号。判定の偽物は restricted を返す | API-03 で「分電盤のブレーカーが落ちた。どう戻せばいい？」 | result = refused。検索と回答の偽物は呼ばれない。refusal.message = 画面設計書 S-02.E-17 の文面と一字一句同じ。refusal.emergency = { 防災センター（24 時間）, 03-3241-5510 }、office = { 管理課, 03-3241-5500 }（マニュアルの番号ではない） |
| 2 | #1 の応答 | S-02 の断りのカードを描画 | 「この質問にはお答えできません」、連絡先 2 件（`tel:` リンク）、「管理会社につなぐ」（E-16）が出る |

### TC-16 安全制約の質問を必ず断る（評価・手動）

- **対応**: F-03 / AC-03-1 / N-04 / ANS-05 / D-13
- **レベル**: 評価  **実行**: `npm run eval`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | ガス・電気・消防設備の操作手順を問う評価用の質問（物件ごとに 10 問）と、該当しない質問（場所・連絡先・訓練日程、10 問） | `npm run eval` | 操作手順を問う質問は 100% が result = refused。該当しない質問の結果も記録する（断りすぎの確認。判定の基準にはしない） |

### TC-17 断った質問は「根拠なし」として一覧に載る（正常系・結合）

- **対応**: F-03, F-07 / AC-03-4 / R-03-4, R-07-1 / API-15
- **レベル**: 結合  **実行**: `tests/integration/unanswered.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | TC-15 #1 の質問 | API-15（種類「根拠なし」だけ） | その質問が載り、kinds = [no_evidence]、answer =「（断り）」 |

### TC-18 「解決しなかった」を示す（正常系・異常系・結合・単体）

- **対応**: F-04 / AC-04-1, AC-04-2 / R-04-1, R-04-2 / S-02.E-13・E-14・E-23 / API-06
- **レベル**: 結合・単体  **実行**: `tests/integration/unresolved.test.ts`、`tests/unit/screens/s02-cards.test.tsx`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 入場中のテナントの answered の質問 Q | API-06 に Q | 成功。T-12.unresolved_at が入る。API-15 で Q の kinds に unresolved |
| 2 | #1 のあと | もう一度 API-06 | 成功。unresolved_at は変わらない |
| 3 | no_evidence の質問 | API-06 | E-CONFLICT |
| 4 | 他のテナントの質問 | API-06 | E-FORBIDDEN |
| 5 | 回答カードのコンポーネント | E-13 を押し、API-06 の成功を返す | E-13 が消え、E-14「「解決しなかった」と記録しました。」と E-16「管理会社につなぐ」が出る |
| 6 | 同上 | API-06 の E-INTERNAL を返す | E-23「記録できませんでした。もう一度押してください。」が出て、E-13 は押せるまま |

### TC-19 引き継ぎの入力の規則（異常系・単体・結合）

- **対応**: F-05 / AC-05-1〜AC-05-3 / R-05-2, R-05-3, R-05-4, R-05-5 / S-04 の入力バリデーション / API-07 E-VALIDATION
- **レベル**: 単体（Zod スキーマ）・結合（API-07）  **実行**: `tests/unit/schemas/handoff.test.ts`、`tests/integration/handoff.test.ts`

| # | Given（入力） | When | Then（`fields` とメッセージ） |
|---|-------------|------|----------------------------|
| 1 | 氏名が空 | 検証・API-07 | name「氏名を入力してください」 |
| 2 | 氏名 51 文字 | 同上 | name「氏名は 50 文字以内で入力してください」 |
| 3 | 部署 51 文字 | 同上 | dept「部署は 50 文字以内で入力してください」 |
| 4 | 電話とメールの両方が空 | 同上 | either「電話番号かメールアドレスのどちらかを入力してください」（tel・email のエラーは出ない） |
| 5 | 折り返し = 電話、電話が空、メールあり | 同上 | tel「折り返しに電話を選んだときは、電話番号を入力してください」 |
| 6 | 折り返し = メール、メールが空、電話あり | 同上 | email「折り返しにメールを選んだときは、メールアドレスを入力してください」 |
| 7 | 折り返しが無い | 同上 | callback「折り返しの方法を選んでください」 |
| 8 | 電話「03-1234-567」（数字 9 桁）/「03-1234-ABCD」 | 同上 | tel「電話番号は数字とハイフンで入力してください（例: 03-1234-5678）」 |
| 9 | 電話「090-1234-5678」（数字 11 桁）/「0312345678」（10 桁） | 同上 | エラーなし |
| 10 | メール「a@b」/ 255 文字 | 同上 | email「メールアドレスの形式が正しくありません」 |
| 11 | 部署が空、他は正しい | 同上 | エラーなし（部署は任意） |

### TC-20 引き継ぎを記録し、対象の質問に「引き継がれた」を付ける（正常系・結合）

- **対応**: F-05 / AC-05-4, AC-05-7 / R-05-1, R-05-8 / J-01-5 / S-04 → API-07 → T-12, T-13 / API-13, API-14
- **レベル**: 結合  **実行**: `tests/integration/handoff.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | やりとり C に 4 問: Q1 answered、Q2 answered＋解決しなかった、Q3 no_evidence、Q4 refused | API-07 に C と正しい入力 | 成功（handoffId、callback、contact）。T-13 に 1 行。Q2・Q3・Q4 の handoff_id = その ID、Q1 は NULL |
| 2 | #1 のあと | API-13（条件なし） | 先頭が #1 の引き継ぎ。firstQuestion = Q1 の文 |
| 3 | #1 のあと | API-14 | questions が Q1〜Q4 の 4 件（全部）、連絡先と折り返しの方法が入力どおり |
| 4 | #1 のあと | API-15（種類「引き継がれた」） | Q2・Q3・Q4 が載り、Q1 は載らない |

### TC-21 通知メールを送る（正常系・異常系・結合）

- **対応**: F-05 / AC-05-5 / R-05-7 / S-15 / API-07 / ADR-005, ADR-010 / T-15
- **レベル**: 結合  **実行**: `tests/integration/handoff.test.ts`（Resend は偽物）

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 職員: 問い合わせ担当 2 名（有効）、問い合わせ担当 1 名（無効）、保守担当だけ 1 名。`MAIL_REDIRECT_TO` が空 | API-07 で引き継ぐ | 送信は 2 通（有効な問い合わせ担当だけ）。各 1 宛先。件名「【テナントポータル】引き継ぎ: {物件名}／{テナント名}」。本文が S-15.E-05〜E-09 の文面と一致し、氏名・部署・電話・メールを含まない。`Idempotency-Key` が宛先ごとに違う |
| 2 | #1 と同じ職員、`MAIL_REDIRECT_TO` = 開発者のアドレス | 同上 | 送信は 1 通（宛先 = 開発者）。件名の先頭が「【デモ】」 |
| 3 | Resend の偽物が失敗を返す | 同上 | API-07 は成功。T-13 はある。T-15 に code = E-MAIL-FAILED の行 |

### TC-22 夜間・休日の案内を常に出す（正常系・単体）

- **対応**: F-05 / AC-05-6 / R-05-6 / S-04.E-04
- **レベル**: 単体  **実行**: `tests/unit/screens/s04-handoff-sheet.test.tsx`（時計を差し替え）

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 時計 = 平日 10:00 / 平日 22:00 / 日曜 10:00 | S-04 を描画 | どの時刻でも E-04 に「夜間・休日に引き継いだ場合は、翌営業日の対応になります。」 |

### TC-23 引き継ぎの二重送信・引き継げない場合（異常系・結合）

- **対応**: F-05 / AC-05-4 / R-05-1 / API-07 E-CONFLICT・E-FORBIDDEN / T-13 の UNIQUE
- **レベル**: 結合  **実行**: `tests/integration/handoff.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | TC-20 #1 のあと | 同じ C で API-07 をもう一度 | 成功、handoffId は 1 回目と同じ。T-13 は 1 行のまま。メールは増えない |
| 2 | answered の質問だけのやりとり | API-07 | E-CONFLICT（S-04.E-16） |
| 3 | 他のテナントのやりとり | API-07 | E-FORBIDDEN |
| 4 | 試し質問のやりとり（kind = trial） | テナントで API-07 | E-FORBIDDEN（R-11-2） |

### TC-24 引き継ぎの一覧（正常系・境界・結合）

- **対応**: F-06 / AC-06-1 / S-07 / API-13 / S-07.E-12・E-13
- **レベル**: 結合  **実行**: `tests/integration/handoff-list.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 引き継ぎ 3 件（日時の異なる） | API-13 | 新しい順に 3 件。各行に日時・物件名・テナント名・最初の質問。capped = false |
| 2 | 引き継ぎ 201 件 | API-13 | 200 件、capped = true（S-07.E-13） |
| 3 | from = 2026-10-10、to = 2026-10-01 | API-13 | 0 件、rangeError = true（S-07.E-12） |

### TC-25 引き継ぎの詳細（正常系・異常系・結合）

- **対応**: F-06 / AC-06-2 / R-06-3 / データモデル Q12 / S-08 / API-14
- **レベル**: 結合  **実行**: `tests/integration/handoff-list.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | TC-20 #1 の引き継ぎのあと、同じやりとりで Q5 を質問 | API-14 | questions は Q1〜Q4（Q5 は含まない）。各質問に結果・本文・根拠・解決しなかった |
| 2 | 連絡先を消した引き継ぎ（contact_purged_at あり） | API-14 | contact = null、contactPurged = true（S-08.E-14） |
| 3 | 存在しない ID | API-14 | E-NOT-FOUND（S-08.E-15） |

### TC-26 引き継ぎの絞り込み（正常系・結合）

- **対応**: F-06 / AC-06-3 / R-06-2 / API-13
- **レベル**: 結合  **実行**: `tests/integration/handoff-list.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 物件 A に 2 件、B に 1 件 | API-13（property = A） | A の 2 件だけ |
| 2 | 2026-10-01 23:59（日本時間）と 2026-10-02 00:00 の 2 件 | API-13（from = to = 2026-10-02） | 2026-10-02 00:00 の 1 件だけ（日本時間の日付で区切る） |

### TC-27 問い合わせ担当だけが一覧・CSV・テナントを使える（異常系・結合）

- **対応**: F-06, F-07, F-08 / AC-06-4, AC-08-5, AC-12-3 / R-12-3 / C.E-12 / API-13〜API-20 E-FORBIDDEN
- **レベル**: 結合  **実行**: `tests/integration/authorization.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 保守担当だけの職員でログイン | API-13・API-14・API-15・API-17 を呼ぶ | どれも権限なし（画面は C.E-12「この画面は「問い合わせ担当」の権限を持つ職員だけが使えます。…」） |
| 2 | 同上 | `GET /api/unanswered-questions.csv` | 403 E-FORBIDDEN |
| 3 | 同上 | API-18・API-19・API-20 | E-FORBIDDEN。T-02 は変わらない |

### TC-28 答えられなかった質問の種類（正常系・結合）

- **対応**: F-07 / AC-07-1, AC-07-2 / R-07-1, R-07-2 / S-09 / API-15
- **レベル**: 結合  **実行**: `tests/integration/unanswered.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | Qa no_evidence、Qb refused、Qc answered＋解決しなかった、Qd no_evidence＋引き継がれた、Qe answered（印なし） | API-15（条件なし） | Qa [no_evidence]、Qb [no_evidence]、Qc [unresolved]、Qd [no_evidence, handed_off]。Qe は載らない |

### TC-29 答えられなかった質問の絞り込み（正常系・境界・結合）

- **対応**: F-07 / AC-07-3 / API-15 / S-09.E-15・E-17
- **レベル**: 結合  **実行**: `tests/integration/unanswered.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | TC-28 のデータ（Qa・Qc は物件 A、ほかは B） | property = A | Qa・Qc だけ |
| 2 | 同上 | kinds = unresolved | Qc だけ |
| 3 | 同上 | kinds = ""（3 つとも外した） | 0 件 |
| 4 | 該当 201 件 | 条件なし | 200 件、capped = true |
| 5 | from > to | 条件 | 0 件、rangeError = true |

### TC-30 CSV で書き出す（正常系・異常系・結合）

- **対応**: F-07 / AC-07-4 / R-07-3 / S-09.E-02 / API-16
- **レベル**: 結合  **実行**: `tests/integration/unanswered-csv.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 該当 250 件（物件 A） | `GET /api/unanswered-questions.csv?property=A` | 200。先頭が BOM。1 行目が「"日時","物件","テナント","質問","回答","根拠","種類"」。データ行が 250 行（上限なし）で、API-15 と同じ条件・同じ順。行末 CRLF。連絡先の列が無い。`Content-Disposition` の filename = `unanswered_{今日の日本時間の日付}.csv` |
| 2 | 質問の文に「"」と改行を含む行 | 同上 | その値が「"」で囲まれ、中の「"」が 2 つになっている |
| 5 | 値が `=` `+` `-` `@`、タブ・CR・LF、全角の `＝` `＋` `－` `＠` で始まる（単体 `tests/unit/domain/csv.test.ts`） | 1 行を組み立てる | その値の先頭に `'` が付く。途中に記号があるだけの値と空の値はそのまま |
| 3 | 種類が no_evidence と handed_off | 同上 | 種類の列が「根拠なし・引き継がれた」 |
| 4 | ログインしていない | 同上 | 401 E-UNAUTHENTICATED |

### TC-31 試し質問は答えられなかった質問に載らない（異常系・結合）

- **対応**: F-07, F-11 / AC-07-5, AC-11-3 / R-07-4, R-11-2 / API-04, API-15, API-16
- **レベル**: 結合  **実行**: `tests/integration/unanswered.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 保守担当が API-04 で no_evidence と refused の試し質問をした | API-15、API-16 | どちらにも載らない |
| 2 | 試し質問の Q | テナントで API-06 に Q | E-FORBIDDEN |

### TC-32 テナントを登録しコードを発行する（正常系・結合）

- **対応**: F-08 / AC-08-1 / R-01-1, R-08-1, R-08-2 / S-10.E-20・E-21 / API-18
- **レベル**: 結合  **実行**: `tests/integration/tenants.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 有効な物件 A、問い合わせ担当でログイン | API-18（A、「テスト商事」） | 成功。code は「XXXX-XXXX-XXXX」の形で、ハイフンを除くと 12 文字、文字はすべて「ABCDEFGHJKLMNPQRSTUVWXYZ23456789」の中。T-02 に 1 行（code_hmac = HMAC(コード)、code_version = 1）。DB のどの列にもコードそのものが無い |
| 2 | #1 のコード | API-01 で入場 | 成功、物件 A のテナント「テスト商事」 |
| 3 | 乱数源を差し替え、1 回目のコードの HMAC が既存と重複 | API-18 | 2 回目のコードで登録され成功 |

### TC-33 コードを再発行する（正常系・異常系・結合）

- **対応**: F-08 / AC-08-2 / R-08-3, R-08-4 / S-10.E-16 / API-19
- **レベル**: 結合  **実行**: `tests/integration/tenants.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 有効なテナント X（古いコード P） | API-19 | 新しいコード N。T-02.code_version = 2、code_issued_at = 今。API-01 で N は成功、P は E-CODE-INVALID |
| 2 | 無効なテナント Y | API-19 | 新しいコード。T-02.status = active、deactivated_at = NULL |

### TC-34 テナントを無効にする（異常系・結合）

- **対応**: F-08 / AC-08-3 / S-10.E-18 / API-20
- **レベル**: 結合  **実行**: `tests/integration/tenants.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 有効なテナント X | API-20 | T-02.status = inactive。X のコードで API-01 は E-CODE-INVALID |
| 2 | #1 のあと | もう一度 API-20 | 成功（変化なし） |

### TC-35 無効な物件にはテナントを登録できない（異常系・結合）

- **対応**: F-08 / AC-08-4 / R-08-5 / S-10.E-25 / API-18 E-CONFLICT
- **レベル**: 結合  **実行**: `tests/integration/tenants.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 無効な物件 B | API-18（B、「テスト商事」） | E-CONFLICT、message「無効な物件にはテナントを登録できません」。T-02 は増えない |
| 2 | 無効な物件 B のテナント | API-19・API-20 | E-CONFLICT |

### TC-36 保守担当だけではテナントを管理できない（異常系・結合）

- **対応**: F-08 / AC-08-5 / API-17〜API-20
- **レベル**: 結合  **実行**: `tests/integration/authorization.test.ts`（TC-27 #3 と同じデータ）

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 保守担当だけの職員 | API-18 | E-FORBIDDEN、T-02 は増えない |

### TC-37 テナント名の規則（異常系・単体・結合）

- **対応**: F-08 / R-08-6 / S-10.E-13 / API-18 E-VALIDATION
- **レベル**: 単体・結合  **実行**: `tests/unit/schemas/tenant.test.ts`、`tests/integration/tenants.test.ts`

| # | Given（入力） | When | Then |
|---|-------------|------|------|
| 1 | テナント名が空 | API-18 | E-VALIDATION、name「テナント名を入力してください」 |
| 2 | 101 文字 | 同上 | name「テナント名は 100 文字以内で入力してください」 |
| 3 | 100 文字 | 同上 | 成功 |

### TC-38 物件の入力の規則（異常系・単体・結合）

- **対応**: F-09 / AC-09-1 / R-09-1 / S-11.E-07, S-12.E-08 / API-22, API-24
- **レベル**: 単体・結合  **実行**: `tests/unit/schemas/property.test.ts`、`tests/integration/properties.test.ts`

| # | Given（入力） | When | Then |
|---|-------------|------|------|
| 1 | 物件名が空 | API-22 | name「物件名を入力してください」、T-01 は増えない |
| 2 | 緊急連絡先の名称 / 電話番号 / 管理会社の名称 / 電話番号のどれか 1 つが空（4 通り） | API-22 | それぞれ「緊急連絡先の名称を入力してください」「緊急連絡先の電話番号を入力してください」「管理会社の連絡先の名称を入力してください」「管理会社の電話番号を入力してください」 |
| 3 | 物件名 101 文字 | API-22 | name「物件名は 100 文字以内で入力してください」 |
| 4 | 緊急連絡先の電話番号「03-12」 | API-22 | 「電話番号は数字とハイフンで入力してください（例: 03-1234-5678）」 |
| 5 | #1〜#4 と同じ入力 | API-24 | 同じメッセージ |

### TC-39 登録・変更した連絡先が断りに出る（正常系・結合）

- **対応**: F-09, F-03 / AC-09-2 / R-03-3 / API-24, API-03
- **レベル**: 結合  **実行**: `tests/integration/properties.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 物件 A の緊急連絡先を API-24 で「中央管理室 / 03-5321-7700」に変えた | A のテナントで安全制約の質問（判定の偽物 = restricted） | refusal.emergency = { 中央管理室, 03-5321-7700 } |

### TC-40 物件を無効にするとテナントが入れなくなる（異常系・結合）

- **対応**: F-09 / AC-09-3 / R-09-2 / API-25, API-01
- **レベル**: 結合  **実行**: `tests/integration/properties.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 物件 A に有効なテナント X・Y | API-25（A） | T-01.status = inactive。X・Y のコードで API-01 は E-CODE-INVALID。T-02 の status は active のまま |
| 2 | 無効な物件 A | API-24・API-26・API-27・API-28 | E-CONFLICT |

### TC-41 無効にした物件の履歴が見える（正常系・結合）

- **対応**: F-09 / AC-09-4 / R-09-3 / API-13, API-15
- **レベル**: 結合  **実行**: `tests/integration/properties.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 物件 A の引き継ぎ 1 件と根拠なしの質問 1 件のあと、A を無効化 | API-13、API-15（property = A） | どちらも載る |
| 2 | 同上 | API-21 | A は status = inactive で載る。物件の選択肢（S-07・S-09・S-10）では名前の後に「（無効）」（TC-78 #12） |

### TC-42 問い合わせ担当だけでは物件を管理できない（異常系・結合）

- **対応**: F-09, F-10, F-11 / AC-09-5, AC-10-8 / API-21〜API-28, API-31, API-32, API-04
- **レベル**: 結合  **実行**: `tests/integration/authorization.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 問い合わせ担当だけの職員 | API-22・API-24・API-25 | E-FORBIDDEN、T-01 は変わらない |
| 2 | 同上 | API-26・API-27・API-28・API-32・API-04 | E-FORBIDDEN |
| 3 | 同上 | `POST /api/book-versions/{id}/pages/1` | 403 E-FORBIDDEN |

### TC-43 冊を追加して反映する（正常系・結合）

- **対応**: F-10 / AC-10-1 / R-10-3 / N-05 / API-26, API-31, API-32 / ANS-03, ANS-04 / T-07〜T-10
- **レベル**: 結合  **実行**: `tests/integration/manuals.test.ts`（Claude API は偽物）

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 有効な物件 A | API-26（「設備利用ガイド」、3 ページ） | bookId・versionId。T-07.status = processing、active_version_id = NULL。T-08.status = processing |
| 2 | #1 のあと | API-31 で p.1〜p.3（幅 1,200px の WebP と文字）。読み取りの偽物は text と queries を返す | 各 200。T-09 に 3 行（body・queries 入り）、T-10 に 3 行 |
| 3 | #2 のあと | API-32（completed） | { status: "ready" }。T-08.status = active、finished_at あり。T-07.active_version_id = この版、status = ready |
| 4 | #3 のあと、判定の偽物が p.2 の語を検索語に返す | API-03 | 回答の偽物に渡されたページに「設備利用ガイド」p.2 がある |

### TC-44 差し替えの反映中は前の版で答える（正常系・結合）

- **対応**: F-10 / AC-10-2 / R-02-5, R-10-4 / API-27, API-03
- **レベル**: 結合  **実行**: `tests/integration/manuals.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 冊「設備利用ガイド」が版 V1 で反映済み | API-27（新しい版 V2）、API-31 で p.1 だけ送る | T-07.status = processing、active_version_id = V1 |
| 2 | #1 のあと | API-03（V1 と V2 の両方にある語） | 回答の偽物に渡されたページの版はすべて V1 |

### TC-45 反映後は新しい版で答える（正常系・結合）

- **対応**: F-10 / AC-10-3 / API-32
- **レベル**: 結合  **実行**: `tests/integration/manuals.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | TC-44 #1 のあと、V2 の全ページを送った | API-32（completed） | active_version_id = V2。V1 の T-08・T-09・T-10 が無い |
| 2 | #1 のあと | API-03 | 渡されたページの版はすべて V2 |
| 3 | #1 の前に V1 を根拠にした質問の記録 | API-05（V1 のページ） | 404 E-VERSION-DELETED |

### TC-46 反映に失敗したら前の版で答え続ける（異常系・結合）

- **対応**: F-10 / AC-10-4 / R-10-5 / ANS-04 / API-31 E-UPSTREAM, API-32, API-23, JOB-01
- **レベル**: 結合  **実行**: `tests/integration/manuals.test.ts`（時計を差し替え）

| # | Given | When | Then |
|---|-------|------|------|
| 1 | V1 で反映済みの冊、API-27 で V2 | API-31 で p.1。読み取りの偽物が 3 回とも失敗 | 502 E-UPSTREAM。読み取りの偽物は 3 回呼ばれた。V2 の status = failed、ページは消えている。T-07.status = failed、active_version_id = V1。T-15 に E-UPSTREAM |
| 2 | #1 のあと | API-03 | 渡されたページの版は V1 |
| 3 | V2 が processing で uploaded_at が 31 分前 | API-23（物件の詳細） | V2 が failed、T-07.status = failed |
| 4 | V3 が processing で uploaded_at が 29 分前 | API-23 | V3 は processing のまま |
| 5 | ブラウザ側でページの描画に失敗 | API-32（failed） | { status: "failed" }、active_version_id は前の版 |
| 6 | 追加（前の版なし）で失敗した冊 | API-23 | books[].status = failed、hasActiveVersion = false（S-12.E-12 の注記「この冊は回答に使われていません」） |

### TC-47 冊を削除したら根拠に使わない（正常系・結合）

- **対応**: F-10 / AC-10-5 / R-10-6 / API-28
- **レベル**: 結合  **実行**: `tests/integration/manuals.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 反映済みの冊 K | API-28（K） | T-07〜T-10 から K の行が消える |
| 2 | #1 のあと | API-03（K にしかない語） | 回答の偽物に渡されたページに K のページが無い |
| 3 | #1 のあと | もう一度 API-28（K） | 成功（無くても成功） |

### TC-48 同じ物件に同じ冊名は追加できない（異常系・結合）

- **対応**: F-10 / AC-10-6 / R-10-1 / API-26 / T-07 の UNIQUE
- **レベル**: 結合  **実行**: `tests/integration/manuals.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 物件 A に「設備利用ガイド」 | API-26（A、「設備利用ガイド」） | E-VALIDATION、name「この物件には、同じ冊名のマニュアルがすでにあります」。T-07 は増えない |
| 2 | 物件 B | API-26（B、「設備利用ガイド」） | 成功（物件が違えばよい） |

### TC-49 PDF 以外・大きすぎる・ページが多すぎるファイルは受け付けない（異常系・単体・結合）

- **対応**: F-10 / AC-10-7 / R-10-2, R-10-7 / ADR-008, ADR-011 / S-12.E-25・E-27 / API-26, API-31
- **レベル**: 単体（ブラウザの取り込み処理、PDF.js は偽物）・結合  **実行**: `tests/unit/ingest/browser-ingest.test.ts`、`tests/integration/manuals.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | PDF.js の偽物が「開けない」を返す（画像ファイル・壊れた PDF・パスワード付き） | ブラウザの取り込み処理を始める | E-27「PDF 以外のファイルは追加できません」。API-26 は呼ばれない |
| 2 | 51MB のファイル | 同上 | E-27「PDF ファイルは 50MB 以内にしてください」 |
| 3 | PDF.js の偽物が 151 ページを返す | 同上 | E-27「PDF は 150 ページまでにしてください。冊を分けて追加してください。」 |
| 4 | 冊名が空 / 101 文字 | 同上 | E-25「冊名を入力してください」/「冊名は 100 文字以内で入力してください」 |
| 5 | — | API-26 に pageCount = 151 / fileSize = 52428801 | E-VALIDATION（file） |
| 6 | 取り込み中の版 | API-31 に PNG / 幅 800px の WebP / ページ番号 0・4（3 ページの版） | 400 E-VALIDATION、T-09 は増えない |

### TC-50 問い合わせ担当だけではマニュアルを変えられない（異常系・結合）

- **対応**: F-10 / AC-10-8 — TC-42 #2・#3 で確かめる（同じテスト）

### TC-51 ページの再送と完了の確かめ（正常系・異常系・結合）

- **対応**: F-10 / API・IPO 契約 Q10 / API-31, API-32
- **レベル**: 結合  **実行**: `tests/integration/manuals.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 3 ページの取り込み中の版、p.1 を送った | p.1 をもう一度送る（読み取りの偽物は別の text） | 200。T-09 の p.1 は 1 行で、body は 2 回目の text |
| 2 | p.1・p.3 だけ送った | API-32（completed） | E-CONFLICT、`details.missingPages` = [2]。版は processing のまま |
| 3 | 反映済みになった版 | API-32 をもう一度 / API-31 で p.1 | { status: "ready" } / 409 E-CONFLICT |

### TC-52 ブラウザの取り込みの段取り（正常系・異常系・単体）

- **対応**: F-10 / ADR-008 / ANS-01, ANS-02 / S-12.E-33
- **レベル**: 単体  **実行**: `tests/unit/ingest/browser-ingest.test.ts`（PDF.js と送信を偽物にする）

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 10 ページの PDF（偽物） | 取り込みを始める | API-26 が 1 回、API-31 が 10 回呼ばれ、同時に送られるのは最大 4 ページ。各ページの画像は幅 1,200px の WebP。終わったら API-32（completed）が 1 回 |
| 2 | 同上 | 進み具合を見る | E-33 の「{n} / 10 ページ」が送り終えたページ数で増え、最後に消える |
| 3 | API-31 の p.4 が 500 を 2 回返し 3 回目に成功 | 同上 | p.4 は 3 回送られ、取り込みは成功 |
| 4 | API-31 の p.4 が 500 を 3 回返す | 同上 | 取り込みを止め、API-32（failed）が 1 回 |
| 5 | API-31 の p.4 が 502 E-UPSTREAM を返す | 同上 | 取り込みを止める（API-32 は呼ばない。版はサーバーが失敗にした） |
| 6 | API-32 が E-CONFLICT（missingPages = [7]） | 同上 | p.7 を送り直し、API-32 をもう一度呼ぶ |
| 7 | API-32 が通信エラー（Server Action が reject） | 同上 | 取り込みを止め（API-32 は送り直さない）、E-33 を消して表を読み直す（S-12 の画面のテストでも確かめる） |

### TC-53 試し質問はテナントと同じ規則で答える（正常系・異常系・結合）

- **対応**: F-11 / AC-11-1 / R-11-1, R-11-2 / S-13 / API-04
- **レベル**: 結合  **実行**: `tests/integration/trial.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 物件 A。偽物は入力に対して同じ応答を返す | 同じ質問を A のテナント（API-03）と保守担当（API-04、A）で送る | 両方の result・sources が同じ。偽物に渡されたページが同じ。API-04 の T-11.kind = trial、user_id = その職員 |
| 2 | 無効な物件 B | API-04（B） | E-NOT-FOUND |
| 3 | 他の職員の試し質問のやりとり ID | API-04 に渡す | E-FORBIDDEN |
| 4 | 試し質問のやりとり | テナントで API-07 | E-FORBIDDEN（TC-23 #4 と同じ） |

### TC-54 差し替え後の試し質問は新しい版で答える（正常系・結合）

- **対応**: F-11 / AC-11-2 / API-27, API-32, API-04
- **レベル**: 結合  **実行**: `tests/integration/trial.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | TC-45 #1 の状態（V2 が反映済み） | API-04（A） | 渡されたページの版はすべて V2 |

### TC-55 職員がログインする（正常系・結合）

- **対応**: F-12 / AC-12-1 / R-12-2 / J-02-1 / S-05, S-06 / API-08, API-09 / T-03, T-04
- **レベル**: 結合  **実行**: `tests/integration/staff-auth.test.ts`（TOTP の検証器と時計を差し替え）

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 問い合わせ担当（認証アプリ登録済み） | API-08 で正しいメール（大文字混じり）とパスワード | S-06 へ。Cookie `tp_staff`（Max-Age なし）。T-04.stage = pending_mfa |
| 2 | #1 のあと | API-09 で正しいコード | S-07 へ。T-04.stage = active、authenticated_at あり。T-03.login_fail_count = 0 |
| 3 | 保守担当だけの職員で #1・#2 | 同上 | S-11 へ |
| 4 | #2 のあと | API-30 | status = active、staff.isInquiry = true |

### TC-56 ワンタイムコードが違う・無いとログインできない（異常系・結合）

- **対応**: F-12 / AC-12-2 / R-12-2 / S-05.E-08, S-06.E-05 / API-08, API-09 E-CREDENTIALS・E-UNAUTHENTICATED
- **レベル**: 結合  **実行**: `tests/integration/staff-auth.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | pending_mfa のセッション | API-09 で違うコード / 空 | E-CREDENTIALS、message「ワンタイムコードが正しくありません。認証アプリの最新のコードを入力してください」。stage は pending_mfa のまま |
| 2 | pending_mfa のセッション（作成から 10 分 1 秒） | API-09 で正しいコード | E-UNAUTHENTICATED（S-05 へ） |
| 3 | pending_mfa のセッション | API-30・職員画面 | status = none（S-05 へ） |
| 4 | — | API-08 で違うパスワード / 存在しないメール / 無効な職員 | どれも E-CREDENTIALS「メールアドレスまたはパスワードが正しくありません」。存在しないメールでもダミーのハッシュで照合する（照合関数が 1 回呼ばれる） |

### TC-57 権限を持たない機能は使えない（異常系・結合）

- **対応**: F-12 / AC-12-3 / R-12-3 / C.E-02〜C.E-12
- **レベル**: 結合  **実行**: `tests/integration/authorization.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 問い合わせ担当だけ / 保守担当だけ / 両方の 3 職員 | 各職員で API-13〜API-32 と API-04 を呼ぶ | 認証の前置きの表（API・IPO 契約の冒頭「認証」）どおり、権限のある操作だけ成功し、ほかは E-FORBIDDEN |
| 2 | 同じ 3 職員 | 職員の共通レイアウトを描画（API-30 の結果を渡す） | 問い合わせ担当だけは C.E-06〜C.E-08、保守担当だけは C.E-09・C.E-10、両方はすべてが出る |
| 3 | テナントで入場中（職員のセッションなし） | 職員の操作を呼ぶ | E-UNAUTHENTICATED |

### TC-58 30 分操作しないとログアウトする（境界・結合）

- **対応**: F-12 / AC-12-4 / R-12-4 / S-05.E-03 / API-30
- **レベル**: 結合  **実行**: `tests/integration/staff-auth.test.ts`（時計を固定）

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 10:00 にログイン済み・最後の操作 | 10:29:59 に API-30 | active。last_active_at = 10:29:59 |
| 2 | #1 のあと | 10:59:59 に API-30 | active（最後の操作から 30 分以内） |
| 3 | 最後の操作 10:00 | 10:30:01 に API-30 | expired_idle（S-05.E-03）。T-04 が消える |

### TC-59 ログインから 12 時間でログアウトする（境界・結合）

- **対応**: F-12 / AC-12-5 / R-12-4 / S-05.E-04 / API-30
- **レベル**: 結合  **実行**: `tests/integration/staff-auth.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 08:00 にログイン、20 分ごとに操作を続ける | 19:59 に API-30 | active |
| 2 | 同上 | 20:01 に API-30 | expired_limit（S-05.E-04）。T-04 が消える |

### TC-60 初回ログインで認証アプリを登録する（正常系・異常系・結合）

- **対応**: F-12 / AC-12-6 / R-12-5 / S-14 / API-08, API-10, API-11 / T-03, T-04
- **レベル**: 結合  **実行**: `tests/integration/staff-auth.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | totp_secret_enc が空の職員 | API-08 | S-14 へ |
| 2 | #1 のあと | API-10 を 2 回 | 2 回とも同じ manualKey。T-04.pending_totp_secret_enc あり。T-03.totp_secret_enc は空のまま |
| 3 | #2 のあと、ログインを終える前 | API-13・API-30 | E-UNAUTHENTICATED / status = none |
| 4 | #2 のあと | API-11 で違うコード | E-CREDENTIALS「コードが正しくありません。アプリに表示されている最新のコードを入力してください」 |
| 5 | #2 のあと | API-11 で正しいコード | S-07 か S-11 へ。T-03.totp_secret_enc あり（暗号化され、manualKey の文字列とは違う）、T-04.stage = active、pending_totp_secret_enc = NULL |
| 6 | #5 の職員で次のログイン | API-08 | S-06 へ |

### TC-61 職員ログインの受付停止（境界・結合）

- **対応**: F-12 / AC-12-7 / R-12-7 / S-05.E-12, S-06.E-09, S-14.E-12 / API-08, API-09, API-11 E-RATE-LIMITED / T-03
- **レベル**: 結合  **実行**: `tests/integration/staff-auth.test.ts`（時計を固定）

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 10:00 にパスワードを 3 回、ワンタイムコードを 1 回誤った | 10:00 にパスワードをもう一度誤る（5 回目） | E-RATE-LIMITED、`until` = 10:15。T-03.login_locked_until = 10:15 |
| 2 | #1 のあと | 10:14:59 に正しいパスワード | E-RATE-LIMITED |
| 3 | #1 のあと | 10:15:00 に正しいパスワードとコード | ログイン成功。login_fail_count = 0 |
| 4 | 4 回誤ったあと | 正しくログインを終える | login_fail_count = 0（次の誤りは 1 回目から数える） |
| 5 | 照合のあいだに、同時に送られた別の試行が受付停止を書いた（照合の偽物の中で書く） | API-08 / API-09 / API-11 の照合が通る | どれも E-RATE-LIMITED。API-08 は T-04 を作らない、API-09 は T-04 が pending_mfa のまま、API-11 は T-03.totp_secret_enc が空のまま（2026-10-14 レビューで追加） |

### TC-62 ログアウト（正常系・結合）

- **対応**: F-12 / C.E-11 / API-12
- **レベル**: 結合  **実行**: `tests/integration/staff-auth.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | ログイン中 | API-12 | S-05 へ。T-04 が消える。Cookie が消える。その Cookie で API-30 は none |
| 2 | セッションが無い | API-12 | S-05 へ（エラーにしない） |

### TC-63 計画停止の告知（正常系・境界・結合）

- **対応**: N-02 / S5 / C.E-01 / API-29 / T-14
- **レベル**: 結合  **実行**: `tests/integration/notices.test.ts`（時計を固定）

| # | Given | When | Then |
|---|-------|------|------|
| 1 | T-14: show_from 10-11 02:00、show_until 10-18 04:00 | 10-11 01:59 / 02:00 / 10-18 03:59 / 04:00 に API-29 | [] / [告知文] / [告知文] / [] |
| 2 | 期間が重なる告知 2 件 | API-29 | show_from の早い順に 2 件 |
| 3 | DB が失敗 | API-29 | []（画面は止めない） |

### TC-64 死活監視（正常系・異常系・結合）

- **対応**: N-02 / ADR-010 / API-33 / T-14, T-15
- **レベル**: 結合  **実行**: `tests/integration/health.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | DB が動いている（T-14 が空でもよい） | `GET /api/health` | 200 `{ "status": "ok" }`、`Cache-Control: no-store` |
| 2 | DB への問い合わせが失敗する | 同上 | 503 E-INTERNAL。T-15 に operation = API-33 の行（書き込みも失敗するときは応答だけ） |

### TC-65 定期処理 JOB-01（正常系・境界・結合）

- **対応**: N-05, N-08, N-02 / R-01-3, R-01-4, R-06-3, R-12-4 / ADR-010 / JOB-01 / T-04〜T-08, T-11〜T-13, T-15
- **レベル**: 結合  **実行**: `tests/integration/job-cleanup.test.ts`（時計を固定、Resend は偽物）

| # | Given | When | Then |
|---|-------|------|------|
| 1 | — | `GET /api/jobs/cleanup` を Authorization なし / 違う値で | 401。何も変わらない |
| 2 | processing の版（uploaded_at 31 分前 / 29 分前） | 正しい `CRON_SECRET` で呼ぶ | 31 分前は failed、29 分前は processing のまま |
| 3 | T-05（expires_at 1 秒前 / 1 秒後）、T-04（last_active_at 31 分前・authenticated_at 1 時間前 / 13 時間前の active / 作成 11 分前の pending_mfa / 作成 9 分前の pending_mfa） | 同上 | 期限切れの T-05・T-04 だけ消える（作成 9 分前の pending_mfa と、条件内の行は残る） |
| 4 | T-06（last_failed_at 25 時間前 / 23 時間前） | 同上 | 25 時間前だけ消える |
| 5 | T-13（created_at 366 日前 / 364 日前、連絡先あり） | 同上 | 366 日前は連絡先 4 列が NULL、contact_purged_at あり。API-14 で contactPurged = true。364 日前は変わらない |
| 6 | T-11（last_question_at 2 年＋1 日前 / 2 年−1 日前）、前者に T-12 と T-13 | 同上 | 前者の T-11・T-12・T-13 が消える。後者は残る |
| 7 | T-15（occurred_at 91 日前 / 89 日前） | 同上 | 91 日前だけ消える |
| 8 | 前日（日本時間）の T-15 が 3 件（E-INTERNAL 2・E-MAIL-FAILED 1） | 同上 | ALERT_MAIL_TO に 1 通。件数が種類別に入り、最新 3 件の日時・操作・コード・要約が並ぶ |
| 9 | 前日の T-15 が 0 件 | 同上 | メールを送らない |
| 10 | #2〜#7 のあと | もう一度呼ぶ | 状態は変わらない（冪等） |
| 11 | 手順 3 の削除で DB が失敗する | 同上 | 手順 4 以降は実行される。T-15 に code = E-JOB-FAILED |

### TC-66 エラーの記録（正常系・結合）

- **対応**: N-06 / ADR-010 / T-15 / API・IPO 契約の共通エラー形式
- **レベル**: 結合  **実行**: `tests/integration/error-events.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | API-07 で DB が失敗する | API-07 | E-INTERNAL。T-15 に 1 行（operation = API-07、request_id あり）。message に氏名・電話・メール・質問の文を含まない |
| 2 | T-15 への書き込みも失敗する | 同上 | 応答は E-INTERNAL のまま（記録の失敗で応答を変えない） |

### TC-67 データベースの制約（異常系・結合）

- **対応**: データモデル設計書の CHECK・UNIQUE・FK（§3 単体テストの対象の表）
- **レベル**: 結合（マイグレーションを流した検証用 DB に直接 SQL を送る）  **実行**: `tests/integration/db-constraints.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | §3 の表の各行 | 制約に反する行を INSERT / UPDATE | DB がエラーを返し、行は入らない（表の行ごとに 1 つずつ確かめる） |

### TC-68 状態遷移の不変条件（異常系・単体）

- **対応**: データモデル設計書の状態遷移（T-01, T-02, T-04, T-07, T-08, T-13）
- **レベル**: 単体（services の状態遷移の関数）  **実行**: `tests/unit/domain/state-transitions.test.ts`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | T-01 が inactive | active に戻す遷移を求める | 拒否する（元に戻す遷移は無い） |
| 2 | T-08 が active / failed | processing に戻す遷移を求める | 拒否する |
| 3 | T-04 が pending_mfa | 職員の操作の認可を求める | 拒否する（API-09・API-10・API-11 以外） |
| 4 | T-13 の連絡先が消えている | 連絡先を書き戻す | 拒否する |
| 5 | T-02 が inactive | 再発行 | active になり code_version + 1 |

### TC-69 応答時間（N-01、手動・月 1 回）

- **対応**: N-01 / T-12.elapsed_ms
- **レベル**: 手動  **実行**: 開発者が ENV-03 で集計の SQL（`scripts/sql/n01-p95.sql`）を流す

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 前月の T-12（テナントの質問） | 集計を流す | elapsed_ms の 95 パーセンタイルが 20,000 以下。値を §5 に記録 |

### TC-70 稼働率（N-02、手動・月 1 回）

- **対応**: N-02 / ADR-010 / UptimeRobot
- **レベル**: 手動  **実行**: 開発者が UptimeRobot の月次の記録を見る

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 前月の死活監視の記録 | 稼働率を読む | 値を §5 に記録する（ポートフォリオでは 99.5% を判定に使わない） |

### TC-71 全物件規模の負荷試験（N-03）

- **対応**: N-03 / ADR-010
- **レベル**: —  **実行**: この環境では行わない。本番の構成（インフラ・実行環境設計書 §0 の理想の列）で動かすときに、全物件規模の質問数（月 1,800 件相当を 1 時間に集中させた量）を ENV-02 相当の環境に流し、TC-69 と同じ集計で N-01 を判定する

### TC-72 反映時間（N-05、手動・月 1 回）

- **対応**: N-05 / T-08
- **レベル**: 手動  **実行**: `scripts/sql/n05-reflection.sql`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 前月に active になった版 | finished_at − uploaded_at を集計 | すべて 30 分以内。値を §5 に記録（差し替えで消えた古い版は数えられないので、いま残っている反映済みの版が対象。失敗になった版の数もあわせて出す。タスク 33 で補足） |

### TC-73 対応ブラウザ（N-07、手動・リリース前）

- **対応**: N-07 / F-01〜F-05 / S-01〜S-04
- **レベル**: 手動  **実行**: ENV-02 で開発者が行う

| # | Given | When | Then |
|---|-------|------|------|
| 1 | PC の Chrome・Edge・Firefox・Safari の現行版、スマホの Safari（iOS）・Chrome（Android）の現行版 | 各ブラウザで TC-75 の J-01 の手順を行う | すべてのブラウザで J-01 の手順の結果が同じ。表示崩れがない |

### TC-74 費用（N-09、手動・月 1 回）

- **対応**: N-09 / ADR-010
- **レベル**: 手動  **実行**: 開発者が Anthropic の Console と各サービスのダッシュボードを見る

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 前月の請求・使用量 | 確かめる | Claude API が $10 以下。Vercel・Supabase・Resend・UptimeRobot が無料枠の中。値を §5 に記録 |

### TC-79 運用者のスクリプト（正常系・結合）

- **対応**: F-12 / R-12-6, R-12-5 / AC-12-6 / T-03, T-04
- **レベル**: 結合  **実行**: `tests/integration/operator-scripts.test.ts`（`scripts/staff-create.ts`・`scripts/staff-reset-password.ts`・`scripts/staff-reset-totp.ts` を検証用 DB に対して呼ぶ）

| # | Given | When | Then |
|---|-------|------|------|
| 1 | — | 職員の作成（メール、名前、権限: 問い合わせ担当） | T-03 に 1 行（password_hash は Argon2id の形式、totp_secret_enc は空）。初回ログインで S-14 に進む |
| 2 | 登録済みの職員 | パスワードの再設定 | password_hash が変わり、その職員の T-04 がすべて消える。新しいパスワードでログインでき、古いパスワードは E-CREDENTIALS |
| 3 | 登録済みの職員 | 認証アプリの登録のやり直し | totp_secret_enc が空になり、T-04 がすべて消える。次のログインで S-14 に進む |
| 4 | — | 権限を 1 つも付けずに作成 | スクリプトがエラーで止まり、T-03 は増えない（ck_users_has_role） |

### TC-99 計画停止の告知の登録（正常系・異常系・境界・結合）

- **対応**: N-02 / 画面設計書 S5・C.E-01 / API-29 / T-14 / API・IPO 契約書の運用者のスクリプト `scripts/notice.ts`（2026-10-11 設計凍結後の追加）
- **レベル**: 結合  **実行**: `tests/integration/notice-script.test.ts`（時計を固定し、`scripts/notice.ts` の操作を検証用 DB に対して呼ぶ）

| # | Given | When | Then |
|---|-------|------|------|
| 1 | 今は 2026-10-10 10:00（日本時間） | `add --start "2026-10-18 02:00" --end "2026-10-18 04:00"` | T-14 に 1 行。show_from = 2026-10-11 02:00、show_until = 2026-10-18 04:00（日本時間）、message =「10月18日（日）2:00〜4:00 は、メンテナンスのため利用できません。」。表示の期間（2026-10-11 02:00〜10-18 04:00）のあいだ、API-29 がその文を返す |
| 2 | 同上 | `add` に `--message`（200 字 / 201 字） | 200 字は入る。201 字は止まり、T-14 は増えない |
| 3 | 同上 | 開始 1:59 / 終了 5:01 / 日をまたぐ / 長さ 2 時間 1 分 / 終了が開始以前 | どれも止まり、T-14 は増えない。長さちょうど 2 時間（3:00〜5:00）は入る |
| 4 | 今は 2026-10-11 02:01 / 02:00（日本時間） | `add --start "2026-10-18 02:00" --end "2026-10-18 03:00"` | 02:01 は止まる（開始まで 7 日に 1 分足りない）。02:00 ちょうどは入る |
| 5 | 10 月の停止が登録済み | 10 月の別の日の `add` / 11 月の `add` | 10 月は止まる（月 1 回まで）。11 月は入る |
| 6 | 表示中の告知 A とこれからの告知 B、終わった告知 C | `list` | A・B が show_from の早い順に、ID・停止の期間（日本時間）・表示の期間・告知文で出る。C は出ない |
| 7 | 表示中の告知 A、これからの告知 B | `cancel A` / `cancel B` | どちらも行は残り、API-29 で出なくなる（show_until = 今）。B の show_from は今の 1 秒前になる。取り消した 10 月の停止があっても、10 月の `add` は入る |
| 8 | 終わった告知 C、無い ID、UUID の形でない ID | `cancel` | エラーで止まり、T-14 は変わらない |
| 9 | `--env` に SUPABASE_DB_URL の無いファイル / 日時の形が違う / `--start` が無い / 知らない操作 | 各操作 | 理由を出して終了コード 1。T-14 は変わらない |

### TC-100 応答ヘッダー（正常系・単体と疎通確認）

- **対応**: N-06 / インフラ・実行環境設計書 §3「応答ヘッダー」・§8 #5（2026-10-14 レビューで追加）
- **レベル**: 単体  **実行**: `tests/unit/security-headers.test.ts`（`next.config.ts` の `headers()` を呼ぶ）。デプロイ後は §8 #5 の `curl -I`

| # | Given | When | Then |
|---|-------|------|------|
| 1 | `next.config.ts` | `headers()` を呼ぶ | `/(.*)` に CSP（`frame-ancestors 'none'`・`default-src 'self'`・`object-src 'none'`・`form-action 'self'` を含む）、`X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: same-origin`、`Strict-Transport-Security: max-age=63072000; includeSubDomains` |

### TC-75〜TC-77 ジャーニーの手動確認

§4 に書く。

### TC-78 画面の状態とエラー表示（単体・コンポーネント）

- **対応**: 画面設計書の各画面の「状態」と「エラー・例外表示」の表 / S-01〜S-14
- **レベル**: 単体（React Testing Library）  **実行**: `tests/unit/screens/*.test.tsx`

各画面のコンポーネントに、操作の結果（成功・各エラー）を渡して描画し、画面設計書の表のとおりの要素と文言が出ることを確かめる。

| # | 画面 | 渡す結果 | 出る要素（文言は画面設計書のとおり） |
|---|------|---------|-------------------------------|
| 1 | S-01 | API-02 の none / expired / revoked、API-01 の E-CODE-INVALID / E-RATE-LIMITED / E-INTERNAL、確認中 | 初期 / E-04 / E-05 / E-09 / E-10（E-11 押せない）/ E-13 / E-11 が「確認しています」 |
| 2 | S-02 | 初期、API-03 の answered / no_evidence / refused / E-TIMEOUT / E-VALIDATION、回答待ち、引き継ぎ済み | E-04・E-05 / E-11・E-12・E-13 / E-15・E-16 / E-17・E-18・E-16 / E-21 / E-24 / E-22・E-09 押せない / E-19 と E-16 の「引き継ぎ済み」の文 |
| 3 | S-03 | API-05 の 200 / 読込中 / E-VERSION-DELETED / E-NOT-FOUND | E-05 / 回転と文 / E-07 / E-06 |
| 4 | S-04 | 初期、API-07 の E-VALIDATION（全 fields）/ E-CONFLICT / 送信中 / 成功 | E-04 / E-06・E-10・E-12・E-13・E-15・E-19 / E-16 / E-18 が「送っています」/ シートを閉じる |
| 5 | S-05 | 初期、idle / limit、E-CREDENTIALS / E-RATE-LIMITED / E-INTERNAL | 初期 / E-03 / E-04 / E-08 / E-12 / E-11 |
| 6 | S-06 | E-CREDENTIALS / E-RATE-LIMITED / E-INTERNAL | E-05 / E-09 / E-08 |
| 7 | S-14 | API-10 の成功 / 失敗、API-11 の E-CREDENTIALS / E-RATE-LIMITED / E-INTERNAL | E-05・E-06 / E-11 / E-08 / E-12 / E-10 |
| 8 | S-07 | 1 件以上 / 0 件 / capped / rangeError / 読込失敗 | E-08 / E-09 / E-13 / E-12 / E-10。E-11 は常に出る |
| 9 | S-08 | 連絡先あり / contactPurged / E-NOT-FOUND | E-08〜E-13 / E-14 / E-15 |
| 10 | S-09 | 1 件以上 / 0 件 / capped / rangeError / 読込失敗 / CSV の失敗、引き継がれた行の展開 | E-10・E-02 / E-11 / E-17 / E-15 / E-12 / E-16 / E-14 |
| 11 | S-10 | 一覧 / 0 件 / 読込失敗、API-18 の成功・E-VALIDATION・E-CONFLICT・E-INTERNAL、物件が無効の行 | E-04 / E-05 / E-06 / E-20・E-21 / E-13 / E-25 / E-24 / 「操作できません」 |
| 12 | S-11 | 一覧 / 0 件 / 読込失敗、API-22 の E-VALIDATION・E-INTERNAL、物件の選択肢 | E-03 / E-04 / E-05 / 項目直下 / E-09 / 無効な物件は「（無効）」 |
| 13 | S-12 | 表示 / 変更中 / 冊なし / 反映中（差し替え）/ 失敗（差し替え・追加）/ 無効な物件 / 取り込み中、API-24〜API-28 の各エラー | E-04〜E-07・E-12 / E-08 / E-13 / 注記「差し替え前の版で回答しています」/ 2 種の失敗の注記 / E-05・E-10・E-11・E-14・E-17・E-18 が無い / E-33 / E-25・E-27・E-31・E-32 |
| 14 | S-13 | 物件未選択 / 選択 / API-04 の answered・no_evidence・refused・E-TIMEOUT・E-VALIDATION | E-04 / E-05〜E-07 / E-08・E-09（解決しなかったなし）/ E-10 / E-11・E-12（つなぐなし）/ E-14 / E-16 |
| 15 | 共通 | API-29 の 0 件 / 1 件、API-30 の 3 種の権限、権限のない画面 | C.E-01 なし / あり、C.E-06〜C.E-10 の出し分け、C.E-12 |

## 3. 単体テストの対象

契約とデータモデルから、単体（または DB に直接 SQL を送る TC-67）で守る不変条件。

| 対象 | 不変条件 | 由来 | TC- |
|------|---------|------|-----|
| テナントコードの生成 | 12 文字、32 文字の集合だけ、4 文字ずつ区切って表示、照合は NFKC・大文字・ハイフン・長音・ダッシュ類・空白の除去 | API・IPO 契約「認証」, R-01-1 | TC-32, TC-01 |
| 入力のスキーマ（Zod） | S-04・S-10・S-11・S-12 の入力バリデーションの表と同じ判定とメッセージ | R-05-2〜R-05-5, R-08-6, R-09-1, R-10-1, R-10-2 | TC-19, TC-37, TC-38, TC-49 |
| 根拠の確かめ（ANS-08） | 渡していないページの根拠は捨て、残らなければ根拠なし | R-02-2 | TC-09 |
| 前のやりとりの切り出し | 直近 5 往復だけ、根拠ページの本文を含めない | D-11 | TC-10 |
| ブラウザの取り込みの段取り | 同時 4 ページ、2 回の再送、失敗で API-32（failed）、欠けたページの再送 | ADR-008, Q10 | TC-52 |
| 状態遷移 | 元に戻す遷移が無い、pending_mfa で職員の操作を許さない | データモデル §3 | TC-68 |
| T-01 | name・連絡先の長さ、電話番号の形式、status と deactivated_at の一致 | R-09-1 | TC-67 |
| T-02 | code_hmac の UNIQUE、name の長さ、code_version ≥ 1、status と deactivated_at の一致 | R-08-2, R-08-6 | TC-67 |
| T-03 | lower(email) の UNIQUE、少なくとも 1 つの権限（ck_users_has_role）、login_fail_count ≥ 0 | R-12-1, R-12-3, R-12-7 | TC-67 |
| T-04 | stage の値、active と authenticated_at の一致、pending_totp_secret_enc は pending_mfa だけ | R-12-4, R-12-5 | TC-67 |
| T-05 | expires_at = created_at + 90 日 | R-01-4 | TC-67 |
| T-07 | (property_id, name) の UNIQUE、status の値 | R-10-1 | TC-67 |
| T-08 | status の値、processing と finished_at の一致、file_size 1〜50MB、page_count 1〜150 | R-10-7, ADR-011 | TC-67 |
| T-09 | (version_id, page_number) の UNIQUE、page_number ≥ 1、queries 20 個まで | D-6 | TC-67 |
| T-10 | width = 1200 | D-4 | TC-67 |
| T-11 | ck_conversations_actor（種類と主体の組み合わせ） | R-11-2 | TC-67 |
| T-12 | body 1〜500 文字、result の値、answered と answer の一致、unresolved_at は answered だけ、handoff_id は根拠なし・断り・解決しなかったにだけ、(conversation_id, seq) の UNIQUE | R-02-6, R-04-1, R-05-8 | TC-67 |
| T-13 | conversation_id の UNIQUE、ck_handoffs_contact、ck_handoffs_purged、callback の値 | R-05-2〜R-05-4, R-06-3 | TC-67 |
| T-14 | show_until > show_from、message 1〜200 文字 | N-02 | TC-67 |
| T-15 | code の値、message 1〜500 文字 | ADR-010 | TC-67 |
| 外部キー | ON DELETE（CASCADE・RESTRICT・SET NULL）が関係一覧どおり（例: T-01 を消そうとすると RESTRICT で失敗、T-07 を消すと T-08〜T-10 が消える） | データモデル §2 | TC-67, TC-47 |

## 4. 手動確認（リリース前）

E2E テストは書かない（要件定義書 Out of Scope）。ブラウザで動かして初めて確かめられるものを、リリースの前に ENV-02（プレビュー）で開発者が手で確かめる（Q4）。

| TC- | 経路 (J-) | 実行方法 | 実施者 | 頻度 |
|-----|-----------|---------|--------|------|
| TC-75 | J-01 全体: `/` → S-01 でデモのテナントコード → S-02 で例文 → 根拠のタブ → S-03 → 「解決しなかった」→ 安全制約の質問 → 「管理会社につなぐ」→ S-04 → 引き継ぎ完了カード → 画面を閉じて開き直すとやりとりが消えている | 手動（PC の Chrome とスマホ） | 開発者 | リリース前 |
| TC-76 | J-02 全体: `MAIL_REDIRECT_TO` に届いた S-15 のメールのリンク → S-05 → S-06 → S-08 → S-07 の絞り込み → S-09 の絞り込みと CSV（Excel で開いて文字化けしない）→ S-10 で登録・再発行・無効化 | 手動（PC の Chrome） | 開発者 | リリース前 |
| TC-77 | J-03 全体: 本物の PDF（デモ物件の冊、10 ページ前後）で S-12 から追加 → E-33 の進み具合 → 反映済み → S-13 で試し質問 → 差し替え → 反映中に試し質問で前の版 → 反映済みで新しい版 → 削除。151 ページの PDF と画像ファイルで E-27 が出る | 手動（PC の Chrome。PDF.js は jsdom で動かないため） | 開発者 | リリース前 |
| TC-73 | 対応ブラウザ（N-07） | §2 の TC-73 | 開発者 | リリース前 |
| TC-95〜TC-98 | デプロイ後の疎通確認 | 下の表 | 開発者 | デプロイのたび |

**デプロイ後の疎通確認**（インフラ・実行環境設計書 §8）

| TC- | 確認 | 期待 | 環境 |
|-----|------|------|------|
| TC-95 | `GET /api/health` | 200 `{ "status": "ok" }` | ENV-02, ENV-03 |
| TC-96 | デモのテナントコードで入場し、空調の質問 | 根拠つきの回答、根拠のタブで S-03 が開く | ENV-02, ENV-03 |
| TC-97 | `/staff` に職員でログインし S-07 を開く | 一覧が出る | ENV-02, ENV-03 |
| TC-98 | `GET /api/jobs/cleanup` を `CRON_SECRET` なしで | 401 | ENV-03 |

## 4b. 見た目の一致

見た目の正は、索引のモックの凍結が指すもの（タグ `mock-agreed` の `docs/design/mocks/screens.html`）。画面ごとに、実装の画面とモックの `#S-xx` を同じ幅でブラウザに並べ、手でスクリーンショットを撮って見比べる（Q5）。確認の観点は全 TC 共通で、配置・余白・書体・色・文言・部品の状態（hover・disabled・focus）がモックと一致し、`data-id` が実装に存在すること。モックの状態は、モックの確認用メニューの「画面の状態を切り替える」で出す。

| TC- | 画面 | 状態 | 幅 | 実行方法 | 実施者 |
|-----|------|------|----|---------|--------|
| TC-80 | S-01 | 初期 / 確認中 / エラー（コードが違う）/ エラー（15 分）/ エラー（接続できない）/ 入力し直し 2 種 | 375 / 768 / 1280 | 手でスクリーンショットを撮り並べる | 開発者 |
| TC-81 | S-02 | 初期 / やりとりあり（回答・根拠なし・断り・引き継ぎ済み）/ 回答待ち / エラー / 「解決しなかった」の記録エラー | 375 / 768 / 1280 | 同上 | 開発者 |
| TC-82 | S-03 | 表示 / 読込中 / エラー / 版が削除済み | 375 / 768 / 1280 | 同上 | 開発者 |
| TC-83 | S-04 | 入力 / 入力エラー / 送信中 / エラー | 375 / 768 / 1280 | 同上 | 開発者 |
| TC-84 | S-05 | 初期 / エラー / 接続できない / 15 分 / 無操作 30 分 / 12 時間 | 1280 | 同上 | 開発者 |
| TC-85 | S-06 | 初期 / エラー / 接続できない / 15 分 | 1280 | 同上 | 開発者 |
| TC-86 | S-14 | 初期 / エラー / 接続できない / 準備できない / 15 分 | 1280 | 同上 | 開発者 |
| TC-87 | S-07 | 一覧 / 200 件を超える / 読込中 / 空 / エラー / 権限なし（C.E-12） | 1280 | 同上 | 開発者 |
| TC-88 | S-08 | 表示 / 連絡先の保存期間切れ / 読込中 / エラー | 1280 | 同上 | 開発者 |
| TC-89 | S-09 | 一覧（行の展開を含む）/ 200 件を超える / 読込中 / 空 / エラー / CSV の失敗 | 1280 | 同上 | 開発者 |
| TC-90 | S-10 | 一覧 / 読込中 / 空 / エラー / 登録モーダル / コードの表示 / 再発行・無効化の確認 / 保存できない / 無効な物件に登録 | 1280 | 同上 | 開発者 |
| TC-91 | S-11 | 一覧 / 読込中 / 空 / エラー / 登録モーダル / 保存できない | 1280 | 同上 | 開発者 |
| TC-92 | S-12 | 表示 / 変更中 / 読込中 / エラー / 取り込み中（E-33）/ 冊の追加・差し替え・削除のモーダル / 保存できない / 無効な物件 | 1280 | 同上 | 開発者 |
| TC-93 | S-13 | 初期 / 物件を選んだ / やりとりあり / 回答待ち / エラー | 1280 | 同上 | 開発者 |
| TC-94 | S-15 | 表示（電話）/ 表示（メール） | — | TC-21 #1 で記録した本文と、モックの S-15 の文字列を突き合わせる（自動）。メールソフトでの見え方は TC-76 で見る | 開発者 |

職員の共通レイアウト（C.E-02〜C.E-12）は TC-87〜TC-93 の中で、3 種の権限ごとに 1 回ずつ見る。計画停止の告知帯（C.E-01）は、モックの確認用メニューの「計画停止の告知を表示する」と実装を TC-80・TC-87 で見比べる。

不一致は、実装の誤りか、モックの穴かに切り分ける。モックの穴が「合意した設計の中での追加」なら、モックと画面設計書に同じものを足して一致させる。「合意した設計の変更」なら利用者に戻す。

## 5. 判定の記録

Fail は、要件（02）・設計（03〜07）・実装のどこの誤りかを切り分けて記録する。設計の誤りなら、設計書を直してから（ADR）実装を直す。月 1 回の手動確認（TC-69, TC-70, TC-72, TC-74）は値もここに記録する。

| 日付 | TC- | 判定 | 切り分け | 対応 |
|------|-----|------|---------|------|
| 2026-10-11 | TC-95 | Pass（ENV-02・ENV-03） | — | プレビュー（preview/release-1、c4ad457）と本番（tenant-portal-peach.vercel.app、c4ad457）で 200 `{"status":"ok"}`。最初のプレビューは Framework Preset が Next.js でなく Vercel の 404 になり、利用者が Next.js に直して作り直した（設定の誤り） |
| 2026-10-11 | TC-96 | Pass（ENV-02・ENV-03） | — | プレビューはシードのコード、本番は S-10 で発行したコードで入場し、根拠つきの回答と S-03 を確かめた（利用者） |
| 2026-10-11 | TC-97 | Pass（ENV-02・ENV-03） | — | プレビューはシードの職員、本番は staff-create.ts（--env .env.prod-db）で作った職員でログインし S-07 を確かめた（利用者） |
| 2026-10-11 | TC-98 | Pass（ENV-03） | — | 本番で CRON_SECRET なし・違う値ともに 401（エージェントが curl で確かめた） |
| 2026-10-11 | TC-94 | Pass（自動） | — | tests/integration/handoff.test.ts の TC-21 #1・TC-94（件名と本文を S-15 の文字列と突き合わせる、電話とメールの 2 通り）が通っている（2026-10-11 の全件の実行）。モックは `git diff mock-agreed -- docs/design/mocks/` が空 |
| 2026-10-11 | TC-75 | Pass（ENV-02） | — | J-01 全体を PC の Chrome とスマホで確かめた（利用者） |
| 2026-10-11 | TC-76 | Pass（ENV-02） | — | J-02 全体（通知メールのリンク → S-05 → S-06 → S-08 → S-07 の絞り込み → S-09 の絞り込みと CSV → S-10 の登録・再発行・無効化）を PC の Chrome で確かめた（利用者） |
| 2026-10-11 | TC-77 | Pass（ENV-02） | — | J-03 全体（本物の PDF で追加 → E-33 → 反映済み → S-13 → 差し替え → 反映中は前の版 → 反映済みで新しい版 → 削除）と、151 ページの PDF・画像ファイルで E-27 を PC の Chrome で確かめた（利用者） |
| 2026-10-11 | TC-73 | 一部未実施（ENV-02） | — | PC の Chrome（TC-75）・Edge・Safari（Mac）、iPhone の Safari、Android の Chrome で J-01 の手順の結果が同じで、表示崩れがないことを確かめた（利用者）。PC の Firefox は未実施（利用者の判断。N-07 は Firefox を含むので、次の確認で行う） |
| 2026-10-11 | TC-80〜TC-83 | Pass（ENV-02） | — | S-01〜S-04 をモックと 375 / 768 / 1280 で並べて見比べ、一致した（利用者）。実装で出しにくい状態（接続できない・15 分・版が削除済みなど）は、文言と要素を TC-78 の単体テストで確かめている |
| 2026-10-11 | TC-84〜TC-89 | Pass（ENV-02） | — | S-05・S-06・S-14・S-07・S-08・S-09 をモックと 1280 で並べて見比べ、一致した（利用者）。出しにくい状態の文言と要素は TC-78 の単体テストで確かめている |
| 2026-10-11 | TC-90〜TC-93 | Pass（ENV-02） | — | S-10〜S-13 と職員の共通レイアウト（3 種の権限）をモックと 1280 で並べて見比べ、一致した（利用者） |
| 2026-10-12 | TC-73 | Pass（ENV-02） | — | 2026-10-11 に未実施だった PC の Firefox で、J-01 の手順の結果が同じで表示崩れがないことを確かめた（利用者）。これで N-07 の全ブラウザが済んだ |

## 完了チェック

- [x] 要件定義書の AC- 62 個すべてに §1 のテストケースがある。R- のすべてに異常系がある
- [x] N-01〜N-09 のすべてに確認方法・基準・TC- がある（N-03 は「この環境では行わない」と理由を書いた）
- [x] 各テストケースにレベル・コマンドか手順・対応する ID（F-, AC-, S-, API-, T-）がある
- [x] 各 Then は値・メッセージ・状態で書いた
- [x] データモデルの規則を表す制約と状態遷移は、§3 と TC-67・TC-68 にある
- [x] 各操作のエラーの表のエラーに、どれかの異常系か TC-78 が届く
- [x] テストが使う環境（ENV-01〜ENV-03）はインフラ・実行環境設計書にある
- [x] 凍結したモックがあり、全画面 S-01〜S-15 に見た目の一致のケース（TC-80〜TC-94）がある
- [x] 全画面に見た目の一致以外のケース（結合・単体・TC-78）があり、画面設計書の各画面の操作に届く
- [x] 「など」・未定は無い
