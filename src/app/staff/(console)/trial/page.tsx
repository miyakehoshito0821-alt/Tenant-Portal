import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";

import { askTrialQuestion } from "@/app/actions/trial";
import { getPropertyOptions } from "@/domain/services/property-options";
import { STAFF_COOKIE } from "@/domain/services/staff-auth";

import { Forbidden } from "../../_components/Forbidden";
import { TrialView } from "../../_components/TrialView";
import { requireStaff } from "../../dal";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

// S-13 試し質問（/staff/trial）。マニュアル保守担当だけ。S-12 からは ?property={物件 ID} で来る
export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={null}>
      <TrialGate searchParams={searchParams} />
    </Suspense>
  );
}

async function TrialGate({ searchParams }: { searchParams: SearchParams }) {
  const access = await requireStaff("maintainer");
  if (access.kind === "forbidden") {
    return <Forbidden role={access.role} home={access.home} />;
  }
  const { property } = await searchParams;
  const token = (await cookies()).get(STAFF_COOKIE.name)?.value;
  // 時刻はリクエスト時の値（Cache Components では connection() のあとで作る）
  await connection();
  // API-21 の物件の選択肢のうち、有効な物件だけ（S-13.E-02）
  const options = await getPropertyOptions(token, "maintainer", {
    now: new Date(),
  });
  return (
    <TrialView
      options={
        options.ok
          ? options.data
              .filter((o) => o.status === "active")
              .map((o) => ({ id: o.id, name: o.name }))
          : []
      }
      initialPropertyId={typeof property === "string" ? property : undefined}
      ask={askTrialQuestion}
    />
  );
}
