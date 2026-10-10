# ADR-009: 通知メールの送信に Resend を使う

## Status
Accepted

## Date
2026-10-10

## Context
F-05（R-05-7）で、引き継ぎがあると問い合わせ担当の職員全員にメール（S-15、テキスト）を送る。管理会社・講師の側に、指定のメール送信サービスや SMTP サーバーの与件は無い。利用者は、Next.js と Vercel に合い、構築と運用がしやすい専用サービスを 1 つ提案して設計に組み込むよう依頼した。

## Decision
Resend を使う。TypeScript の SDK（`resend`）でサーバー側からだけ送り、API キーは `RESEND_API_KEY` に置く。1 人 1 通、`Idempotency-Key`（引き継ぎ ID と職員 ID から作る）を付けて送る。送信に失敗しても引き継ぎは成功とし、失敗はログに残す（API・IPO 契約 Q8）。

確かめた資料:
- https://resend.com/docs/send-with-nextjs
- https://resend.com/docs/api-reference/emails/send-email
- https://resend.com/pricing（無料プランは月 3,000 通・1 日 100 通・3 ドメイン、Pro は月 $20 で月 5 万通）

## Alternatives Considered

### 自前の SMTP サーバー・会社のメールサーバー
- Pros: 外部サービスが増えない
- Cons: 使ってよいサーバーの与件が無い。到達率の管理（SPF・DKIM、ブロックリスト）を自分で持つ
- Rejected: 与件が無く、運用が重い

### 大手クラウドのメール送信（Amazon SES など）
- Pros: 単価が安く、大量送信に強い
- Cons: AWS のアカウント・権限・送信制限の解除申請など、この案件に無い準備が要る。Next.js の公式ガイド相当の手順が無い
- Rejected: この規模（試行は月数十〜数百通）では準備の重さに見合わない

## Consequences
- 本番では送信元ドメインを Resend で確認する（DNS の設定）。手順と送信元アドレスは L4 インフラ・実行環境で決める
- 全物件の規模で 1 日 100 通を超えるときは、Pro プラン（月 $20）に上げる。判断は L4 インフラ・実行環境の費用と合わせて行う
