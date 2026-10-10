import { Suspense } from "react";

import { Forbidden } from "../../_components/Forbidden";
import { requireStaff } from "../../dal";

// S-07 引き継ぎの一覧（/staff/handoffs）。問い合わせ担当だけ。一覧の中身はタスク 23 で作る
export default function Page() {
  return (
    <Suspense fallback={null}>
      <HandoffsGate />
    </Suspense>
  );
}

async function HandoffsGate() {
  const access = await requireStaff("inquiry");
  if (access.kind === "forbidden") {
    return <Forbidden role={access.role} home={access.home} />;
  }
  return (
    <section id="S-07" className="p-6 lg:p-8">
      <div className="flex flex-col gap-5 max-w-[1100px]">
        <h1 className="text-xl font-bold" data-id="S-07.E-01">
          引き継ぎ
        </h1>
      </div>
    </section>
  );
}
