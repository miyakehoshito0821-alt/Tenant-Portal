"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import type { ActionResult } from "@/domain/errors";
import {
  STAFF_COOKIE,
  loginWithPassword as loginWithPasswordService,
  logout as logoutService,
  verifyOneTimeCode as verifyOneTimeCodeService,
} from "@/domain/services/staff-auth";

import { STAFF_PATHS } from "../staff/paths";

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

// API-08。S-05 のフォーム（useActionState）から呼ぶ。成功したら認証アプリの登録の有無で S-06 / S-14 へ
export async function loginWithPassword(
  _prev: ActionResult<never> | null,
  formData: FormData,
): Promise<ActionResult<never>> {
  const result = await loginWithPasswordService(
    { email: text(formData, "email"), password: text(formData, "password") },
    { now: new Date() },
  );
  if (!result.ok) return result;

  (await cookies()).set(
    STAFF_COOKIE.name,
    result.data.token,
    STAFF_COOKIE.options,
  );
  // redirect は try の外で呼ぶ
  redirect(STAFF_PATHS[result.data.next]);
}

// API-09。S-06 のフォームから呼ぶ。仮のセッションが無い・10 分を過ぎたときは S-05 へ戻す
export async function verifyOneTimeCode(
  _prev: ActionResult<never> | null,
  formData: FormData,
): Promise<ActionResult<never>> {
  const token = (await cookies()).get(STAFF_COOKIE.name)?.value;
  const result = await verifyOneTimeCodeService(
    { token, code: text(formData, "code") },
    { now: new Date() },
  );
  if (!result.ok) {
    if (result.error.code === "E-UNAUTHENTICATED")
      redirect(STAFF_PATHS["S-05"]);
    return result;
  }
  redirect(STAFF_PATHS[result.data.next]);
}

// API-12。DB の失敗でも Cookie は消して S-05 へ
export async function logout(): Promise<void> {
  const cookieStore = await cookies();
  await logoutService(cookieStore.get(STAFF_COOKIE.name)?.value);
  cookieStore.delete(STAFF_COOKIE.name);
  redirect(STAFF_PATHS["S-05"]);
}
