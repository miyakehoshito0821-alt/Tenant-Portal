import { Suspense } from "react";

import { loginWithPassword } from "@/app/actions/staff-auth";

import { LOGOUT_PARAM } from "../access";
import { StaffLoginForm } from "../_components/StaffLoginForm";

// S-05 職員ログイン（/staff）。職員画面がセッションの期限切れで戻したときは ?logout=idle|limit で E-03 / E-04 を出す
export default function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <main id="S-05">
      <Suspense fallback={null}>
        <LoginGate searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function LoginGate({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const logout = (await searchParams)[LOGOUT_PARAM];
  return (
    <StaffLoginForm
      notice={logout === "idle" || logout === "limit" ? logout : null}
      action={loginWithPassword}
    />
  );
}
