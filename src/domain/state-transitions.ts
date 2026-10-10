// 状態遷移の不変条件（データモデル設計書 §3、TC-68）。元に戻す遷移は作らない

// T-04 staff_sessions.stage。pending_mfa（パスワードを確かめた段階）で使えるのはログインを終える操作だけで、
// active になったらそこへは戻らない（API・IPO 契約書「認証」）
export type StaffStage = "pending_mfa" | "active";

const LOGIN_STEPS = new Set(["API-09", "API-10", "API-11"]);

export function staffStageAllows(
  stage: StaffStage,
  operation: string,
): boolean {
  return stage === "pending_mfa"
    ? LOGIN_STEPS.has(operation)
    : !LOGIN_STEPS.has(operation);
}
