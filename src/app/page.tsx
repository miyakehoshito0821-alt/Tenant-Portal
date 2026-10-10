import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";

import { askQuestion } from "@/app/actions/ask";
import { enterWithTenantCode } from "@/app/actions/tenant-entry";
import { createHandoff } from "@/app/actions/handoff";
import { markUnresolved } from "@/app/actions/unresolved";
import { Conversation } from "@/app/_components/Conversation";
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
  // 時刻はリクエスト時の値（Cache Components では connection() のあとで作る）
  await connection();
  const entry = await getTenantEntry(token, { now: new Date() });

  if (!entry.ok) {
    return (
      <main id="S-01">
        <TenantCodeForm initialStatus="error" action={enterWithTenantCode} />
      </main>
    );
  }
  if (entry.data.status === "active") {
    return (
      <div id="S-02">
        <Conversation
          propertyName={entry.data.property.name}
          tenantName={entry.data.tenant.name}
          ask={askQuestion}
          markUnresolved={markUnresolved}
          handoff={createHandoff}
        />
      </div>
    );
  }
  return (
    <main id="S-01">
      <TenantCodeForm
        initialStatus={entry.data.status}
        action={enterWithTenantCode}
      />
    </main>
  );
}
