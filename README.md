# Tenant-Portal

**入居ビルのマニュアルに、AI が質問で答えるテナント向けポータル。**
SALT2 ブートキャンプ Sprint 1 の作品です（Sprint 1 発表 **1位**）。

- デモ: https://tenant-portal-peach.vercel.app
  - 入場にはテナントコードが要ります（デモのコードは公開していません）。画面は[発表資料](https://hoshito-portfolio.vercel.app/slides/tenant-portal.pdf)でご覧いただけます
- 設計書: [docs/design/](docs/design/README.md) ／ 設計判断の記録: [docs/decisions/](docs/decisions/)

## 何を解決するか

ビル管理会社（管理物件 約200件・入居テナント 約1,200社）には、月 約1,800件の問い合わせが届き、そのうち約1,080件は「マニュアルを読めば分かる」ものです。
Tenant-Portal では、テナントの担当者が物件ごとのマニュアル（PDF）に AI チャットで質問し、自分で答えに辿り着けるようにします。
目標は、マニュアルに載っている問い合わせの 70% を自己解決にし、総問い合わせを 42% 減らすことです（[要求定義書](docs/design/01-request.md) §0）。

## 主な機能

| 利用者 | できること |
|---|---|
| 入居テナントの担当者 | テナントコードで入場し、自分の物件のマニュアルに質問する。回答には根拠のページが付き、その場で開ける |
| 問い合わせ担当（管理会社） | AI が答えられなかった質問を、会話の経緯つきで引き継いで受け取る（メール通知） |
| マニュアルの保守担当 | 物件のマニュアル PDF を差し替える。差し替えた内容がそのまま回答の根拠になる |

安全のための決まりとして、ガス・電気・消防設備の操作手順は AI に答えさせず、必ず断ります（R-03-1）。
職員のログインは、パスワードとワンタイムコード（TOTP）の2要素です。

## 技術スタック

- **アプリ**: Next.js（App Router）・TypeScript（strict）・React・Tailwind CSS v4
- **DB**: Supabase の PostgreSQL（pgroonga で日本語の全文検索）。ORM は使わず SQL を直接書く
- **AI**: Claude API（`claude-sonnet-5-5`。サーバー側だけで呼ぶ）
- **認証**: 自前（Argon2id・TOTP）
- **メール**: Resend
- **PDF**: 職員のブラウザの中で pdf.js がページ画像に分割する（[ADR-008](docs/decisions/ADR-008-pdf-split-in-browser.md)）
- **テスト**: Vitest・React Testing Library、回答の評価スクリプト（`npm run eval`）
- **実行環境**: Vercel Hobby と Supabase Free。個人のポートフォリオとして無料枠で動かしています（[ADR-010](docs/decisions/ADR-010-portfolio-on-free-tiers.md)）

## 作り方

V字モデルに沿って、要求定義 → 要件定義 → 画面 → 回答方式 → データモデル → API → 実行環境 → 検証の順に設計書を書きました。設計を凍結（タグ `design-frozen`）してから実装しています。
画面は先にモック（タグ `mock-agreed`、[docs/design/mocks/screens.html](docs/design/mocks/screens.html)）で合意し、それを見た目の正としました。

| 文書 | 中身 |
|---|---|
| [01-request.md](docs/design/01-request.md) | 課題・ゴール・利用者・制約 |
| [02-requirements.md](docs/design/02-requirements.md) | 機能 F-01〜F-12・業務ルール・受入基準・非機能要件 |
| [04-answering.md](docs/design/04-answering.md) | 回答の作り方（取り込み・判定・検索・回答・根拠の確かめ） |
| [05-data-model.md](docs/design/05-data-model.md) | テーブル・制約・状態遷移 |
| [07-runtime.md](docs/design/07-runtime.md) | 環境・秘密情報・デプロイ・監視 |
| [08-verification.md](docs/design/08-verification.md) | テストケース |

## ローカルで動かす

Supabase のプロジェクト（検証用）と、Claude API・Resend の鍵が必要です。設定の名前と置き場所は [07-runtime.md](docs/design/07-runtime.md) を見てください。

```bash
npm ci
# .env.local に Supabase・Claude API・Resend の設定を書く（Git には入れない）
npm run db:migrate
npm run db:seed      # 日本語のダミーデータを入れる
npm run dev          # http://localhost:3000
```

検査: `npx prettier --check .` / `npm run lint` / `npx tsc --noEmit` / `npm test`
