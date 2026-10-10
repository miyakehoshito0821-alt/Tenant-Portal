import { db } from "./db";

// API-33 の手順 1。T-14 から 1 行を読む（行が無くても成功）
export async function readOneNotice(signal: AbortSignal): Promise<void> {
  const { error } = await db()
    .from("notices")
    .select("id")
    .limit(1)
    .abortSignal(signal);
  if (error) {
    throw new Error(`notices を読めませんでした: ${error.message}`);
  }
}
