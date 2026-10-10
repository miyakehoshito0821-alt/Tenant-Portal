"use client";

import { CircleX, Info, TriangleAlert } from "lucide-react";
import { useActionState, useEffect, useRef } from "react";

import { useLocked, withBoldTime } from "@/components/lock";
import type { ActionResult } from "@/domain/errors";

// S-05 職員ログイン（画面設計書 S-05、モック #S-05 の構造と data-id を写す）

type Action = (
  prev: ActionResult<never> | null,
  formData: FormData,
) => Promise<ActionResult<never>>;

// 職員画面がセッションの期限切れで S-05 に戻したときの通知（API-30 の expired_idle / expired_limit）
export type LogoutNotice = "idle" | "limit" | null;

export function StaffLoginForm({
  notice,
  action,
}: {
  notice: LogoutNotice;
  action: Action;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const emailRef = useRef<HTMLInputElement>(null);
  const error = state && !state.ok ? state.error : null;
  const locked = useLocked(
    error?.code === "E-RATE-LIMITED" ? error.details?.until : undefined,
  );

  // エラー時は E-06 にフォーカス（画面設計書 S-05 アクセシビリティ）
  useEffect(() => {
    if (error?.code === "E-CREDENTIALS") emailRef.current?.focus();
  }, [state, error?.code]);

  return (
    <div className="min-h-dvh flex flex-col items-center px-4 pt-16 pb-24">
      <div className="w-full max-w-[400px] flex flex-col gap-6">
        <div>
          <p className="text-sm text-fg-meta" data-id="S-05.E-01">
            テナントポータル 管理
          </p>
          <h1 className="text-xl font-bold" data-id="S-05.E-02">
            職員ログイン
          </h1>
        </div>
        {state === null && notice === "idle" && (
          <div className="notice" data-id="S-05.E-03">
            <Info className="size-4 shrink-0 mt-0.5" />
            <p>
              30
              分間操作がなかったため、ログアウトしました。もう一度ログインしてください。
            </p>
          </div>
        )}
        {state === null && notice === "limit" && (
          <div className="notice" data-id="S-05.E-04">
            <Info className="size-4 shrink-0 mt-0.5" />
            <p>
              ログインから 12
              時間たったため、ログアウトしました。もう一度ログインしてください。
            </p>
          </div>
        )}
        <form
          className="card p-5 flex flex-col gap-4"
          data-id="S-05.E-05"
          action={formAction}
          noValidate
        >
          <div className="field">
            <label className="field-label" htmlFor="s05-mail">
              メールアドレス
            </label>
            <input
              ref={emailRef}
              id="s05-mail"
              name="email"
              className="input"
              type="email"
              autoComplete="username"
              data-id="S-05.E-06"
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="s05-pass">
              パスワード
            </label>
            <input
              id="s05-pass"
              name="password"
              className="input"
              type="password"
              autoComplete="current-password"
              data-id="S-05.E-07"
            />
          </div>
          {error?.code === "E-CREDENTIALS" && (
            <p className="field-error" data-id="S-05.E-08">
              <CircleX className="size-4" />
              {error.message}
            </p>
          )}
          {error?.code === "E-INTERNAL" && (
            <p className="field-error" data-id="S-05.E-11">
              <CircleX className="size-4" />
              {error.message}
            </p>
          )}
          {locked && error && (
            <div className="notice notice-error" data-id="S-05.E-12">
              <TriangleAlert className="size-4 shrink-0 mt-0.5" />
              <p>{withBoldTime(error.message)}</p>
            </div>
          )}
          <button
            className="btn-primary w-full"
            type="submit"
            data-id="S-05.E-09"
            disabled={pending || locked}
          >
            次へ
          </button>
        </form>
        <p className="text-sm text-fg-meta" data-id="S-05.E-10">
          パスワードが分からないとき、認証アプリを入れたスマホを替えたときは、システムの運用担当に連絡してください。
        </p>
      </div>
    </div>
  );
}
