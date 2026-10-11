import type { NextRequest } from "next/server";

import { HTTP_STATUS, type RouteErrorBody } from "@/domain/errors";
import { PAGE_REQUEST_MAX_BYTES } from "@/domain/schemas/book";
import { receivePage } from "@/domain/services/ingest";
import { STAFF_COOKIE } from "@/domain/services/staff-auth";

// API-31 ページの受け取りと読み取り。S-12 のブラウザが 1 ページずつ multipart/form-data で送る（D-16）。
// ANS-03 の 3 回の再試行（1 回 90 秒）を 1 リクエストの中で終えるので、関数の実行時間を 300 秒にする
// （https://nextjs.org/docs/app/api-reference/file-conventions/route-segment-config/maxDuration）
export const maxDuration = 300;

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ versionId: string; page: string }> },
): Promise<Response> {
  const { versionId, page } = await params;
  const form = await readForm(request);
  const image = form?.get("image");
  const result = await receivePage(
    request.cookies.get(STAFF_COOKIE.name)?.value,
    {
      versionId,
      page,
      // 本文が 4MB を超えた・multipart として読めなかったときは画像なしとして渡し、検証で E-VALIDATION にする
      image:
        image instanceof File
          ? new Uint8Array(await image.arrayBuffer())
          : null,
      pdfText: form?.get("pdfText") ?? "",
    },
    { now: new Date() },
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
  return Response.json(result.data, {
    headers: { "Cache-Control": "no-store" },
  });
}

// 本文は 4MB まで（API-31 のレート・サイズ）。Content-Length が無いこともあるので、読んだ大きさで確かめる
async function readForm(request: NextRequest): Promise<FormData | null> {
  try {
    const body = await request.arrayBuffer();
    if (body.byteLength > PAGE_REQUEST_MAX_BYTES) return null;
    return await new Response(body, {
      headers: { "Content-Type": request.headers.get("Content-Type") ?? "" },
    }).formData();
  } catch {
    return null;
  }
}
