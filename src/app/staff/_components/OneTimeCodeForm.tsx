"use client";

import { ChevronLeft, CircleX, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";

import { useLocked, withBoldTime } from "@/components/lock";
import type { ActionResult } from "@/domain/errors";

import { STAFF_PATHS } from "../paths";

// S-06 ワンタイムコード（画面設計書 S-06、モック #S-06 の構造と data-id を写す）

type Action = (
  prev: ActionResult<never> | null,
  formData: FormData,
) => Promise<ActionResult<never>>;

export function OneTimeCodeForm({ action }: { action: Action }) {
  const [state, formAction, pending] = useActionState(action, null);
  const error = state && !state.ok ? state.error : null;
  const locked = useLocked(
    error?.code === "E-RATE-LIMITED" ? error.details?.until : undefined,
  );

  return (
    <div className="min-h-dvh flex flex-col items-center px-4 pt-16 pb-24">
      <div className="w-full max-w-[400px] flex flex-col gap-6">
        <div>
          <p className="text-sm text-fg-meta">テナントポータル 管理</p>
          <h1 className="text-xl font-bold" data-id="S-06.E-01">
            ワンタイムコード
          </h1>
        </div>
        <form
          className="card p-5 flex flex-col gap-4"
          data-id="S-06.E-02"
          action={formAction}
          noValidate
        >
          <p className="text-sm text-fg-muted" data-id="S-06.E-03">
            認証アプリに表示されている 6 桁のコードを入力してください。
          </p>
          <div className="field">
            <label className="field-label" htmlFor="s06-otp">
              ワンタイムコード
            </label>
            {/* 開いたら E-04 にフォーカス（画面設計書 S-06 アクセシビリティ） */}
            <input
              id="s06-otp"
              name="code"
              className="input text-lg tracking-[0.4em]"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
              data-id="S-06.E-04"
            />
            {error?.code === "E-CREDENTIALS" && (
              <p className="field-error" data-id="S-06.E-05">
                <CircleX className="size-4" />
                {error.message}
              </p>
            )}
            {error?.code === "E-INTERNAL" && (
              <p className="field-error" data-id="S-06.E-08">
                <CircleX className="size-4" />
                {error.message}
              </p>
            )}
          </div>
          {locked && error && (
            <div className="notice notice-error" data-id="S-06.E-09">
              <TriangleAlert className="size-4 shrink-0 mt-0.5" />
              <p>{withBoldTime(error.message)}</p>
            </div>
          )}
          <button
            className="btn-primary w-full"
            type="submit"
            data-id="S-06.E-06"
            disabled={pending || locked}
          >
            ログイン
          </button>
          <Link
            className="btn-ghost self-start"
            href={STAFF_PATHS["S-05"]}
            data-id="S-06.E-07"
          >
            <ChevronLeft className="size-4" />
            メールアドレスの入力に戻る
          </Link>
        </form>
      </div>
    </div>
  );
}
