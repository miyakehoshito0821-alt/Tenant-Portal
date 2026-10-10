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

// API-29。show_from ≤ now < show_until の告知文を show_from の早い順に読む
export async function findActiveNotices(now: Date): Promise<string[]> {
  const at = now.toISOString();
  const { data, error } = await db()
    .from("notices")
    .select("message")
    .lte("show_from", at)
    .gt("show_until", at)
    .order("show_from", { ascending: true });
  if (error) {
    throw new Error(`notices を読めませんでした: ${error.message}`);
  }
  return data.map((row: { message: string }) => row.message);
}
