# ADR-007: LLM は Anthropic の Claude API で、すべての処理に Claude Sonnet 5.5 を使う

## Status
Accepted

## Date
2026-10-10

## Context
要求定義書 §6 で LLM の API 名とモデル名は「L4 回答生成の方式で決める（お題の技術スタック表の記載を受け取る）」としていたが、お題の表に LLM の記載はなかった。条件は次のとおり。

- 画像中心の日本語 PDF マニュアル（約 200 物件）を根拠にする
- 出力は Structured Output（JSON）で受け取り Zod で検証する（§6）
- 応答は 95% の質問で 20 秒以内（N-01）
- 回答の正しさは N-04（試行物件ごとに 30 問で 90% 以上、安全制約の質問は 100% 断る）
- ランニングコストは年 100 万円以内（N-09）

利用者は「できるだけ安く抑えたい」としたうえで、PDF の取り込みも回答もすべて Sonnet にすると決めた。

## Decision
Anthropic の Claude API を、TypeScript の公式 SDK からサーバー側でだけ呼ぶ。PDF の取り込み・テナントの質問への回答・試し質問のすべてに Claude Sonnet 5.5（`claude-sonnet-5-5`）を使う。

費用の見込みは 1 ドル 150 円で計算した。

- 回答: 年 約 27 万円（全物件で月 3,000 件、1 件あたり入力約 2 万・出力約 1 千トークンと仮定）
- PDF の初回取り込み: 約 3 万円（約 200 物件・1 万ページと仮定。一括はバッチで約半額）

確かめた資料:
- https://platform.claude.com/docs/en/about-claude/models/overview
- https://platform.claude.com/docs/en/about-claude/pricing
- https://platform.claude.com/docs/en/build-with-claude/pdf-support
- https://platform.claude.com/docs/en/build-with-claude/structured-outputs

## Alternatives Considered

### すべて Claude Opus 5.5
- Pros: 読み取りと判断が最も確か
- Cons: 回答だけで年 約 54 万円の見込みで、枠の半分を超える
- Rejected: 利用者が費用を抑えることを優先した

### すべて Claude Haiku 5.5
- Pros: 最も安い（回答で年 約 1.4 万円）。1 回 10 万トークンまでの単価が低い
- Cons: 画像中心のページの読み取りと、安全制約に当たるかの判定で、上位モデルより誤りやすい
- Rejected: N-04 を満たせない危険を、差額（年 約 25 万円）で減らすことを選んだ

### 取り込みは Sonnet 5.5、回答は Haiku 5.5
- Pros: 誤りが高くつく取り込みにだけ費用をかけ、回答は安く抑えられる
- Cons: 回答側の判定（安全制約を含む）は Haiku の精度に頼る。モデルが 2 つになり、評価とプロンプトの調整も 2 通りになる
- Rejected: 利用者が 1 つのモデルにそろえることを選んだ

## Consequences
- N-04 の評価は Sonnet 5.5 で行う。届かないときは、プロンプト・根拠の渡し方・effort を先に見直し、それでも足りなければモデルを上げることを ADR で決め直す
- 回答 1 回あたりの入力量（文脈の大きさ）が費用を直接決めるので、根拠の探し方と渡し方はこの段で入力量を見積もって決める
- API キーは `.env.local` にサーバー専用の環境変数として置き、`NEXT_PUBLIC_` を付けない（§6）
