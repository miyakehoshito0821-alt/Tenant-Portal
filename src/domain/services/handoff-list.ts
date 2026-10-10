import { z } from "zod";

import { MESSAGES, type ActionResult } from "@/domain/errors";
import {
  findHandoffDetail,
  listHandoffRows,
} from "@/domain/repositories/handoffs";
import {
  findFirstQuestionBodies,
  listQuestionsUntil,
  type HandedOffQuestion,
} from "@/domain/repositories/questions";
import { newRequestId } from "@/domain/request-id";

import { recordError } from "./error-events";
import { authorizeStaff } from "./staff-auth";

// F-06 引き継ぎの一覧と経緯の確認（API-13・API-14）。問い合わせ担当だけ

const LIST_LIMIT = 200; // API-13 の手順 3・4
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

// 日本時間の日付（YYYY-MM-DD）の 0:00。形が違えば undefined（条件なしとして扱う）
function jstStartOfDay(value: string | undefined): Date | undefined {
  if (!value || !DATE.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00+09:00`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export type HandoffListItem = {
  id: string;
  createdAt: Date;
  propertyName: string;
  tenantName: string;
  firstQuestion: string;
};

export type HandoffList = {
  items: HandoffListItem[];
  capped: boolean;
  rangeError: boolean;
};

// API-13 引き継ぎの一覧（S-07 の Server Component。絞り込みは URL のクエリ）
export async function listHandoffs(
  token: string | undefined,
  filters: { property?: string; from?: string; to?: string },
  deps: { now: Date },
): Promise<ActionResult<HandoffList>> {
  // 手順 1
  const staff = await authorizeStaff(token, "inquiry", deps);
  if (!staff.ok) return staff;

  // 手順 2。期間は日本時間の日付で区切る（from の 0:00 から to の翌日 0:00 の前まで）
  const from = jstStartOfDay(filters.from);
  const to = jstStartOfDay(filters.to);
  if (from && to && from > to) {
    return { ok: true, data: { items: [], capped: false, rangeError: true } };
  }
  const propertyId = z.uuid().safeParse(filters.property);

  try {
    // 手順 3・4
    const rows = await listHandoffRows({
      propertyId: propertyId.success ? propertyId.data : undefined,
      from,
      until: to ? new Date(to.getTime() + DAY_MS) : undefined,
      limit: LIST_LIMIT + 1,
    });
    const shown = rows.slice(0, LIST_LIMIT);
    const firstQuestions = await findFirstQuestionBodies(
      shown.map((row) => row.conversationId),
    );
    return {
      ok: true,
      data: {
        items: shown.map((row) => ({
          id: row.id,
          createdAt: row.createdAt,
          propertyName: row.propertyName,
          tenantName: row.tenantName,
          firstQuestion: firstQuestions.get(row.conversationId) ?? "",
        })),
        capped: rows.length > LIST_LIMIT,
        rangeError: false,
      },
    };
  } catch (error) {
    await recordError({
      requestId: newRequestId(),
      operation: "API-13",
      code: "E-INTERNAL",
      error,
    });
    return {
      ok: false,
      error: { code: "E-INTERNAL", message: MESSAGES["S-07.E-10"] },
    };
  }
}

export type HandoffDetail = {
  createdAt: Date;
  propertyName: string;
  tenantName: string;
  callback: "tel" | "mail";
  contact: {
    name: string | null;
    dept: string | null;
    tel: string | null;
    email: string | null;
  } | null;
  contactPurged: boolean;
  questions: HandedOffQuestion[];
};

// API-14 引き継ぎの詳細（S-08 の Server Component、/staff/handoffs/{id}）
export async function getHandoff(
  token: string | undefined,
  handoffId: string,
  deps: { now: Date },
): Promise<ActionResult<HandoffDetail>> {
  const notFound: ActionResult<never> = {
    ok: false,
    error: { code: "E-NOT-FOUND", message: MESSAGES["S-08.E-15"] },
  };
  // 手順 1
  const staff = await authorizeStaff(token, "inquiry", deps);
  if (!staff.ok) return staff;
  // ID が UUID の形でなければ E-NOT-FOUND（共通の入力規則）
  if (!z.uuid().safeParse(handoffId).success) return notFound;

  try {
    // 手順 2
    const handoff = await findHandoffDetail(handoffId);
    if (!handoff) return notFound;
    // 手順 3
    const questions = await listQuestionsUntil(
      handoff.conversationId,
      handoff.createdAt,
    );
    // 手順 4
    const purged = handoff.contactPurgedAt !== null;
    return {
      ok: true,
      data: {
        createdAt: handoff.createdAt,
        propertyName: handoff.propertyName,
        tenantName: handoff.tenantName,
        callback: handoff.callback,
        contact: purged
          ? null
          : {
              name: handoff.contactName,
              dept: handoff.contactDept,
              tel: handoff.contactTel,
              email: handoff.contactEmail,
            },
        contactPurged: purged,
        questions,
      },
    };
  } catch (error) {
    await recordError({
      requestId: newRequestId(),
      operation: "API-14",
      code: "E-INTERNAL",
      error,
    });
    return {
      ok: false,
      error: { code: "E-INTERNAL", message: MESSAGES["S-08.E-15"] },
    };
  }
}
