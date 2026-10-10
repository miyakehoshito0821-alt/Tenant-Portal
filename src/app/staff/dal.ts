import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";

import { STAFF_COOKIE, getCurrentStaff } from "@/domain/services/staff-auth";

import { decideStaffAccess, type StaffRole } from "./access";

// 職員画面の認証（API-30）。1 回のリクエストの中ではレイアウトと画面で 1 回だけ読む（React の cache）
export const currentStaff = cache(async () => {
  const token = (await cookies()).get(STAFF_COOKIE.name)?.value;
  // 時刻はリクエスト時の値（Cache Components では connection() のあとで作る）
  await connection();
  return getCurrentStaff(token, { now: new Date() });
});

// 各職員画面の先頭で呼ぶ。未ログイン・期限切れは S-05 へリダイレクトし、権限の無い画面は forbidden を返す（C.E-12）。
// レイアウトは画面を移っても描き直されないので、ガードは画面ごとに通す
export async function requireStaff(role: StaffRole) {
  const access = decideStaffAccess(await currentStaff(), role);
  if (access.kind === "redirect") redirect(access.to);
  if (access.kind === "error") {
    throw new Error("ログイン中の職員を確かめられませんでした（API-30）");
  }
  return access;
}
