"use client";

import {
  Building2,
  CircleHelp,
  FlaskConical,
  Inbox,
  LogOut,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { STAFF_PATHS } from "../paths";

// 職員の左サイドメニュー C.E-02〜C.E-11（画面設計書「共通レイアウト」、モックの #staff-shell）。
// メニューは権限で出し分け、開いている画面のメニューに aria-current="page" を付ける

type Staff = { name: string; isInquiry: boolean; isMaintainer: boolean };

function NavItem({
  href,
  dataId,
  icon: Icon,
  label,
  pathname,
}: {
  href: string;
  dataId: string;
  icon: LucideIcon;
  label: string;
  pathname: string;
}) {
  // 一覧から開く詳細（S-08 は /staff/handoffs/{id}、S-12 は /staff/properties/{id}）でも選択中にする
  const current = pathname === href || pathname.startsWith(`${href}/`);
  return (
    <Link
      className="nav-item"
      href={href}
      data-id={dataId}
      aria-current={current ? "page" : undefined}
    >
      <Icon className="size-4" />
      {label}
    </Link>
  );
}

export function StaffNav({
  staff,
  logout,
}: {
  staff: Staff;
  // API-12。サーバーで Cookie を消して S-05 へ
  logout: () => Promise<void>;
}) {
  const pathname = usePathname();
  const roles = [
    staff.isInquiry ? "問い合わせ担当" : null,
    staff.isMaintainer ? "マニュアル保守担当" : null,
  ].filter(Boolean);

  return (
    <aside
      className="bg-main-900 text-main-100 md:w-60 md:min-h-dvh md:sticky md:top-0 md:self-start shrink-0 flex flex-col"
      data-id="C.E-02"
    >
      <div className="px-4 py-4 border-b border-main-700">
        <p className="text-md font-bold text-surface" data-id="C.E-03">
          テナントポータル 管理
        </p>
        <p className="text-xs mt-2" data-id="C.E-04">
          {staff.name}
        </p>
        <p className="text-xs text-main-300" data-id="C.E-05">
          {roles.join(" ／ ")}
        </p>
      </div>
      <nav
        className="p-3 flex md:flex-col gap-1 overflow-x-auto"
        aria-label="メニュー"
      >
        {staff.isInquiry && (
          <>
            <p className="hidden md:block text-xs text-main-300 px-3 pt-2 pb-1">
              問い合わせ対応
            </p>
            <NavItem
              href={STAFF_PATHS["S-07"]}
              dataId="C.E-06"
              icon={Inbox}
              label="引き継ぎ"
              pathname={pathname}
            />
            <NavItem
              href={STAFF_PATHS["S-09"]}
              dataId="C.E-07"
              icon={CircleHelp}
              label="答えられなかった質問"
              pathname={pathname}
            />
            <NavItem
              href={STAFF_PATHS["S-10"]}
              dataId="C.E-08"
              icon={Users}
              label="テナント"
              pathname={pathname}
            />
          </>
        )}
        {staff.isMaintainer && (
          <>
            <p className="hidden md:block text-xs text-main-300 px-3 pt-4 pb-1">
              マニュアル
            </p>
            <NavItem
              href={STAFF_PATHS["S-11"]}
              dataId="C.E-09"
              icon={Building2}
              label="物件とマニュアル"
              pathname={pathname}
            />
            <NavItem
              href={STAFF_PATHS["S-13"]}
              dataId="C.E-10"
              icon={FlaskConical}
              label="試し質問"
              pathname={pathname}
            />
          </>
        )}
      </nav>
      <form
        className="mt-auto p-3 border-t border-main-700 hidden md:block"
        action={logout}
      >
        <button className="nav-item w-full" type="submit" data-id="C.E-11">
          <LogOut className="size-4" />
          ログアウト
        </button>
      </form>
    </aside>
  );
}
