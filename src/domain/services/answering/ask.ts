import { z } from "zod";

import { MESSAGES, type ActionResult } from "@/domain/errors";
import type { LlmTransport } from "@/domain/llm/client";
import { findPropertyById } from "@/domain/repositories/properties";
import {
  findConversation,
  insertQuestion,
  insertTenantConversation,
  insertTrialConversation,
  listRecentQuestions,
} from "@/domain/repositories/questions";
import { newRequestId } from "@/domain/request-id";
import { questionInput } from "@/domain/schemas/question";

import { recordError } from "../error-events";
import { authorizeStaff } from "../staff-auth";
import { getTenantEntry } from "../tenant-entry";

import { compose, labelPages } from "./compose";
import { recentHistory } from "./history";
import { judge, type HistoryTurn } from "./judge";
import { buildRefusal, type Refusal } from "./refusal";
import { searchPages } from "./search";
import { verifySources, type VerifiedSource } from "./verify";

// API-03 質問して回答を受け取る・API-04 試し質問（回答生成の方式 ANS-05〜ANS-10）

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

export type Outcome =
  | { result: "answered"; answer: string; sources: VerifiedSource[] }
  | { result: "no_evidence" | "refused" }
  | { result: "timeout" }
  | { result: "failed"; detail: string };

type Deps = { now: Date; llm?: LlmTransport; budgetMs?: number };

// 回答を返せなかったときの文言（S-02.E-21。S-13.E-14 も同じ文）
const ANSWER_ERROR = MESSAGES["S-02.E-21"];

const answerError = (
  code: "E-FORBIDDEN" | "E-NOT-FOUND" | "E-TIMEOUT" | "E-INTERNAL",
): ActionResult<never> => ({
  ok: false,
  error: { code, message: ANSWER_ERROR },
});

// API-03 の手順 2・API-04 の手順 3。入力の規則（S-02・S-13 と共有するスキーマ）
function parseQuestion(input: {
  conversationId?: unknown;
  question: unknown;
}):
  | { ok: true; conversationId?: string; question: string }
  | { ok: false; result: ActionResult<never> } {
  const parsed = questionInput.safeParse({
    conversationId: input.conversationId,
    question: input.question,
  });
  if (parsed.success) return { ok: true, ...parsed.data };
  const questionIssue = parsed.error.issues.find(
    (i) => i.path[0] === "question",
  );
  if (questionIssue) {
    return {
      ok: false,
      result: {
        ok: false,
        error: {
          code: "E-VALIDATION",
          message: questionIssue.message,
          fields: { question: questionIssue.message },
        },
      },
    };
  }
  // ID の形が違えば存在を教えない（API・IPO 契約「共通の入力規則」）
  return { ok: false, result: answerError("E-NOT-FOUND") };
}

// API-03 質問して回答を受け取る（テナント）
export async function askQuestion(
  input: {
    token: string | undefined;
    conversationId?: unknown;
    question: unknown;
  },
  deps: Deps,
): Promise<ActionResult<AskResult>> {
  const startedAt = Date.now();
  const requestId = newRequestId();

  // 手順 1。入場が有効でなければ E-UNAUTHENTICATED（画面は reason で S-01 の E-04 / E-05 を出す）
  const entry = await getTenantEntry(input.token, { now: deps.now });
  if (!entry.ok) return answerError("E-INTERNAL");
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

  // 手順 2
  const parsed = parseQuestion(input);
  if (!parsed.ok) return parsed.result;

  try {
    // 手順 3。やりとりは自分のテナントのものだけ（R-01-6）。無ければ作る
    let conversationId: string;
    if (parsed.conversationId) {
      const conversation = await findConversation(parsed.conversationId);
      if (
        !conversation ||
        conversation.kind !== "tenant" ||
        conversation.tenantId !== tenant.id
      ) {
        return answerError("E-FORBIDDEN");
      }
      conversationId = conversation.id;
    } else {
      conversationId = await insertTenantConversation({
        propertyId: property.id,
        tenantId: tenant.id,
        now: deps.now,
      });
    }
    // 手順 4〜11
    return await respond({
      operation: "API-03",
      requestId,
      startedAt,
      propertyId: property.id,
      conversationId,
      continued: Boolean(parsed.conversationId),
      question: parsed.question,
      deps,
    });
  } catch (error) {
    return failed("API-03", requestId, error);
  }
}

// API-04 試し質問（保守担当）。選んだ物件のテナントと同じ規則で答え、試し質問のやりとりに記録する（R-11-1・R-11-2）
export async function askTrialQuestion(
  input: {
    token: string | undefined;
    propertyId: unknown;
    conversationId?: unknown;
    question: unknown;
  },
  deps: Deps,
): Promise<ActionResult<AskResult>> {
  const startedAt = Date.now();
  const requestId = newRequestId();

  // 手順 1
  const staff = await authorizeStaff(input.token, "maintainer", deps);
  if (!staff.ok) return staff;

  try {
    // 手順 2。無いか無効な物件は E-NOT-FOUND
    const propertyId = z.uuid().safeParse(input.propertyId);
    if (!propertyId.success) return answerError("E-NOT-FOUND");
    const property = await findPropertyById(propertyId.data);
    if (!property || property.status !== "active") {
      return answerError("E-NOT-FOUND");
    }

    // 手順 3
    const parsed = parseQuestion(input);
    if (!parsed.ok) return parsed.result;

    // 手順 4。やりとりは自分の、この物件の試し質問だけ。無ければ作る
    let conversationId: string;
    if (parsed.conversationId) {
      const conversation = await findConversation(parsed.conversationId);
      if (
        !conversation ||
        conversation.kind !== "trial" ||
        conversation.userId !== staff.data.id ||
        conversation.propertyId !== property.id
      ) {
        return answerError("E-FORBIDDEN");
      }
      conversationId = conversation.id;
    } else {
      conversationId = await insertTrialConversation({
        propertyId: property.id,
        userId: staff.data.id,
        now: deps.now,
      });
    }

    // 手順 5。以降は API-03 の手順 4〜11 と同じ
    return await respond({
      operation: "API-04",
      requestId,
      startedAt,
      propertyId: property.id,
      conversationId,
      continued: Boolean(parsed.conversationId),
      question: parsed.question,
      deps,
    });
  } catch (error) {
    return failed("API-04", requestId, error);
  }
}

async function failed(
  operation: string,
  requestId: string,
  error: unknown,
): Promise<ActionResult<never>> {
  await recordError({ requestId, operation, code: "E-INTERNAL", error });
  return answerError("E-INTERNAL");
}

// API-03 の手順 4〜11（API-04 の手順 5）。直近のやりとり → 回答 → 記録 → 断りの組み立て
async function respond(input: {
  operation: "API-03" | "API-04";
  requestId: string;
  startedAt: number;
  propertyId: string;
  conversationId: string;
  // 既存のやりとりの続きか（新しいやりとりなら直近の質問は読まない）
  continued: boolean;
  question: string;
  deps: Deps;
}): Promise<ActionResult<AskResult>> {
  const { deps } = input;

  // 手順 4。直近 5 往復（D-11）
  const past = input.continued
    ? await listRecentQuestions(input.conversationId, HISTORY_TURNS)
    : [];
  const history = recentHistory(past);

  // 手順 5〜8
  const outcome = await answer({
    question: input.question,
    history,
    propertyId: input.propertyId,
    deadline: Date.now() + (deps.budgetMs ?? BUDGET_MS),
    llm: deps.llm,
  });

  // 手順 9。ANS-10 記録
  const nextSeq = (past[0]?.seq ?? 0) + 1;
  const questionId = await insertQuestion({
    conversationId: input.conversationId,
    seq: nextSeq,
    body: input.question,
    result: outcome.result,
    answer: outcome.result === "answered" ? outcome.answer : null,
    sources: outcome.result === "answered" ? outcome.sources : [],
    elapsedMs: Math.max(0, Math.round(Date.now() - input.startedAt)),
    now: deps.now,
  });

  // 手順 11
  if (outcome.result === "timeout") return answerError("E-TIMEOUT");
  if (outcome.result === "failed") {
    // T-15 には失敗の種類だけを書く。質問の文は入れない（N-06）
    return failed(input.operation, input.requestId, new Error(outcome.detail));
  }

  // 手順 10。断りの文と、物件に登録した連絡先（R-03-3）
  let refusal: Refusal | null = null;
  if (outcome.result === "refused") {
    const registered = await findPropertyById(input.propertyId);
    if (!registered) throw new Error("物件を読めませんでした");
    refusal = buildRefusal(registered);
  }

  return {
    ok: true,
    data: {
      conversationId: input.conversationId,
      question: {
        id: questionId,
        result: outcome.result,
        answer: outcome.result === "answered" ? outcome.answer : null,
        sources: outcome.result === "answered" ? outcome.sources : [],
        refusal,
      },
    },
  };
}

// ANS-05 → ANS-09 / ANS-06 → ANS-07 → ANS-08。deadline を過ぎたら打ち切り（D-14）。
// 記録はしない（回答品質の評価 npm run eval もこれを直接呼ぶ）
export async function answer(input: {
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
