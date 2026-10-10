"use client";

import { CircleX, TriangleAlert } from "lucide-react";
import { useActionState } from "react";

import { useLocked, withBoldTime } from "@/components/lock";
import type { ActionResult } from "@/domain/errors";

// S-14 認証アプリの登録（画面設計書 S-14、モック #S-14 の構造と data-id を写す）

type Action = (
  prev: ActionResult<never> | null,
  formData: FormData,
) => Promise<ActionResult<never>>;

export function TotpEnrollmentForm({
  enrollment,
  action,
}: {
  // API-10 の結果。null は登録の準備ができなかったとき（E-11）
  enrollment: { qrSvg: string; manualKey: string } | null;
  action: Action;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const error = state && !state.ok ? state.error : null;
  const locked = useLocked(
    error?.code === "E-RATE-LIMITED" ? error.details?.until : undefined,
  );

  return (
    <div className="min-h-dvh flex flex-col items-center px-4 pt-16 pb-24">
      <div className="w-full max-w-[440px] flex flex-col gap-6">
        <div>
          <p className="text-sm text-fg-meta">テナントポータル 管理</p>
          <h1 className="text-xl font-bold" data-id="S-14.E-01">
            認証アプリの登録
          </h1>
          <p className="text-sm text-fg-muted mt-2" data-id="S-14.E-02">
            はじめてのログインです。ログインのたびに使うワンタイムコードを受け取るため、スマホの認証アプリにこのポータルを登録してください。登録は最初の
            1 回だけです。
          </p>
        </div>
        <form
          className="card p-5 flex flex-col gap-5"
          data-id="S-14.E-03"
          action={formAction}
          noValidate
        >
          <div className="flex flex-col gap-1">
            <p className="field-label">1. 認証アプリを用意する</p>
            <p className="text-sm text-fg-muted" data-id="S-14.E-04">
              Google Authenticator、Microsoft Authenticator
              など、ワンタイムコードを表示するアプリをスマホに入れてください。
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <p className="field-label">2. QR コードを読み取る</p>
            {enrollment ? (
              <>
                {/* SVG はサーバー（API-10）が qrcode で作ったもの。利用者の入力を含まない */}
                <div
                  className="self-center size-44 bg-surface border border-main-300 p-3 [&>svg]:size-full"
                  role="img"
                  aria-label="登録用の QR コード"
                  data-id="S-14.E-05"
                  dangerouslySetInnerHTML={{ __html: enrollment.qrSvg }}
                />
                <p className="text-xs text-fg-meta" data-id="S-14.E-06">
                  読み取れないときは、アプリでこのキーを入力してください:{" "}
                  <b className="tracking-widest text-fg">
                    {enrollment.manualKey}
                  </b>
                </p>
              </>
            ) : (
              <p className="notice notice-error" data-id="S-14.E-11">
                <TriangleAlert className="size-4 shrink-0 mt-0.5" />
                登録の準備ができませんでした。ページを読み込み直してください。
              </p>
            )}
          </div>
          <div className="field">
            <label className="field-label" htmlFor="s14-otp">
              3. アプリに表示された 6 桁のコード
            </label>
            <input
              id="s14-otp"
              name="code"
              className="input text-lg tracking-[0.4em]"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              data-id="S-14.E-07"
            />
            {error?.code === "E-CREDENTIALS" && (
              <p className="field-error" data-id="S-14.E-08">
                <CircleX className="size-4" />
                {error.message}
              </p>
            )}
            {error?.code === "E-INTERNAL" && (
              <p className="field-error" data-id="S-14.E-10">
                <CircleX className="size-4" />
                {error.message}
              </p>
            )}
          </div>
          {locked && error && (
            <div className="notice notice-error" data-id="S-14.E-12">
              <TriangleAlert className="size-4 shrink-0 mt-0.5" />
              <p>{withBoldTime(error.message)}</p>
            </div>
          )}
          <button
            className="btn-primary w-full"
            type="submit"
            data-id="S-14.E-09"
            disabled={pending || locked}
          >
            登録してログイン
          </button>
        </form>
      </div>
    </div>
  );
}
