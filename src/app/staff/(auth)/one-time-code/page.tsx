import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { verifyOneTimeCode } from "@/app/actions/staff-auth";
import { STAFF_COOKIE, hasPendingLogin } from "@/domain/services/staff-auth";

import { OneTimeCodeForm } from "../../_components/OneTimeCodeForm";
import { STAFF_PATHS } from "../../paths";

// S-06 ワンタイムコード（/staff/one-time-code）。S-05 を経ずに開いたら S-05 へ
export default function Page() {
  return (
    <main id="S-06">
      <Suspense fallback={null}>
        <OneTimeCodeGate />
      </Suspense>
    </main>
  );
}

async function OneTimeCodeGate() {
  const token = (await cookies()).get(STAFF_COOKIE.name)?.value;
  // 時刻はリクエスト時の値（Cache Components では connection() のあとで作る）
  await connection();
  const pending = await hasPendingLogin(token, { now: new Date() });
  if (pending.ok && !pending.data) redirect(STAFF_PATHS["S-05"]);
  // 確かめられなかったときもフォームは出す。送信で API-09 が同じ判定をし、失敗なら E-08 を出す
  return <OneTimeCodeForm action={verifyOneTimeCode} />;
}
