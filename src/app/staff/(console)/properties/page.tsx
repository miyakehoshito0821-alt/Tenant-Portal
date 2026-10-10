import { Suspense } from "react";

import { Forbidden } from "../../_components/Forbidden";
import { requireStaff } from "../../dal";

// S-11 物件の一覧（/staff/properties）。マニュアル保守担当だけ。一覧の中身はタスク 25 で作る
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
  return (
    <section id="S-11" className="p-6 lg:p-8">
      <div className="flex flex-col gap-5 max-w-[1100px]">
        <h1 className="text-xl font-bold" data-id="S-11.E-01">
          物件とマニュアル
        </h1>
      </div>
    </section>
  );
}
