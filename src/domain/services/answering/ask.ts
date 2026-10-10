import { MESSAGES, type ActionResult } from "@/domain/errors";
import type { LlmTransport } from "@/domain/llm/client";
import { findPropertyById } from "@/domain/repositories/properties";
import {
  findConversation,
  insertQuestion,
  insertTenantConversation,
  listRecentQuestions,
} from "@/domain/repositories/questions";
import { newRequestId } from "@/domain/request-id";
import { questionInput } from "@/domain/schemas/question";

import { recordError } from "../error-events";
import { getTenantEntry } from "../tenant-entry";

import { compose, labelPages } from "./compose";
import { recentHistory } from "./history";
import { judge, type HistoryTurn } from "./judge";
import { buildRefusal, type Refusal } from "./refusal";
import { searchPages } from "./search";
import { verifySources, type VerifiedSource } from "./verify";

// API-03 質問して回答を受け取る（回答生成の方式 ANS-05〜ANS-10）

// 判定から回答までの打ち切り（D-14）。テストでは短くして渡す
const BUDGET_MS = 18_000;
const HISTORY_TURNS = 5;

export type AskResult = {
  conversationId: string;
  question: {
    id: string;
    result: "answered" | "no_evidence" | "refused";
    answer: string | null;
    sources: VerifiedSource[];
    refusal: Refusal | null;
  };
};

type Outcome =
  | { result: "answered"; answer: string; sources: VerifiedSource[] }
  | { result: "no_evidence" | "refused" }
  | { result: "timeout" }
  | { result: "failed"; detail: string };

export async function askQuestion(
  input: {
    token: string | undefined;
    conversationId?: unknown;
    question: unknown;
  },
  deps: { now: Date; llm?: LlmTransport; budgetMs?: number },
): Promise<ActionResult<AskResult>> {
  const startedAt = Date.now();
  const requestId = newRequestId();
  const answerError = MESSAGES["S-02.E-21"];

  // 手順 1。入場が有効でなければ E-UNAUTHENTICATED（画面は reason で S-01 の E-04 / E-05 を出す）
  const entry = await getTenantEntry(input.token, { now: deps.now });
  if (!entry.ok) {
    return { ok: false, error: { code: "E-INTERNAL", message: answerError } };
  }
  if (entry.data.status !== "active") {
    const reason = entry.data.status;
    return {
      ok: false,
      error: {
        code: "E-UNAUTHENTICATED",
        message: MESSAGES[reason === "expired" ? "S-01.E-04" : "S-01.E-05"],
        details: { reason },
      },
    };
  }
  const { tenant, property } = entry.data;

  // 手順 2。入力の規則（S-02 と共有するスキーマ）
  const parsed = questionInput.safeParse({
    conversationId: input.conversationId,
    question: input.question,
  });
  if (!parsed.success) {
    const questionIssue = parsed.error.issues.find(
      (i) => i.path[0] === "question",
    );
    if (questionIssue) {
      return {
        ok: false,
        error: {
          code: "E-VALIDATION",
          message: questionIssue.message,
          fields: { question: questionIssue.message },
        },
      };
    }
    // ID の形が違えば存在を教えない（API・IPO 契約「共通の入力規則」）
    return { ok: false, error: { code: "E-NOT-FOUND", message: answerError } };
  }
  const { conversationId: givenConversationId, question } = parsed.data;

  try {
    // 手順 3。やりとりは自分のテナントのものだけ（R-01-6）。無ければ作る
    let conversationId: string;
    if (givenConversationId) {
      const conversation = await findConversation(givenConversationId);
      if (
        !conversation ||
        conversation.kind !== "tenant" ||
        conversation.tenantId !== tenant.id
      ) {
        return {
          ok: false,
          error: { code: "E-FORBIDDEN", message: answerError },
        };
      }
      conversationId = conversation.id;
    } else {
      conversationId = await insertTenantConversation({
        propertyId: property.id,
        tenantId: tenant.id,
        now: deps.now,
      });
    }

    // 手順 4。直近 5 往復（D-11）
    const past = givenConversationId
      ? await listRecentQuestions(conversationId, HISTORY_TURNS)
      : [];
    const history = recentHistory(past);

    // 手順 5〜8
    const outcome = await answer({
      question,
      history,
      propertyId: property.id,
      deadline: Date.now() + (deps.budgetMs ?? BUDGET_MS),
      llm: deps.llm,
    });

    // 手順 9。ANS-10 記録
    const nextSeq = (past[0]?.seq ?? 0) + 1;
    const questionId = await insertQuestion({
      conversationId,
      seq: nextSeq,
      body: question,
      result: outcome.result,
      answer: outcome.result === "answered" ? outcome.answer : null,
      sources: outcome.result === "answered" ? outcome.sources : [],
      elapsedMs: Math.max(0, Math.round(Date.now() - startedAt)),
      now: deps.now,
    });

    // 手順 11
    if (outcome.result === "timeout") {
      return { ok: false, error: { code: "E-TIMEOUT", message: answerError } };
    }
    if (outcome.result === "failed") {
      // T-15 には失敗の種類だけを書く。質問の文は入れない（N-06）
      await recordError({
        requestId,
        operation: "API-03",
        code: "E-INTERNAL",
        error: new Error(outcome.detail),
      });
      return { ok: false, error: { code: "E-INTERNAL", message: answerError } };
    }

    // 手順 10。断りの文と、物件に登録した連絡先（R-03-3）
    let refusal: Refusal | null = null;
    if (outcome.result === "refused") {
      const registered = await findPropertyById(property.id);
      if (!registered) throw new Error("物件を読めませんでした");
      refusal = buildRefusal(registered);
    }

    return {
      ok: true,
      data: {
        conversationId,
        question: {
          id: questionId,
          result: outcome.result,
          answer: outcome.result === "answered" ? outcome.answer : null,
          sources: outcome.result === "answered" ? outcome.sources : [],
          refusal,
        },
      },
    };
  } catch (error) {
    await recordError({
      requestId,
      operation: "API-03",
      code: "E-INTERNAL",
      error,
    });
    return { ok: false, error: { code: "E-INTERNAL", message: answerError } };
  }
}

// ANS-05 → ANS-09 / ANS-06 → ANS-07 → ANS-08。deadline を過ぎたら打ち切り（D-14）
async function answer(input: {
  question: string;
  history: HistoryTurn[];
  propertyId: string;
  deadline: number;
  llm?: LlmTransport;
}): Promise<Outcome> {
  const remaining = () => input.deadline - Date.now();

  const judged = await judge(
    {
      question: input.question,
      history: input.history,
      timeoutMs: remaining(),
    },
    input.llm,
  );
  if (!judged.ok) {
    return judged.failure === "timeout"
      ? { result: "timeout" }
      : { result: "failed", detail: `ANS-05 ${judged.detail}` };
  }
  // 安全制約に当たれば検索も回答もしない（D-7、R-03-1）
  if (judged.safety === "restricted") return { result: "refused" };

  let found;
  try {
    found = await searchPages({
      propertyId: input.propertyId,
      keywords: judged.keywords,
    });
  } catch (error) {
    return {
      result: "failed",
      detail: `ANS-06 ${error instanceof Error ? error.message : "検索の失敗"}`,
    };
  }
  // 0 件なら回答の呼び出しをしない（D-9）
  if (found.length === 0) return { result: "no_evidence" };
  if (remaining() <= 0) return { result: "timeout" };

  const pages = labelPages(found);
  const composed = await compose(
    {
      question: input.question,
      history: input.history,
      pages,
      timeoutMs: remaining(),
    },
    input.llm,
  );
  if (!composed.ok) {
    return composed.failure === "timeout"
      ? { result: "timeout" }
      : { result: "failed", detail: `ANS-07 ${composed.detail}` };
  }
  if (composed.result === "no_evidence") return { result: "no_evidence" };

  const verified = verifySources(composed, pages);
  return verified.result === "answered"
    ? { result: "answered", answer: verified.answer, sources: verified.sources }
    : { result: "no_evidence" };
}
