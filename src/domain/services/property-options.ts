import { MESSAGES, type ActionResult } from "@/domain/errors";
import {
  listPropertyOptions,
  type PropertyOption,
} from "@/domain/repositories/properties";
import { newRequestId } from "@/domain/request-id";

import { recordError } from "./error-events";
import { authorizeStaff } from "./staff-auth";

// API-21 のうち、物件の選択肢の部分（S-07・S-09・S-10・S-13）。権限は呼び出し元の画面のもの。
// S-11 の一覧（テナント数・冊数・反映状態の集計）と 30 分の打ち切りは、タスク 26 で足す
export async function getPropertyOptions(
  token: string | undefined,
  role: "inquiry" | "maintainer",
  deps: { now: Date },
): Promise<ActionResult<PropertyOption[]>> {
  const staff = await authorizeStaff(token, role, deps);
  if (!staff.ok) return staff;
  try {
    return { ok: true, data: await listPropertyOptions() };
  } catch (error) {
    await recordError({
      requestId: newRequestId(),
      operation: "API-21",
      code: "E-INTERNAL",
      error,
    });
    // 選択肢の画面では、その画面の読み込みエラーとして扱う
    return {
      ok: false,
      error: { code: "E-INTERNAL", message: MESSAGES["S-07.E-10"] },
    };
  }
}
