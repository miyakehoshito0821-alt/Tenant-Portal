import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";

import {
  completeBookVersion,
  deleteBook,
  startBookAddition,
  startBookReplacement,
} from "@/app/actions/books";
import { deactivateProperty, updateProperty } from "@/app/actions/properties";
import { getProperty } from "@/domain/services/properties";
import { STAFF_COOKIE } from "@/domain/services/staff-auth";

import { Forbidden } from "../../../_components/Forbidden";
import { PropertyDetailView } from "../../../_components/PropertyDetailView";
import { requireStaff } from "../../../dal";

type Params = Promise<{ id: string }>;

// S-12 物件の詳細（/staff/properties/{id}）。マニュアル保守担当だけ
export default function Page({ params }: { params: Params }) {
  return (
    <Suspense fallback={null}>
      <PropertyGate params={params} />
    </Suspense>
  );
}

async function PropertyGate({ params }: { params: Params }) {
  const access = await requireStaff("maintainer");
  if (access.kind === "forbidden") {
    return <Forbidden role={access.role} home={access.home} />;
  }
  const { id } = await params;
  const token = (await cookies()).get(STAFF_COOKIE.name)?.value;
  // 時刻はリクエスト時の値（Cache Components では connection() のあとで作る）
  await connection();
  const result = await getProperty(token, id, { now: new Date() });
  return (
    <PropertyDetailView
      detail={result.ok ? result.data : null}
      actions={{
        update: updateProperty,
        deactivate: deactivateProperty,
        startAddition: startBookAddition,
        startReplacement: startBookReplacement,
        deleteBook,
        complete: completeBookVersion,
      }}
    />
  );
}
