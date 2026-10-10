import { readOneNotice } from "@/domain/repositories/notices";

// API-33。DB への問い合わせを 1 回行い、5 秒以内に終われば動いているとみなす
const TIMEOUT_MS = 5000;

export async function checkHealth(): Promise<void> {
  await readOneNotice(AbortSignal.timeout(TIMEOUT_MS));
}
