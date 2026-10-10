import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { confirmTotpEnrollment } from "@/app/actions/totp-enrollment";
import { STAFF_COOKIE } from "@/domain/services/staff-auth";
import { getTotpEnrollment } from "@/domain/services/totp-enrollment";

import { TotpEnrollmentForm } from "../../_components/TotpEnrollmentForm";
import { STAFF_PATHS } from "../../paths";

// S-14 認証アプリの登録（/staff/authenticator）。開いたときに API-10 で QR コードと手入力用のキーを受け取る
export default function Page() {
  return (
    <main id="S-14">
      <Suspense fallback={null}>
        <EnrollmentGate />
      </Suspense>
    </main>
  );
}

async function EnrollmentGate() {
  const token = (await cookies()).get(STAFF_COOKIE.name)?.value;
  // 時刻はリクエスト時の値（Cache Components では connection() のあとで作る）
  await connection();
  const result = await getTotpEnrollment(token, { now: new Date() });
  if (result.ok && result.data.status === "redirect") {
    redirect(STAFF_PATHS[result.data.to]);
  }
  return (
    <TotpEnrollmentForm
      enrollment={
        result.ok && result.data.status === "ready"
          ? { qrSvg: result.data.qrSvg, manualKey: result.data.manualKey }
          : null
      }
      action={confirmTotpEnrollment}
    />
  );
}
