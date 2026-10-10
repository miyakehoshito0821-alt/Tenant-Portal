// リクエストごとの ID。Vercel のログと T-15.request_id の両方に入れて 1 件を追う（インフラ・実行環境設計書 §7）
export function newRequestId(): string {
  return crypto.randomUUID();
}
