"use server";

import { cookies } from "next/headers";

import type { ActionResult } from "@/domain/errors";
import {
  createHandoff as createHandoffService,
  type HandoffResult,
} from "@/domain/services/handoff";
import { TENANT_COOKIE } from "@/domain/services/tenant-entry";

// API-07。S-04 が引数で呼ぶ（やりとり ID は S-02 が useState で持つ、Q10）。画面はタスク 22 で作る
export async function createHandoff(input: {
  conversationId: string;
  name: string;
  dept: string;
  tel: string;
  email: string;
  callback: string | null;
}): Promise<ActionResult<HandoffResult>> {
  const token = (await cookies()).get(TENANT_COOKIE.name)?.value;
  const { conversationId, ...form } = input;
  return createHandoffService(
    { token, conversationId, form },
    { now: new Date() },
  );
}
