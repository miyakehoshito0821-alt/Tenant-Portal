import { MESSAGES } from "@/domain/errors";

// 冊の入力（R-10-1, R-10-2, R-10-7, ADR-011、画面設計書 S-12 の入力バリデーション）。
// S-12（画面内。ブラウザで PDF を開いてページ数を数えたあと）と API-26・API-27（サーバー）で同じ判定

const NAME_MAX = 100;
const FILE_NAME_MAX = 255;
export const BOOK_FILE_MAX_BYTES = 52_428_800; // 50MB
export const BOOK_MAX_PAGES = 150; // ADR-011

// API-31 の 1 ページ（ANS-01・ANS-02 のブラウザも同じ値で作る）
export const PAGE_IMAGE_WIDTH = 1200;
export const PAGE_IMAGE_MAX_BYTES = 3_145_728; // 3MB
export const PDF_TEXT_MAX_CHARS = 50_000;
// 要求の本文の上限。Vercel の関数の 4.5MB の内側（D-16）
export const PAGE_REQUEST_MAX_BYTES = 4_194_304; // 4MB

export type BookFile = {
  fileName: string;
  fileSize: number;
  pageCount: number;
};

export function parseBookName(
  raw: unknown,
): { ok: true; name: string } | { ok: false; fields: { name: string } } {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (name === "") {
    return { ok: false, fields: { name: MESSAGES["S-12.book.required"] } };
  }
  if (name.length > NAME_MAX) {
    return { ok: false, fields: { name: MESSAGES["S-12.book.max"] } };
  }
  return { ok: true, name };
}

export function parseBookFile(
  raw: Record<string, unknown>,
): { ok: true; data: BookFile } | { ok: false; fields: { file: string } } {
  const { fileName, fileSize, pageCount } = raw;
  const fail = (message: string) => ({
    ok: false as const,
    fields: { file: message },
  });
  if (
    typeof fileName !== "string" ||
    fileName === "" ||
    typeof fileSize !== "number" ||
    !Number.isInteger(fileSize) ||
    fileSize < 1
  ) {
    return fail(MESSAGES["S-12.file.required"]);
  }
  if (fileSize > BOOK_FILE_MAX_BYTES) return fail(MESSAGES["S-12.file.size"]);
  // ページ数はブラウザが PDF として開いて数えた値。数えられていなければ PDF として開けなかった（R-10-7）
  if (
    typeof pageCount !== "number" ||
    !Number.isInteger(pageCount) ||
    pageCount < 1 ||
    fileName.length > FILE_NAME_MAX
  ) {
    return fail(MESSAGES["S-12.file.type"]);
  }
  if (pageCount > BOOK_MAX_PAGES) return fail(MESSAGES["S-12.file.pages"]);
  return { ok: true, data: { fileName, fileSize, pageCount } };
}
