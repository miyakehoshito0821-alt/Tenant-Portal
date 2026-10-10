import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";

import { STAFF_COOKIE } from "@/domain/services/staff-auth";
import { getPropertyOptions } from "@/domain/services/property-options";
import { listUnansweredQuestions } from "@/domain/services/unanswered";

import { Forbidden } from "../../_components/Forbidden";
import { UnansweredList } from "../../_components/UnansweredList";
import { requireStaff } from "../../dal";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

// S-09 答えられなかった質問（/staff/unanswered）。問い合わせ担当だけ。絞り込みは URL のクエリ
// （property / from / to / kinds。kinds は省略で 3 つすべて、空文字で 0 件）
export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={null}>
      <UnansweredGate searchParams={searchParams} />
    </Suspense>
  );
}

function one(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

async function UnansweredGate({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const access = await requireStaff("inquiry");
  if (access.kind === "forbidden") {
    return <Forbidden role={access.role} home={access.home} />;
  }
  const query = await searchParams;
  const filters = {
    property: one(query.property),
    from: one(query.from),
    to: one(query.to),
    // 空文字（3 つとも外した）も条件として残す
    kinds: typeof query.kinds === "string" ? query.kinds : undefined,
  };
  const token = (await cookies()).get(STAFF_COOKIE.name)?.value;
  // 時刻はリクエスト時の値（Cache Components では connection() のあとで作る）
  await connection();
  const now = new Date();
  // API-15 と、物件の選択肢（API-21）
  const [result, options] = await Promise.all([
    listUnansweredQuestions(token, filters, { now }),
    getPropertyOptions(token, "inquiry", { now }),
  ]);
  return (
    <UnansweredList
      options={options.ok ? options.data : []}
      filters={filters}
      result={options.ok ? result : options}
    />
  );
}
