"use client";

import { BookOpen, Info, LoaderCircle, TriangleAlert, X } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import type { RouteErrorBody } from "@/domain/errors";

// S-03 根拠ページの表示（画面設計書 S-03、モック #S-03）。根拠のタブから開くダイアログ。
// 開く側が history.pushState で履歴を 1 つ積み、閉じる（E-04 / Esc / ブラウザの戻る）はどれも
// 履歴を戻して popstate で閉じる。元の画面は下に残るので、スクロール位置とやりとりはそのまま

const IMAGE_ERROR =
  "ページの画像を表示できませんでした。「やりとりに戻る」を押してから、もう一度開いてください。";
const VERSION_DELETED =
  "このページは、マニュアルの差し替えか削除により、表示できなくなりました。いまのマニュアルは「物件とマニュアル」で確かめてください。";

export type PageSource = { versionId: string; page: number; bookName: string };

type View =
  | { state: "loading" }
  | { state: "shown"; url: string }
  | { state: "error" }
  | { state: "deleted" };

export function PageViewer({
  source,
  onClose,
}: {
  source: PageSource;
  onClose: () => void;
}) {
  const router = useRouter();
  const [view, setView] = useState<View>({ state: "loading" });
  const closeButton = useRef<HTMLButtonElement>(null);

  // API-05 で画像を読む。エラーのコードで E-06 / E-07 を出し分けるため <img src> ではなく fetch で読む
  useEffect(() => {
    let cancelled = false;
    let url: string | undefined;
    (async () => {
      try {
        const res = await fetch(
          `/api/page-images/${source.versionId}/${source.page}`,
        );
        if (res.ok) {
          const blob = await res.blob();
          if (cancelled) return;
          url = URL.createObjectURL(blob);
          setView({ state: "shown", url });
          return;
        }
        const body = (await res.json()) as RouteErrorBody;
        if (cancelled) return;
        if (body.error.code === "E-UNAUTHENTICATED") {
          // 入場が無効・失効。読み直すとサーバーが API-02 で S-01（E-04 / E-05）を出す
          router.refresh();
          return;
        }
        setView({
          state: body.error.code === "E-VERSION-DELETED" ? "deleted" : "error",
        });
      } catch {
        if (!cancelled) setView({ state: "error" });
      }
    })();
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [source.versionId, source.page, router]);

  // 開いたら E-04 にフォーカスし、閉じたら元のタブにフォーカスを戻す
  useEffect(() => {
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    closeButton.current?.focus();
    return () => opener?.focus();
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") window.history.back();
    }
    function onPopState(): void {
      onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("popstate", onPopState);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("popstate", onPopState);
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-main-900 flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-labelledby="s03-title"
    >
      <div
        className="flex items-center gap-3 px-4 py-3 text-main-100"
        data-id="S-03.E-01"
      >
        <BookOpen className="size-5 shrink-0" />
        <p id="s03-title" className="flex-1 min-w-0 truncate">
          <span className="text-md font-bold" data-id="S-03.E-02">
            {source.bookName}
          </span>
          {"　"}
          <span className="text-lg font-bold" data-id="S-03.E-03">
            p.{source.page}
          </span>
        </p>
        <button
          ref={closeButton}
          type="button"
          className="btn-secondary btn-sm"
          data-id="S-03.E-04"
          onClick={() => window.history.back()}
        >
          <X className="size-4" />
          やりとりに戻る
        </button>
      </div>
      <div className="flex-1 overflow-auto px-4 pb-6 flex justify-center">
        {view.state === "shown" && (
          <div className="w-full max-w-[640px]">
            {/* blob: URL は最適化できないので unoptimized。幅 1,200px は T-10 の固定値で、高さは縦横比の目安
                （表示の大きさは CSS の w-full h-auto が決め、実際の画像の縦横比で描く） */}
            <Image
              className="w-full h-auto bg-surface"
              data-id="S-03.E-05"
              src={view.url}
              alt={`${source.bookName} ${source.page} ページ`}
              width={1200}
              height={1697}
              unoptimized
            />
          </div>
        )}
        {view.state === "loading" && (
          <div className="self-center text-main-100 flex items-center gap-2">
            <LoaderCircle className="size-5 animate-spin" />
            ページを読み込んでいます
          </div>
        )}
        {view.state === "deleted" && (
          <div className="self-center notice max-w-[420px]" data-id="S-03.E-07">
            <Info className="size-4 shrink-0 mt-0.5" />
            <p>{VERSION_DELETED}</p>
          </div>
        )}
        {view.state === "error" && (
          <div
            className="self-center notice notice-error max-w-[420px]"
            data-id="S-03.E-06"
          >
            <TriangleAlert className="size-4 shrink-0 mt-0.5" />
            <p>{IMAGE_ERROR}</p>
          </div>
        )}
      </div>
    </div>
  );
}
