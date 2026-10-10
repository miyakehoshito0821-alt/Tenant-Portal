import type { NextRequest } from "next/server";

import { HTTP_STATUS, type RouteErrorBody } from "@/domain/errors";
import { getPageImage } from "@/domain/services/page-images";
import { STAFF_COOKIE } from "@/domain/services/staff-auth";
import { TENANT_COOKIE } from "@/domain/services/tenant-entry";

// API-05 根拠ページ画像の取得。S-03.E-05 が <img> の代わりに fetch で読み、エラーのコードで E-06 / E-07 を出し分ける
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ versionId: string; page: string }> },
): Promise<Response> {
  const { versionId, page } = await params;
  const result = await getPageImage(
    {
      token: request.cookies.get(TENANT_COOKIE.name)?.value,
      staffToken: request.cookies.get(STAFF_COOKIE.name)?.value,
      versionId,
      page,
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
  return new Response(new Uint8Array(result.data.webp), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
