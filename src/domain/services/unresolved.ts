import { z } from "zod";

import { MESSAGES, type ActionResult } from "@/domain/errors";
import {
  findQuestionOwner,
  markQuestionUnresolved,
} from "@/domain/repositories/questions";
import { newRequestId } from "@/domain/request-id";

import { recordError } from "./error-events";
import { getTenantEntry } from "./tenant-entry";

// API-06 「解決しなかった」の記録（F-04、R-04-1, R-04-2）。印が付いていれば何もせず成功

export async function markUnresolved(
  input: { token: string | undefined; questionId: unknown },
  deps: { now: Date },
): Promise<ActionResult<{ questionId: string }>> {
  const requestId = newRequestId();
  // E-UNAUTHENTICATED 以外のエラーは、画面ではどれも S-02.E-23
  const fail = (
    code: "E-NOT-FOUND" | "E-FORBIDDEN" | "E-CONFLICT" | "E-INTERNAL",
  ): ActionResult<never> => ({
    ok: false,
    error: { code, message: MESSAGES["S-02.E-23"] },
  });

  // 手順 1
  const entry = await getTenantEntry(input.token, { now: deps.now });
  if (!entry.ok) return fail("E-INTERNAL");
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

  // ID が UUID の形でなければ E-NOT-FOUND（共通の入力規則）
  const questionId = z.uuid().safeParse(input.questionId);
  if (!questionId.success) return fail("E-NOT-FOUND");

  try {
    // 手順 2
    const question = await findQuestionOwner(questionId.data);
    if (!question) return fail("E-NOT-FOUND");
    if (
      question.conversation.kind !== "tenant" ||
      question.conversation.tenantId !== entry.data.tenant.id
    ) {
      return fail("E-FORBIDDEN");
    }
    // 手順 3
    if (question.result !== "answered") return fail("E-CONFLICT");
    // 手順 4
    await markQuestionUnresolved(questionId.data, deps.now);
    return { ok: true, data: { questionId: questionId.data } };
  } catch (error) {
    await recordError({
      requestId,
      operation: "API-06",
      code: "E-INTERNAL",
      error,
    });
    return fail("E-INTERNAL");
  }
}
