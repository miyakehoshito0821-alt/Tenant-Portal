"use server";

import { cookies } from "next/headers";

import type { ActionResult } from "@/domain/errors";
import { TENANT_COOKIE } from "@/domain/services/tenant-entry";
import { markUnresolved as markUnresolvedService } from "@/domain/services/unresolved";

// API-06。S-02 の回答カードの「解決しなかった」（E-13）が引数で呼ぶ
export async function markUnresolved(input: {
  questionId: string;
}): Promise<ActionResult<{ questionId: string }>> {
  const token = (await cookies()).get(TENANT_COOKIE.name)?.value;
  return markUnresolvedService(
    { token, questionId: input.questionId },
    { now: new Date() },
  );
}
