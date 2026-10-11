import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";

import { createProperty } from "@/app/actions/properties";
import { listProperties } from "@/domain/services/properties";
import { STAFF_COOKIE } from "@/domain/services/staff-auth";

import { Forbidden } from "../../_components/Forbidden";
import { PropertyList } from "../../_components/PropertyList";
import { requireStaff } from "../../dal";

// S-11 物件の一覧（/staff/properties）。マニュアル保守担当だけ
export default function Page() {
  return (
    <Suspense fallback={null}>
      <PropertiesGate />
    </Suspense>
  );
}

async function PropertiesGate() {
  const access = await requireStaff("maintainer");
  if (access.kind === "forbidden") {
    return <Forbidden role={access.role} home={access.home} />;
  }
  const token = (await cookies()).get(STAFF_COOKIE.name)?.value;
  // 時刻はリクエスト時の値（Cache Components では connection() のあとで作る）
  await connection();
  const result = await listProperties(token, { now: new Date() });
  return <PropertyList result={result} create={createProperty} />;
}
