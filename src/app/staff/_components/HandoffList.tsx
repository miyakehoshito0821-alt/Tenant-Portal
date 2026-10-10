"use client";

import { CircleX, Inbox, Info, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { formatJstDateTime } from "@/domain/datetime";
import type { ActionResult } from "@/domain/errors";
import type { PropertyOption } from "@/domain/repositories/properties";
import type { HandoffList as HandoffListData } from "@/domain/services/handoff-list";

import {
  STAFF_PATHS,
  handoffQuery,
  type HandoffFilters as Filters,
} from "../paths";

// S-07 引き継ぎの一覧（画面設計書 S-07、モック #S-07）。絞り込みは URL のクエリ（property / from / to）で持ち、
// 変えたらその場で読み込み直す（ボタンなし）

export function HandoffList({
  options,
  filters,
  result,
}: {
  options: PropertyOption[];
  filters: Filters;
  // API-13 の結果
  result: ActionResult<HandoffListData>;
}) {
  const router = useRouter();
  const [loading, startTransition] = useTransition();

  function reload(next: Filters): void {
    startTransition(() => {
      router.replace(`${STAFF_PATHS["S-07"]}${handoffQuery(next)}`);
    });
  }

  function open(id: string): void {
    router.push(`${STAFF_PATHS["S-07"]}/${id}${handoffQuery(filters)}`);
  }

  const data = result.ok ? result.data : null;

  return (
    <section id="S-07" className="p-6 lg:p-8">
      <div className="flex flex-col gap-5 max-w-[1100px]">
        <h1 className="text-xl font-bold" data-id="S-07.E-01">
          引き継ぎ
        </h1>
        <p
          className="text-sm text-fg-muted flex items-center gap-1"
          data-id="S-07.E-11"
        >
          <Info className="size-4 shrink-0" />
          対応状況はこのポータルでは管理しません。テナントへの返答は電話・メールで行ってください。
        </p>
        <div className="flex flex-wrap gap-3 items-end" data-id="S-07.E-02">
          <div className="field">
            <label className="field-label" htmlFor="s07-prop">
              物件
            </label>
            <select
              id="s07-prop"
              className="input min-w-56"
              data-id="S-07.E-03"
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
            <label className="field-label" htmlFor="s07-from">
              期間
            </label>
            <div className="flex items-center gap-2">
              <input
                id="s07-from"
                type="date"
                className="input"
                data-id="S-07.E-04"
                value={filters.from ?? ""}
                onChange={(e) => reload({ ...filters, from: e.target.value })}
              />
              <span>〜</span>
              <input
                type="date"
                className="input"
                aria-label="期間の終了日"
                data-id="S-07.E-05"
                value={filters.to ?? ""}
                onChange={(e) => reload({ ...filters, to: e.target.value })}
              />
            </div>
          </div>
          <button
            type="button"
            className="btn-ghost"
            data-id="S-07.E-06"
            onClick={() => reload({})}
          >
            条件を外す
          </button>
        </div>
        {data?.rangeError && (
          <p className="field-error" data-id="S-07.E-12">
            <CircleX className="size-4" />
            期間の開始日は、終了日より前にしてください
          </p>
        )}
        {loading ? (
          // 読込中: 表の位置に灰色の帯 3 本
          <div className="card p-6 flex flex-col gap-3">
            <div className="h-4 bg-main-100 rounded-ui w-1/2" />
            <div className="h-4 bg-main-100 rounded-ui" />
            <div className="h-4 bg-main-100 rounded-ui" />
          </div>
        ) : !data ? (
          <div className="notice notice-error" data-id="S-07.E-10">
            <TriangleAlert className="size-4 shrink-0 mt-0.5" />
            <p>
              引き継ぎを読み込めませんでした。時間をおいて、ページを読み込み直してください。
            </p>
          </div>
        ) : (
          <>
            <p className="text-sm text-fg-meta" data-id="S-07.E-07">
              {data.items.length} 件（新しい順）
            </p>
            {data.capped && (
              <p className="notice" data-id="S-07.E-13">
                <Info className="size-4 shrink-0 mt-0.5" />
                新しい 200
                件を表示しています。古いものは期間で絞り込んでください。
              </p>
            )}
            {data.items.length > 0 ? (
              <div className="card overflow-x-auto">
                <table className="list-table" data-id="S-07.E-08">
                  <thead>
                    <tr>
                      <th>日時</th>
                      <th>物件</th>
                      <th>テナント</th>
                      <th>最初の質問</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((item) => (
                      <tr
                        key={item.id}
                        className="clickable"
                        tabIndex={0}
                        onClick={() => open(item.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") open(item.id);
                        }}
                      >
                        <td className="whitespace-nowrap">
                          {formatJstDateTime(item.createdAt)}
                        </td>
                        <td>{item.propertyName}</td>
                        <td>{item.tenantName}</td>
                        <td>{item.firstQuestion}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div
                className="card p-8 text-center flex flex-col items-center gap-2"
                data-id="S-07.E-09"
              >
                <Inbox className="size-6 text-main-500" />
                <p className="font-bold">条件に合う引き継ぎはありません</p>
                <p className="text-sm text-fg-muted">
                  物件や期間を変えてください。
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
