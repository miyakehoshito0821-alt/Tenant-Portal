"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import type { ActionResult } from "@/domain/errors";
import { STAFF_COOKIE } from "@/domain/services/staff-auth";
import { confirmTotpEnrollment as confirmTotpEnrollmentService } from "@/domain/services/totp-enrollment";

import { STAFF_PATHS } from "../staff/paths";

// API-11。S-14 のフォーム（useActionState）から呼ぶ。仮のセッションが無い・10 分を過ぎたときは S-05 へ戻す
export async function confirmTotpEnrollment(
  _prev: ActionResult<never> | null,
  formData: FormData,
): Promise<ActionResult<never>> {
  const code = formData.get("code");
  const result = await confirmTotpEnrollmentService(
    {
      token: (await cookies()).get(STAFF_COOKIE.name)?.value,
      code: typeof code === "string" ? code : "",
    },
    { now: new Date() },
  );
  if (!result.ok) {
    if (result.error.code === "E-UNAUTHENTICATED") {
      redirect(STAFF_PATHS["S-05"]);
    }
    return result;
  }
  // redirect は try の外で呼ぶ
  redirect(STAFF_PATHS[result.data.next]);
}
