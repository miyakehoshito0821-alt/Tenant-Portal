import { z } from "zod";

import type { BookVersionStatus } from "@/domain/state-transitions";

import { db } from "./db";

// T-07 books・T-08 book_versions（冊と版）。複数の行を一度に変える操作は 013 の DB の関数

// Postgres の一意制約の違反（同じ物件に同じ冊名、uq_books_property_name）
const UNIQUE_VIOLATION = "23505";

type BookFileColumns = {
  fileName: string;
  fileSize: number;
  pageCount: number;
};

// API-26 の手順 5。冊名が重複したら null
export async function startBookAdditionInDb(input: {
  propertyId: string;
  name: string;
  file: BookFileColumns;
  now: Date;
}): Promise<{ bookId: string; versionId: string } | null> {
  const { data, error } = await db().rpc("start_book_addition", {
    p_property_id: input.propertyId,
    p_name: input.name,
    p_file_name: input.file.fileName,
    p_file_size: input.file.fileSize,
    p_page_count: input.file.pageCount,
    p_now: input.now.toISOString(),
  });
  if (error?.code === UNIQUE_VIOLATION) return null;
  if (error) {
    throw new Error(`冊の追加を始められませんでした: ${error.message}`);
  }
  const [row] = z
    .array(z.object({ book_id: z.string(), version_id: z.string() }))
    .length(1)
    .parse(data);
  return { bookId: row.book_id, versionId: row.version_id };
}

// API-27 の手順 3。新しい取り込み中の版の ID を返す
export async function startBookReplacementInDb(input: {
  bookId: string;
  file: BookFileColumns;
  now: Date;
}): Promise<string> {
  const { data, error } = await db().rpc("start_book_replacement", {
    p_book_id: input.bookId,
    p_file_name: input.file.fileName,
    p_file_size: input.file.fileSize,
    p_page_count: input.file.pageCount,
    p_now: input.now.toISOString(),
  });
  if (error) {
    throw new Error(`冊の差し替えを始められませんでした: ${error.message}`);
  }
  return z.string().parse(data);
}

// API-27・API-28 の手順 2。冊とその物件。無ければ null
export async function findBook(
  id: string,
): Promise<{ id: string; propertyId: string } | null> {
  const { data, error } = await db()
    .from("books")
    .select("id, property_id")
    .eq("id", id)
    .maybeSingle<{ id: string; property_id: string }>();
  if (error) {
    throw new Error(`books を読めませんでした: ${error.message}`);
  }
  return data ? { id: data.id, propertyId: data.property_id } : null;
}

export type BookVersion = {
  id: string;
  bookId: string;
  status: BookVersionStatus;
  pageCount: number;
};

// API-32 の手順 2。無ければ null
export async function findBookVersion(id: string): Promise<BookVersion | null> {
  const { data, error } = await db()
    .from("book_versions")
    .select("id, book_id, status, page_count")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    throw new Error(`book_versions を読めませんでした: ${error.message}`);
  }
  if (!data) return null;
  const row = z
    .object({
      id: z.string(),
      book_id: z.string(),
      status: z.enum(["processing", "active", "failed"]),
      page_count: z.number().int(),
    })
    .parse(data);
  return {
    id: row.id,
    bookId: row.book_id,
    status: row.status,
    pageCount: row.page_count,
  };
}

// API-32 の手順 4。本文が空でないページの番号
export async function listFilledPageNumbers(
  versionId: string,
): Promise<number[]> {
  const { data, error } = await db()
    .from("pages")
    .select("page_number")
    .eq("version_id", versionId)
    .neq("body", "");
  if (error) {
    throw new Error(`pages を読めませんでした: ${error.message}`);
  }
  return z
    .array(z.object({ page_number: z.number().int() }))
    .parse(data)
    .map((row) => row.page_number);
}

// ANS-04 の成功（013 の complete_book_version）。取り込み中でなければ false
export async function completeBookVersionInDb(
  versionId: string,
  now: Date,
): Promise<boolean> {
  const { data, error } = await db().rpc("complete_book_version", {
    p_version_id: versionId,
    p_now: now.toISOString(),
  });
  if (error) {
    throw new Error(`版を反映済みにできませんでした: ${error.message}`);
  }
  return z.boolean().parse(data);
}

// ANS-04 の失敗（013 の fail_book_version）。取り込み中でなければ false
export async function failBookVersionInDb(
  versionId: string,
  now: Date,
): Promise<boolean> {
  const { data, error } = await db().rpc("fail_book_version", {
    p_version_id: versionId,
    p_now: now.toISOString(),
  });
  if (error) {
    throw new Error(`版を失敗にできませんでした: ${error.message}`);
  }
  return z.boolean().parse(data);
}

// 30 分の打ち切り（013 の fail_stale_book_versions）。propertyId が null ならすべての物件。失敗にした版の数を返す
export async function failStaleBookVersions(input: {
  propertyId: string | null;
  before: Date;
  now: Date;
}): Promise<number> {
  const { data, error } = await db().rpc("fail_stale_book_versions", {
    p_property_id: input.propertyId,
    p_before: input.before.toISOString(),
    p_now: input.now.toISOString(),
  });
  if (error) {
    throw new Error(`取り込みの打ち切りができませんでした: ${error.message}`);
  }
  return z.number().int().parse(data);
}

// API-28 の手順 3。冊を消す（版・ページ・画像は CASCADE）
export async function deleteBookInDb(id: string): Promise<void> {
  const { error } = await db().from("books").delete().eq("id", id);
  if (error) {
    throw new Error(`books を消せませんでした: ${error.message}`);
  }
}

export type IngestTarget = {
  status: BookVersionStatus;
  pageCount: number;
  bookName: string;
  propertyStatus: "active" | "inactive";
};

// API-31 の手順 2。版と、その冊の名前・物件の状態。無ければ null
export async function findVersionForIngest(
  versionId: string,
): Promise<IngestTarget | null> {
  const { data, error } = await db()
    .from("book_versions")
    // books への外部キーは book_id と active_version_id の 2 本あるので、制約名で book_id の方を選ぶ
    .select(
      "status, page_count, books!book_versions_book_id_fkey!inner(name, properties!inner(status))",
    )
    .eq("id", versionId)
    .maybeSingle();
  if (error) {
    throw new Error(`book_versions を読めませんでした: ${error.message}`);
  }
  if (!data) return null;
  const row = z
    .object({
      status: z.enum(["processing", "active", "failed"]),
      page_count: z.number().int(),
      books: z.object({
        name: z.string(),
        properties: z.object({ status: z.enum(["active", "inactive"]) }),
      }),
    })
    .parse(data);
  return {
    status: row.status,
    pageCount: row.page_count,
    bookName: row.books.name,
    propertyStatus: row.books.properties.status,
  };
}

// API-31 の手順 4（014 の save_page）。ページ（本文は空）と画像を上書きで書き、ページの ID を返す。
// 版が取り込み中でなくなっていれば null
export async function savePageInDb(input: {
  versionId: string;
  page: number;
  webp: Uint8Array;
  width: number;
  height: number;
}): Promise<string | null> {
  const { data, error } = await db().rpc("save_page", {
    p_version_id: input.versionId,
    p_page_number: input.page,
    p_webp_base64: Buffer.from(input.webp).toString("base64"),
    p_width: input.width,
    p_height: input.height,
  });
  if (error) {
    throw new Error(`ページを保存できませんでした: ${error.message}`);
  }
  return z.string().nullable().parse(data);
}

// API-31 の手順 5。ANS-03 の結果を書く（そのあいだに版が失敗になってページが消えていれば、何も変わらない）
export async function writePageReading(input: {
  pageId: string;
  body: string;
  queries: string[];
}): Promise<void> {
  const { error } = await db()
    .from("pages")
    .update({ body: input.body, queries: input.queries })
    .eq("id", input.pageId);
  if (error) {
    throw new Error(`pages を書けませんでした: ${error.message}`);
  }
}

export type BookRow = {
  id: string;
  name: string;
  status: "processing" | "ready" | "failed";
  hasActiveVersion: boolean;
  fileName: string;
  pageCount: number;
  updatedAt: string;
};

const bookRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(["processing", "ready", "failed"]),
  active_version_id: z.string().nullable(),
  book_versions: z.array(
    z.object({
      id: z.string(),
      status: z.enum(["processing", "active", "failed"]),
      file_name: z.string(),
      page_count: z.number().int(),
      uploaded_at: z.string(),
    }),
  ),
});

// API-23 の手順 3。物件の冊（名前順）と、各冊の表示に使う版（取り込み中か失敗の版があればそれ、無ければ反映済みの版）
export async function listBooksOfProperty(
  propertyId: string,
): Promise<BookRow[]> {
  const { data, error } = await db()
    .from("books")
    // books への外部キーは book_id と active_version_id の 2 本あるので、制約名で book_id の方を選ぶ
    .select(
      "id, name, status, active_version_id, book_versions!book_versions_book_id_fkey(id, status, file_name, page_count, uploaded_at)",
    )
    .eq("property_id", propertyId)
    .order("name", { ascending: true });
  if (error) {
    throw new Error(`books を読めませんでした: ${error.message}`);
  }
  return z
    .array(bookRowSchema)
    .parse(data)
    .flatMap((row) => {
      // 取り込み中・失敗の版は、差し替えを始めるたびに消えるので 1 冊に高々 1 つ
      const shown =
        row.book_versions.find((v) => v.status !== "active") ??
        row.book_versions.find((v) => v.id === row.active_version_id);
      if (!shown) return [];
      return [
        {
          id: row.id,
          name: row.name,
          status: row.status,
          hasActiveVersion: row.active_version_id !== null,
          fileName: shown.file_name,
          pageCount: shown.page_count,
          updatedAt: new Date(shown.uploaded_at).toISOString(),
        },
      ];
    });
}
