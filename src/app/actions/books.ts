"use server";

import { cookies } from "next/headers";

import type { ActionResult } from "@/domain/errors";
import {
  completeBookVersion as completeBookVersionService,
  deleteBook as deleteBookService,
  startBookAddition as startBookAdditionService,
  startBookReplacement as startBookReplacementService,
} from "@/domain/services/books";
import { STAFF_COOKIE } from "@/domain/services/staff-auth";

// API-26〜API-28・API-32。S-12 のマニュアルの部分（BookManager）が引数で呼ぶ

async function staffToken(): Promise<string | undefined> {
  return (await cookies()).get(STAFF_COOKIE.name)?.value;
}

type BookFile = { fileName: string; fileSize: number; pageCount: number };

export async function startBookAddition(
  input: { propertyId: string; name: string } & BookFile,
): Promise<ActionResult<{ bookId: string; versionId: string }>> {
  return startBookAdditionService(await staffToken(), input, {
    now: new Date(),
  });
}

export async function startBookReplacement(
  input: { bookId: string } & BookFile,
): Promise<ActionResult<{ bookId: string; versionId: string }>> {
  return startBookReplacementService(await staffToken(), input, {
    now: new Date(),
  });
}

export async function deleteBook(
  bookId: string,
): Promise<ActionResult<{ bookId: string }>> {
  return deleteBookService(await staffToken(), bookId, { now: new Date() });
}

export async function completeBookVersion(input: {
  versionId: string;
  outcome: "completed" | "failed";
}): Promise<ActionResult<{ status: "ready" | "failed" }>> {
  return completeBookVersionService(await staffToken(), input, {
    now: new Date(),
  });
}
