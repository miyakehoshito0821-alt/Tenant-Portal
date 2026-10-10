import { z } from "zod";

import { MESSAGES, type ActionResult } from "@/domain/errors";
import {
  listUnansweredRows,
  type UnansweredKind,
  type UnansweredRow,
} from "@/domain/repositories/questions";
import { newRequestId } from "@/domain/request-id";

import { recordError } from "./error-events";
import { authorizeStaff } from "./staff-auth";

// F-07 答えられなかった質問（API-15・API-16）。問い合わせ担当だけ

const LIST_LIMIT = 200; // API-15 の手順 3・4
// API-16 は件数の上限なし。PostgREST の 1 回の上限（Supabase の既定 1,000 行）より少ない件数ずつ読む
const PAGE_SIZE = 500;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
export const UNANSWERED_KINDS: UnansweredKind[] = [
  "no_evidence",
  "unresolved",
  "handed_off",
];

export type UnansweredFilters = {
  property?: string;
  from?: string;
  to?: string;
  // カンマ区切り。省略は 3 つすべて、空文字は 0 件
  kinds?: string;
};

export type UnansweredItem = {
  id: string;
  createdAt: Date;
  propertyName: string;
  tenantName: string;
  question: string;
  // 当たる種類すべて（R-07-2）
  kinds: UnansweredKind[];
  // 根拠なしは「（回答なし）」、断りは「（断り）」
  answer: string;
  // 「冊名 p.ページ」を「、」でつなぐ。無ければ空
  sources: string;
  handoffId: string | null;
};

export type UnansweredList = {
  items: UnansweredItem[];
  capped: boolean;
  rangeError: boolean;
};

// 日本時間の日付（YYYY-MM-DD）の 0:00。形が違えば undefined（条件なしとして扱う）
function jstStartOfDay(value: string | undefined): Date | undefined {
  if (!value || !DATE.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00+09:00`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

type Condition =
  | { rangeError: true }
  | {
      rangeError: false;
      kinds: UnansweredKind[];
      propertyId?: string;
      from?: Date;
      until?: Date;
    };

// API-15 の手順 2・3 の条件。期間は日本時間の日付で区切る
function toCondition(filters: UnansweredFilters): Condition {
  const from = jstStartOfDay(filters.from);
  const to = jstStartOfDay(filters.to);
  if (from && to && from > to) return { rangeError: true };
  const kinds =
    filters.kinds === undefined
      ? UNANSWERED_KINDS
      : UNANSWERED_KINDS.filter((kind) =>
          filters.kinds?.split(",").includes(kind),
        );
  const propertyId = z.uuid().safeParse(filters.property);
  return {
    rangeError: false,
    kinds,
    propertyId: propertyId.success ? propertyId.data : undefined,
    from,
    until: to ? new Date(to.getTime() + DAY_MS) : undefined,
  };
}

function toItem(row: UnansweredRow): UnansweredItem {
  const kinds: UnansweredKind[] = [];
  if (row.result === "no_evidence" || row.result === "refused") {
    kinds.push("no_evidence");
  }
  if (row.unresolved) kinds.push("unresolved");
  if (row.handoffId) kinds.push("handed_off");
  return {
    id: row.id,
    createdAt: row.createdAt,
    propertyName: row.propertyName,
    tenantName: row.tenantName,
    question: row.body,
    kinds,
    answer:
      row.result === "refused"
        ? "（断り）"
        : row.result === "answered"
          ? (row.answer ?? "")
          : "（回答なし）",
    sources: row.sources.map((s) => `${s.bookName} p.${s.page}`).join("、"),
    handoffId: row.handoffId,
  };
}

// API-15 答えられなかった質問の一覧（S-09 の Server Component。絞り込みは URL のクエリ）
export async function listUnansweredQuestions(
  token: string | undefined,
  filters: UnansweredFilters,
  deps: { now: Date },
): Promise<ActionResult<UnansweredList>> {
  // 手順 1
  const staff = await authorizeStaff(token, "inquiry", deps);
  if (!staff.ok) return staff;
  // 手順 2
  const condition = toCondition(filters);
  if (condition.rangeError) {
    return { ok: true, data: { items: [], capped: false, rangeError: true } };
  }
  if (condition.kinds.length === 0) {
    return { ok: true, data: { items: [], capped: false, rangeError: false } };
  }
  try {
    // 手順 3・4
    const rows = await listUnansweredRows({
      ...condition,
      offset: 0,
      limit: LIST_LIMIT + 1,
    });
    return {
      ok: true,
      data: {
        items: rows.slice(0, LIST_LIMIT).map(toItem),
        capped: rows.length > LIST_LIMIT,
        rangeError: false,
      },
    };
  } catch (error) {
    await recordError({
      requestId: newRequestId(),
      operation: "API-15",
      code: "E-INTERNAL",
      error,
    });
    return {
      ok: false,
      error: { code: "E-INTERNAL", message: MESSAGES["S-09.E-12"] },
    };
  }
}

// API-16 の手順 2。API-15 と同じ条件・同じ順で、件数の上限なし（期間が逆・種類なしは 0 件）
export async function listAllUnansweredQuestions(
  token: string | undefined,
  filters: UnansweredFilters,
  deps: { now: Date },
): Promise<ActionResult<UnansweredItem[]>> {
  const staff = await authorizeStaff(token, "inquiry", deps);
  if (!staff.ok) return staff;
  const condition = toCondition(filters);
  if (condition.rangeError || condition.kinds.length === 0) {
    return { ok: true, data: [] };
  }
  try {
    const items: UnansweredItem[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const rows = await listUnansweredRows({
        ...condition,
        offset,
        limit: PAGE_SIZE,
      });
      items.push(...rows.map(toItem));
      if (rows.length < PAGE_SIZE) break;
    }
    return { ok: true, data: items };
  } catch (error) {
    await recordError({
      requestId: newRequestId(),
      operation: "API-16",
      code: "E-INTERNAL",
      error,
    });
    return {
      ok: false,
      error: { code: "E-INTERNAL", message: MESSAGES["S-09.E-16"] },
    };
  }
}
