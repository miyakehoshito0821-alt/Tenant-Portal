import { Suspense } from "react";

import { logout } from "@/app/actions/staff-auth";

import { StaffNav } from "../_components/StaffNav";
import { currentStaff } from "../dal";

// 職員画面の共通レイアウト（C.E-02〜C.E-11）。左メニューは API-30 の名前と権限で出し分ける。
// ログインの確かめ（ガード）は各画面の requireStaff が行う
export default function ConsoleLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="min-h-dvh md:flex">
      <Suspense fallback={null}>
        <Sidebar />
      </Suspense>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}

async function Sidebar() {
  const entry = await currentStaff();
  if (!entry.ok || entry.data.status !== "active") return null;
  return <StaffNav staff={entry.data.staff} logout={logout} />;
}
