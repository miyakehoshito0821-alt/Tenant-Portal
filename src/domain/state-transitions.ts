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

// T-08 book_versions.status。processing（取り込み中）から active（反映済み）か failed（失敗）にだけなり、戻らない。
// 差し替えは新しい版を作る（データモデル設計書 §3、回答生成の方式「冊の反映状態」）
export type BookVersionStatus = "processing" | "active" | "failed";

export function bookVersionCanBecome(
  from: BookVersionStatus,
  to: BookVersionStatus,
): boolean {
  return from === "processing" && to !== "processing";
}
