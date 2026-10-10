"use client";

import {
  ChevronRight,
  CircleHelp,
  CircleX,
  Download,
  Info,
  TriangleAlert,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useState, useTransition } from "react";

import { formatJstDateTime } from "@/domain/datetime";
import type { ActionResult } from "@/domain/errors";
import type { PropertyOption } from "@/domain/repositories/properties";
import type { UnansweredKind } from "@/domain/repositories/questions";
import type { UnansweredList as UnansweredListData } from "@/domain/services/unanswered";

import { STAFF_PATHS, unansweredQuery, type UnansweredFilters } from "../paths";

// S-09 答えられなかった質問（画面設計書 S-09、モック #S-09）。絞り込みは URL のクエリで持ち、変えたらその場で読み込み直す

const KINDS: { value: UnansweredKind; label: string }[] = [
  { value: "no_evidence", label: "根拠なし" },
  { value: "unresolved", label: "解決しなかった" },
  { value: "handed_off", label: "引き継がれた" },
];
const CSV_FAILED = "CSV を書き出せませんでした。もう一度お試しください。";

function selectedKinds(kinds: string | undefined): UnansweredKind[] {
  if (kinds === undefined) return KINDS.map((k) => k.value);
  const parts = kinds.split(",");
  return KINDS.map((k) => k.value).filter((k) => parts.includes(k));
}

export function UnansweredList({
  options,
  filters,
  result,
}: {
  options: PropertyOption[];
  filters: UnansweredFilters;
  // API-15 の結果
  result: ActionResult<UnansweredListData>;
}) {
  const router = useRouter();
  const [loading, startTransition] = useTransition();
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [csvFailed, setCsvFailed] = useState(false);
  const kinds = selectedKinds(filters.kinds);

  function reload(next: UnansweredFilters): void {
    setCsvFailed(false);
    startTransition(() => {
      router.replace(`${STAFF_PATHS["S-09"]}${unansweredQuery(next)}`);
    });
  }

  function toggleKind(kind: UnansweredKind): void {
    const next = kinds.includes(kind)
      ? kinds.filter((k) => k !== kind)
      : KINDS.map((k) => k.value).filter(
          (k) => k === kind || kinds.includes(k),
        );
    // 3 つとも選んだら kinds を付けない（省略は 3 つすべて）
    reload({
      ...filters,
      kinds: next.length === KINDS.length ? undefined : next.join(","),
    });
  }

  function toggleRow(id: string): void {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // API-16。いまの絞り込みで CSV を取り、ダウンロードさせる。失敗は E-16（一覧はそのまま）
  async function downloadCsv(): Promise<void> {
    setCsvFailed(false);
    try {
      const res = await fetch(
        `/api/unanswered-questions.csv${unansweredQuery(filters)}`,
      );
      if (res.status === 401) {
        // ログインが切れた。読み直すとガードが S-05 へ移す
        router.refresh();
        return;
      }
      if (!res.ok) throw new Error(`CSV の取得に失敗しました: ${res.status}`);
      const filename =
        /filename="([^"]+)"/.exec(
          res.headers.get("Content-Disposition") ?? "",
        )?.[1] ?? "unanswered.csv";
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setCsvFailed(true);
    }
  }

  const data = result.ok ? result.data : null;
  const hasRows = !loading && data !== null && data.items.length > 0;

  return (
    <section id="S-09" className="p-6 lg:p-8">
      <div className="flex flex-col gap-5 max-w-[1100px]">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h1 className="text-xl font-bold" data-id="S-09.E-01">
            答えられなかった質問
          </h1>
          {hasRows && (
            <button
              type="button"
              className="btn-primary"
              data-id="S-09.E-02"
              onClick={() => void downloadCsv()}
            >
              <Download className="size-4" />
              CSV で書き出す
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-3 items-end" data-id="S-09.E-03">
          <div className="field">
            <label className="field-label" htmlFor="s09-prop">
              物件
            </label>
            <select
              id="s09-prop"
              className="input min-w-56"
              data-id="S-09.E-04"
              value={filters.property ?? ""}
              onChange={(e) => reload({ ...filters, property: e.target.value })}
            >
              <option value="">すべての物件</option>
              {options.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.status === "inactive" ? `${p.name}（無効）` : p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="s09-from">
              期間
            </label>
            <div className="flex items-center gap-2">
              <input
                id="s09-from"
                type="date"
                className="input"
                data-id="S-09.E-05"
                value={filters.from ?? ""}
                onChange={(e) => reload({ ...filters, from: e.target.value })}
              />
              <span>〜</span>
              <input
                type="date"
                className="input"
                aria-label="期間の終了日"
                data-id="S-09.E-06"
                value={filters.to ?? ""}
                onChange={(e) => reload({ ...filters, to: e.target.value })}
              />
            </div>
          </div>
          <fieldset className="field" data-id="S-09.E-07">
            <legend className="field-label mb-1">種類</legend>
            <div className="flex gap-2 flex-wrap">
              {KINDS.map((kind) => (
                <label
                  key={kind.value}
                  className="card px-3 min-h-[44px] flex items-center gap-2 text-sm cursor-pointer"
                >
                  <input
                    type="checkbox"
                    value={kind.value}
                    checked={kinds.includes(kind.value)}
                    onChange={() => toggleKind(kind.value)}
                  />
                  {kind.label}
                </label>
              ))}
            </div>
          </fieldset>
          <button
            type="button"
            className="btn-ghost"
            data-id="S-09.E-08"
            onClick={() => reload({})}
          >
            条件を外す
          </button>
        </div>
        <dl
          className="grid sm:grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-xs text-fg-muted card p-3"
          data-id="S-09.E-13"
        >
          <dt className="font-bold">根拠なし</dt>
          <dd>
            マニュアルに当たる記載が見つからなかった質問と、安全制約で断った質問。回答した時点で自動で付きます。
          </dd>
          <dt className="font-bold">解決しなかった</dt>
          <dd>
            テナントが回答に「解決しなかった」を押した質問。押した時点で自動で付きます。
          </dd>
          <dt className="font-bold">引き継がれた</dt>
          <dd>
            テナントが「管理会社につなぐ」で引き継いだやりとりのうち、上の 2
            つに当たる質問。引き継いだ時点で自動で付きます。
          </dd>
        </dl>
        {data?.rangeError && (
          <p className="field-error" data-id="S-09.E-15">
            <CircleX className="size-4" />
            期間の開始日は、終了日より前にしてください
          </p>
        )}
        {csvFailed && (
          <p className="field-error justify-end" data-id="S-09.E-16">
            <CircleX className="size-4" />
            {CSV_FAILED}
          </p>
        )}
        {loading ? (
          // 読込中: 表の位置に灰色の帯
          <div className="card p-6 flex flex-col gap-3">
            <div className="h-4 bg-main-100 rounded-ui w-1/2" />
            <div className="h-4 bg-main-100 rounded-ui" />
            <div className="h-4 bg-main-100 rounded-ui" />
          </div>
        ) : !data ? (
          <div className="notice notice-error" data-id="S-09.E-12">
            <TriangleAlert className="size-4 shrink-0 mt-0.5" />
            <p>
              質問の一覧を読み込めませんでした。時間をおいて、ページを読み込み直してください。
            </p>
          </div>
        ) : (
          <>
            <p className="text-sm text-fg-meta" data-id="S-09.E-09">
              {data.items.length}{" "}
              件（新しい順）。行を押すと回答と根拠を表示します。CSV
              には連絡先を含めません。
            </p>
            {data.capped && (
              <p className="notice" data-id="S-09.E-17">
                <Info className="size-4 shrink-0 mt-0.5" />
                新しい 200 件を表示しています。CSV
                にはこの条件に合う全件が入ります。古いものは期間で絞り込んでください。
              </p>
            )}
            {data.items.length > 0 ? (
              <div className="card overflow-x-auto">
                <table className="list-table" data-id="S-09.E-10">
                  <thead>
                    <tr>
                      <th>日時</th>
                      <th>物件</th>
                      <th>テナント</th>
                      <th>質問</th>
                      <th>種類</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((item) => {
                      const open = expanded.has(item.id);
                      return (
                        <Fragment key={item.id}>
                          <tr
                            className="clickable"
                            tabIndex={0}
                            aria-expanded={open}
                            onClick={() => toggleRow(item.id)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") toggleRow(item.id);
                            }}
                          >
                            <td className="whitespace-nowrap">
                              {formatJstDateTime(item.createdAt)}
                            </td>
                            <td>{item.propertyName}</td>
                            <td>{item.tenantName}</td>
                            <td>{item.question}</td>
                            <td>
                              <div className="flex flex-wrap gap-1">
                                {item.kinds.map((kind) => (
                                  <span
                                    key={kind}
                                    className={`badge ${kind === "handed_off" ? "badge-ok" : "badge-busy"}`}
                                  >
                                    {KINDS.find((k) => k.value === kind)?.label}
                                  </span>
                                ))}
                              </div>
                            </td>
                          </tr>
                          {open && (
                            <tr>
                              <td />
                              <td colSpan={4} className="bg-main-100">
                                <p className="text-xs text-fg-meta">回答</p>
                                <p>{item.answer}</p>
                                <p className="text-xs text-fg-meta mt-2">
                                  根拠
                                </p>
                                <p>{item.sources || "—"}</p>
                                {item.handoffId && (
                                  <Link
                                    className="btn-ghost mt-2 -ml-2"
                                    href={`${STAFF_PATHS["S-07"]}/${item.handoffId}`}
                                    data-id="S-09.E-14"
                                  >
                                    <ChevronRight className="size-4" />
                                    引き継ぎの詳細を見る
                                  </Link>
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div
                className="card p-8 text-center flex flex-col items-center gap-2"
                data-id="S-09.E-11"
              >
                <CircleHelp className="size-6 text-main-500" />
                <p className="font-bold">条件に合う質問はありません</p>
                <p className="text-sm text-fg-muted">
                  物件・期間・種類を変えてください。
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
