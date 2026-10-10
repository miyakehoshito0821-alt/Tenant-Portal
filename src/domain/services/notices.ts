import { findActiveNotices } from "@/domain/repositories/notices";
import { newRequestId } from "@/domain/request-id";

import { recordError } from "./error-events";

// API-29 計画停止の告知。告知が読めないことで画面を止めないので、DB の失敗では [] を返す（記録はする）
export async function getActiveNotices(now: Date): Promise<string[]> {
  try {
    return await findActiveNotices(now);
  } catch (error) {
    await recordError({
      requestId: newRequestId(),
      operation: "API-29",
      code: "E-INTERNAL",
      error,
    });
    return [];
  }
}
