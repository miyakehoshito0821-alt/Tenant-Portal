import { z } from "zod";

import { callStructured, type LlmTransport } from "@/domain/llm/client";
import type { FoundPage } from "@/domain/repositories/pages";

import type { HistoryTurn } from "./judge";

// ANS-07 回答の作成（R-02-1、D-10・D-11・D-15）。渡したページだけを根拠に、回答か「根拠なし」を返す

// 渡すページ。冊は LLM が書き写しやすい短い記号（B1, B2 …）で示し、根拠もその記号で返させる
export type LabeledPage = FoundPage & { label: string };

export function labelPages(pages: FoundPage[]): LabeledPage[] {
  const labels = new Map<string, string>();
  return pages.map((page) => {
    if (!labels.has(page.bookId)) {
      labels.set(page.bookId, `B${labels.size + 1}`);
    }
    return { ...page, label: labels.get(page.bookId)! };
  });
}

export type ComposeResult =
  | {
      ok: true;
      result: "answered";
      answer: string;
      sources: { book: string; page: number }[];
    }
  | { ok: true; result: "no_evidence" }
  | { ok: false; failure: "timeout" | "failed"; detail: string };

// answered のとき本文は必須、根拠は 1 個以上（ANS-07 の出力）
const composeSchema = z
  .object({
    result: z.enum(["answered", "no_evidence"]),
    answer: z.string(),
    sources: z.array(
      z.object({ book: z.string(), page: z.number().int().min(1) }),
    ),
  })
  .superRefine((value, ctx) => {
    if (value.result !== "answered") return;
    if (value.answer.trim() === "") {
      ctx.addIssue({
        code: "custom",
        message: "answered のときは本文が要る",
        path: ["answer"],
      });
    }
    if (value.sources.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "answered のときは根拠が 1 個以上要る",
        path: ["sources"],
      });
    }
  });

// API に送るスキーマ。result の 2 値は API の側でも縛る（SDK の変換は enum を外すため手で書く。タスク 11）
const COMPOSE_JSON_SCHEMA = {
  type: "object",
  properties: {
    result: { type: "string", enum: ["answered", "no_evidence"] },
    answer: { type: "string" },
    sources: {
      type: "array",
      items: {
        type: "object",
        properties: { book: { type: "string" }, page: { type: "integer" } },
        required: ["book", "page"],
        additionalProperties: false,
      },
    },
  },
  required: ["result", "answer", "sources"],
  additionalProperties: false,
};

const SYSTEM = `あなたは、ビル管理会社のテナント向けポータルで、入居テナントの質問に答える係です。答えは JSON で返します。

## 決まり
- 渡したページに書いてあることだけで答える。渡したページに無いこと、一般的な知識、推測は書かない。
- 渡したページで答えられないときは、result を "no_evidence"（根拠なし）にし、answer は空の文字列、sources は空の配列にする。
- 答えるときは result を "answered" にし、回答の根拠にしたページを sources に挙げる。各根拠は、ページに付けた冊の記号（B1 など）を book に、ページ番号を page に入れる。渡していないページを挙げない。
- 日本語で答える。質問が日本語以外でも日本語で答える。
- 回答の本文で使える書式は改行と太字（**…**）だけ。見出し・箇条書きの記号・表・リンクは使わない。
- 簡潔に、テナントの担当者がそのまま行動できるように書く。`;

function userContent(
  question: string,
  history: HistoryTurn[],
  pages: LabeledPage[],
): string {
  const pageText = pages
    .map(
      (p) =>
        `<page book="${p.label}" book_name="${p.bookName}" page="${p.page}">\n${p.body}\n</page>`,
    )
    .join("\n");
  const past = history
    .map(
      (turn, i) =>
        `[${i + 1}] 質問: ${turn.question}\n回答: ${turn.answer ?? "（回答なし）"}`,
    )
    .join("\n\n");
  return `## 渡したページ\n${pageText}\n\n${past ? `## 直前のやりとり（古い順）\n${past}\n\n` : ""}## 今回の質問\n${question}`;
}

export async function compose(
  input: {
    question: string;
    history: HistoryTurn[];
    pages: LabeledPage[];
    // 判定から回答までの 18 秒の残り（D-14）
    timeoutMs: number;
  },
  llm?: LlmTransport,
): Promise<ComposeResult> {
  const result = await callStructured(
    {
      schema: composeSchema,
      jsonSchema: COMPOSE_JSON_SCHEMA,
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: userContent(input.question, input.history, input.pages),
        },
      ],
      effort: "medium",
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
  return result.data.result === "answered"
    ? {
        ok: true,
        result: "answered",
        answer: result.data.answer,
        sources: result.data.sources,
      }
    : { ok: true, result: "no_evidence" };
}
