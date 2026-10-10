import type { ActionResult } from "@/domain/errors";
import type { StaffEntry } from "@/domain/services/staff-auth";

import { STAFF_PATHS, staffHome } from "./paths";

// 職員画面のガード（画面設計書「権限と表示」、API-30 の「画面の扱い」）。
// none → S-05、expired_idle → S-05.E-03、expired_limit → S-05.E-04、権限の無い画面は C.E-12

export type StaffRole = "inquiry" | "maintainer";

type ActiveStaff = Extract<StaffEntry, { status: "active" }>["staff"];

export type StaffAccess =
  | { kind: "ok"; staff: ActiveStaff }
  | { kind: "redirect"; to: string }
  | { kind: "forbidden"; role: StaffRole; home: string }
  | { kind: "error" };

// S-05 に期限切れの通知を出させる印（S-05 の URL の logout）
export const LOGOUT_PARAM = "logout";

// role は画面に要る権限。null はどの職員でも開ける画面
export function decideStaffAccess(
  entry: ActionResult<StaffEntry>,
  role: StaffRole | null,
): StaffAccess {
  if (!entry.ok) return { kind: "error" };
  switch (entry.data.status) {
    case "none":
      return { kind: "redirect", to: STAFF_PATHS["S-05"] };
    case "expired_idle":
      return {
        kind: "redirect",
        to: `${STAFF_PATHS["S-05"]}?${LOGOUT_PARAM}=idle`,
      };
    case "expired_limit":
      return {
        kind: "redirect",
        to: `${STAFF_PATHS["S-05"]}?${LOGOUT_PARAM}=limit`,
      };
  }
  const { staff } = entry.data;
  const allowed =
    role === null ||
    (role === "inquiry" ? staff.isInquiry : staff.isMaintainer);
  return allowed
    ? { kind: "ok", staff }
    : { kind: "forbidden", role, home: staffHome(staff) };
}
