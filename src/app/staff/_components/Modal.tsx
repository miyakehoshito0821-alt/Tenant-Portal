"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

// 職員画面のモーダル（モックの #modal-root と modalHead。S-10・S-11・S-12 から開く）。
// role="dialog" aria-modal、見出しで名前を付け、開いたら最初の入力（無ければ最初のボタン）にフォーカス。×・背景・Esc で閉じる
export function Modal({
  dataId,
  title,
  onClose,
  children,
}: {
  dataId: string;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = boxRef.current;
    const first =
      box?.querySelector<HTMLElement>("input, select, textarea") ??
      box?.querySelector<HTMLElement>("[data-autofocus]");
    first?.focus();
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div
        ref={boxRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="p-5 flex flex-col gap-4" data-id={dataId}>
          <div className="flex items-start justify-between gap-3">
            <h2 id={titleId} className="text-lg font-bold">
              {title}
            </h2>
            <button
              type="button"
              className="btn-ghost"
              aria-label="閉じる"
              onClick={onClose}
            >
              <X className="size-5" />
            </button>
          </div>
          {children}
        </div>
      </div>
    </>
  );
}
