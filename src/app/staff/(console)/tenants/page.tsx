import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";

import {
  createTenant,
  deactivateTenant,
  reissueTenantCode,
} from "@/app/actions/tenants";
import { getPropertyOptions } from "@/domain/services/property-options";
import { STAFF_COOKIE } from "@/domain/services/staff-auth";
import { listTenants } from "@/domain/services/tenants";

import { Forbidden } from "../../_components/Forbidden";
import { TenantList } from "../../_components/TenantList";
import { requireStaff } from "../../dal";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

// S-10 テナント（/staff/tenants）。問い合わせ担当だけ。絞り込みは URL のクエリ property
export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={null}>
      <TenantsGate searchParams={searchParams} />
    </Suspense>
  );
}

async function TenantsGate({ searchParams }: { searchParams: SearchParams }) {
  const access = await requireStaff("inquiry");
  if (access.kind === "forbidden") {
    return <Forbidden role={access.role} home={access.home} />;
  }
  const { property } = await searchParams;
  const filters = {
    property:
      typeof property === "string" && property !== "" ? property : undefined,
  };
  const token = (await cookies()).get(STAFF_COOKIE.name)?.value;
  // 時刻はリクエスト時の値（Cache Components では connection() のあとで作る）
  await connection();
  const now = new Date();
  // API-17 と、物件の選択肢（API-21）
  const [result, options] = await Promise.all([
    listTenants(token, filters, { now }),
    getPropertyOptions(token, "inquiry", { now }),
  ]);
  return (
    <TenantList
      options={options.ok ? options.data : []}
      filters={filters}
      result={options.ok ? result : options}
      actions={{
        create: createTenant,
        reissue: reissueTenantCode,
        deactivate: deactivateTenant,
      }}
    />
  );
}
