# データモデル設計書: Tenant-Portal

> V モデル: L4 詳細設計・データモデル / 確かめるもの: 単体テスト（制約・状態遷移）
> 機能（02）・画面（03）・回答生成の方式（04）が扱う全データを、テーブル・カラム・制約・関係として決める。
> DDL・マイグレーションは実装成果物。ここではこの表が正。

決定日: 2026-10-10（frontier-questioning 3 ラウンド、Q1〜Q13 と画面構成への書き戻し一覧をすべて推奨で合意）

**ストアの種類**: リレーショナル（1 つだけ。すべての事実の正はこの DB）
**エンジン**: Supabase の PostgreSQL（要求定義書 §6）。拡張は `pgroonga`（日本語の全文検索、ANS-06）と `pgcrypto`（`gen_random_uuid()`）を使う。版は §6 の「選定した版」の行が正
**ID 方針**: 主キーは全テーブル `uuid`、既定値 `gen_random_uuid()`。画面の URL（S-08）とメールのリンク（S-15）にもこの UUID をそのまま使う。別の公開用 ID は持たない（Q6）
**時刻**: すべて `timestamptz`、UTC で保存する。画面・メール・CSV では Asia/Tokyo で表示する（Q6）
**削除**: §6「保持・削除・個人情報」の表のとおり。物件・テナント・職員は無効化（論理）、冊・ページ・版は物理削除、履歴は期限で物理削除、引き継ぎの連絡先は期限で列を空にする（Q5）
**マルチテナント・所有**: 業務データは物件（T-01）に属する。テナントは 1 つの物件に属し（R-08-1）、テナントが読むデータは「自分の物件」で絞る（R-01-6）
**アクセスの経路**: 全テーブルで RLS を有効にし、ポリシーは作らない。ブラウザ用の公開キーからは読み書きできない。アクセスはサーバー側から `SUPABASE_SECRET_KEY` で repository を通してだけ行い、物件・権限の確認は services で行う（Q1、§6 の 3 層構成）

## 1. テーブル一覧

| ID | テーブル | 目的 | 所有者（誰の行か） | 由来 (F- / S- / API- / ANS- / N-) | 想定行数（全物件） |
|----|---------|------|-------------------|----------------------------------|---------|
| T-01 | properties | 物件と、断りに出す連絡先 | システム（保守担当が管理） | F-09, F-03（R-03-3）, S-11, S-12, API-21〜API-25 | 約 200 |
| T-02 | tenants | テナントとテナントコード | 物件 | F-08, F-01, S-10, API-17〜API-20, API-01 | 約 1,200 |
| T-03 | users | 職員のアカウントと権限 | システム（運用者が管理、R-12-6） | F-12, S-05, S-06, S-14, API-08〜API-12, API-30 | 約 5 |
| T-04 | staff_sessions | 職員のログイン状態 | 職員 | F-12（R-12-4）, API-08〜API-12, API-30 | 数十（期限切れは消す） |
| T-05 | tenant_sessions | テナントの入場状態（ブラウザごと） | テナント | F-01（R-01-4, R-01-5）, API-01, API-02 | 数千（期限切れは消す） |
| T-06 | code_attempts | テナントコードの入力誤りの回数（接続元ごと） | システム | F-01（R-01-3）, API-01 | 数十（1 日で消す） |
| T-07 | books | 冊（物件に登録したマニュアル PDF 1 つ）と反映状態 | 物件 | F-10, S-12, API-23, API-26〜API-28, ANS-04 | 約 600 |
| T-08 | book_versions | 冊の版（追加・差し替えのたびに 1 つ） | 冊 | F-10（R-10-3〜R-10-5）, ANS-01〜ANS-04 | 約 600〜1,200 |
| T-09 | pages | 版のページごとの本文テキストと言い換え・キーワード | 版 | F-02, F-10, ANS-03, ANS-06 | 約 1 万 |
| T-10 | page_images | ページの画像（WebP） | ページ | F-02（R-02-3）, S-03, API-05, ANS-02 | 約 1 万 |
| T-11 | conversations | やりとり（同じ画面の一続きの質問） | テナント（試し質問は職員） | F-02（R-02-4）, F-11, API-03, API-04 | 年 約 2 万 |
| T-12 | questions | 質問 1 件ごとの記録（回答・根拠・答えられなかった印） | やりとり | F-02, F-03, F-04, F-07, F-11（R-02-6）, S-02, S-08, S-09, API-03, API-04, API-06, API-15, API-16, ANS-10 | 年 約 3.6 万 |
| T-13 | handoffs | 引き継ぎと連絡先 | テナント | F-05, F-06, S-04, S-07, S-08, S-15, API-07, API-13, API-14 | 年 約 数千 |
| T-14 | notices | 計画停止の告知 | システム（運用者がスクリプトで登録） | N-02, S5, C.E-01, API-29 | 年 12 以下 |
| T-15 | error_events | アプリのエラーの記録 | システム | N-02, ADR-010, JOB-01 | 90 日で数百以下 |

## 2. ER 図

```mermaid
erDiagram
    T01_PROPERTIES ||--o{ T02_TENANTS : "入居する"
    T01_PROPERTIES ||--o{ T07_BOOKS : "マニュアルを持つ"
    T07_BOOKS ||--o{ T08_BOOK_VERSIONS : "版を持つ"
    T07_BOOKS |o--o| T08_BOOK_VERSIONS : "反映済みの版"
    T08_BOOK_VERSIONS ||--o{ T09_PAGES : "ページを持つ"
    T09_PAGES ||--|| T10_PAGE_IMAGES : "画像"
    T02_TENANTS ||--o{ T05_TENANT_SESSIONS : "入場中のブラウザ"
    T03_USERS ||--o{ T04_STAFF_SESSIONS : "ログイン"
    T01_PROPERTIES ||--o{ T11_CONVERSATIONS : "対象の物件"
    T02_TENANTS ||--o{ T11_CONVERSATIONS : "テナントの質問"
    T03_USERS ||--o{ T11_CONVERSATIONS : "試し質問"
    T11_CONVERSATIONS ||--o{ T12_QUESTIONS : "質問"
    T11_CONVERSATIONS ||--o| T13_HANDOFFS : "引き継ぎ"
    T13_HANDOFFS ||--o{ T12_QUESTIONS : "引き継がれた質問"
    T02_TENANTS ||--o{ T13_HANDOFFS : "引き継いだテナント"
    T01_PROPERTIES ||--o{ T13_HANDOFFS : "対象の物件"
```

T-06（code_attempts）・T-14（notices）・T-15（error_events）は他のテーブルと関係を持たない。

### 関係一覧

| 親 | 子 | 多重度 | 外部キー | ON DELETE | 理由 |
|----|----|--------|---------|-----------|------|
| T-01 | T-02 | 1 : N | T-02.property_id | RESTRICT | 物件は消さない（無効化）。誤って消すとテナントと履歴を失う |
| T-01 | T-07 | 1 : N | T-07.property_id | RESTRICT | 同上 |
| T-07 | T-08 | 1 : N | T-08.book_id | CASCADE | 冊を削除したら全版を消す（R-10-6） |
| T-08 | T-07 | 1 : 0..1 | T-07.active_version_id | SET NULL | 反映済みの版を指す。版が消えたら「反映済みの版なし」 |
| T-08 | T-09 | 1 : N | T-09.version_id | CASCADE | 版を消したらページも消す（Q5） |
| T-09 | T-10 | 1 : 1 | T-10.page_id | CASCADE | ページと画像は一緒に消える（Q10） |
| T-02 | T-05 | 1 : N | T-05.tenant_id | CASCADE | テナントは消さないが、消す運用になったとき入場状態を残す理由がない |
| T-03 | T-04 | 1 : N | T-04.user_id | CASCADE | 同上（職員） |
| T-01 | T-11 | 1 : N | T-11.property_id | RESTRICT | 物件は消さない |
| T-02 | T-11 | 1 : N（試し質問では 0） | T-11.tenant_id | RESTRICT | テナントは消さない（R-09-3 の履歴を残す） |
| T-03 | T-11 | 1 : N（テナントの質問では 0） | T-11.user_id | RESTRICT | 職員は消さない |
| T-11 | T-12 | 1 : N | T-12.conversation_id | CASCADE | やりとりを期限で消したら質問も消す（N-08） |
| T-11 | T-13 | 1 : 0..1 | T-13.conversation_id（UNIQUE） | CASCADE | 1 つのやりとりの引き継ぎは 1 回だけ（S-02 の二重送信なし）。やりとりと一緒に期限で消す |
| T-13 | T-12 | 1 : N | T-12.handoff_id | SET NULL | 「引き継がれた」の印。引き継ぎだけが先に消えても質問は残す |
| T-02 | T-13 | 1 : N | T-13.tenant_id | RESTRICT | テナントは消さない |
| T-01 | T-13 | 1 : N | T-13.property_id | RESTRICT | 物件で絞り込む（R-06-2）。物件は消さない |

## 3. テーブル定義

### T-01 properties

**目的**: 管理を受託する物件 1 棟と、安全制約の断りに出す連絡先  **由来**: F-09, F-03（R-03-3）  **書く操作**: API-22, API-24, API-25  **読む操作**: API-01, API-03, API-04, API-13, API-15, API-17, API-21, API-23, ANS-09

| カラム | 型 | NULL | 既定値 | 制約 | 説明 | 由来 |
|-------|-----|------|--------|------|------|------|
| id | uuid | NO | gen_random_uuid() | PK | 主キー | 方針 |
| name | text | NO | — | CHECK (char_length(name) BETWEEN 1 AND 100) | 物件名 | F-09（R-09-1）, S-11.E-07 |
| emergency_name | text | NO | — | CHECK (char_length BETWEEN 1 AND 100) | 緊急連絡先の名称（例: 防災センター（24 時間）） | R-09-1, R-03-3, S-02.E-18 |
| emergency_tel | text | NO | — | CHECK (emergency_tel ~ '^[0-9-]+$' AND 数字が 10〜11 桁) | 緊急連絡先の電話番号（ハイフン込みで入力どおり） | R-09-1, S-02.E-18 |
| office_name | text | NO | — | CHECK (char_length BETWEEN 1 AND 100) | 管理会社の連絡先の名称（受付時間を含めて書く） | R-09-1, S-02.E-18 |
| office_tel | text | NO | — | CHECK（emergency_tel と同じ） | 管理会社の電話番号 | R-09-1, S-02.E-18 |
| status | text | NO | 'active' | CHECK (status IN ('active','inactive')) | 有効 / 無効（受託終了） | F-09（R-09-2） |
| deactivated_at | timestamptz | YES | — | CHECK ((status = 'inactive') = (deactivated_at IS NOT NULL)) | 無効にした日時 | F-09 |
| created_at | timestamptz | NO | now() | | 作成日時 | 方針 |
| updated_at | timestamptz | NO | now() | | 更新日時 | 方針 |

**一意制約・複合制約**: 該当なし（物件名の重複を禁じる業務ルールは無い）

**状態遷移**

```mermaid
stateDiagram-v2
    [*] --> active : API-22
    active --> inactive : API-25
```

| 遷移 | 起こす操作 | 許可される利用者 | 条件 |
|------|-----------|----------------|------|
| [*] → active | API-22 | U-03 | R-09-1 の必須項目がそろう |
| active → inactive | API-25 | U-03 | なし。元に戻す遷移は無い（S-12.E-20） |

### T-02 tenants

**目的**: 物件に入居するテナントと、そのテナントコード  **由来**: F-08, F-01  **書く操作**: API-18, API-19, API-20  **読む操作**: API-01, API-02, API-03, API-07, API-13, API-14, API-15, API-17

| カラム | 型 | NULL | 既定値 | 制約 | 説明 | 由来 |
|-------|-----|------|--------|------|------|------|
| id | uuid | NO | gen_random_uuid() | PK | 主キー | 方針 |
| property_id | uuid | NO | — | FK → T-01.id | 入居する物件（1 つだけ） | R-08-1 |
| name | text | NO | — | CHECK (char_length BETWEEN 1 AND 100) | テナント名 | R-08-6, S-10.E-12 |
| code_hmac | text | NO | — | UNIQUE | テナントコードの HMAC-SHA256（16 進）。コードそのものは保存しない | Q2, R-08-2 |
| code_version | integer | NO | 1 | CHECK (code_version >= 1) | コードの版。再発行のたびに 1 増やす。入場状態（T-05）と照合する | R-01-5, R-08-3 |
| code_issued_at | timestamptz | NO | now() | | 現在のコードを発行した日時（S-10 のコードの発行日） | S-10.E-04 |
| status | text | NO | 'active' | CHECK (status IN ('active','inactive')) | 有効 / 無効（退去） | R-08-4 |
| deactivated_at | timestamptz | YES | — | CHECK ((status = 'inactive') = (deactivated_at IS NOT NULL)) | 無効にした日時 | F-08 |
| created_at | timestamptz | NO | now() | | 作成日時 | 方針 |
| updated_at | timestamptz | NO | now() | | 更新日時 | 方針 |

**一意制約・複合制約**

| 名前 | カラム | 意味 |
|------|--------|------|
| uq_tenants_code_hmac | (code_hmac) | テナントコードはすべてのテナントで重複しない（R-08-2） |

登録は有効な物件にだけできる（R-08-5）。物件の状態は別テーブルなので、API-18 の services で確かめる。

**状態遷移**

```mermaid
stateDiagram-v2
    [*] --> active : API-18（コード発行）
    active --> active : API-19（再発行、code_version + 1）
    active --> inactive : API-20
    inactive --> active : API-19（再発行して有効にする）
```

| 遷移 | 起こす操作 | 許可される利用者 | 条件 |
|------|-----------|----------------|------|
| [*] → active | API-18 | U-02 | 物件が active（R-08-5） |
| active → active（再発行） | API-19 | U-02 | 物件が active |
| active → inactive | API-20 | U-02 | 物件が active |
| inactive → active | API-19 | U-02 | 物件が active（R-08-4） |

物件が inactive のあいだ、テナントの行は変えないが入場は許さない（R-01-2, R-09-2。API-01・API-02 で物件の状態も見る）。

### T-03 users

**目的**: 職員 1 人 1 アカウントと権限（§6 でテーブル名 `users`）  **由来**: F-12  **書く操作**: API-08・API-09・API-11（誤りの回数）、API-11（秘密鍵の登録）、運用者のスクリプト（作成・再設定・無効化、R-12-6）  **読む操作**: API-07（通知先）, API-08, API-09, API-10, API-30

| カラム | 型 | NULL | 既定値 | 制約 | 説明 | 由来 |
|-------|-----|------|--------|------|------|------|
| id | uuid | NO | gen_random_uuid() | PK | 主キー | 方針 |
| email | text | NO | — | UNIQUE (lower(email)) | ログイン ID のメールアドレス。比較は小文字にそろえて行う | R-12-1, R-12-2 |
| name | text | NO | — | CHECK (char_length BETWEEN 1 AND 50) | 表示名（C.E-04） | C.E-04 |
| password_hash | text | NO | — | | パスワードのハッシュ。ライブラリと形式は L4 API・IPO 契約で決める（§6） | §6, R-12-2 |
| totp_secret_enc | text | YES | — | | 認証アプリの秘密鍵を AES-256-GCM で暗号化した値。NULL は未登録（S-14 に進む） | Q8, R-12-5 |
| is_inquiry | boolean | NO | false | | 問い合わせ担当の権限 | R-12-3 |
| is_maintainer | boolean | NO | false | | マニュアル保守担当の権限 | R-12-3 |
| status | text | NO | 'active' | CHECK (status IN ('active','inactive')) | 有効 / 無効 | R-05-7（有効な職員だけに通知） |
| login_fail_count | integer | NO | 0 | CHECK (login_fail_count >= 0) | パスワードかワンタイムコードを続けて誤った回数。ログインを終えたら 0 | R-12-7 |
| login_locked_until | timestamptz | YES | — | | ログインの受付停止の解除時刻（5 回目の誤りから 15 分）。S-05.E-12 の {HH:MM} | R-12-7 |
| created_at | timestamptz | NO | now() | | 作成日時 | 方針 |
| updated_at | timestamptz | NO | now() | | 更新日時 | 方針 |

**一意制約・複合制約**

| 名前 | カラム | 意味 |
|------|--------|------|
| uq_users_email | (lower(email)) | 1 人 1 アカウント（R-12-1） |
| ck_users_has_role | CHECK (is_inquiry OR is_maintainer) | どちらの権限も持たない職員は作れない（Q7） |

**状態遷移**: 状態は active / inactive。遷移は運用者のスクリプトだけが起こす（R-12-6）。画面の操作は無い。

### T-04 staff_sessions

**目的**: 職員のログイン状態。パスワードを確かめた段階（ワンタイムコード待ち）と、ログイン済みの 2 段階  **由来**: F-12（R-12-2, R-12-4）, Q3  **書く操作**: API-08（作成）, API-09・API-11（ログイン済みにする）, API-12（削除）, 職員画面の全操作（最終操作時刻）  **読む操作**: 職員画面の全操作, API-30

| カラム | 型 | NULL | 既定値 | 制約 | 説明 | 由来 |
|-------|-----|------|--------|------|------|------|
| id | uuid | NO | gen_random_uuid() | PK | 主キー | 方針 |
| token_hash | text | NO | — | UNIQUE | Cookie に入れるランダムな値の SHA-256（16 進）。値そのものは保存しない | Q3 |
| user_id | uuid | NO | — | FK → T-03.id | 職員 | F-12 |
| stage | text | NO | 'pending_mfa' | CHECK (stage IN ('pending_mfa','active')) | パスワード確認済みでワンタイムコード待ち / ログイン済み | R-12-2, R-12-5 |
| created_at | timestamptz | NO | now() | | パスワードを確かめた日時 | 方針 |
| authenticated_at | timestamptz | YES | — | CHECK ((stage = 'active') = (authenticated_at IS NOT NULL)) | ログインを終えた日時。12 時間の上限はここから数える | R-12-4 |
| last_active_at | timestamptz | NO | now() | | 最後に操作した日時。30 分の無操作はここから数える | R-12-4 |
| pending_totp_secret_enc | text | YES | — | CHECK (pending_totp_secret_enc IS NULL OR stage = 'pending_mfa') | S-14 で表示中の、まだ確定していない認証アプリの秘密鍵（AES-256-GCM で暗号化）。API-11 で T-03 に移して消す | R-12-5, API-10 |

**状態遷移**

```mermaid
stateDiagram-v2
    [*] --> pending_mfa : API-08
    pending_mfa --> active : API-09 / API-11
    pending_mfa --> [*] : 期限切れ（削除）
    active --> [*] : API-12 / 無操作 30 分 / 12 時間（削除）
```

| 遷移 | 起こす操作 | 許可される利用者 | 条件 |
|------|-----------|----------------|------|
| [*] → pending_mfa | API-08 | U-02, U-03 | メールアドレスとパスワードが正しく、職員が active |
| pending_mfa → active | API-09 / API-11 | 同上 | ワンタイムコードが正しい |
| pending_mfa → 削除 | 期限切れの掃除 | — | created_at から 10 分（API・IPO 契約 Q5） |
| active → 削除 | API-12 / 期限切れの掃除 | — | ログアウト、または last_active_at から 30 分、authenticated_at から 12 時間 |

### T-05 tenant_sessions

**目的**: テナントの入場状態（ブラウザ 1 つにつき 1 行）  **由来**: F-01（R-01-4, R-01-5）, Q3  **書く操作**: API-01（作成）  **読む操作**: API-02, API-03, API-05, API-06, API-07

| カラム | 型 | NULL | 既定値 | 制約 | 説明 | 由来 |
|-------|-----|------|--------|------|------|------|
| id | uuid | NO | gen_random_uuid() | PK | 主キー | 方針 |
| token_hash | text | NO | — | UNIQUE | Cookie に入れるランダムな値の SHA-256（16 進） | Q3 |
| tenant_id | uuid | NO | — | FK → T-02.id | 入場したテナント | F-01 |
| code_version | integer | NO | — | | 入場したときの T-02.code_version。違っていれば無効（再発行・無効化後の入力し直し） | R-01-5 |
| created_at | timestamptz | NO | now() | | 入場した日時 | 方針 |
| expires_at | timestamptz | NO | — | CHECK (expires_at = created_at + interval '90 days') | 失効日時（入力から 90 日） | R-01-4 |

入場が有効なのは「expires_at が未来」「T-02.status が active」「T-02.code_version が一致」「T-01.status が active」のすべてを満たすとき（API-02 ほか）。無効化（API-20）では T-02.code_version を増やさず status で弾く。

**状態遷移**: 該当なし（作成と削除だけ。削除は期限切れの掃除）

### T-06 code_attempts

**目的**: テナントコードの入力誤りを接続元ごとに数え、受付停止を判定する  **由来**: F-01（R-01-3）, Q9  **書く操作**: API-01  **読む操作**: API-01

| カラム | 型 | NULL | 既定値 | 制約 | 説明 | 由来 |
|-------|-----|------|--------|------|------|------|
| ip | inet | NO | — | PK | 接続元の IP アドレス | R-01-3 |
| fail_count | integer | NO | 0 | CHECK (fail_count >= 0) | 続けて誤った回数 | R-01-3 |
| locked_until | timestamptz | YES | — | | 受付停止の解除時刻（10 回目の誤りから 15 分）。S-01.E-10 の {HH:MM} | R-01-3 |
| last_failed_at | timestamptz | NO | now() | | 最後に誤った日時 | Q9 |

正しく入場したらその行を消す（回数を 0 に戻す）。last_failed_at から 1 日たった行は掃除で消す。

**状態遷移**: 該当なし

### T-07 books

**目的**: 物件に登録したマニュアル PDF 1 冊と、その反映状態  **由来**: F-10  **書く操作**: API-26（作成）, API-27, ANS-04, API-28（削除）  **読む操作**: API-21, API-23, ANS-06

| カラム | 型 | NULL | 既定値 | 制約 | 説明 | 由来 |
|-------|-----|------|--------|------|------|------|
| id | uuid | NO | gen_random_uuid() | PK | 主キー | 方針 |
| property_id | uuid | NO | — | FK → T-01.id | 物件 | R-10-1 |
| name | text | NO | — | CHECK (char_length BETWEEN 1 AND 100) | 冊名 | R-10-2, S-12.E-24 |
| active_version_id | uuid | YES | — | FK → T-08.id | 回答の根拠に使う版。NULL は根拠に使える版が無い（追加して反映中・失敗） | R-10-4, R-10-5 |
| status | text | NO | 'processing' | CHECK (status IN ('processing','ready','failed')) | 最後の追加・差し替えの反映状態: 反映中 / 反映済み / 失敗（S-12.E-12） | F-10 |
| created_at | timestamptz | NO | now() | | 作成日時 | 方針 |
| updated_at | timestamptz | NO | now() | | 更新日時（S-12 の更新日時） | S-12.E-12 |

**一意制約・複合制約**

| 名前 | カラム | 意味 |
|------|--------|------|
| uq_books_property_name | (property_id, name) | 冊名は物件の中で重複しない（R-10-1） |

**状態遷移**: 回答生成の方式 §3「冊の反映状態」の図と同じ。

| 遷移 | 起こす操作 | 許可される利用者 | 条件 |
|------|-----------|----------------|------|
| [*] → processing | API-26 | U-03 | 物件が active、冊名が重複しない |
| ready / failed / processing → processing | API-27 | U-03 | 物件が active |
| processing → ready | ANS-04 | システム | 新しい版の全ページが成功。active_version_id を新しい版にし、前の版を消す |
| processing → failed | ANS-04（API-31・API-32・JOB-01） | システム | 1 ページでも失敗、ブラウザが失敗を送った、または 30 分を超えた。active_version_id は前の版のまま |
| 任意 → 削除 | API-28 | U-03 | 物件が active |

### T-08 book_versions

**目的**: 冊の 1 回の追加・差し替えで作る版  **由来**: F-10（R-10-4, R-10-5）, ANS-01〜ANS-04  **書く操作**: API-26, API-27, ANS-04  **読む操作**: API-23, API-05, ANS-06

| カラム | 型 | NULL | 既定値 | 制約 | 説明 | 由来 |
|-------|-----|------|--------|------|------|------|
| id | uuid | NO | gen_random_uuid() | PK | 主キー | 方針 |
| book_id | uuid | NO | — | FK → T-07.id | 冊 | F-10 |
| status | text | NO | 'processing' | CHECK (status IN ('processing','active','failed')) | 取り込み中 / 根拠に使っている / 失敗（失敗した版はページを消して残す） | ANS-04 |
| file_name | text | NO | — | CHECK (char_length BETWEEN 1 AND 255) | アップロードされたファイル名（S-12 のファイル） | S-12.E-12 |
| file_size | integer | NO | — | CHECK (file_size BETWEEN 1 AND 52428800) | ファイルの大きさ（バイト、50MB まで） | S-12 書き戻し |
| page_count | integer | NO | — | CHECK (page_count BETWEEN 1 AND 150) | ページ数（S-12 のページ） | S-12.E-12 |
| uploaded_at | timestamptz | NO | now() | | アップロードした日時（N-05 の 30 分の起点） | N-05 |
| finished_at | timestamptz | YES | — | CHECK ((status = 'processing') = (finished_at IS NULL)) | 反映済み・失敗になった日時 | N-05 |

1 冊につき processing の版は同時に 1 つまで（差し替え中にもう一度差し替えたら、取り込み中の版を消して新しい版から始める）。active の版は 1 冊につき 1 つまで（T-07.active_version_id が指すもの）。

**状態遷移**: processing → active（ANS-04 成功） / processing → failed（ANS-04 失敗）。active の版は、次の版が active になった時点で行ごと消す（Q5）。failed の版は、次の追加・差し替えの時点で消す。

### T-09 pages

**目的**: 版の 1 ページの本文テキストと、検索用の言い換え・キーワード  **由来**: ANS-03, ANS-06, D-2  **書く操作**: ANS-03  **読む操作**: ANS-06, ANS-07

| カラム | 型 | NULL | 既定値 | 制約 | 説明 | 由来 |
|-------|-----|------|--------|------|------|------|
| id | uuid | NO | gen_random_uuid() | PK | 主キー | 方針 |
| version_id | uuid | NO | — | FK → T-08.id | 版 | ANS-04 |
| page_number | integer | NO | — | CHECK (page_number >= 1) | PDF のページ番号（1 枚目を 1） | D-6 |
| body | text | NO | — | | 本文テキスト（図や写真の中の文字を含む） | ANS-03 |
| queries | text[] | NO | '{}' | CHECK (cardinality(queries) <= 20) | 言い換え・キーワード（0〜20 個） | ANS-03 |
| created_at | timestamptz | NO | now() | | 作成日時 | 方針 |

**一意制約・複合制約**

| 名前 | カラム | 意味 |
|------|--------|------|
| uq_pages_version_page | (version_id, page_number) | 版の中でページ番号は 1 つ |

**状態遷移**: 該当なし

### T-10 page_images

**目的**: ページの画像（S-03 で表示する）  **由来**: R-02-3, ANS-02, Q2, Q10  **書く操作**: ANS-02  **読む操作**: API-05

| カラム | 型 | NULL | 既定値 | 制約 | 説明 | 由来 |
|-------|-----|------|--------|------|------|------|
| page_id | uuid | NO | — | PK, FK → T-09.id | ページ | Q10 |
| webp | bytea | NO | — | | WebP の画像データ（幅 1,200px） | D-4 |
| width | integer | NO | — | CHECK (width = 1200) | 幅（px） | D-4 |
| height | integer | NO | — | CHECK (height >= 1) | 高さ（px、比率どおり） | D-4 |

**状態遷移**: 該当なし

### T-11 conversations

**目的**: やりとり（同じ画面にいるあいだの一続きの質問）  **由来**: R-02-4, F-11, D-11  **書く操作**: API-03・API-04（最初の質問で作る）  **読む操作**: API-03, API-04, API-07, API-13, API-14, API-15, API-16

| カラム | 型 | NULL | 既定値 | 制約 | 説明 | 由来 |
|-------|-----|------|--------|------|------|------|
| id | uuid | NO | gen_random_uuid() | PK | 主キー | 方針 |
| kind | text | NO | — | CHECK (kind IN ('tenant','trial')) | テナントの質問 / 試し質問 | Q4, R-11-2 |
| property_id | uuid | NO | — | FK → T-01.id | 対象の物件（テナントの入居物件 / 試し質問で選んだ物件） | R-01-6, F-11 |
| tenant_id | uuid | YES | — | FK → T-02.id | テナント（kind = tenant のとき） | F-02 |
| user_id | uuid | YES | — | FK → T-03.id | 試し質問をした職員（kind = trial のとき） | F-11 |
| created_at | timestamptz | NO | now() | | 最初の質問の日時 | 方針 |
| last_question_at | timestamptz | NO | now() | | 最後の質問の日時（保持期間の起点） | N-08 |

**一意制約・複合制約**

| 名前 | カラム | 意味 |
|------|--------|------|
| ck_conversations_actor | CHECK ((kind = 'tenant' AND tenant_id IS NOT NULL AND user_id IS NULL) OR (kind = 'trial' AND user_id IS NOT NULL AND tenant_id IS NULL)) | 質問した主体は種類に応じてちょうど 1 つ |

tenant の property_id はテナントの T-02.property_id と同じ値にする（API-03 の services で設定する）。

**状態遷移**: 該当なし

### T-12 questions

**目的**: 質問 1 件ごとの記録。答えられなかった質問の一覧（S-09）と CSV はこのテーブルから作る  **由来**: R-02-6, F-04, F-07, Q4, ANS-10  **書く操作**: API-03, API-04（作成）, API-06（解決しなかった）, API-07（引き継がれた）  **読む操作**: API-03・API-04（直近 5 往復）, API-14, API-15, API-16

| カラム | 型 | NULL | 既定値 | 制約 | 説明 | 由来 |
|-------|-----|------|--------|------|------|------|
| id | uuid | NO | gen_random_uuid() | PK | 主キー | 方針 |
| conversation_id | uuid | NO | — | FK → T-11.id | やりとり | R-02-4 |
| seq | integer | NO | — | CHECK (seq >= 1) | やりとりの中の順番 | D-11 |
| body | text | NO | — | CHECK (char_length(body) BETWEEN 1 AND 500) | 質問の文 | F-02, S-02 書き戻し |
| result | text | NO | — | CHECK (result IN ('answered','no_evidence','refused','timeout','failed')) | 回答 / 根拠なし / 断り / 打ち切り / 失敗 | ANS-10 |
| answer | text | YES | — | CHECK ((result = 'answered') = (answer IS NOT NULL)) | 回答の本文（改行と太字だけ） | ANS-07, ANS-08 |
| sources | jsonb | NO | '[]' | CHECK (jsonb_typeof(sources) = 'array') | 根拠の写し。各要素は `book_id`（uuid）・`book_name`（冊名）・`version_id`（uuid）・`page`（整数）。回答のときは 1 個以上、それ以外は空 | Q13, R-02-3 |
| elapsed_ms | integer | NO | — | CHECK (elapsed_ms >= 0) | 送信を受けてから応答を返すまでの時間（ミリ秒） | N-01 |
| unresolved_at | timestamptz | YES | — | CHECK (unresolved_at IS NULL OR result = 'answered') | 「解決しなかった」を示した日時（S-09 の「解決しなかった」） | R-04-1, R-04-2 |
| handoff_id | uuid | YES | — | FK → T-13.id。CHECK (handoff_id IS NULL OR result IN ('no_evidence','refused') OR unresolved_at IS NOT NULL) | 引き継ぎ（S-09 の「引き継がれた」）。根拠なし・断り・解決しなかった質問だけに付く | R-05-8 |
| created_at | timestamptz | NO | now() | | 質問を受けた日時（S-09 の日時） | 方針 |

**一意制約・複合制約**

| 名前 | カラム | 意味 |
|------|--------|------|
| uq_questions_conversation_seq | (conversation_id, seq) | やりとりの中の順番は 1 つ |

答えられなかった質問の種類（R-07-1）は列から決まる: 「根拠なし」= result IN ('no_evidence','refused')、「解決しなかった」= unresolved_at IS NOT NULL、「引き継がれた」= handoff_id IS NOT NULL。試し質問（T-11.kind = 'trial'）は S-09 から除き（R-07-4）、unresolved_at と handoff_id を付けない（R-11-2、API-06・API-07 の services で確かめる）。

**状態遷移**: 該当なし（作成後に変わるのは unresolved_at と handoff_id だけ。どちらも一度付けたら外さない）

### T-13 handoffs

**目的**: テナントからの引き継ぎと連絡先  **由来**: F-05, F-06, ADR-003  **書く操作**: API-07, 連絡先の掃除（1 年）  **読む操作**: API-13, API-14, S-15 のメール

| カラム | 型 | NULL | 既定値 | 制約 | 説明 | 由来 |
|-------|-----|------|--------|------|------|------|
| id | uuid | NO | gen_random_uuid() | PK | 主キー（S-15 のリンク先） | 方針 |
| conversation_id | uuid | NO | — | FK → T-11.id, UNIQUE | 引き継いだやりとり。S-08 には created_at 以前の質問だけを出す | Q12 |
| tenant_id | uuid | NO | — | FK → T-02.id | 引き継いだテナント | F-06 |
| property_id | uuid | NO | — | FK → T-01.id | 物件（S-07 の絞り込み） | R-06-2 |
| callback | text | NO | — | CHECK (callback IN ('tel','mail')) | 折り返しの方法 | R-05-4 |
| contact_name | text | YES | — | CHECK (char_length BETWEEN 1 AND 50) | 氏名 | R-05-2 |
| contact_dept | text | YES | — | CHECK (char_length BETWEEN 1 AND 50) | 部署（任意） | R-05-5 |
| contact_tel | text | YES | — | CHECK (contact_tel ~ '^[0-9-]+$' AND 数字が 10〜11 桁) | 電話番号 | R-05-3 |
| contact_email | text | YES | — | CHECK (char_length(contact_email) <= 254) | メールアドレス | R-05-3 |
| contact_purged_at | timestamptz | YES | — | | 連絡先を消した日時（1 年経過）。NOT NULL なら S-08.E-14 | N-08, R-06-3 |
| created_at | timestamptz | NO | now() | | 引き継いだ日時 | F-06 |

**一意制約・複合制約**

| 名前 | カラム | 意味 |
|------|--------|------|
| uq_handoffs_conversation | (conversation_id) | 1 つのやりとりの引き継ぎは 1 回だけ（S-02 の二重送信なし） |
| ck_handoffs_contact | CHECK (contact_purged_at IS NOT NULL OR (contact_name IS NOT NULL AND (contact_tel IS NOT NULL OR contact_email IS NOT NULL) AND (callback <> 'tel' OR contact_tel IS NOT NULL) AND (callback <> 'mail' OR contact_email IS NOT NULL))) | 連絡先があるあいだは R-05-2〜R-05-4 を満たす |
| ck_handoffs_purged | CHECK (contact_purged_at IS NULL OR (contact_name IS NULL AND contact_dept IS NULL AND contact_tel IS NULL AND contact_email IS NULL)) | 消したあとは 4 列とも空 |

**状態遷移**

```mermaid
stateDiagram-v2
    [*] --> 連絡先あり : API-07
    連絡先あり --> 連絡先なし : 掃除（created_at から 1 年）
```

| 遷移 | 起こす操作 | 許可される利用者 | 条件 |
|------|-----------|----------------|------|
| [*] → 連絡先あり | API-07 | U-01 | R-05-1（根拠なし・断り・解決しなかった質問がある）、やりとりがまだ引き継がれていない |
| 連絡先あり → 連絡先なし | 保持期間の掃除 | システム | created_at から 1 年（N-08） |

### T-14 notices

**目的**: 計画停止の告知（S5）  **由来**: N-02, Q11  **書く操作**: 運用者のスクリプト `scripts/notice.ts`（API・IPO 契約書「認証」の運用者のスクリプト、2026-10-11 追加）  **読む操作**: API-29

| カラム | 型 | NULL | 既定値 | 制約 | 説明 | 由来 |
|-------|-----|------|--------|------|------|------|
| id | uuid | NO | gen_random_uuid() | PK | 主キー | 方針 |
| message | text | NO | — | CHECK (char_length BETWEEN 1 AND 200) | 告知文（C.E-01 の「計画停止のお知らせ」に続けて出す） | N-02 |
| show_from | timestamptz | NO | — | | 表示を始める日時（停止の 7 日前まで） | N-02 |
| show_until | timestamptz | NO | — | CHECK (show_until > show_from) | 表示を終える日時（停止の終了） | N-02 |
| created_at | timestamptz | NO | now() | | 作成日時 | 方針 |

表示期間が重なる告知が複数あるときは、show_from が早い順にすべて出す（API-29）。

**状態遷移**: 該当なし

### T-15 error_events

**目的**: アプリのエラーの記録（Vercel Hobby のログは 1 時間しか残らないため。インフラ・実行環境設計書 §7）  **由来**: N-02, Q12（インフラ・実行環境）, ADR-010  **書く操作**: E-INTERNAL・E-UPSTREAM を返すすべての操作、API-07（メール送信の失敗）、JOB-01（各手順の失敗）  **読む操作**: JOB-01（前日の要約）

| カラム | 型 | NULL | 既定値 | 制約 | 説明 | 由来 |
|-------|-----|------|--------|------|------|------|
| id | uuid | NO | gen_random_uuid() | PK | 主キー | 方針 |
| occurred_at | timestamptz | NO | now() | | 起きた日時 | 方針 |
| request_id | text | NO | — | CHECK (char_length BETWEEN 1 AND 64) | リクエストごとの ID（Vercel のログと突き合わせる） | インフラ §7 |
| operation | text | NO | — | CHECK (char_length BETWEEN 1 AND 32) | 操作の ID（`API-07`、`JOB-01` の形） | インフラ §7 |
| code | text | NO | — | CHECK (code IN ('E-INTERNAL','E-UPSTREAM','E-MAIL-FAILED','E-JOB-FAILED')) | 種類 | API・IPO 契約 |
| message | text | NO | — | CHECK (char_length BETWEEN 1 AND 500) | 要約（例外の種類と短い説明）。個人情報（連絡先・質問の文）を入れない | N-06 |

**状態遷移**: 該当なし

## 4. インデックス

| テーブル | カラム | 種類 | 対応する操作・画面 | 理由 |
|---------|--------|------|-------------------|------|
| T-02 | (code_hmac) | btree（UNIQUE） | API-01 | 入力されたコードの HMAC で 1 行を探す |
| T-02 | (property_id, name) | btree | API-17（S-10 の物件で絞る） | 物件ごとの一覧 |
| T-03 | (lower(email)) | btree（UNIQUE） | API-08 | ログイン |
| T-04 | (token_hash) | btree（UNIQUE） | 職員画面の全操作 | Cookie の値で 1 行を探す |
| T-05 | (token_hash) | btree（UNIQUE） | API-02, API-03, API-05〜API-07 | 同上（テナント） |
| T-07 | (property_id, name) | btree（UNIQUE） | API-23, API-26, ANS-06 | 物件の冊を探す（R-10-1 も兼ねる） |
| T-09 | (version_id, page_number) | btree（UNIQUE） | ANS-06 の結果の取得, API-05 | 版のページ |
| T-09 | (body, queries) | pgroonga | ANS-06 | 本文と言い換え・キーワードの全文検索（D-3）。式 `(ARRAY[body] \|\| queries)` のインデックスで作り、検索の SQL も同じ式に `&@~` を使う（式が一致しないとインデックスを使わない。タスク 10 で補足） |
| T-11 | (property_id, created_at) | btree | API-15, API-16（物件・期間で絞る） | S-09 の絞り込み |
| T-12 | (conversation_id, seq) | btree（UNIQUE） | API-03・API-04（直近 5 往復）, API-14 | やりとりの質問を順に読む |
| T-12 | (created_at DESC) WHERE result IN ('no_evidence','refused') OR unresolved_at IS NOT NULL OR handoff_id IS NOT NULL | btree（部分） | API-15, API-16 | 答えられなかった質問だけを新しい順に |
| T-12 | (handoff_id) | btree | API-14 | 引き継がれた質問 |
| T-13 | (created_at DESC) | btree | API-13 | 引き継ぎの一覧（新しい順） |
| T-13 | (property_id, created_at DESC) | btree | API-13（物件で絞る） | 同上 |
| T-14 | (show_from, show_until) | btree | API-29, API-33 | いま表示する告知、死活監視の読み取り |
| T-15 | (occurred_at) | btree | JOB-01 | 前日のエラーの要約、90 日の削除 |

## 5. 初期データ・マスタ

| テーブル | 内容 | 投入タイミング | 由来 |
|---------|------|--------------|------|
| T-03 | 最初の職員（試行に参加する問い合わせ担当・保守担当） | 本番の DB を作ったあと、運用者がスクリプトで作る。パスワードは本人が受け取り、認証アプリは初回ログインで登録（S-14） | R-12-6 |
| すべて | 開発用のダミーデータ（日本語、faker のロケールは ja） | 開発環境だけ。シーダーで投入する。シーダーは全行を消して入れ直すので、結合テストと同じ接続先のガード（`TEST_SUPABASE_PROJECT_REF`、検証設計書 前提環境）を通ったときだけ流れる。デモの職員は権限 3 通り（問い合わせ担当 / マニュアル保守担当 / 両方、認証アプリは未登録）で、パスワードは毎回作って 1 度だけ表示する。やりとり（T-11）はテナント・職員・物件を RESTRICT で指すので、それより先に消す（タスク 17 で補足） | §6 |

本番に投入するマスタ（選択肢の表）は無い。状態・種類の値は各テーブルの CHECK で固定する。

## 6. 保持・削除・個人情報

| テーブル | 個人情報カラム | 保持期間 | 削除方法 | 由来 (N-) |
|---------|--------------|---------|---------|-----------|
| T-01 properties | なし（連絡先は会社・設備の窓口） | 期限なし | 無効化（status） | R-09-3 |
| T-02 tenants | なし（テナント名は法人名） | 期限なし | 無効化（status） | R-09-3 |
| T-03 users | email, name, password_hash, totp_secret_enc | 期限なし | 無効化（status）。運用者のスクリプト | R-12-6 |
| T-04 staff_sessions | なし | 期限まで | 期限切れを物理削除 | Q5 |
| T-05 tenant_sessions | なし | 90 日 | 期限切れを物理削除 | R-01-4, Q5 |
| T-06 code_attempts | ip | 最後の誤りから 1 日 | 物理削除 | Q9 |
| T-07〜T-10 冊・版・ページ・画像 | なし | 冊を削除するまで。古い版は次の版が反映済みになるまで | 物理削除 | R-10-6, Q5 |
| T-11 conversations / T-12 questions | questions.body（質問の文に個人の情報が書かれることがある） | last_question_at から 2 年 | やりとりごと物理削除（質問と引き継ぎも CASCADE で消える） | N-08 |
| T-13 handoffs | contact_name, contact_dept, contact_tel, contact_email | 連絡先は created_at から 1 年。行はやりとりと一緒に 2 年 | 連絡先は 4 列を NULL にして contact_purged_at を入れる。行はやりとりの削除で消える | N-08, ADR-003 |
| T-14 notices | なし | 期限なし（年 12 行以下） | 削除しない | N-02 |
| T-15 error_events | なし（個人情報を書かない） | 90 日 | JOB-01 が物理削除 | N-06, ADR-010 |

掃除（期限切れの削除・連絡先の消去）は JOB-01 が 1 日 1 回行う（API・IPO 契約 §4、インフラ・実行環境設計書 §0）。

**容量の見込み（500MB の与件）**: ページ画像が大半を占める。1 枚約 100KB として、デモの 3 物件（約 150 ページ）は約 15MB で無料プランに収まる。全物件（約 1 万ページ）は約 1GB で Pro プランが要るが、ポートフォリオ環境では物件を 3 件までにする（インフラ・実行環境設計書 §0・§6）。

## 7. マイグレーション方針

§6 の与件どおり、ORM は使わず、`db/migrations/` の連番 SQL（`001_`, `002_` …、重複させない）を名前順に流す自作の仕組みで適用する。適用済みのファイル名は `schema_migrations`（name text PK、applied_at timestamptz）に記録し、1 ファイルを 1 トランザクションで流す。この記録の表も RLS を有効にしてポリシーを作らない（業務データではないので §1 の T- には数えない）。接続はスクリプトから `pg`（node-postgres）で `SUPABASE_DB_URL` に。最初のマイグレーションで拡張（`pgroonga`, `pgcrypto`）を有効にし、全テーブルの RLS を有効にする（ポリシーは作らない）。外部キーの順序を守り、作成は親テーブルから、削除は子テーブルから行う。変更は expand → backfill → contract の順にし、戻す道は `database-and-schema-design` の規則に従う。適用のタイミングと環境の順は L4 インフラ・実行環境が持つ。外部キーの先の表がまだ無いときは、列と CHECK を先に作り、外部キーは先の表を作るマイグレーションで足す（T-11.user_id → T-03、T-12.handoff_id → T-13。タスク 13 で補足）。

## 完了チェック

- [x] F-01〜F-12 のうち保存・読み出しをする機能すべてに T- がある。画面に出る値は列か、列から計算した値（S-09 の種類、S-11 の反映状態の集計、S-10 の状態）にたどれる
- [x] すべてのテーブルに由来と、書く操作（または運用者のスクリプト）がある
- [x] すべての列に型・NULL の可否・既定値（または —）・説明がある。時刻は UTC 保存と明記した
- [x] DB で守れる業務ルール（R-01-3〜R-01-5、R-05-2〜R-05-4、R-05-8、R-07-1、R-08-1、R-08-2、R-08-6、R-09-1、R-10-1、R-10-2、R-12-1、R-12-3 と長さ・形式）を制約にした。テーブルをまたぐもの（R-08-5、R-11-2、試し質問の除外）は services で確かめると明記した
- [x] 状態を持つ列（T-01, T-02, T-03, T-04, T-07, T-08, T-13）に状態遷移と、遷移を起こす操作・利用者・条件を書いた
- [x] 個人情報と保持・削除を N-08 に照らして決めた
- [x] すべてのインデックスに対応する操作がある
- [x] 要求定義書 §6 の「RLS の扱いはデータモデルで決める」を決定した（RLS 有効・ポリシーなし・サーバーのキーだけ）
- [x] DDL・ORM のコードは書いていない。「など」・未定は無い
