# API・IPO 契約書: Tenant-Portal

> V モデル: L4 詳細設計・API・IPO 契約 / 確かめるもの: 単体テスト（各操作）・結合テスト（フロー）
> 画面（03）の全操作と、機能（02）の画面を持たない部分を、操作の契約として決める。
> 型・構造はこの文書が正。実装の Zod スキーマ・型定義はここから起こす。

決定日: 2026-10-10（frontier-questioning 2 ラウンド、Q1〜Q10 すべて推奨で合意。Q7 は与件なしで Resend を提案して合意）
変種: HTTP + JSON（`contract-design` の http-json）を、Next.js の Server Actions・Server Component からの読み取り・Route Handlers の 3 種に合わせて書く（Q1）。

**方式**（Q1）

| 種類 | 使うもの | 置き場所（§6 の構成） | この文書での書き方 |
|------|---------|----------------------|------------------|
| 画面の読み取り | Server Component から services の関数を直接呼ぶ。HTTP の操作は作らない | `src/app/**/page.tsx` → `src/domain/services/` | 「services 関数」 |
| 画面からの書き込み | Server Actions（`<form action>` と `useActionState`） | `src/app/actions/` → services | 「Server Action」 |
| 画像・ファイル・ページの受け取り、死活監視、Cron | Route Handlers | `src/app/api/` → services | 「Route Handler」とメソッド・パス |
| 定期処理 | JOB（起動の仕組みは L4 インフラ・実行環境） | services | 「JOB」 |

**認証**（N-06、Q5、データモデル T-04・T-05）
- テナント: Cookie `tp_tenant`（HttpOnly・Secure・SameSite=Lax・Path=/・Max-Age 90 日）。中身はランダムな 32 バイトの base64url で、DB（T-05.token_hash）には SHA-256 だけを持つ。有効なのは「T-05 があり expires_at が未来」「T-02.status = active」「T-02.code_version が一致」「T-01.status = active」のすべてを満たすとき
- 職員: Cookie `tp_staff`（同じ属性、Max-Age なし）。T-04 の stage が active で、last_active_at から 30 分以内、authenticated_at から 12 時間以内のとき有効。有効な操作のたびに last_active_at を更新する。stage が pending_mfa のときは、created_at から 10 分以内に限り API-09・API-10・API-11 だけを使える
- パスワードは `@node-rs/argon2` の Argon2id（メモリ 19MiB・反復 2・並列 1）、ワンタイムコードは `otplib` の TOTP（30 秒・6 桁・前後 1 ステップ）（Q4）
- 職員のアカウントは運用者のスクリプトで扱う（R-12-6）: `scripts/staff-create.ts`（作成）・`scripts/staff-reset-password.ts`（パスワードの再設定）・`scripts/staff-reset-totp.ts`（認証アプリの登録のやり直し）。`SUPABASE_DB_URL` の DB に対して流す（既定は `.env.local` の検証用。本番は `--env <本番用のファイル>`。タスク 35 で補足）。パスワードはスクリプトが作り（テナントコードと同じ 32 文字から 20 文字を暗号論的乱数で選び、4 文字ずつハイフンで区切る。ハイフンもパスワードの一部）、画面に 1 度だけ出す。DB には Argon2id のハッシュだけを持つ。再設定・やり直しは、その職員の T-04 をすべて消す。メールアドレスは大文字と小文字を区別せずに探す（タスク 17 で補足）
- 計画停止の告知（T-14、N-02・画面設計書 S5）は運用者のスクリプト `scripts/notice.ts`（`npm run notice -- <操作>`）で扱う。入力画面は作らない。接続先は `--env <ファイル>` の `SUPABASE_DB_URL`（既定は `.env.local` の検証用、本番は本番用のファイル。`npm run db:backup` と同じ）。日時はすべて日本時間の `YYYY-MM-DD HH:MM` で入れ、表示も日本時間。失敗したら理由を出して終了コード 1 で止まり、DB は変えない（2026-10-11 設計凍結後の追加、plan.md Open Questions 1）
  - `add --start <停止の開始> --end <停止の終了> [--message <告知文>]`: T-14 に 1 行入れる。`show_from` = 開始の 7 日前、`show_until` = 終了。告知文を省くと「{M}月{D}日（{曜}）{H}:{MM}〜{H}:{MM} は、メンテナンスのため利用できません。」を作る（C.E-01 の例と同じ形）。告知文は 1〜200 字。次の N-02 の規則に 1 つでも反したら登録しない（強制のオプションは作らない）: 開始と終了が同じ日の 2:00〜5:00 に収まる / 終了が開始より後で、長さが 2 時間以内 / 開始が今から 7 日以上先 / 同じ月（開始の日本時間の年月）に取り消していない停止がほかに無い。登録したら ID・停止の期間・表示の期間・告知文を出す
  - `list`: `show_until` が今より後の告知（表示中とこれから）を、`show_from` の早い順に、ID・停止の期間・表示の期間・告知文で出す
  - `cancel <ID>`: 表示中かこれからの告知を取り消す。行は消さず（T-14 は削除しない）、`show_until` を今に、`show_from` を「今の 1 秒前」とそれまでの値の早い方にする（API-29 で出なくなる）。終わった・取り消し済みの告知、無い ID はエラー
  - 停止の開始は `show_from` + 7 日、停止の終了は `show_until` として読み戻す。「取り消していない停止」は `show_until` > `show_from` + 7 日の行（取り消すとこれを満たさなくなる）。T-14 の列は変えない
- 認証アプリの秘密鍵は AES-256-GCM で暗号化して持つ。保存する形は `v1.{IV}.{認証タグ}.{暗号文}`（どれも base64url、IV は 12 バイトを毎回新しく作る、認証タグは 16 バイト）。鍵は `TOTP_ENCRYPTION_KEY`（タスク 17 で補足）
- テナントコードは 12 文字。文字は「ABCDEFGHJKLMNPQRSTUVWXYZ23456789」（見間違えやすい I・O・0・1 を除く 32 文字）から暗号論的乱数で選ぶ。表示は 4 文字ずつハイフンで区切る。照合は NFKC で全角の英数字・記号・空白を半角にし、大文字にそろえ、ハイフン・長音「ー」・ダッシュ類（‐ ‑ ‒ – — ― −）と空白を除いてから HMAC-SHA256（鍵は `TENANT_CODE_HMAC_KEY`）
- 認可の判定は services で行う（データモデルの RLS 方針）。権限: テナント → API-01〜API-07、問い合わせ担当（is_inquiry）→ API-13〜API-20 と API-05（S-08 から）、マニュアル保守担当（is_maintainer）→ API-04・API-05（S-13 から）・API-21〜API-28・API-31・API-32。職員共通 → API-08〜API-12・API-29・API-30

**共通エラー形式**（Q3）
- Server Action の戻り値: 成功 `{ ok: true, data: … }`、失敗 `{ ok: false, error: { code, message, fields? } }`。`fields` は入力欄の名前ごとのメッセージ
- Route Handler: HTTP ステータスと本文 `{ "error": { "code": "…", "message": "…" } }`
- services 関数（読み取り）: 認証・権限の失敗は Server Component がリダイレクト（S-01 / S-05）か C.E-12 で表す。それ以外の失敗は、画面設計書の各画面の状態の表にある「エラー」状態
- `message` は画面設計書の文言をそのまま入れる。文言はサーバーのエラー定義（1 か所）に置く

**エラーコード一覧**

| コード | HTTP（Route Handler） | 意味 | 画面での扱いの原則 |
|--------|----------------------|------|------------------|
| E-VALIDATION | 400 | 入力が規則に反する（`fields` に項目ごと） | 各項目の直下のエラー欄 |
| E-UNAUTHENTICATED | 401 | 入場・ログインしていない、または期限切れ・無効 | テナントは S-01（E-04 / E-05）、職員は S-05（E-03 / E-04） |
| E-FORBIDDEN | 403 | 権限がない、または他の物件・他のテナントのもの | C.E-12 |
| E-NOT-FOUND | 404 | 対象が無い | 各画面のエラー状態 |
| E-VERSION-DELETED | 404 | 根拠の版が差し替えで削除済み | S-03.E-07 |
| E-CONFLICT | 409 | 状態が合わない（無効な物件への登録、冊名の重複、ページがそろわない） | 各操作の表 |
| E-CODE-INVALID | — | テナントコードが違う | S-01.E-09 |
| E-CREDENTIALS | — | メールアドレス・パスワード・ワンタイムコードが違う | S-05.E-08 / S-06.E-05 / S-14.E-08 |
| E-RATE-LIMITED | — | 入力の誤りが続き受付停止中（`details.until` に解除時刻） | S-01.E-10 / S-05.E-12 / S-06.E-09 / S-14.E-12 |
| E-TIMEOUT | — | 回答が 18 秒で打ち切られた | S-02.E-21 / S-13.E-14 |
| E-UPSTREAM | 502 | LLM・メール以外の外部呼び出しが失敗 | 各操作の表 |
| E-INTERNAL | 500 | 予期しない失敗 | 各画面の通信・保存の失敗の表示 |

E-INTERNAL と E-UPSTREAM を返すときは、同じ内容を T-15 に書く（request_id・操作の ID・コード・要約。個人情報は書かない）。T-15 への書き込みに失敗しても、元のエラーの応答は変えない（インフラ・実行環境設計書 §7）。

**共通の入力規則**
- 文字列は前後の空白を除いてから検証する。改行は質問欄（API-03・API-04）だけ受け付ける
- 日付の絞り込み（期間）は `YYYY-MM-DD` の日本時間の日付として受け取り、開始日 00:00 から終了日 24:00（Asia/Tokyo）までの範囲に変える
- 電話番号の形式: 数字とハイフンだけで、ハイフンを除いた数字が 10〜11 桁
- メールアドレスの形式: `^[^@\s]+@[^@\s]+\.[^@\s]+$` に合い、254 文字まで
- ID はすべて UUID。形式が違えば E-NOT-FOUND（存在を教えない）
- 一覧の件数: S-07・S-09 は新しい順に最大 200 件。CSV（API-16）は件数の上限なし。S-10・S-11 は全件

**互換性の約束**: 呼び出し元は同じアプリの画面だけ（外部に公開しない）。操作の形を変えるときは、画面と同じコミットで変え、この文書も同じコミットで直す（design-documents の設計パリティ）。Route Handler のパスに版の接頭辞は付けない。

## 1. 操作一覧

| ID | 操作 | 種類 / 名前・パス | 目的 | 認証 | 権限 | 呼び出し元 (S-) | 由来 (F-) | 読む (T-) | 書く (T-) | 冪等 |
|----|------|------------------|------|------|------|----------------|-----------|-----------|-----------|------|
| API-01 | テナントコードで入場 | Server Action `enterWithTenantCode` | コードを確かめ入場状態を作る | 不要 | — | S-01.E-11 | F-01 | T-01, T-02, T-06 | T-05, T-06 | なし（毎回新しい入場） |
| API-02 | 入場状態の確認 | services `getTenantEntry` | Cookie の入場状態を確かめる | 不要 | — | S-01・S-02 を開くとき | F-01 | T-01, T-02, T-05 | — | 読み取り |
| API-03 | 質問して回答を受け取る | Server Action `askQuestion` | テナントの質問に回答・断り・根拠なしを返す | テナント | U-01 | S-02.E-09, S-02.E-05, S-02.E-21 | F-02, F-03 | T-01, T-07〜T-09, T-11, T-12 | T-11, T-12 | なし（質問ごとに記録） |
| API-04 | 試し質問 | Server Action `askTrialQuestion` | 保守担当が物件のテナントとして質問する | 職員 | U-03 | S-13.E-07, S-13.E-14 | F-11 | T-01, T-07〜T-09, T-11, T-12 | T-11, T-12 | なし |
| API-05 | 根拠ページ画像の取得 | Route Handler `GET /api/page-images/{versionId}/{page}` | ページの WebP を返す | テナントか職員 | U-01（自分の物件）, U-02, U-03 | S-03.E-05 | F-02, F-06, F-11 | T-01, T-07〜T-10 | — | 読み取り |
| API-06 | 「解決しなかった」の記録 | Server Action `markUnresolved` | 回答に解決しなかった印を付ける | テナント | U-01 | S-02.E-13 | F-04 | T-11, T-12 | T-12 | 自然（2 回目も成功） |
| API-07 | 引き継ぎ | Server Action `createHandoff` | 連絡先とやりとりを問い合わせ担当に引き継ぎ、メールで知らせる | テナント | U-01 | S-04.E-18 | F-05 | T-01〜T-03, T-11, T-12 | T-12, T-13 | 自然（同じやりとりの 2 回目は 1 回目の結果を返す） |
| API-08 | 職員ログイン（パスワード） | Server Action `loginWithPassword` | メールアドレスとパスワードを確かめる | 不要 | — | S-05.E-09 | F-12 | T-03 | T-03, T-04 | なし |
| API-09 | ワンタイムコードの確認 | Server Action `verifyOneTimeCode` | ワンタイムコードでログインを終える | 職員（pending_mfa） | U-02, U-03 | S-06.E-06 | F-12 | T-03, T-04 | T-03, T-04 | なし |
| API-10 | 認証アプリの登録情報 | services `getTotpEnrollment` | 登録用の秘密鍵と QR を用意する | 職員（pending_mfa） | U-02, U-03 | S-14 を開くとき | F-12 | T-03, T-04 | T-04 | 自然（表示中の鍵を返し直す） |
| API-11 | 認証アプリの登録の確定 | Server Action `confirmTotpEnrollment` | 秘密鍵を確定してログインを終える | 職員（pending_mfa） | U-02, U-03 | S-14.E-09 | F-12 | T-03, T-04 | T-03, T-04 | なし |
| API-12 | ログアウト | Server Action `logout` | 職員のセッションを消す | 職員 | U-02, U-03 | C.E-11 | F-12 | T-04 | T-04 | 自然 |
| API-13 | 引き継ぎの一覧 | services `listHandoffs` | 引き継ぎを新しい順に返す | 職員 | U-02 | S-07 | F-06 | T-01, T-02, T-11, T-12, T-13 | — | 読み取り |
| API-14 | 引き継ぎの詳細 | services `getHandoff` | 引き継ぎ 1 件と、その時点までのやりとり | 職員 | U-02 | S-08, S-15.E-08 | F-06 | T-01, T-02, T-11, T-12, T-13 | — | 読み取り |
| API-15 | 答えられなかった質問の一覧 | services `listUnansweredQuestions` | 根拠なし・解決しなかった・引き継がれた質問 | 職員 | U-02 | S-09 | F-07 | T-01, T-02, T-11, T-12 | — | 読み取り |
| API-16 | 答えられなかった質問の CSV | Route Handler `GET /api/unanswered-questions.csv` | 絞り込みの全件を CSV で返す | 職員 | U-02 | S-09.E-02 | F-07 | T-01, T-02, T-11, T-12 | — | 読み取り |
| API-17 | テナントの一覧 | services `listTenants` | 物件ごとのテナント | 職員 | U-02 | S-10 | F-08 | T-01, T-02 | — | 読み取り |
| API-18 | テナントの登録 | Server Action `createTenant` | テナントを登録しコードを発行する | 職員 | U-02 | S-10.E-14 | F-08 | T-01, T-02 | T-02 | なし（押すたびに登録） |
| API-19 | テナントコードの再発行 | Server Action `reissueTenantCode` | 新しいコードを発行し有効にする | 職員 | U-02 | S-10.E-16 | F-08 | T-01, T-02 | T-02 | なし（押すたびに新しいコード） |
| API-20 | テナントの無効化 | Server Action `deactivateTenant` | テナントを無効にする | 職員 | U-02 | S-10.E-18 | F-08 | T-01, T-02 | T-02 | 自然 |
| API-21 | 物件の一覧 | services `listProperties` | 物件と集計（テナント数・冊数・反映状態）。選択肢にも使う | 職員 | U-02, U-03 | S-11, S-07・S-09・S-10・S-13 の物件の選択肢 | F-09, F-10 | T-01, T-02, T-07, T-08 | T-07, T-08（30 分の打ち切り） | 読み取り |
| API-22 | 物件の登録 | Server Action `createProperty` | 物件を登録する | 職員 | U-03 | S-11.E-08 | F-09 | — | T-01 | なし |
| API-23 | 物件の詳細 | services `getProperty` | 物件・連絡先・冊と反映状態 | 職員 | U-03 | S-12 | F-09, F-10 | T-01, T-02, T-07, T-08 | T-07, T-08（30 分の打ち切り） | 読み取り |
| API-24 | 物件情報の変更 | Server Action `updateProperty` | 物件名・連絡先を変える | 職員 | U-03 | S-12.E-19 | F-09 | T-01 | T-01 | 自然（同じ値で上書き） |
| API-25 | 物件の無効化 | Server Action `deactivateProperty` | 物件を無効にする | 職員 | U-03 | S-12.E-21 | F-09 | T-01, T-02 | T-01 | 自然 |
| API-26 | 冊の追加の開始 | Server Action `startBookAddition` | 冊と最初の版を作る | 職員 | U-03 | S-12.E-28（E-23） | F-10 | T-01, T-07 | T-07, T-08 | なし（冊名の重複は E-CONFLICT） |
| API-27 | 冊の差し替えの開始 | Server Action `startBookReplacement` | 冊に新しい版を作る | 職員 | U-03 | S-12.E-28（E-22） | F-10 | T-01, T-07, T-08 | T-07, T-08, T-09, T-10 | なし |
| API-28 | 冊の削除 | Server Action `deleteBook` | 冊と全版を消す | 職員 | U-03 | S-12.E-30 | F-10 | T-01, T-07 | T-07〜T-10 | 自然（無ければ成功扱い） |
| API-29 | 計画停止の告知 | services `getActiveNotices` | いま表示する告知 | 不要 | — | C.E-01（全画面） | N-02 | T-14 | — | 読み取り |
| API-30 | ログイン中の職員 | services `getCurrentStaff` | 職員の名前と権限、セッションの更新 | 職員 | U-02, U-03 | C.E-02〜C.E-10（職員画面を開くたび） | F-12 | T-03, T-04 | T-04（last_active_at） | 読み取り |
| API-31 | ページの受け取りと読み取り | Route Handler `POST /api/book-versions/{versionId}/pages/{page}` | 1 ページの画像と文字を受け取り、保存して読み取る | 職員 | U-03 | S-12（E-28 のあとブラウザが送る） | F-10 | T-01, T-07, T-08 | T-07〜T-10 | 自然（同じページは上書き） |
| API-32 | 取り込みの完了 | Server Action `completeBookVersion` | 版を反映済みか失敗にする（ANS-04） | 職員 | U-03 | S-12（全ページのあとブラウザが呼ぶ） | F-10 | T-07, T-08, T-09 | T-07〜T-10 | 自然（結果が出た版は同じ結果を返す） |
| API-33 | 死活監視 | Route Handler `GET /api/health` | DB を 1 回読み、動いていることを返す（Supabase Free の一時停止も防ぐ） | 不要 | — | なし（UptimeRobot） | N-02 | T-14 | — | 読み取り |

API-26・API-27 は画面設計書の仮番のまま「開始」の操作とし、ページの受け取り（API-31）と完了（API-32）を新しく足した（Q2）。

## 2. ジャーニーフロー（J- → S- → API- → T-）

### J-01-2 自分の物件のテナントとして入る・質問する

| # | 画面・操作 | Input | Process | Output | API | T- |
|---|-----------|-------|---------|--------|-----|----|
| 1 | `/` を開く（S-01 / S-02） | Cookie `tp_tenant` | 入場状態を確かめる | 有効なら S-02、無ければ理由つきで S-01 | API-02 | T-05 (R), T-02 (R), T-01 (R) |
| 2 | S-01.E-11 入る | テナントコード | 受付停止の確認 → HMAC で照合 → 入場状態を作る | Cookie、S-02 へ | API-01 | T-06 (R/W), T-02 (R), T-01 (R), T-05 (W) |
| 3 | S-02.E-09 送る | 質問、やりとり ID | 判定と検索語 → 検索 → 回答 → 根拠の確かめ → 記録 | 回答・断り・根拠なし | API-03 | T-11 (R/W), T-12 (R/W), T-07〜T-09 (R), T-01 (R) |

### J-01-3 マニュアルに基づく答えを受け取る

| # | 画面・操作 | Input | Process | Output | API | T- |
|---|-----------|-------|---------|--------|-----|----|
| 1 | S-02.E-12 根拠のタブ | 版 ID、ページ番号 | 入場中のテナントの物件の版か確かめる → 画像を返す | WebP（S-03.E-05） | API-05 | T-08 (R), T-07 (R), T-09 (R), T-10 (R) |
| 2 | S-02.E-13 解決しなかった | 質問 ID | 自分のやりとりの回答か確かめる → 印を付ける | 記録済み（S-02.E-14） | API-06 | T-12 (R/W), T-11 (R) |

### J-01-5 管理会社につなぐ

| # | 画面・操作 | Input | Process | Output | API | T- |
|---|-----------|-------|---------|--------|-----|----|
| 1 | S-02.E-16 → S-04 | — | なし（画面内） | シートを開く | — | — |
| 2 | S-04.E-18 引き継ぐ | やりとり ID、氏名・部署・電話・メール・折り返しの方法 | 検証 R-05-2〜R-05-4 → 引き継げるか（R-05-1）→ 引き継ぎを記録 → 対象の質問に印（R-05-8）→ メール（R-05-7） | 引き継ぎ完了（S-02.E-19） | API-07 | T-11 (R), T-12 (R/W), T-13 (W), T-03 (R), T-02 (R), T-01 (R) |

### J-02-1 引き継ぎを受け取る

| # | 画面・操作 | Input | Process | Output | API | T- |
|---|-----------|-------|---------|--------|-----|----|
| 1 | S-15 メールが届く | — | API-07 の最後に送る | テキストメール | API-07 | T-03 (R) |
| 2 | S-05.E-09 次へ | メールアドレス、パスワード | 受付停止の確認 → パスワード照合 → 仮のセッション | S-06 か S-14 へ | API-08 | T-03 (R/W), T-04 (W) |
| 3 | S-06.E-06 ログイン | ワンタイムコード | 仮のセッション確認 → TOTP 照合 → ログイン済みに | S-07 か S-11 へ | API-09 | T-04 (R/W), T-03 (R/W) |
| 3' | S-14 を開く → E-09 | 6 桁のコード | 登録用の鍵を用意 → TOTP 照合 → 鍵を確定 → ログイン済みに | S-07 か S-11 へ | API-10, API-11 | T-04 (R/W), T-03 (R/W) |
| 4 | S-07 を開く・絞り込む | 物件、期間 | 権限確認 → 新しい順に最大 200 件 | 一覧 | API-13, API-21 | T-13 (R), T-11 (R), T-12 (R), T-02 (R), T-01 (R) |

### J-02-2 経緯を確かめる

| # | 画面・操作 | Input | Process | Output | API | T- |
|---|-----------|-------|---------|--------|-----|----|
| 1 | S-07 の行 / S-15.E-08 / S-09.E-14 | 引き継ぎ ID | 権限確認 → 引き継ぎと、その時点までの質問 → 連絡先（保存期間内なら） | S-08 | API-14 | T-13 (R), T-12 (R), T-11 (R), T-02 (R), T-01 (R) |
| 2 | S-08.E-17 根拠のタブ | 版 ID、ページ番号 | 版があれば画像、消えていれば E-VERSION-DELETED | S-03.E-05 / S-03.E-07 | API-05 | T-08 (R), T-10 (R) |

### J-02-4 答えられなかった質問を見返す

| # | 画面・操作 | Input | Process | Output | API | T- |
|---|-----------|-------|---------|--------|-----|----|
| 1 | S-09 を開く・絞り込む | 物件、期間、種類 | 権限確認 → 試し質問を除く → 種類で絞る → 新しい順に最大 200 件 | 一覧 | API-15, API-21 | T-12 (R), T-11 (R), T-02 (R), T-01 (R) |

### J-02-5 マニュアルの不足を伝える

| # | 画面・操作 | Input | Process | Output | API | T- |
|---|-----------|-------|---------|--------|-----|----|
| 1 | S-09.E-02 CSV で書き出す | 物件、期間、種類 | API-15 と同じ条件で全件 → CSV（連絡先なし） | CSV ファイル | API-16 | T-12 (R), T-11 (R), T-02 (R), T-01 (R) |

### J-03-3 物件のマニュアルを差し替える

| # | 画面・操作 | Input | Process | Output | API | T- |
|---|-----------|-------|---------|--------|-----|----|
| 1 | S-11 を開く | — | 権限確認 → 物件と集計 | 一覧 | API-21 | T-01 (R), T-02 (R), T-07 (R), T-08 (R) |
| 2 | S-11.E-08 登録する | 物件名・連絡先 | 検証 R-09-1 → 物件を作る | S-12 へ | API-22 | T-01 (W) |
| 3 | S-12 を開く | 物件 ID | 30 分を超えた取り込みを失敗に → 物件・冊・反映状態 | 詳細 | API-23 | T-01 (R), T-07 (R/W), T-08 (R/W) |
| 4 | S-12.E-28 追加する / 差し替える | 冊名（追加のとき）、ファイル名、大きさ、ページ数 | 冊・版を作る | 版 ID | API-26 / API-27 | T-07 (W), T-08 (W) |
| 5 | （ブラウザ）ページごと | 版 ID、ページ番号、画像、文字 | 画像とページを保存 → Sonnet で読み取り | そのページの成否 | API-31 | T-08 (R), T-09 (W), T-10 (W) |
| 6 | （ブラウザ）全ページのあと | 版 ID、成否 | ANS-04 | 反映済み / 失敗 | API-32 | T-07 (W), T-08 (W), T-09 (R/W), T-10 (W) |
| 7 | S-12.E-30 削除する | 冊 ID | 冊と全版を消す | 表の読み直し | API-28 | T-07〜T-10 (W) |
| 8 | S-12.E-19 / E-21 | 物件情報 / 物件 ID | 変更 / 無効化 | 表示の読み直し | API-24 / API-25 | T-01 (W) |

### J-03-4 回答に反映されたことを確かめる

| # | 画面・操作 | Input | Process | Output | API | T- |
|---|-----------|-------|---------|--------|-----|----|
| 1 | S-12.E-10 → S-13、E-02 で物件を選ぶ | 物件 ID | 有効な物件の選択肢 | 選択肢 | API-21 | T-01 (R) |
| 2 | S-13.E-07 送る | 物件 ID、質問、やりとり ID | API-03 と同じ処理。記録は試し質問 | 回答・断り・根拠なし | API-04 | T-11 (R/W), T-12 (W), T-07〜T-09 (R), T-01 (R) |

製品外のステップ（J-01-1, J-01-4, J-02-3, J-03-1, J-03-2）は操作を持たない（要件定義書のジャーニー被覆）。J-01-2 の物件の選択肢・C.E-01 の告知（API-29）・C.E-02 の職員名（API-30）は、各画面を開くときに読む。

## 3. 操作の契約

### API-01 テナントコードで入場

- **種類 / 名前**: Server Action `enterWithTenantCode`（S-01 のフォーム）
- **目的**: テナントコードを確かめ、このブラウザに 90 日の入場状態を作る
- **認証 / 権限**: 不要
- **呼び出し元**: S-01.E-11
- **由来**: F-01（AC-01-1〜AC-01-3）
- **冪等性**: なし。成功のたびに新しい T-05 を作る（同じブラウザの古い Cookie は上書き）
- **レート・サイズ**: R-01-3（接続元ごと 10 回で 15 分）

**Input**

| パラメータ | 位置 | 型 | 必須 | 制約 | 意味 | 由来 |
|-----------|------|-----|------|------|------|------|
| code | フォーム | string | Yes | 生の入力で 128 文字まで、手順 2 の正規化のあとで 0〜64 文字（どちらかを超えれば E-CODE-INVALID。生の入力が長いときは正規化しない。NFKC は結合文字が続くと長さの 2 乗の時間がかかるため） | テナントコード | S-01.E-07 |
| （接続元） | ヘッダ `x-forwarded-for` の先頭 | inet | — | Vercel が付ける値。無い・IP アドレスの形でないときは `0.0.0.0` として 1 つの共通の枠で数える（ローカルの開発など。タスク 8 で補足） | 接続元の IP アドレス | R-01-3 |

**Process**

1. T-06 を接続元で読む。locked_until が未来なら E-RATE-LIMITED（`until` = locked_until）
2. code を NFKC で正規化し（全角の英数字・ハイフン・空白を半角に）、大文字にし、ハイフン・長音「ー」・ダッシュ類と空白を除く（スマホのかな入力で入る表記を受け付けるため。2026-10-13 レビューで補足）。空なら手順 4 の「違う」へ
3. HMAC-SHA256 を計算し、T-02 を code_hmac で探す
4. 見つからない、T-02.status が inactive、または T-01.status が inactive のとき（R-01-2）: T-06 の fail_count を 1 増やし（無ければ 1 で作る）、last_failed_at を今にする。fail_count が 10 になったら locked_until を今 + 15 分にし、E-RATE-LIMITED。そうでなければ E-CODE-INVALID。受付停止が明けた行（locked_until が過去）で誤ったときは、R-01-3「10 回続けて」に合わせて fail_count を 1 から数え直し、locked_until を空にする（タスク 8 で補足）
5. T-06 のその接続元の行を消す
6. ランダムな 32 バイトのトークンを作り、T-05 に（token_hash, tenant_id, code_version = T-02.code_version, expires_at = 今 + 90 日）を書く
7. Cookie `tp_tenant` を設定し、S-02 へリダイレクトする

**Output（成功）**: S-02 へのリダイレクト（戻り値なし）

**Output（エラー）**

| コード | 条件 | 画面での扱い (S-) |
|--------|------|------------------|
| E-CODE-INVALID | 手順 4 で 10 回目未満 | S-01.E-09 |
| E-RATE-LIMITED | 手順 1、または手順 4 で 10 回目 | S-01.E-10（{HH:MM} = until の日本時間） |
| E-INTERNAL | DB の失敗 | S-01.E-13 |

### API-02 入場状態の確認

- **種類 / 名前**: services `getTenantEntry`（S-01・S-02 の Server Component、API-03・API-05〜API-07 の先頭でも使う）
- **目的**: Cookie の入場状態が有効かを確かめる
- **認証 / 権限**: 不要（この関数が認証そのもの）
- **由来**: F-01（AC-01-4, AC-01-5, R-01-6）
- **冪等性**: 読み取り

**Input**: Cookie `tp_tenant`（無いこともある）

**Process**

1. Cookie が無ければ `{ status: "none" }`
2. SHA-256 で T-05 を探す。無ければ `{ status: "none" }`
3. expires_at が過去なら `{ status: "expired" }`（R-01-4）
4. T-02 を読む。status が inactive、または code_version が T-05 と違うなら `{ status: "revoked" }`（R-01-5）
5. T-01 を読む。status が inactive なら `{ status: "revoked" }`（R-09-2）
6. `{ status: "active", tenant, property }`

**Output**

| フィールド | 型 | 意味 | 元 (T-) |
|-----------|-----|------|---------|
| status | "none" / "expired" / "revoked" / "active" | 入場状態 | T-05, T-02, T-01 |
| tenant | { id, name } | status = active のとき | T-02 |
| property | { id, name } | 同上 | T-01 |

**画面の扱い**: none → S-01 初期、expired → S-01.E-04、revoked → S-01.E-05、active → S-02（S-01 を開いたときは S-02 へリダイレクト）。Server Action・Route Handler の先頭で active でなければ E-UNAUTHENTICATED（`details.reason` = expired / revoked / none）。

**Output（エラー）**: E-INTERNAL（DB の失敗。S-01.E-13）

### API-03 質問して回答を受け取る

- **種類 / 名前**: Server Action `askQuestion`
- **目的**: テナントの質問に、回答・断り・根拠なしのどれかを返して記録する（回答生成の方式 ANS-05〜ANS-10）
- **認証 / 権限**: テナント（API-02 が active）
- **呼び出し元**: S-02.E-09, S-02.E-05（例文）, S-02.E-21（もう一度送る）
- **由来**: F-02, F-03（AC-02-1〜AC-02-5, AC-03-1〜AC-03-4）
- **冪等性**: なし（送るたびに 1 件記録する。R-02-6）
- **レート・サイズ**: 判定から回答までで 18 秒（D-14）

**Input**

| パラメータ | 位置 | 型 | 必須 | 制約 | 意味 | 由来 |
|-----------|------|-----|------|------|------|------|
| conversationId | 引数 | uuid | No | 最初の質問では省く | やりとり ID（画面が `useState` で持つ、Q10） | R-02-4 |
| question | 引数 | string | Yes | 1〜500 文字 | 質問 | S-02.E-08 |

**Process**

1. 入場状態を確かめる（API-02。active でなければ E-UNAUTHENTICATED）
2. question を検証する（空なら E-VALIDATION を返すが、画面は空では送らない。500 文字超は E-VALIDATION「質問は 500 文字以内で入力してください」）
3. conversationId があれば T-11 を読み、kind = tenant かつ tenant_id が入場中のテナントであることを確かめる（違えば E-FORBIDDEN）。無ければ T-11 を（kind = tenant, property_id = テナントの物件, tenant_id）で作る
4. 同じやりとりの直近 5 件の T-12（seq の降順）を読む（D-11）
5. ANS-05 判定と検索語。restricted なら手順 9 へ（result = refused）
6. ANS-06 検索（T-07 の active_version_id が指す版の T-09 だけ、物件で絞る）。0 件なら手順 9 へ（result = no_evidence）
7. ANS-07 回答 → ANS-08 根拠の確かめ。根拠が残らなければ result = no_evidence、残れば result = answered
8. 手順 5〜7 が 18 秒を超えたら打ち切り、result = timeout。LLM・検索の失敗は result = failed
9. ANS-10: T-12 に（conversation_id, seq = 最大 + 1, body, result, answer, sources, elapsed_ms）を書き、T-11.last_question_at を今にする
10. refused なら ANS-09 で断りの文と T-01 の連絡先を組み立てる
11. result が timeout なら E-TIMEOUT、failed なら E-INTERNAL を返す。それ以外は成功

**Output（成功）**

| フィールド | 型 | 意味 | 元 (T-) |
|-----------|-----|------|---------|
| conversationId | uuid | やりとり ID | T-11.id |
| question.id | uuid | 質問 ID（API-06・API-07 で使う） | T-12.id |
| question.result | "answered" / "no_evidence" / "refused" | 結果 | T-12.result |
| question.answer | string / null | 回答の本文（改行と `**太字**` だけ） | T-12.answer |
| question.sources | { bookId, bookName, versionId, page }[] | 根拠（S-02.E-12） | T-12.sources |
| question.refusal | { message, emergency: { name, tel }, office: { name, tel } } / null | 断り（S-02.E-17・E-18） | 定数, T-01 |

**Output（エラー）**

| コード | 条件 | 画面での扱い (S-) |
|--------|------|------------------|
| E-UNAUTHENTICATED | 入場状態が無効 | S-01（E-04 / E-05） |
| E-VALIDATION | 500 文字超 | S-02.E-24 |
| E-FORBIDDEN | 他のテナントのやりとり ID | S-02.E-21 |
| E-TIMEOUT | 18 秒の打ち切り | S-02.E-21 |
| E-INTERNAL | LLM・検索・DB の失敗 | S-02.E-21 |
| E-NOT-FOUND | conversationId が UUID の形でない（共通の入力規則） | S-02.E-21 |

補足（タスク 13）: 空の質問（画面からは送らない）にも E-24 の文言で E-VALIDATION を返す。E-UNAUTHENTICATED の message は `details.reason` に応じて S-01.E-04（expired）か S-01.E-05（revoked・none）の文言にする（画面は reason で S-01 を出し分ける）。

### API-04 試し質問

- **種類 / 名前**: Server Action `askTrialQuestion`
- **目的**: 保守担当が、選んだ物件のテナントと同じ規則で質問する（R-11-1）
- **認証 / 権限**: 職員（is_maintainer）
- **呼び出し元**: S-13.E-07, S-13.E-14
- **由来**: F-11（AC-11-1〜AC-11-3）
- **冪等性**: なし

**Input**

| パラメータ | 位置 | 型 | 必須 | 制約 | 意味 | 由来 |
|-----------|------|-----|------|------|------|------|
| propertyId | 引数 | uuid | Yes | 有効な物件 | 選んだ物件 | S-13.E-02 |
| conversationId | 引数 | uuid | No | 最初の質問では省く | やりとり ID | R-02-4 |
| question | 引数 | string | Yes | 1〜500 文字 | 質問 | S-13.E-06 |

**Process**

1. 職員のセッションと is_maintainer を確かめる（E-UNAUTHENTICATED / E-FORBIDDEN）
2. T-01 を読む。無いか inactive なら E-NOT-FOUND（propertyId が UUID の形でないときも。タスク 30 で補足）
3. question を検証する（API-03 と同じ）
4. conversationId があれば T-11 を読み、kind = trial、user_id = この職員、property_id = propertyId を確かめる（違えば E-FORBIDDEN）。無ければ（kind = trial, property_id, user_id）で作る
5. 以降は API-03 の手順 4〜11 と同じ。T-12 は試し質問のやりとりに記録され、S-09・CSV には出ない（R-11-2）

**Output（成功）**: API-03 と同じ形

**Output（エラー）**

| コード | 条件 | 画面での扱い (S-) |
|--------|------|------------------|
| E-UNAUTHENTICATED | セッションが無効 | S-05（E-03 / E-04） |
| E-FORBIDDEN | 保守担当の権限が無い、他の職員・物件のやりとり | C.E-12 |
| E-NOT-FOUND | 物件が無いか無効 | S-13.E-14 |
| E-VALIDATION | 500 文字超 | S-13.E-16 |
| E-TIMEOUT | 18 秒の打ち切り | S-13.E-14 |
| E-INTERNAL | LLM・検索・DB の失敗 | S-13.E-14 |

### API-05 根拠ページ画像の取得

- **種類 / パス**: Route Handler `GET /api/page-images/{versionId}/{page}`
- **目的**: S-03 にページの画像を返す
- **認証 / 権限**: テナント（API-02 が active、版の物件 = 入場中のテナントの物件）、または職員（is_inquiry か is_maintainer）
- **呼び出し元**: S-03.E-05（S-02・S-08・S-13 の根拠のタブ）
- **由来**: F-02（AC-02-2, R-02-3）, F-06, F-11
- **冪等性**: 読み取り。応答に `Cache-Control: private, max-age=3600`

**Input**

| パラメータ | 位置 | 型 | 必須 | 制約 | 意味 | 由来 |
|-----------|------|-----|------|------|------|------|
| versionId | path | uuid | Yes | — | 根拠の版 | T-12.sources[].versionId |
| page | path | integer | Yes | 1 以上 | ページ番号 | T-12.sources[].page |

**Process**

1. テナントの入場状態か職員のセッションを確かめる（どちらも無ければ 401 E-UNAUTHENTICATED）
2. T-08 を versionId で読む。無ければ 404 E-VERSION-DELETED
3. T-07 → T-01 を読み、テナントなら物件が入場中のテナントの物件か確かめる（違えば 403 E-FORBIDDEN）
4. T-09 を（version_id, page_number）で読み、T-10 を読む。無ければ 404 E-NOT-FOUND
5. `Content-Type: image/webp` で T-10.webp を返す

**Output（成功）**: 200、WebP の画像データ

**Output（エラー）**

| ステータス | コード | 条件 | 画面での扱い (S-) |
|-----------|--------|------|------------------|
| 401 | E-UNAUTHENTICATED | 入場・ログインしていない | S-01 / S-05 |
| 403 | E-FORBIDDEN | 他の物件の版 | S-03.E-06 |
| 404 | E-VERSION-DELETED | 版が差し替え・冊の削除で無い | S-03.E-07 |
| 404 | E-NOT-FOUND | 版はあるがそのページが無い | S-03.E-06 |
| 500 | E-INTERNAL | DB の失敗 | S-03.E-06 |

### API-06 「解決しなかった」の記録

- **種類 / 名前**: Server Action `markUnresolved`
- **目的**: 根拠つきの回答に「解決しなかった」の印を付ける（R-04-1, R-04-2）
- **認証 / 権限**: テナント
- **呼び出し元**: S-02.E-13
- **由来**: F-04（AC-04-1, AC-04-2）
- **冪等性**: 自然。印が付いていれば何もせず成功

**Input**

| パラメータ | 位置 | 型 | 必須 | 制約 | 意味 | 由来 |
|-----------|------|-----|------|------|------|------|
| questionId | 引数 | uuid | Yes | — | 質問 ID | API-03 の question.id |

**Process**

1. 入場状態を確かめる（E-UNAUTHENTICATED）
2. T-12 と T-11 を読む。無ければ E-NOT-FOUND。T-11.kind = tenant かつ tenant_id = 入場中のテナントでなければ E-FORBIDDEN
3. result が answered でなければ E-CONFLICT
4. unresolved_at が空なら今を書く

**Output（成功）**: `{ ok: true, data: { questionId } }`

**Output（エラー）**

| コード | 条件 | 画面での扱い (S-) |
|--------|------|------------------|
| E-UNAUTHENTICATED | 入場状態が無効 | S-01 |
| E-NOT-FOUND / E-FORBIDDEN / E-CONFLICT | 質問が無い・他のテナント・回答でない | S-02.E-23 |
| E-INTERNAL | DB の失敗 | S-02.E-23 |

### API-07 引き継ぎ

- **種類 / 名前**: Server Action `createHandoff`
- **目的**: 連絡先とやりとりを問い合わせ担当に引き継ぎ、メールで知らせる
- **認証 / 権限**: テナント
- **呼び出し元**: S-04.E-18
- **由来**: F-05（AC-05-1〜AC-05-7）, ADR-005, Q8
- **冪等性**: 自然。同じやりとりがすでに引き継がれていれば、記録もメールもせず、1 回目の引き継ぎを成功として返す（T-13 の UNIQUE）

**Input**

| パラメータ | 位置 | 型 | 必須 | 制約 | 意味 | 由来 |
|-----------|------|-----|------|------|------|------|
| conversationId | フォーム（hidden） | uuid | Yes | — | やりとり ID | S-02 |
| name | フォーム | string | Yes | 1〜50 文字 | 氏名 | R-05-2, S-04.E-05 |
| dept | フォーム | string | No | 0〜50 文字（空は無し） | 部署 | R-05-5, S-04.E-07 |
| tel | フォーム | string | 条件 | 共通の電話番号の形式 | 電話番号 | R-05-3, S-04.E-09 |
| email | フォーム | string | 条件 | 共通のメールアドレスの形式 | メールアドレス | R-05-3, S-04.E-11 |
| callback | フォーム | "tel" / "mail" | Yes | — | 折り返しの方法 | R-05-4, S-04.E-14 |

**Process**

1. 入場状態を確かめる（E-UNAUTHENTICATED）
2. 入力を検証する（S-04 の入力バリデーションの全行。失敗は E-VALIDATION、`fields` に name / dept / tel / email / either / callback）
3. T-11 を読む。kind = tenant かつ tenant_id = 入場中のテナントでなければ E-FORBIDDEN
4. T-13 をこのやりとりで探す。あれば手順 9 へ（1 回目の結果を返す）
5. 同じやりとりの T-12 のうち、result が no_evidence / refused、または unresolved_at がある質問を選ぶ。1 件も無ければ E-CONFLICT（R-05-1）
6. 1 つのトランザクションで: T-13 に（conversation_id, tenant_id, property_id, callback, contact_*）を書き、手順 5 の質問の handoff_id をその ID にする（R-05-8）。supabase-js にトランザクションが無いので DB の関数 `create_handoff`（012）で行う。同時に送られて先に記録されていれば何も書かず、その引き継ぎを返す（メールは先の送信が送る）（タスク 21 で補足）
7. T-03 から status = active かつ is_inquiry の職員を全員読む（R-05-7）。環境変数 `MAIL_REDIRECT_TO` があるときは、宛先をそのアドレス 1 つに差し替え、件名の先頭に「【デモ】」を付ける（Resend の独自ドメインなしの制約、インフラ・実行環境設計書 §0）
8. Resend で 1 人 1 通（差し替え時は 1 通）、S-15 のテキストメールを送る（送信元 `MAIL_FROM`、`Idempotency-Key` = 引き継ぎ ID + 宛先）。失敗してもこの操作は成功とし、失敗をサーバーのログと T-15（code = E-MAIL-FAILED）に残す（Q8）。S-08 のリンクを作れない（`APP_BASE_URL` が無い）ときも送らずに同じく残す。T-15 には宛先のアドレスを残さず、送れなかった件数と送信口の返した種類だけを残す（タスク 21 で補足）
9. `{ handoffId, callback, contactTel or contactEmail }` を返す

**Output（成功）**

| フィールド | 型 | 意味 | 元 (T-) |
|-----------|-----|------|---------|
| handoffId | uuid | 引き継ぎ ID | T-13.id |
| callback | "tel" / "mail" | 折り返しの方法（S-02.E-19） | T-13.callback |
| contact | string | 折り返し先の電話番号かメールアドレス（S-02.E-19） | T-13.contact_tel / contact_email |

**Output（エラー）**

| コード | 条件 | 画面での扱い (S-) |
|--------|------|------------------|
| E-UNAUTHENTICATED | 入場状態が無効 | S-01（E-04 / E-05） |
| E-VALIDATION | 入力の規則に反する | S-04 の各エラー欄（E-06, E-10, E-12, E-13, E-15, E-19） |
| E-FORBIDDEN | 他のテナントのやりとり | S-04.E-16 |
| E-CONFLICT | 引き継げる質問が無い（R-05-1） | S-04.E-16 |
| E-INTERNAL | DB の失敗 | S-04.E-16 |

### API-08 職員ログイン（パスワード）

- **種類 / 名前**: Server Action `loginWithPassword`
- **目的**: メールアドレスとパスワードを確かめ、ワンタイムコード待ちのセッションを作る
- **認証 / 権限**: 不要
- **呼び出し元**: S-05.E-09
- **由来**: F-12（AC-12-1, AC-12-2, AC-12-7）
- **冪等性**: なし

**Input**

| パラメータ | 位置 | 型 | 必須 | 制約 | 意味 | 由来 |
|-----------|------|-----|------|------|------|------|
| email | フォーム | string | Yes | 0〜254 文字（形式は確かめない。違えば E-CREDENTIALS） | メールアドレス | S-05.E-06 |
| password | フォーム | string | Yes | 0〜256 文字 | パスワード | S-05.E-07 |

**Process**

1. T-03 を lower(email) で探す（DB の関数 `find_user_by_email`。PostgREST の ilike ではメールアドレスの `_` や `*` がワイルドカードになるため。タスク 18 で補足）。無いか status = inactive なら、時間をそろえるためにダミーのハッシュで照合してから E-CREDENTIALS
2. login_locked_until が未来なら E-RATE-LIMITED（R-12-7）
3. Argon2id で password を照合する。違えば login_fail_count を 1 増やし、5 になったら login_locked_until を今 + 15 分、login_fail_count を 0 にして E-RATE-LIMITED。そうでなければ E-CREDENTIALS（数えるのは DB の関数 `record_login_failure` の 1 つの UPDATE。同時の誤りでも数え漏れない。タスク 18 で補足）。合っていても T-03 を読み直し、照合のあいだに login_locked_until が未来になっていれば E-RATE-LIMITED（同時に送られた試行はどれも手順 2 を通るので、停止を飛び越えて試せないようにする。2026-10-14 レビューで補足）
4. T-04 に（token_hash, user_id, stage = pending_mfa）を書き、Cookie `tp_staff` を設定する
5. totp_secret_enc が空なら S-14、あれば S-06 へリダイレクトする

**Output（成功）**: S-06 / S-14 へのリダイレクト

**Output（エラー）**

| コード | 条件 | 画面での扱い (S-) |
|--------|------|------------------|
| E-CREDENTIALS | 職員が無い・無効・パスワードが違う | S-05.E-08 |
| E-RATE-LIMITED | 受付停止中、または 5 回目の誤り | S-05.E-12 |
| E-INTERNAL | DB の失敗 | S-05.E-11 |

### API-09 ワンタイムコードの確認

- **種類 / 名前**: Server Action `verifyOneTimeCode`
- **目的**: ワンタイムコードを確かめてログインを終える
- **認証 / 権限**: 職員（stage = pending_mfa、作成から 10 分以内）
- **呼び出し元**: S-06.E-06
- **由来**: F-12（AC-12-1, AC-12-2, AC-12-7）
- **冪等性**: なし

**Input**

| パラメータ | 位置 | 型 | 必須 | 制約 | 意味 | 由来 |
|-----------|------|-----|------|------|------|------|
| code | フォーム | string | Yes | 0〜6 桁の数字（それ以外は E-CREDENTIALS） | ワンタイムコード | S-06.E-04 |

**Process**

1. Cookie の T-04 を読む。無い、pending_mfa でない、作成から 10 分を超えた、のどれかなら E-UNAUTHENTICATED
2. T-03 を読む。login_locked_until が未来なら E-RATE-LIMITED
3. totp_secret_enc を復号し、otplib で照合する（前後 1 ステップ）。違えば API-08 の手順 3 と同じく回数を数え、E-CREDENTIALS か E-RATE-LIMITED。数字 6 桁でないコード（空を含む）も、照合せずに誤りとして数える（タスク 18 で補足）。合っていても API-08 の手順 3 と同じく T-03 を読み直す
4. T-04 を stage = active、authenticated_at = 今、last_active_at = 今にする。T-03.login_fail_count を 0 にする
5. is_inquiry なら S-07、そうでなければ S-11 へリダイレクトする

**Output（成功）**: S-07 / S-11 へのリダイレクト

**Output（エラー）**

| コード | 条件 | 画面での扱い (S-) |
|--------|------|------------------|
| E-UNAUTHENTICATED | 仮のセッションが無い・10 分超 | S-05 へ戻す |
| E-CREDENTIALS | コードが違う・無い | S-06.E-05 |
| E-RATE-LIMITED | 受付停止中、または 5 回目の誤り | S-06.E-09 |
| E-INTERNAL | DB の失敗 | S-06.E-08 |

### API-10 認証アプリの登録情報

- **種類 / 名前**: services `getTotpEnrollment`（S-14 の Server Component）
- **目的**: 登録用の秘密鍵を用意し、QR コードと手入力用のキーを返す
- **認証 / 権限**: 職員（stage = pending_mfa、10 分以内、T-03.totp_secret_enc が空）
- **由来**: F-12（R-12-5）
- **冪等性**: 自然。T-04.pending_totp_secret_enc があればそれを使う

**Process**

1. Cookie の T-04 を読む。無効なら S-05 へリダイレクト。T-03.totp_secret_enc があれば S-06 へリダイレクト
2. T-04.pending_totp_secret_enc が空なら、otplib で秘密鍵を作り、`TOTP_ENCRYPTION_KEY` で暗号化して書く（空のときだけ書き、今の鍵を受け取る。同時に開いても先に書かれた鍵を使う。書き込みと受け取りは DB の関数 `ensure_pending_totp_secret`（011）の 1 回で行う。Server Component の中では Next.js が同じ GET の fetch をメモ化するので、書いてから supabase-js で読み直すと書く前の結果が返るため。タスク 19 で補足、タスク 20 で修正）
3. 発行者「テナントポータル」、アカウント名 = 職員のメールアドレスの otpauth URI を作り、QR コード（SVG）にする

**Output**

| フィールド | 型 | 意味 | 元 (T-) |
|-----------|-----|------|---------|
| qrSvg | string | QR コード（S-14.E-05） | T-04.pending_totp_secret_enc |
| manualKey | string | 4 文字ずつ空白で区切った Base32 のキー（S-14.E-06） | 同上 |

**Output（エラー）**: E-INTERNAL（DB・暗号化の失敗。S-14.E-11）

### API-11 認証アプリの登録の確定

- **種類 / 名前**: Server Action `confirmTotpEnrollment`
- **目的**: 表示中の秘密鍵でコードを確かめ、職員に登録してログインを終える
- **認証 / 権限**: API-10 と同じ
- **呼び出し元**: S-14.E-09
- **由来**: F-12（R-12-5, AC-12-6, AC-12-7）
- **冪等性**: なし

**Input**

| パラメータ | 位置 | 型 | 必須 | 制約 | 意味 | 由来 |
|-----------|------|-----|------|------|------|------|
| code | フォーム | string | Yes | 0〜6 桁の数字 | アプリに表示された 6 桁 | S-14.E-07 |

**Process**

1. Cookie の T-04 を読む（API-09 の手順 1 と同じ）。pending_totp_secret_enc が空なら E-UNAUTHENTICATED
2. T-03.login_locked_until が未来なら E-RATE-LIMITED
3. pending_totp_secret_enc を復号してコードを照合する。違えば API-08 の手順 3 と同じく数えて E-CREDENTIALS か E-RATE-LIMITED。合っていても API-08 の手順 3 と同じく T-03 を読み直す
4. 1 つのトランザクションで: T-03.totp_secret_enc = その値、login_fail_count = 0。T-04 を stage = active、authenticated_at・last_active_at = 今、pending_totp_secret_enc = NULL（supabase-js にトランザクションが無いので DB の関数 `confirm_totp_enrollment`（010）で行う。タスク 19 で補足）
5. API-09 の手順 5 と同じくリダイレクトする

**Output（成功）**: S-07 / S-11 へのリダイレクト

**Output（エラー）**

| コード | 条件 | 画面での扱い (S-) |
|--------|------|------------------|
| E-UNAUTHENTICATED | 仮のセッションが無い・10 分超 | S-05 へ戻す |
| E-CREDENTIALS | コードが違う | S-14.E-08 |
| E-RATE-LIMITED | 受付停止中、または 5 回目の誤り | S-14.E-12 |
| E-INTERNAL | DB・暗号化の失敗 | S-14.E-10 |

### API-12 ログアウト

- **種類 / 名前**: Server Action `logout`
- **目的**: 職員のセッションを消す
- **認証 / 権限**: 職員（無効でも成功させる）
- **呼び出し元**: C.E-11
- **由来**: F-12
- **冪等性**: 自然

**Process**: 1. Cookie の T-04 を消す（無くても続ける） 2. Cookie `tp_staff` を消す 3. S-05 へリダイレクトする

**Output（成功）**: S-05 へのリダイレクト  **Output（エラー）**: E-INTERNAL（DB の失敗。Cookie は消して S-05 へ）

### API-13 引き継ぎの一覧

- **種類 / 名前**: services `listHandoffs`（S-07 の Server Component。絞り込みは URL のクエリ）
- **目的**: 引き継ぎを新しい順に返す
- **認証 / 権限**: 職員（is_inquiry）
- **由来**: F-06（AC-06-1, AC-06-3, AC-06-4, R-06-2）
- **冪等性**: 読み取り

**Input**

| パラメータ | 位置 | 型 | 必須 | 制約 | 意味 | 由来 |
|-----------|------|-----|------|------|------|------|
| propertyId | クエリ `property` | uuid | No | — | 物件 | S-07.E-03 |
| from | クエリ `from` | date | No | YYYY-MM-DD | 期間の開始日 | S-07.E-04 |
| to | クエリ `to` | date | No | YYYY-MM-DD | 期間の終了日 | S-07.E-05 |

**Process**

1. セッションと is_inquiry を確かめる（S-05 へリダイレクト / C.E-12）
2. from と to が両方あり from > to なら、空の一覧と `rangeError: true`（S-07.E-12）
3. T-13 を条件（property_id、created_at が期間内）で created_at の降順に 201 件読む。T-01・T-02 の名前と、各引き継ぎの最初の質問（T-12 の seq = 1）を添える
4. 201 件目があれば 200 件に切り、`capped: true`

**Output**

| フィールド | 型 | 意味 | 元 (T-) |
|-----------|-----|------|---------|
| items[].id | uuid | 引き継ぎ ID | T-13.id |
| items[].createdAt | timestamptz | 日時（日本時間で表示） | T-13.created_at |
| items[].propertyName | string | 物件 | T-01.name |
| items[].tenantName | string | テナント | T-02.name |
| items[].firstQuestion | string | 最初の質問 | T-12.body（seq = 1） |
| capped | boolean | 200 件を超えたか（S-07.E-13） | — |
| rangeError | boolean | 期間の指定が逆（S-07.E-12） | — |

**Output（エラー）**: E-INTERNAL（S-07.E-10）

### API-14 引き継ぎの詳細

- **種類 / 名前**: services `getHandoff`（S-08 の Server Component、`/staff/handoffs/{id}`）
- **目的**: 引き継ぎ 1 件と、引き継いだ時点までのやりとり、連絡先を返す
- **認証 / 権限**: 職員（is_inquiry）
- **由来**: F-06（AC-06-2, R-06-3）, データモデル Q12
- **冪等性**: 読み取り

**Input**: handoffId（パス、uuid）

**Process**

1. セッションと is_inquiry を確かめる
2. T-13 を読む。無ければ E-NOT-FOUND
3. T-11 の T-12 のうち created_at ≤ T-13.created_at のものを seq 順に読む
4. contact_purged_at があれば連絡先を返さず `contactPurged: true`

**Output**

| フィールド | 型 | 意味 | 元 (T-) |
|-----------|-----|------|---------|
| createdAt | timestamptz | 引き継ぎ日時（S-08.E-05） | T-13.created_at |
| propertyName / tenantName | string | 物件・テナント（S-08.E-06・E-07） | T-01.name, T-02.name |
| callback | "tel" / "mail" | 折り返しの方法（S-08.E-09） | T-13.callback |
| contact | { name, dept, tel, email } / null | 連絡先（S-08.E-10〜E-13） | T-13.contact_* |
| contactPurged | boolean | 保存期間切れ（S-08.E-14） | T-13.contact_purged_at |
| questions[] | { body, result, answer, sources, unresolved } | やりとり（S-08.E-16〜E-18） | T-12 |

**Output（エラー）**: E-NOT-FOUND・E-INTERNAL（S-08.E-15）

### API-15 答えられなかった質問の一覧

- **種類 / 名前**: services `listUnansweredQuestions`（S-09 の Server Component。絞り込みは URL のクエリ）
- **目的**: 根拠なし・解決しなかった・引き継がれた質問を新しい順に返す
- **認証 / 権限**: 職員（is_inquiry）
- **由来**: F-07（AC-07-1〜AC-07-3, AC-07-5, R-07-1, R-07-2, R-07-4）
- **冪等性**: 読み取り

**Input**

| パラメータ | 位置 | 型 | 必須 | 制約 | 意味 | 由来 |
|-----------|------|-----|------|------|------|------|
| propertyId | クエリ `property` | uuid | No | — | 物件 | S-09.E-04 |
| from / to | クエリ `from`・`to` | date | No | YYYY-MM-DD | 期間 | S-09.E-05・E-06 |
| kinds | クエリ `kinds`（カンマ区切り） | ("no_evidence" / "unresolved" / "handed_off")[] | No | 省略は 3 つすべて。空文字は 0 件 | 種類 | S-09.E-07 |

**Process**

1. セッションと is_inquiry を確かめる
2. 期間が逆なら空の一覧と `rangeError: true`（S-09.E-15）
3. T-12 と T-11 を結び、T-11.kind = tenant に絞る（R-07-4）。種類の条件（no_evidence = result IN ('no_evidence','refused')、unresolved = unresolved_at IS NOT NULL、handed_off = handoff_id IS NOT NULL）のどれかに当たるもの。物件・期間（T-12.created_at）で絞り、created_at の降順に 201 件
4. 201 件目があれば 200 件に切り、`capped: true`

**Output**

| フィールド | 型 | 意味 | 元 (T-) |
|-----------|-----|------|---------|
| items[].createdAt | timestamptz | 日時 | T-12.created_at |
| items[].propertyName / tenantName | string | 物件・テナント | T-01.name, T-02.name |
| items[].question | string | 質問 | T-12.body |
| items[].kinds | ("no_evidence" / "unresolved" / "handed_off")[] | 当たる種類すべて（R-07-2） | T-12.result, unresolved_at, handoff_id |
| items[].answer | string | 回答。根拠なしは「（回答なし）」、断りは「（断り）」 | T-12.answer, result |
| items[].sources | string | 「冊名 p.ページ」を「、」でつなぐ。無ければ空 | T-12.sources |
| items[].handoffId | uuid / null | S-09.E-14 のリンク先 | T-12.handoff_id |
| capped / rangeError | boolean | S-09.E-17 / E-15 | — |

**Output（エラー）**: E-INTERNAL（S-09.E-12）

### API-16 答えられなかった質問の CSV

- **種類 / パス**: Route Handler `GET /api/unanswered-questions.csv?property=&from=&to=&kinds=`
- **目的**: API-15 と同じ条件の全件を CSV で返す
- **認証 / 権限**: 職員（is_inquiry）
- **呼び出し元**: S-09.E-02
- **由来**: F-07（AC-07-4, R-07-3）
- **冪等性**: 読み取り

**Input**: API-15 と同じクエリ

**Process**

1. セッションと is_inquiry を確かめる（401 / 403）
2. API-15 の手順 3 と同じ条件で、件数の上限なしで読む（期間が逆なら見出し行だけ）。PostgREST の 1 回の行数の上限（Supabase の既定 1,000 行）より少ない 500 件ずつ、created_at の降順・id の降順で読み進める（タスク 24 で補足）
3. 列は「日時, 物件, テナント, 質問, 回答, 根拠, 種類」。日時は日本時間 `YYYY-MM-DD HH:MM`、種類は「根拠なし・解決しなかった・引き継がれた」のうち当たるものを「・」でつなぐ。連絡先は含めない（R-07-3）。各値はダブルクォートで囲み、中のダブルクォートは 2 つにする。表計算ソフトが数式として読む文字（`=` `+` `-` `@`、タブ・CR・LF、全角の `＝` `＋` `－` `＠`）で始まる値は、先頭に `'` を付ける（CSV インジェクション。テナントが書いた質問の文がそのまま載るため。https://community.owasp.org/attacks/CSV_Injection 、2026-10-13 レビューで補足）。行末は CRLF
4. 先頭に BOM を付けた UTF-8 で返す。`Content-Type: text/csv; charset=utf-8`、`Content-Disposition: attachment; filename="unanswered_{YYYY-MM-DD}.csv"`（日付は今日の日本時間）

**Output（成功）**: 200、CSV

**Output（エラー）**

| ステータス | コード | 条件 | 画面での扱い (S-) |
|-----------|--------|------|------------------|
| 401 | E-UNAUTHENTICATED | ログインしていない | S-05 |
| 403 | E-FORBIDDEN | 問い合わせ担当の権限が無い | C.E-12 |
| 500 | E-INTERNAL | DB の失敗 | S-09.E-16 |

### API-17 テナントの一覧

- **種類 / 名前**: services `listTenants`（S-10、絞り込みは URL のクエリ `property`）
- **認証 / 権限**: 職員（is_inquiry）
- **由来**: F-08
- **冪等性**: 読み取り

**Process**: 1. 権限確認 2. T-02 を（property_id で絞り）T-01 と結んで、物件名・テナント名の順に全件読む

**Output**

| フィールド | 型 | 意味 | 元 (T-) |
|-----------|-----|------|---------|
| items[].id / name | uuid / string | テナント | T-02 |
| items[].propertyName | string | 物件 | T-01.name |
| items[].status | "active" / "inactive" / "property_inactive" | 状態のバッジ（S-10.E-04）。物件が無効なら property_inactive | T-02.status, T-01.status |
| items[].codeIssuedAt | date | コードの発行日 | T-02.code_issued_at |

**Output（エラー）**: E-INTERNAL（S-10.E-06）

### API-18 テナントの登録

- **種類 / 名前**: Server Action `createTenant`
- **認証 / 権限**: 職員（is_inquiry）
- **呼び出し元**: S-10.E-14
- **由来**: F-08（AC-08-1, AC-08-4, R-08-1, R-08-2, R-08-5, R-08-6）
- **冪等性**: なし

**Input**

| パラメータ | 位置 | 型 | 必須 | 制約 | 意味 | 由来 |
|-----------|------|-----|------|------|------|------|
| propertyId | フォーム | uuid | Yes | — | 物件 | S-10.E-11 |
| name | フォーム | string | Yes | 1〜100 文字 | テナント名 | S-10.E-12 |

**Process**

1. 権限確認
2. name を検証する（E-VALIDATION）
3. T-01 を読む。無ければ E-NOT-FOUND、inactive なら E-CONFLICT（R-08-5）
4. コードを作り（共通の規則）、HMAC を計算して T-02 に書く。code_hmac が重複したらコードを作り直す（3 回まで。超えたら E-INTERNAL）
5. コード（表示用に 4 文字ずつ区切ったもの）を返す。コードはどこにも保存しない

**Output（成功）**: `{ tenantId, tenantName, code }`（S-10.E-20・E-21）

**Output（エラー）**

| コード | 条件 | 画面での扱い (S-) |
|--------|------|------------------|
| E-VALIDATION | テナント名が空・100 文字超 | S-10.E-13 |
| E-CONFLICT | 物件が無効 | S-10.E-25 |
| E-NOT-FOUND / E-INTERNAL | 物件が無い・DB の失敗 | S-10.E-24 |
| E-FORBIDDEN | 権限が無い | C.E-12 |

### API-19 テナントコードの再発行

- **種類 / 名前**: Server Action `reissueTenantCode`
- **認証 / 権限**: 職員（is_inquiry）
- **呼び出し元**: S-10.E-16
- **由来**: F-08（AC-08-2, AC-01-5, R-08-3, R-08-4）
- **冪等性**: なし

**Input**: tenantId（引数、uuid）

**Process**

1. 権限確認
2. T-02 と T-01 を読む。無ければ E-NOT-FOUND。物件が inactive なら E-CONFLICT
3. 新しいコードを作り、T-02 を code_hmac = 新しい値、code_version = +1、code_issued_at = 今、status = active、deactivated_at = NULL に更新する（重複時の作り直しは API-18 と同じ）。更新は手順 2 で読んだ code_version のままのときだけ行い、同時に再発行されて版が変わっていたら E-INTERNAL にする（版を飛ばさない。タスク 25 で補足）
4. コードを返す

**Output（成功）**: `{ tenantId, tenantName, code }`（S-10.E-20・E-21）

**Output（エラー）**

| コード | 条件 | 画面での扱い (S-) |
|--------|------|------------------|
| E-NOT-FOUND / E-CONFLICT / E-INTERNAL | テナントが無い・物件が無効・DB の失敗 | S-10.E-24 |
| E-FORBIDDEN | 権限が無い | C.E-12 |

### API-20 テナントの無効化

- **種類 / 名前**: Server Action `deactivateTenant`
- **認証 / 権限**: 職員（is_inquiry）
- **呼び出し元**: S-10.E-18
- **由来**: F-08（AC-08-3）
- **冪等性**: 自然（すでに inactive なら成功）

**Input**: tenantId（引数、uuid）

**Process**: 1. 権限確認 2. T-02・T-01 を読む（無ければ E-NOT-FOUND、物件が inactive なら E-CONFLICT） 3. status = inactive、deactivated_at = 今（すでに inactive なら何もしない）

**Output（成功）**: `{ tenantId }`

**Output（エラー）**

| コード | 条件 | 画面での扱い (S-) |
|--------|------|------------------|
| E-NOT-FOUND / E-CONFLICT / E-INTERNAL | テナントが無い・物件が無効・DB の失敗 | S-10.E-24 |
| E-FORBIDDEN | 権限が無い | C.E-12 |

### API-21 物件の一覧

- **種類 / 名前**: services `listProperties`
- **目的**: S-11 の一覧と、S-07・S-09・S-10・S-13 の物件の選択肢
- **認証 / 権限**: 職員（S-11 は is_maintainer、選択肢は呼び出し元の画面の権限）
- **由来**: F-09, F-10
- **冪等性**: 読み取り（30 分の打ち切りの書き込みを含む）

**Input**: activeOnly（boolean。S-13 の選択肢と S-10 の登録は true）

選択肢の部分（id・name・status を名前順に、権限は呼び出し元の画面のもの）は、S-07 のためにタスク 23 で先に作った（services `getPropertyOptions`）。S-11 の一覧と集計はタスク 26 で作った（services `listProperties`）。手順 2 の 30 分の打ち切りはタスク 27 で足した

**Process**

1. 権限確認
2. T-08 で status = processing かつ uploaded_at が 30 分より前の版を失敗にする（ANS-04 と同じ。JOB-01 が動く前に画面を開いた場合のため）
3. T-01 を（activeOnly なら active だけ）名前順に読み、有効なテナント数（T-02）、冊数（T-07）、反映状態の集計（T-07.status の failed・processing の数）を添える

**Output**

| フィールド | 型 | 意味 | 元 (T-) |
|-----------|-----|------|---------|
| items[].id / name / status | uuid / string / "active" / "inactive" | 物件 | T-01 |
| items[].activeTenantCount | integer | 有効なテナント数 | T-02 |
| items[].bookCount | integer | 冊数 | T-07 |
| items[].failedCount / processingCount | integer | 反映状態の集計（S-11.E-03） | T-07.status |

**Output（エラー）**: E-INTERNAL（S-11.E-05、選択肢の画面ではその画面の読み込みエラー）

### API-22 物件の登録

- **種類 / 名前**: Server Action `createProperty`
- **認証 / 権限**: 職員（is_maintainer）
- **呼び出し元**: S-11.E-08
- **由来**: F-09（AC-09-1, R-09-1）
- **冪等性**: なし

**Input**

| パラメータ | 位置 | 型 | 必須 | 制約 | 意味 | 由来 |
|-----------|------|-----|------|------|------|------|
| name | フォーム | string | Yes | 1〜100 文字 | 物件名 | S-11.E-07 |
| emergencyName | フォーム | string | Yes | 1〜100 文字 | 緊急連絡先の名称 | S-11.E-07 |
| emergencyTel | フォーム | string | Yes | 電話番号の形式 | 緊急連絡先の電話番号 | S-11.E-07 |
| officeName | フォーム | string | Yes | 1〜100 文字 | 管理会社の連絡先の名称 | S-11.E-07 |
| officeTel | フォーム | string | Yes | 電話番号の形式 | 管理会社の電話番号 | S-11.E-07 |

**Process**: 1. 権限確認 2. 検証（S-11 の入力バリデーションの全行、E-VALIDATION） 3. T-01 に書く（status = active） 4. S-12（`/staff/properties/{id}`）へリダイレクト（`{ propertyId }` を返し、S-11 のモーダルがその S-12 へ移る。S-10 などのモーダルと同じく、E-VALIDATION・E-INTERNAL をモーダルの中に出せるようにするため。タスク 26 で補足）

**Output（成功）**: S-12 へのリダイレクト

**Output（エラー）**

| コード | 条件 | 画面での扱い (S-) |
|--------|------|------------------|
| E-VALIDATION | 入力の規則に反する | S-11.E-07 の各項目の直下 |
| E-INTERNAL | DB の失敗 | S-11.E-09 |
| E-FORBIDDEN | 権限が無い | C.E-12 |

### API-23 物件の詳細

- **種類 / 名前**: services `getProperty`（S-12 の Server Component）
- **認証 / 権限**: 職員（is_maintainer）
- **由来**: F-09, F-10（AC-10-1〜AC-10-4）
- **冪等性**: 読み取り（30 分の打ち切りの書き込みを含む）

**Input**: propertyId（パス、uuid）

**Process**

1. 権限確認
2. この物件の版のうち、processing かつ uploaded_at が 30 分より前のものを失敗にする（API-21 の手順 2 と同じ）
3. T-01、有効なテナント数、T-07（名前順）を読む。各冊について、表示に使う版を決める: processing か failed の版があればそれ（最後の追加・差し替え）、無ければ active の版

物件の情報と有効なテナント数はタスク 26 で、手順 2 はタスク 27 で、冊の一覧はタスク 29 で作った。取り込み中・失敗の版は差し替えを始めるたびに消えるので、1 冊に高々 1 つ（タスク 29 で補足）

**Output**

| フィールド | 型 | 意味 | 元 (T-) |
|-----------|-----|------|---------|
| property | { id, name, status, emergencyName, emergencyTel, officeName, officeTel, activeTenantCount } | 物件の情報（S-12.E-02〜E-07） | T-01, T-02 |
| books[].id / name | uuid / string | 冊 | T-07 |
| books[].status | "processing" / "ready" / "failed" | 反映状態（S-12.E-12） | T-07.status |
| books[].hasActiveVersion | boolean | 前の版で回答しているか（注記の出し分け） | T-07.active_version_id |
| books[].fileName / pageCount / updatedAt | string / integer / timestamptz | ファイル・ページ・更新日時（updatedAt は表示に使う版の uploaded_at。タスク 29 で補足） | 表示に使う版の T-08 |

**Output（エラー）**: E-NOT-FOUND・E-INTERNAL（S-12.E-16）

### API-24 物件情報の変更

- **種類 / 名前**: Server Action `updateProperty`
- **認証 / 権限**: 職員（is_maintainer）
- **呼び出し元**: S-12.E-19
- **由来**: F-09（AC-09-2, R-09-1）
- **冪等性**: 自然

**Input**: propertyId（hidden、uuid）と API-22 と同じ 5 項目

**Process**: 1. 権限確認 2. 検証（E-VALIDATION） 3. T-01 を読む（無ければ E-NOT-FOUND、inactive なら E-CONFLICT） 4. 5 項目と updated_at を更新する

**Output（成功）**: `{ propertyId }`（S-12 は状態「表示」に戻って読み直す）

**Output（エラー）**

| コード | 条件 | 画面での扱い (S-) |
|--------|------|------------------|
| E-VALIDATION | 入力の規則に反する | S-12.E-08 の各項目の直下 |
| E-NOT-FOUND / E-CONFLICT / E-INTERNAL | 物件が無い・無効・DB の失敗 | S-12.E-31 |
| E-FORBIDDEN | 権限が無い | C.E-12 |

### API-25 物件の無効化

- **種類 / 名前**: Server Action `deactivateProperty`
- **認証 / 権限**: 職員（is_maintainer）
- **呼び出し元**: S-12.E-21
- **由来**: F-09（AC-09-3, AC-09-4, R-09-2, R-09-3）
- **冪等性**: 自然

**Input**: propertyId（引数、uuid）

**Process**: 1. 権限確認 2. T-01 を読む（無ければ E-NOT-FOUND） 3. status = inactive、deactivated_at = 今（すでに inactive なら何もしない）。テナント・入場状態・履歴は変えない（入場は API-02 が T-01.status で弾く）

**Output（成功）**: `{ propertyId }`

**Output（エラー）**

| コード | 条件 | 画面での扱い (S-) |
|--------|------|------------------|
| E-NOT-FOUND / E-INTERNAL | 物件が無い・DB の失敗 | S-12.E-31 |
| E-FORBIDDEN | 権限が無い | C.E-12 |

### API-26 冊の追加の開始

- **種類 / 名前**: Server Action `startBookAddition`
- **目的**: 冊と、取り込み中の最初の版を作る（ページはこのあと API-31 で受け取る）
- **認証 / 権限**: 職員（is_maintainer）
- **呼び出し元**: S-12.E-28（E-23）。ブラウザが PDF を開いてページ数を数えたあと
- **由来**: F-10（AC-10-1, AC-10-6, AC-10-7, R-10-1, R-10-2）
- **冪等性**: なし（冊名の重複は E-CONFLICT）

**Input**

| パラメータ | 位置 | 型 | 必須 | 制約 | 意味 | 由来 |
|-----------|------|-----|------|------|------|------|
| propertyId | 引数 | uuid | Yes | — | 物件 | S-12 |
| name | 引数 | string | Yes | 1〜100 文字 | 冊名 | S-12.E-24 |
| fileName | 引数 | string | Yes | 1〜255 文字 | ファイル名 | S-12.E-26 |
| fileSize | 引数 | integer | Yes | 1〜52,428,800（50MB） | ファイルの大きさ | S-12.E-26 |
| pageCount | 引数 | integer | Yes | 1〜150（超えたら E-VALIDATION `fields.file` = 「PDF は 150 ページまでにしてください。冊を分けて追加してください。」、ADR-011） | ページ数（ブラウザが数えた値） | ANS-01 |

**Process**

1. 権限確認
2. 検証（冊名の空・長さ、ファイルの大きさ。E-VALIDATION、`fields` に name / file）
3. T-01 を読む（無ければ E-NOT-FOUND、inactive なら E-CONFLICT「無効な物件のマニュアルは変更できません」）
4. 同じ物件に同じ冊名の T-07 があれば E-VALIDATION（`fields.name` = 「この物件には、同じ冊名のマニュアルがすでにあります」、R-10-1）
5. T-07（status = processing、active_version_id = NULL）と T-08（status = processing）を作る（1 つのトランザクションで。DB の関数 `start_book_addition`（013）。冊名の重複は uq_books_property_name の違反として受け取り、手順 4 の E-VALIDATION にする。タスク 27 で補足）

ファイルの検証はブラウザが数えたページ数で行い、ページ数が数えられていない（1 以上の整数でない）ときとファイル名が 255 文字を超えるときは `fields.file` = 「PDF 以外のファイルは追加できません」（R-10-7。ブラウザで PDF として開けなかった、とみなす。タスク 27 で補足）

**Output（成功）**: `{ bookId, versionId }`

**Output（エラー）**

| コード | 条件 | 画面での扱い (S-) |
|--------|------|------------------|
| E-VALIDATION | 冊名・大きさ・重複 | S-12.E-25 / E-27 |
| E-CONFLICT | 物件が無効 | S-12.E-32 |
| E-NOT-FOUND / E-INTERNAL | 物件が無い・DB の失敗 | S-12.E-31 |
| E-FORBIDDEN | 権限が無い | C.E-12 |

### API-27 冊の差し替えの開始

- **種類 / 名前**: Server Action `startBookReplacement`
- **認証 / 権限**: 職員（is_maintainer）
- **呼び出し元**: S-12.E-28（E-22）
- **由来**: F-10（AC-10-2〜AC-10-4, R-10-4）
- **冪等性**: なし

**Input**: bookId（uuid）と、API-26 の fileName・fileSize・pageCount

**Process**

1. 権限確認・検証（E-VALIDATION）
2. T-07 と T-01 を読む（無ければ E-NOT-FOUND、物件が inactive なら E-CONFLICT）
3. 1 つのトランザクションで: この冊の processing・failed の版を消す（ページ・画像も CASCADE で消える）。新しい T-08（processing）を作り、T-07.status = processing にする。active_version_id は変えない（反映が終わるまで前の版で回答する）（DB の関数 `start_book_replacement`（013）。タスク 27 で補足）

**Output（成功）**: `{ bookId, versionId }`

**Output（エラー）**: API-26 と同じ（重複の確認は無い）

### API-28 冊の削除

- **種類 / 名前**: Server Action `deleteBook`
- **認証 / 権限**: 職員（is_maintainer）
- **呼び出し元**: S-12.E-30
- **由来**: F-10（AC-10-5, R-10-6）
- **冪等性**: 自然（無ければ成功）

**Input**: bookId（uuid）

**Process**: 1. 権限確認 2. T-07 と T-01 を読む（無ければ成功として終わる。物件が inactive なら E-CONFLICT） 3. T-07 を消す（版・ページ・画像は CASCADE。この時点から根拠に使われない）。過去の質問の根拠の写し（T-12.sources）は残る

**Output（成功）**: `{ bookId }`

**Output（エラー）**

| コード | 条件 | 画面での扱い (S-) |
|--------|------|------------------|
| E-CONFLICT / E-INTERNAL | 物件が無効・DB の失敗 | S-12.E-31 |
| E-FORBIDDEN | 権限が無い | C.E-12 |

### API-29 計画停止の告知

- **種類 / 名前**: services `getActiveNotices`（全画面の共通レイアウト）
- **認証 / 権限**: 不要
- **由来**: N-02, S5
- **冪等性**: 読み取り

**Process**: T-14 を show_from ≤ 今 < show_until で、show_from の昇順に読む

**Output**: `messages: string[]`（0 件なら C.E-01 を出さない）

**Output（エラー）**: E-INTERNAL のときは告知を出さずに画面を続ける（告知が読めないことで画面を止めない）

### API-30 ログイン中の職員

- **種類 / 名前**: services `getCurrentStaff`（職員画面の共通レイアウト。各職員画面と各 Server Action の先頭の認証にも使う）
- **認証 / 権限**: 職員
- **由来**: F-12（R-12-3, R-12-4, AC-12-3〜AC-12-5）
- **冪等性**: 読み取り（last_active_at を更新する）

**Process**

1. Cookie の T-04 を読む。無い、または stage = pending_mfa なら `{ status: "none" }`
2. authenticated_at から 12 時間を超えていたら T-04 を消し `{ status: "expired_limit" }`。last_active_at から 30 分を超えていたら消して `{ status: "expired_idle" }`
3. T-03 を読む。inactive なら T-04 を消し `{ status: "none" }`
4. last_active_at を今にし、`{ status: "active", staff: { id, name, isInquiry, isMaintainer } }`

**画面の扱い**: none → S-05、expired_idle → S-05.E-03、expired_limit → S-05.E-04、active → C.E-04〜C.E-10。権限の無い画面は C.E-12。Server Action の先頭で active でなければ E-UNAUTHENTICATED（`details.reason`）。

**Output（エラー）**: E-INTERNAL（その画面の読み込みエラー）

### API-31 ページの受け取りと読み取り

- **種類 / パス**: Route Handler `POST /api/book-versions/{versionId}/pages/{page}`（`multipart/form-data`）
- **目的**: ブラウザが作った 1 ページの画像と文字を受け取り、保存して Sonnet で読み取る（ANS-02 の保存、ANS-03）
- **認証 / 権限**: 職員（is_maintainer）
- **呼び出し元**: S-12（ブラウザが同時に 4 ページまで）
- **由来**: F-10（AC-10-1, N-05）, D-16
- **冪等性**: 自然。同じ（版, ページ番号）は上書き
- **レート・サイズ**: 本文 4MB まで（Vercel の 4.5MB の内側）。関数の実行時間の上限は 300 秒（Route Handler の `maxDuration = 300`）。本文が 4MB を超えた・multipart として読めなかったときは、画像なしとして手順 3 で E-VALIDATION にする（手順 1・2 は先に行う。タスク 28 で補足）

**Input**

| パラメータ | 位置 | 型 | 必須 | 制約 | 意味 | 由来 |
|-----------|------|-----|------|------|------|------|
| versionId | path | uuid | Yes | — | 版 | API-26 / API-27 |
| page | path | integer | Yes | 1〜T-08.page_count | ページ番号 | D-6 |
| image | multipart | file（image/webp） | Yes | 3MB まで、幅 1,200px | ページ画像 | ANS-02 |
| pdfText | multipart | string | No | 50,000 文字まで | PDF の文字の層（無ければ空） | ANS-01 |

**Process**

1. セッションと is_maintainer を確かめる（401 / 403）
2. T-08 を読む。無ければ 404 E-NOT-FOUND。status が processing でなければ 409 E-CONFLICT（終わった・やり直された版）。物件が inactive なら 409 E-CONFLICT
3. page と image を検証する（WebP として読めること、幅 1,200px、大きさ。400 E-VALIDATION）。WebP の幅と高さはヘッダー（VP8・VP8L・VP8X）から読み、画像は展開しない。ブラウザは 400 で取り込みを止めるので、項目ごとの文言（fields）は返さない（タスク 28 で補足）
4. T-09（version_id, page_number、body = 空、queries = 空）と T-10 を上書きで書く（DB の関数 `save_page`（014）で 1 トランザクション。版の行を押さえて取り込み中かを確かめ直し、取り込み中でなくなっていれば何も書かずに 409 E-CONFLICT。画像は base64 の文字列で渡す。タスク 28 で補足）
5. ANS-03（Sonnet、3 回まで再試行）。成功したら T-09.body・queries を書く
6. 3 回とも失敗したら、ANS-04 の失敗の処理（版を failed、ページを消す、T-07.status = failed。`fail_book_version`（013））を行い、T-15 に E-UPSTREAM（operation = API-31）を残して 502 E-UPSTREAM

**Output（成功）**: 200 `{ "page": 12 }`

**Output（エラー）**

| ステータス | コード | 条件 | 画面での扱い (S-) |
|-----------|--------|------|------------------|
| 401 / 403 | E-UNAUTHENTICATED / E-FORBIDDEN | ログイン・権限 | S-05 / C.E-12 |
| 400 | E-VALIDATION | 画像が WebP でない・幅が違う・大きすぎる、ページ番号が範囲外 | ブラウザが取り込みを止め、API-32 に失敗を送る → S-12.E-12「失敗」 |
| 404 / 409 | E-NOT-FOUND / E-CONFLICT | 版が無い・取り込み中でない・物件が無効 | ブラウザが取り込みを止める → S-12 を読み直す |
| 502 | E-UPSTREAM | ANS-03 が 3 回失敗（版は失敗にした） | ブラウザが取り込みを止める → S-12.E-12「失敗」 |
| 500 | E-INTERNAL | DB の失敗 | ブラウザがそのページを 2 回まで送り直し、だめなら API-32 に失敗を送る |

### API-32 取り込みの完了

- **種類 / 名前**: Server Action `completeBookVersion`
- **目的**: 版を反映済みか失敗にする（ANS-04）
- **認証 / 権限**: 職員（is_maintainer）
- **呼び出し元**: S-12（ブラウザが全ページのあと、またはブラウザ側の失敗のとき）
- **由来**: F-10（AC-10-1〜AC-10-4, R-10-3〜R-10-5）
- **冪等性**: 自然。active・failed になった版には、その結果をそのまま返す

**Input**

| パラメータ | 位置 | 型 | 必須 | 制約 | 意味 | 由来 |
|-----------|------|-----|------|------|------|------|
| versionId | 引数 | uuid | Yes | — | 版 | API-26 / API-27 |
| outcome | 引数 | "completed" / "failed" | Yes | — | ブラウザから見た結果（ページの描画に失敗したら failed） | ANS-02 |

**Process**

1. 権限確認
2. T-08 を読む（無ければ E-NOT-FOUND）。active・failed なら `{ status }` を返して終わる
3. outcome = failed なら ANS-04 の失敗の処理をして `{ status: "failed" }`
4. T-09 のうち body が空でない行の数を数える。page_count と違えば E-CONFLICT（`details.missingPages` に欠けたページ番号。ブラウザは欠けたページを送り直してから再度呼ぶ。Q10）
5. 1 つのトランザクションで: T-08.status = active、finished_at = 今。前の active の版（T-07.active_version_id）を消す。T-07.active_version_id = この版、status = ready（DB の関数 `complete_book_version`（013）。手順 3 の失敗と 30 分の打ち切りは `fail_book_version`・`fail_stale_book_versions`（013）で、版を failed・finished_at = 今にしてページを消し、冊を failed にする。タスク 27 で補足）

**Output（成功）**: `{ status: "ready" / "failed" }`

**Output（エラー）**

| コード | 条件 | 画面での扱い (S-) |
|--------|------|------------------|
| E-CONFLICT | ページがそろっていない | ブラウザが欠けたページを送り直す（S-12.E-33 は出したまま） |
| E-NOT-FOUND / E-INTERNAL | 版が無い・DB の失敗 | S-12 を読み直す（反映中のまま。30 分で JOB-01 が失敗にする） |
| E-FORBIDDEN | 権限が無い | C.E-12 |

### API-33 死活監視

- **種類 / パス**: Route Handler `GET /api/health`
- **目的**: アプリと DB が動いていることを外から確かめる。あわせて、Supabase Free の一時停止の判定に数えられる DB への問い合わせを作る（インフラ・実行環境設計書 §0・§6）
- **認証 / 権限**: 不要
- **呼び出し元**: なし（UptimeRobot が 5 分ごと）
- **由来**: N-02, ADR-010
- **冪等性**: 読み取り。応答に `Cache-Control: no-store`

**Input**: なし

**Process**: 1. T-14 から 1 行を読む問い合わせを 1 回行う（行が無くても成功） 2. 5 秒以内に終われば 200

**Output（成功）**: 200 `{ "status": "ok" }`

**Output（エラー）**

| ステータス | コード | 条件 | 画面での扱い (S-) |
|-----------|--------|------|------------------|
| 503 | E-INTERNAL | DB に問い合わせられない・5 秒を超えた | なし（UptimeRobot が開発者にメール。T-15 にも書く） |

503 の本文の `message` は「データベースに問い合わせられませんでした。」（画面に出ず、読むのは開発者だけ。2026-10-10 タスク 3 で合意）。例外の内容は本文に出さず、Vercel のログと T-15 にだけ残す

## 4. 非同期・バッチ・イベント

| ID | 起動 | 処理 | 読む / 書く (T-) | 失敗時 | 再実行 | 由来 |
|----|------|------|-----------------|--------|--------|------|
| JOB-01 | Vercel Cron が 1 日 1 回（日本時間 4:00、Hobby の精度は ±59 分）に Route Handler `GET /api/jobs/cleanup` を呼ぶ。`Authorization: Bearer {CRON_SECRET}` が一致しなければ 401 | 1. processing のまま uploaded_at から 30 分を超えた版を失敗にする（ANS-04） 2. 期限切れの T-04・T-05 を消す 3. last_failed_at から 1 日を超えた T-06 を消す 4. created_at から 1 年を超え、連絡先が残る T-13 の連絡先 4 列を NULL にし contact_purged_at を入れる 5. last_question_at から 2 年を超えた T-11 を消す（T-12・T-13 は CASCADE） 6. occurred_at から 90 日を超えた T-15 を消す 7. 前日（日本時間 0:00〜24:00）の T-15 が 1 件以上あれば、種類別の件数と最新 20 件（日時・操作・コード・要約）を Resend で `ALERT_MAIL_TO` に送る | T-04, T-05, T-06, T-07, T-08, T-11, T-12, T-13, T-15 (W) | 各手順は独立に実行し、失敗はログと T-15（code = E-JOB-FAILED、operation = JOB-01、message に手順の名前）に残して次の手順へ進む。手順 7 の送信の失敗も E-JOB-FAILED（タスク 31 で補足）。Vercel の Cron は再試行しない（翌日の実行で残りを片づける） | 冪等（同じ条件で何度動かしても結果は同じ。2 回呼ばれたときの要約メールは同じ内容が 2 通になりうるが許容する） | N-05, N-08, N-02, R-01-3, R-01-4, R-12-4, ADR-010 |

## 5. 外部サービス呼び出し

| 呼ぶ先 | 何を | どの操作から | 失敗時 | タイムアウト | 由来 |
|--------|------|-------------|--------|------------|------|
| Anthropic Claude API（`claude-sonnet-5-5`、`@anthropic-ai/sdk`、`ANTHROPIC_API_KEY`） | ANS-05 判定と検索語、ANS-07 回答 | API-03, API-04 | E-TIMEOUT / E-INTERNAL（API-03 の手順 8・11） | 判定から回答まで合計 18 秒 | F-02, F-03, ADR-007 |
| 同上 | ANS-03 ページの読み取り | API-31 | 3 回まで再試行、だめなら版を失敗にして E-UPSTREAM | 1 回 90 秒 | F-10, ADR-007 |
| Resend（`resend`、`RESEND_API_KEY`、送信元 `MAIL_FROM`） | S-15 の通知メール（テキスト、1 人 1 通、`Idempotency-Key` つき。`MAIL_REDIRECT_TO` があればその 1 通） | API-07 | 引き継ぎは成功のまま、失敗をログと T-15 に残す（Q8） | 1 通 10 秒 | F-05, R-05-7, ADR-005, ADR-010 |
| 同上 | エラーの要約メール（テキスト） | JOB-01 | ログに残し、翌日の実行で前日分として送り直さない（その日の分は失われる） | 1 通 10 秒 | N-02, ADR-010 |

確かめた資料: https://resend.com/docs/send-with-nextjs 、https://resend.com/docs/api-reference/emails/send-email 、https://platform.claude.com/docs/en/build-with-claude/structured-outputs

## 完了チェック

- [x] 画面設計書が名指す API-01〜API-30 がすべてここにあり、ここで呼び出し元を S- と書いた操作は、その画面の操作の表に載っている（API-26・API-27 の分割で足した API-31・API-32 は S-12 の操作の表に載せた）
- [x] F-01〜F-12 のすべてに操作がある。製品が扱うジャーニーステップすべてに §2 のフローがあり、各行が操作とテーブルを名指す
- [x] 各操作に、全項目の型・必須・制約がある Input、読み書きするテーブルと確かめるルールを順に書いた Process、型つきの Output、条件と画面での扱いを書いたエラーの表がある
- [x] 各操作が触るテーブルはデータモデルにある。データモデルのどのテーブルにも書く操作（または JOB・運用者のスクリプト）がある
- [x] R- はどれかの Process の手順に、出すエラーと一緒に現れる。データモデルの状態遷移は、それを起こす操作の Process に現れる
- [x] 状態を変える操作すべてに冪等性の決定がある
- [x] 認証・エラーの形・入力規則・互換性は冒頭に 1 回だけ書き、各操作で同じに使った。「その他のエラー」の行は無い。「など」・未定は無い
