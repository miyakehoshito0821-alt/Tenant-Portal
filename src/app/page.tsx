import { cookies } from "next/headers";
import { Suspense } from "react";

import { enterWithTenantCode } from "@/app/actions/tenant-entry";
import { TenantCodeForm } from "@/app/_components/TenantCodeForm";
import { TENANT_COOKIE, getTenantEntry } from "@/domain/services/tenant-entry";

// テナントの入口 /（画面設計書 §1: S-01〜S-04 は / の中）
export default function Page() {
  return (
    <Suspense fallback={null}>
      <TenantEntryGate />
    </Suspense>
  );
}

// 開いたときに API-02 で入場状態を確かめ、有効なら S-02、そうでなければ S-01（画面設計書 S-01「画面を開く」）
async function TenantEntryGate() {
  const token = (await cookies()).get(TENANT_COOKIE.name)?.value;
  const entry = await getTenantEntry(token, { now: new Date() });

  const status = entry.ok ? entry.data.status : "error";
  if (status === "active") {
    // S-02 質問とやりとりはタスク 14 で作る。それまでは場所だけ置く
    return <main id="S-02" />;
  }
  return (
    <main id="S-01">
      <TenantCodeForm initialStatus={status} action={enterWithTenantCode} />
    </main>
  );
}
