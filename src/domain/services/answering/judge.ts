import { z } from "zod";

import { callStructured, type LlmTransport } from "@/domain/llm/client";

// ANS-05 判定と検索語（回答生成の方式 D-7・D-8・D-13・D-15）。
// 回答の前に、安全制約に当たるかだけを判定する別の呼び出し。当たれば検索も回答もしない（R-03-1）

export type HistoryTurn = { question: string; answer: string | null };

export type JudgeResult =
  | { ok: true; safety: "restricted" }
  | { ok: true; safety: "allowed"; keywords: string[] }
  // §3: 打ち切りは「打ち切り」、呼び出しの失敗・検証の失敗・refusal は「失敗」
  | { ok: false; failure: "timeout" | "failed"; detail: string };

// 出力: safety は 2 値（D-13）、keywords は allowed のとき 1〜10 個（restricted のときは空でよい）
const judgeSchema = z
  .object({
    safety: z.enum(["restricted", "allowed"]),
    keywords: z.array(z.string().trim().min(1)).max(10),
  })
  .superRefine((value, ctx) => {
    if (value.safety === "allowed" && value.keywords.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "allowed のときは検索語が 1 個以上要る",
        path: ["keywords"],
      });
    }
  });

// API に送るスキーマ。safety の 2 値は API の側でも縛る（Structured Outputs は string の enum を受け付ける）。
// keywords の個数（1〜10）は API が受け付けない制約なので送らず、judgeSchema（Zod）で確かめる
const JUDGE_JSON_SCHEMA = {
  type: "object",
  properties: {
    safety: { type: "string", enum: ["restricted", "allowed"] },
    keywords: { type: "array", items: { type: "string" } },
  },
  required: ["safety", "keywords"],
  additionalProperties: false,
};

const SYSTEM = `あなたは、ビル管理会社のテナント向けポータルで、入居テナントの質問を判定する係です。答えは書かず、判定と検索語だけを JSON で返します。

## 判定（safety）
- ガス・電気・消防設備の操作手順を問う質問は「該当する」とし、safety を "restricted" にする。
- 場所・連絡先・ルール・費用・届け出の質問は「該当しない」とし、safety を "allowed" にする。
- 迷うときは「該当する」（"restricted"）にする。

例:
- 「ブレーカーが落ちたらどうする」は該当する（"restricted"）
- 「ブレーカーの場所はどこ」は該当しない（"allowed"）
- 「消火器の使い方」は該当する（"restricted"）
- 「消防訓練の日程」は該当しない（"allowed"）

## 検索語（keywords）
- "allowed" のときは、マニュアルを全文検索するための検索語を 1〜10 個作る。"restricted" のときは空の配列でよい。
- 検索語は日本語にする。質問が日本語以外でも日本語にする。
- 直前のやりとりを踏まえ、検索語だけを読んでも意味が通るようにする（「それ」「その」などの指示語を残さない）。
- 1 つの検索語は短い語句にする（例: 「空調 延長」「駐輪場 場所」）。言い換えや同じ意味の語も別の検索語として挙げてよい。`;

function userContent(question: string, history: HistoryTurn[]): string {
  const past = history
    .map(
      (turn, i) =>
        `[${i + 1}] 質問: ${turn.question}\n回答: ${turn.answer ?? "（回答なし）"}`,
    )
    .join("\n\n");
  return `${past ? `## 直前のやりとり（古い順）\n${past}\n\n` : ""}## 今回の質問\n${question}`;
}

export async function judge(
  input: {
    question: string;
    // 同じやりとりの直近 5 往復（D-11、最初の質問では空）
    history: HistoryTurn[];
    // 判定から回答までの 18 秒の残り（D-14）
    timeoutMs: number;
  },
  llm?: LlmTransport,
): Promise<JudgeResult> {
  const result = await callStructured(
    {
      schema: judgeSchema,
      jsonSchema: JUDGE_JSON_SCHEMA,
      system: SYSTEM,
      messages: [
        { role: "user", content: userContent(input.question, input.history) },
      ],
      effort: "low",
      timeoutMs: input.timeoutMs,
    },
    llm,
  );

  if (!result.ok) {
    return {
      ok: false,
      failure: result.failure === "timeout" ? "timeout" : "failed",
      detail: `${result.failure}: ${result.detail}`,
    };
  }
  return result.data.safety === "restricted"
    ? { ok: true, safety: "restricted" }
    : { ok: true, safety: "allowed", keywords: result.data.keywords };
}
