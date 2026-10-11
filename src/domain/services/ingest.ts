import { z } from "zod";

import { MESSAGES, type ActionResult } from "@/domain/errors";
import type { LlmTransport } from "@/domain/llm/client";
import {
  failBookVersionInDb,
  findVersionForIngest,
  savePageInDb,
  writePageReading,
} from "@/domain/repositories/books";
import { newRequestId } from "@/domain/request-id";
import {
  PAGE_IMAGE_MAX_BYTES,
  PAGE_IMAGE_WIDTH,
  PDF_TEXT_MAX_CHARS,
} from "@/domain/schemas/book";
import { readWebpSize } from "@/domain/webp";

import { readPage } from "./answering/read-page";
import { recordError } from "./error-events";
import { authorizeStaff } from "./staff-auth";

// API-31 ページの受け取りと読み取り（F-10、D-16）。マニュアル保守担当だけ。
// ブラウザ（S-12）が作った 1 ページの画像と文字を保存し、ANS-03 で読み取る。同じページは上書き

type Deps = { now: Date; llm?: LlmTransport };

const error = (
  code:
    "E-VALIDATION" | "E-NOT-FOUND" | "E-CONFLICT" | "E-UPSTREAM" | "E-INTERNAL",
): ActionResult<never> => ({
  ok: false,
  error: { code, message: MESSAGES["S-12.E-31"] },
});

export async function receivePage(
  token: string | undefined,
  input: {
    versionId: unknown;
    page: unknown;
    // multipart の image（無ければ null）
    image: Uint8Array | null;
    pdfText: unknown;
  },
  deps: Deps,
): Promise<ActionResult<{ page: number }>> {
  // 手順 1
  const staff = await authorizeStaff(token, "maintainer", deps);
  if (!staff.ok) return staff;
  const versionId = z.uuid().safeParse(input.versionId);
  if (!versionId.success) return error("E-NOT-FOUND");
  const requestId = newRequestId();
  const internal = async (cause: unknown) => {
    await recordError({
      requestId,
      operation: "API-31",
      code: "E-INTERNAL",
      error: cause,
    });
    return error("E-INTERNAL");
  };

  let saved: { pageId: string; bookName: string; upload: ValidUpload };
  try {
    // 手順 2
    const target = await findVersionForIngest(versionId.data);
    if (!target) return error("E-NOT-FOUND");
    if (target.status !== "processing" || target.propertyStatus !== "active") {
      return error("E-CONFLICT");
    }
    // 手順 3
    const upload = parseUpload(input, target.pageCount);
    if (!upload) return error("E-VALIDATION");
    // 手順 4。そのあいだに版が取り込み中でなくなっていれば E-CONFLICT
    const pageId = await savePageInDb({ versionId: versionId.data, ...upload });
    if (!pageId) return error("E-CONFLICT");
    saved = { pageId, bookName: target.bookName, upload };
  } catch (cause) {
    return internal(cause);
  }

  // 手順 5。ANS-03（3 回まで）
  const { upload } = saved;
  const read = await readPage(
    {
      image: upload.webp,
      pdfText: upload.pdfText,
      bookName: saved.bookName,
      page: upload.page,
    },
    deps.llm,
  );
  try {
    if (read.ok) {
      await writePageReading({
        pageId: saved.pageId,
        body: read.reading.text,
        queries: read.reading.queries,
      });
      return { ok: true, data: { page: upload.page } };
    }
    // 手順 6。ANS-04 の失敗の処理（版を failed、ページを消す、冊を failed）
    await recordError({
      requestId,
      operation: "API-31",
      code: "E-UPSTREAM",
      error: new Error(`ANS-03 ${read.failure}: ${read.detail}`),
    });
    await failBookVersionInDb(versionId.data, deps.now);
    return error("E-UPSTREAM");
  } catch (cause) {
    return internal(cause);
  }
}

type ValidUpload = {
  page: number;
  webp: Uint8Array;
  width: number;
  height: number;
  pdfText: string;
};

// 手順 3。ページ番号は 1〜page_count、画像は 3MB までの幅 1,200px の WebP、PDF の文字は 50,000 文字まで。
// 合わなければ null（ブラウザは取り込みを止めて API-32 に失敗を送るので、項目ごとの文言は返さない）
function parseUpload(
  input: { page: unknown; image: Uint8Array | null; pdfText: unknown },
  pageCount: number,
): ValidUpload | null {
  const page =
    typeof input.page === "string" && /^[1-9][0-9]{0,3}$/.test(input.page)
      ? Number(input.page)
      : 0;
  if (page < 1 || page > pageCount) return null;
  const webp = input.image;
  if (!webp || webp.byteLength > PAGE_IMAGE_MAX_BYTES) return null;
  const size = readWebpSize(webp);
  if (!size || size.width !== PAGE_IMAGE_WIDTH || size.height < 1) return null;
  const pdfText = input.pdfText ?? "";
  if (typeof pdfText !== "string" || pdfText.length > PDF_TEXT_MAX_CHARS) {
    return null;
  }
  return { page, webp, ...size, pdfText };
}
