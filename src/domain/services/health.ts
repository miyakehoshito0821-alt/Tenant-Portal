import { MESSAGES, type ActionResult } from "@/domain/errors";
import { readOneNotice } from "@/domain/repositories/notices";

import { recordError } from "./error-events";

// API-33。DB への問い合わせを 1 回行い、5 秒以内に終われば動いているとみなす
const TIMEOUT_MS = 5000;

export async function checkHealth(
  requestId: string,
): Promise<ActionResult<{ status: "ok" }>> {
  try {
    await readOneNotice(AbortSignal.timeout(TIMEOUT_MS));
    return { ok: true, data: { status: "ok" } };
  } catch (error) {
    await recordError({
      requestId,
      operation: "API-33",
      code: "E-INTERNAL",
      error,
    });
    return {
      ok: false,
      error: { code: "E-INTERNAL", message: MESSAGES["API-33.E-INTERNAL"] },
    };
  }
}
