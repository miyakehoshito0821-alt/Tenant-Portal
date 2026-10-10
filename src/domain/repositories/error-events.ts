import type { RecordedErrorCode } from "@/domain/errors";

import { db } from "./db";

export type ErrorEventInput = {
  requestId: string;
  operation: string;
  code: RecordedErrorCode;
  message: string;
};

// T-15 に 1 行書く
export async function insertErrorEvent(input: ErrorEventInput): Promise<void> {
  const { error } = await db().from("error_events").insert({
    request_id: input.requestId,
    operation: input.operation,
    code: input.code,
    message: input.message,
  });
  if (error) {
    throw new Error(`error_events に書けませんでした: ${error.message}`);
  }
}
