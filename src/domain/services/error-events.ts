import { summarizeError, type RecordedErrorCode } from "@/domain/errors";
import { insertErrorEvent } from "@/domain/repositories/error-events";

// E-INTERNAL・E-UPSTREAM などを返すときに、Vercel のログと T-15 に同じ内容を残す（API・IPO 契約「共通エラー形式」）。
// T-15 への書き込みに失敗しても例外を外に出さない。元のエラーの応答を変えないため
export async function recordError(input: {
  requestId: string;
  operation: string;
  code: RecordedErrorCode;
  error: unknown;
}): Promise<void> {
  const event = {
    requestId: input.requestId,
    operation: input.operation,
    code: input.code,
    message: summarizeError(input.error),
  };
  console.error(JSON.stringify({ level: "error", ...event }));
  try {
    await insertErrorEvent(event);
  } catch (writeError) {
    console.error(
      JSON.stringify({
        level: "error",
        requestId: input.requestId,
        operation: input.operation,
        message: `T-15 に記録できませんでした: ${summarizeError(writeError)}`,
      }),
    );
  }
}
