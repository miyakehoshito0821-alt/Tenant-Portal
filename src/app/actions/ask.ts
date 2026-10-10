"use server";

import { cookies } from "next/headers";

import type { ActionResult } from "@/domain/errors";
import {
  askQuestion as askQuestionService,
  type AskResult,
} from "@/domain/services/answering/ask";
import { TENANT_COOKIE } from "@/domain/services/tenant-entry";

// API-03。S-02 が引数で呼ぶ（やりとり ID は画面が useState で持つ、Q10）
export async function askQuestion(input: {
  conversationId?: string;
  question: string;
}): Promise<ActionResult<AskResult>> {
  const token = (await cookies()).get(TENANT_COOKIE.name)?.value;
  return askQuestionService(
    { token, conversationId: input.conversationId, question: input.question },
    { now: new Date() },
  );
}
