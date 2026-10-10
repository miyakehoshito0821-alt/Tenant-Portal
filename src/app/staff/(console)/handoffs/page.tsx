import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";

import { STAFF_COOKIE } from "@/domain/services/staff-auth";
import { listHandoffs } from "@/domain/services/handoff-list";
import { getPropertyOptions } from "@/domain/services/property-options";

import { Forbidden } from "../../_components/Forbidden";
import { HandoffList } from "../../_components/HandoffList";
import { requireStaff } from "../../dal";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

// S-07 引き継ぎの一覧（/staff/handoffs）。問い合わせ担当だけ。絞り込みは URL のクエリ（property / from / to）
export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={null}>
      <HandoffsGate searchParams={searchParams} />
    </Suspense>
  );
}

function one(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

async function HandoffsGate({ searchParams }: { searchParams: SearchParams }) {
  const access = await requireStaff("inquiry");
  if (access.kind === "forbidden") {
    return <Forbidden role={access.role} home={access.home} />;
  }
  const query = await searchParams;
  const filters = {
    property: one(query.property),
    from: one(query.from),
    to: one(query.to),
  };
  const token = (await cookies()).get(STAFF_COOKIE.name)?.value;
  // 時刻はリクエスト時の値（Cache Components では connection() のあとで作る）
  await connection();
  const now = new Date();
  // API-13 と、物件の選択肢（API-21）
  const [result, options] = await Promise.all([
    listHandoffs(token, filters, { now }),
    getPropertyOptions(token, "inquiry", { now }),
  ]);
  return (
    <HandoffList
      options={options.ok ? options.data : []}
      filters={filters}
      result={options.ok ? result : options}
    />
  );
}
