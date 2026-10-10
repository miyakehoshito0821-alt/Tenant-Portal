import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";

import { STAFF_COOKIE } from "@/domain/services/staff-auth";
import { getHandoff } from "@/domain/services/handoff-list";

import { Forbidden } from "../../../_components/Forbidden";
import { HandoffDetailView } from "../../../_components/HandoffDetailView";
import { STAFF_PATHS, handoffQuery } from "../../../paths";
import { requireStaff } from "../../../dal";

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

// S-08 引き継ぎの詳細（/staff/handoffs/{id}）。問い合わせ担当だけ。一覧の絞り込みはクエリで受け取り、戻るリンクに残す
export default function Page({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  return (
    <Suspense fallback={null}>
      <HandoffGate params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function one(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

async function HandoffGate({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const access = await requireStaff("inquiry");
  if (access.kind === "forbidden") {
    return <Forbidden role={access.role} home={access.home} />;
  }
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const token = (await cookies()).get(STAFF_COOKIE.name)?.value;
  // 時刻はリクエスト時の値（Cache Components では connection() のあとで作る）
  await connection();
  const result = await getHandoff(token, id, { now: new Date() });
  return (
    <HandoffDetailView
      detail={result.ok ? result.data : null}
      backHref={`${STAFF_PATHS["S-07"]}${handoffQuery({
        property: one(query.property),
        from: one(query.from),
        to: one(query.to),
      })}`}
    />
  );
}
