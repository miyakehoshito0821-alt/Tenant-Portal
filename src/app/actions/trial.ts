"use server";

import { cookies } from "next/headers";

import type { ActionResult } from "@/domain/errors";
import {
  askTrialQuestion as askTrialQuestionService,
  type AskResult,
} from "@/domain/services/answering/ask";
import { STAFF_COOKIE } from "@/domain/services/staff-auth";

// API-04 試し質問。S-13 が引数で呼ぶ
export async function askTrialQuestion(input: {
  propertyId: string;
  conversationId?: string;
  question: string;
}): Promise<ActionResult<AskResult>> {
  const token = (await cookies()).get(STAFF_COOKIE.name)?.value;
  return askTrialQuestionService({ token, ...input }, { now: new Date() });
}
