"use client";

import { CircleX, Info, LoaderCircle, TriangleAlert } from "lucide-react";
import { useActionState, useEffect, useId, useRef, useState } from "react";

import type { ActionResult } from "@/domain/errors";

// S-01 テナントコードの入力（画面設計書 S-01、モック #S-01 の構造と data-id を写す）

type Action = (
  prev: ActionResult<never> | null,
  formData: FormData,
) => Promise<ActionResult<never>>;

// API-02 の結果（none / expired / revoked）と、API-02 自体の失敗（error）
export type EntryStatus = "none" | "expired" | "revoked" | "error";

export function TenantCodeForm({
  initialStatus,
  action,
}: {
  initialStatus: EntryStatus;
  action: Action;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const errorId = useId();

  const error = state && !state.ok ? state.error : null;
  const codeInvalid = error?.code === "E-CODE-INVALID";
  const connectionError =
    error?.code === "E-INTERNAL" ||
    (state === null && initialStatus === "error");

  // 受付停止は解除時刻まで。過ぎたら E-10 を下げて E-11 を押せるようにする
  const lockUntil =
    error?.code === "E-RATE-LIMITED" ? error.details?.until : undefined;
  const [unlockedUntil, setUnlockedUntil] = useState<string | null>(null);
  useEffect(() => {
    if (!lockUntil) return;
    const timer = setTimeout(
      () => setUnlockedUntil(lockUntil),
      Math.max(new Date(lockUntil).getTime() - Date.now(), 0),
    );
    return () => clearTimeout(timer);
  }, [lockUntil]);
  const locked = lockUntil !== undefined && unlockedUntil !== lockUntil;

  // エラー時は E-07 にフォーカスを戻す（画面設計書 S-01 アクセシビリティ）
  useEffect(() => {
    if (codeInvalid) inputRef.current?.focus();
  }, [state, codeInvalid]);

  return (
    <div className="min-h-dvh flex flex-col items-center px-4 pt-12 pb-24">
      <div className="w-full max-w-[420px] flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <p className="text-sm text-fg-meta" data-id="S-01.E-01">
            テナントポータル
          </p>
          <h1 className="text-xl font-bold" data-id="S-01.E-02">
            入居ビルのマニュアルに、
            <br />
            質問で答えます
          </h1>
          <p className="text-md text-fg-muted" data-id="S-01.E-03">
            はじめに、入居時の書類に記載されている「テナントコード」を入力してください。このブラウザでは
            90 日間、入力を省けます。
          </p>
        </div>

        {state === null && initialStatus === "expired" && (
          <div className="notice" data-id="S-01.E-04">
            <Info className="size-4 shrink-0 mt-0.5" />
            <p>
              前回の入力から 90
              日が過ぎたため、テナントコードをもう一度入力してください。
            </p>
          </div>
        )}
        {state === null && initialStatus === "revoked" && (
          <div className="notice" data-id="S-01.E-05">
            <Info className="size-4 shrink-0 mt-0.5" />
            <p>
              このブラウザに保存されていたテナントコードは使えなくなりました。新しいテナントコードを入力してください。
            </p>
          </div>
        )}

        <form
          className="card p-5 flex flex-col gap-4"
          data-id="S-01.E-06"
          action={formAction}
          noValidate
        >
          <div className="field">
            <label className="field-label" htmlFor="s01-code">
              テナントコード
            </label>
            <input
              ref={inputRef}
              id="s01-code"
              name="code"
              className="input tracking-widest"
              data-id="S-01.E-07"
              autoComplete="off"
              inputMode="text"
              aria-describedby={codeInvalid ? `${hintId} ${errorId}` : hintId}
              aria-invalid={codeInvalid ? true : undefined}
            />
            <p id={hintId} className="text-xs text-fg-meta" data-id="S-01.E-08">
              英数字 12 文字。ハイフンはあってもなくてもかまいません。
            </p>
            {codeInvalid && (
              <p id={errorId} className="field-error" data-id="S-01.E-09">
                <CircleX className="size-4" />
                {error.message}
              </p>
            )}
            {connectionError && (
              <p className="field-error" data-id="S-01.E-13">
                <CircleX className="size-4" />
                接続できませんでした。通信状況を確かめて、もう一度お試しください。
              </p>
            )}
          </div>
          {locked && error && (
            <div className="notice notice-error" data-id="S-01.E-10">
              <TriangleAlert className="size-4 shrink-0 mt-0.5" />
              <p>{withBoldTime(error.message)}</p>
            </div>
          )}
          <button
            className="btn-primary w-full"
            type="submit"
            data-id="S-01.E-11"
            disabled={pending || locked}
          >
            {pending ? (
              <>
                <LoaderCircle className="size-4 animate-spin" />
                確認しています
              </>
            ) : (
              "入る"
            )}
          </button>
        </form>

        <p className="text-sm text-fg-meta" data-id="S-01.E-12">
          テナントコードが分からないときは、ビルの管理会社にお問い合わせください。
        </p>
      </div>
    </div>
  );
}

// S-01.E-10 の {HH:MM} をモックどおり太字にする（文言はサーバーのエラー定義のまま）
function withBoldTime(message: string) {
  return message
    .split(/(\d{1,2}:\d{2})/)
    .map((part, i) => (i % 2 === 1 ? <b key={i}>{part}</b> : part));
}
