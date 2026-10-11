import { z } from "zod";

import { MESSAGES, type ActionResult } from "@/domain/errors";
import {
  completeBookVersionInDb,
  deleteBookInDb,
  failBookVersionInDb,
  failStaleBookVersions,
  findBook,
  findBookVersion,
  listFilledPageNumbers,
  startBookAdditionInDb,
  startBookReplacementInDb,
} from "@/domain/repositories/books";
import { findPropertyById } from "@/domain/repositories/properties";
import { newRequestId } from "@/domain/request-id";
import { parseBookFile, parseBookName } from "@/domain/schemas/book";
import { bookVersionCanBecome } from "@/domain/state-transitions";

import { recordError } from "./error-events";
import { authorizeStaff } from "./staff-auth";

// F-10 マニュアルの追加・差し替え・削除（API-26〜API-28・API-32、ANS-04）。マニュアル保守担当だけ

type Deps = { now: Date };

// 取り込みの打ち切り（N-05、R-10-3）。アップロードから 30 分で反映済みにならなければ失敗にする
const STALE_MS = 30 * 60 * 1000;

const saveError = (
  code: "E-NOT-FOUND" | "E-CONFLICT" | "E-INTERNAL",
): ActionResult<never> => ({
  ok: false,
  error: { code, message: MESSAGES["S-12.E-31"] },
});

const inactiveProperty: ActionResult<never> = {
  ok: false,
  error: { code: "E-CONFLICT", message: MESSAGES["S-12.E-32"] },
};

async function failed(
  operation: string,
  error: unknown,
): Promise<ActionResult<never>> {
  await recordError({
    requestId: newRequestId(),
    operation,
    code: "E-INTERNAL",
    error,
  });
  return saveError("E-INTERNAL");
}

function validationError(fields: Record<string, string>): ActionResult<never> {
  return {
    ok: false,
    error: {
      code: "E-VALIDATION",
      message: Object.values(fields)[0] ?? MESSAGES["S-12.E-31"],
      fields,
    },
  };
}

// API-21・API-23 の手順 2（JOB-01 が動く前に画面を開いた場合のため）。propertyId が null ならすべての物件
export async function failStaleVersions(
  propertyId: string | null,
  now: Date,
): Promise<void> {
  await failStaleBookVersions({
    propertyId,
    before: new Date(now.getTime() - STALE_MS),
    now,
  });
}

// API-26 冊の追加の開始（ブラウザが PDF を開いてページ数を数えたあと）
export async function startBookAddition(
  token: string | undefined,
  input: {
    propertyId: unknown;
    name: unknown;
    fileName: unknown;
    fileSize: unknown;
    pageCount: unknown;
  },
  deps: Deps,
): Promise<ActionResult<{ bookId: string; versionId: string }>> {
  const staff = await authorizeStaff(token, "maintainer", deps);
  if (!staff.ok) return staff;
  // 手順 2
  const name = parseBookName(input.name);
  const file = parseBookFile(input);
  if (!name.ok || !file.ok) {
    return validationError({
      ...(name.ok ? {} : name.fields),
      ...(file.ok ? {} : file.fields),
    });
  }
  const propertyId = z.uuid().safeParse(input.propertyId);
  if (!propertyId.success) return saveError("E-NOT-FOUND");
  try {
    // 手順 3
    const property = await findPropertyById(propertyId.data);
    if (!property) return saveError("E-NOT-FOUND");
    if (property.status !== "active") return inactiveProperty;
    // 手順 4・5
    const started = await startBookAdditionInDb({
      propertyId: property.id,
      name: name.name,
      file: file.data,
      now: deps.now,
    });
    if (!started) {
      return validationError({ name: MESSAGES["S-12.book.duplicate"] });
    }
    return { ok: true, data: started };
  } catch (error) {
    return failed("API-26", error);
  }
}

// API-27 冊の差し替えの開始
export async function startBookReplacement(
  token: string | undefined,
  input: {
    bookId: unknown;
    fileName: unknown;
    fileSize: unknown;
    pageCount: unknown;
  },
  deps: Deps,
): Promise<ActionResult<{ bookId: string; versionId: string }>> {
  const staff = await authorizeStaff(token, "maintainer", deps);
  if (!staff.ok) return staff;
  const file = parseBookFile(input);
  if (!file.ok) return validationError(file.fields);
  const bookId = z.uuid().safeParse(input.bookId);
  if (!bookId.success) return saveError("E-NOT-FOUND");
  try {
    const book = await findBook(bookId.data);
    if (!book) return saveError("E-NOT-FOUND");
    const property = await findPropertyById(book.propertyId);
    if (!property) return saveError("E-NOT-FOUND");
    if (property.status !== "active") return inactiveProperty;
    const versionId = await startBookReplacementInDb({
      bookId: book.id,
      file: file.data,
      now: deps.now,
    });
    return { ok: true, data: { bookId: book.id, versionId } };
  } catch (error) {
    return failed("API-27", error);
  }
}

// API-28 冊の削除（無ければ成功）。ANS-04 を通らず、すぐに根拠に使われなくなる（R-10-6）
export async function deleteBook(
  token: string | undefined,
  bookId: unknown,
  deps: Deps,
): Promise<ActionResult<{ bookId: string }>> {
  const staff = await authorizeStaff(token, "maintainer", deps);
  if (!staff.ok) return staff;
  const id = z.uuid().safeParse(bookId);
  if (!id.success) return saveError("E-NOT-FOUND");
  try {
    const book = await findBook(id.data);
    if (!book) return { ok: true, data: { bookId: id.data } };
    const property = await findPropertyById(book.propertyId);
    if (property?.status !== "active") return saveError("E-CONFLICT");
    await deleteBookInDb(book.id);
    return { ok: true, data: { bookId: book.id } };
  } catch (error) {
    return failed("API-28", error);
  }
}

// API-32 取り込みの完了（ANS-04）。反映済み・失敗になった版には、その結果をそのまま返す
export async function completeBookVersion(
  token: string | undefined,
  input: { versionId: unknown; outcome: unknown },
  deps: Deps,
): Promise<ActionResult<{ status: "ready" | "failed" }>> {
  const staff = await authorizeStaff(token, "maintainer", deps);
  if (!staff.ok) return staff;
  const id = z.uuid().safeParse(input.versionId);
  const outcome = z.enum(["completed", "failed"]).safeParse(input.outcome);
  if (!id.success || !outcome.success) return saveError("E-NOT-FOUND");
  try {
    // 手順 2
    const version = await findBookVersion(id.data);
    if (!version) return saveError("E-NOT-FOUND");
    if (!bookVersionCanBecome(version.status, "active")) {
      return {
        ok: true,
        data: { status: version.status === "active" ? "ready" : "failed" },
      };
    }
    // 手順 3
    if (outcome.data === "failed") {
      await failBookVersionInDb(version.id, deps.now);
      return { ok: true, data: { status: "failed" } };
    }
    // 手順 4。そろっていなければ、欠けたページを返す（ブラウザが送り直してから再度呼ぶ、Q10）
    const filled = new Set(await listFilledPageNumbers(version.id));
    const missingPages = Array.from(
      { length: version.pageCount },
      (_, i) => i + 1,
    ).filter((n) => !filled.has(n));
    if (missingPages.length > 0) {
      return {
        ok: false,
        error: {
          code: "E-CONFLICT",
          message: MESSAGES["S-12.E-31"],
          details: { missingPages },
        },
      };
    }
    // 手順 5
    if (!(await completeBookVersionInDb(version.id, deps.now))) {
      // 同時に失敗・反映済みになった。いまの状態を返す
      const latest = await findBookVersion(version.id);
      return {
        ok: true,
        data: { status: latest?.status === "active" ? "ready" : "failed" },
      };
    }
    return { ok: true, data: { status: "ready" } };
  } catch (error) {
    return failed("API-32", error);
  }
}
