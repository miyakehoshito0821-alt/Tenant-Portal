import type { NextRequest } from "next/server";

import { formatJstDate, formatJstDateTime } from "@/domain/datetime";
import { HTTP_STATUS, type RouteErrorBody } from "@/domain/errors";
import type { UnansweredKind } from "@/domain/repositories/questions";
import { STAFF_COOKIE } from "@/domain/services/staff-auth";
import { listAllUnansweredQuestions } from "@/domain/services/unanswered";

// API-16 答えられなかった質問の CSV。S-09 と同じ条件（クエリ）の全件。連絡先は含めない（R-07-3）。
// Excel で文字化けしないよう、BOM つきの UTF-8 で、行末は CRLF

const HEADER = ["日時", "物件", "テナント", "質問", "回答", "根拠", "種類"];
const KIND_LABEL: Record<UnansweredKind, string> = {
  no_evidence: "根拠なし",
  unresolved: "解決しなかった",
  handed_off: "引き継がれた",
};
const BOM = "﻿";

// 各値はダブルクォートで囲み、中のダブルクォートは 2 つにする
function csvLine(values: string[]): string {
  return `${values.map((v) => `"${v.replaceAll('"', '""')}"`).join(",")}\r\n`;
}

export async function GET(request: NextRequest): Promise<Response> {
  const params = request.nextUrl.searchParams;
  const now = new Date();
  const result = await listAllUnansweredQuestions(
    request.cookies.get(STAFF_COOKIE.name)?.value,
    {
      property: params.get("property") ?? undefined,
      from: params.get("from") ?? undefined,
      to: params.get("to") ?? undefined,
      kinds: params.get("kinds") ?? undefined,
    },
    { now },
  );
  if (!result.ok) {
    const body: RouteErrorBody = {
      error: { code: result.error.code, message: result.error.message },
    };
    return Response.json(body, {
      status: HTTP_STATUS[result.error.code] ?? 500,
      headers: { "Cache-Control": "no-store" },
    });
  }
  const csv =
    BOM +
    csvLine(HEADER) +
    result.data
      .map((item) =>
        csvLine([
          formatJstDateTime(item.createdAt),
          item.propertyName,
          item.tenantName,
          item.question,
          item.answer,
          item.sources,
          item.kinds.map((kind) => KIND_LABEL[kind]).join("・"),
        ]),
      )
      .join("");
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="unanswered_${formatJstDate(now)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
