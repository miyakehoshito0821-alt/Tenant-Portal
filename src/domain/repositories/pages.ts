import { z } from "zod";

import { db } from "./db";

export type FoundPage = {
  bookId: string;
  bookName: string;
  versionId: string;
  page: number;
  body: string;
};

const searchRowsSchema = z.array(
  z.object({
    book_id: z.string(),
    book_name: z.string(),
    version_id: z.string(),
    page_number: z.number().int(),
    body: z.string(),
  }),
);

// ANS-06。物件の反映済みの版から、検索語のどれかに当たるページを関連度の高い順に読む（006 の search_pages）
export async function searchActivePages(input: {
  propertyId: string;
  keywords: string[];
  limit: number;
}): Promise<FoundPage[]> {
  const { data, error } = await db().rpc("search_pages", {
    p_property_id: input.propertyId,
    p_keywords: input.keywords,
    p_limit: input.limit,
  });
  if (error) {
    throw new Error(`ページを検索できませんでした: ${error.message}`);
  }
  return searchRowsSchema.parse(data).map((row) => ({
    bookId: row.book_id,
    bookName: row.book_name,
    versionId: row.version_id,
    page: row.page_number,
    body: row.body,
  }));
}

// API-05。版と、その版の冊の物件を読む。版が無ければ null
export async function findVersionProperty(
  versionId: string,
): Promise<{ propertyId: string } | null> {
  const { data, error } = await db()
    .from("book_versions")
    // books への外部キーは book_id と active_version_id の 2 本あるので、制約名で book_id の方を選ぶ
    .select("id, books!book_versions_book_id_fkey!inner(property_id)")
    .eq("id", versionId)
    .maybeSingle<{ id: string; books: { property_id: string } }>();
  if (error) {
    throw new Error(`book_versions を読めませんでした: ${error.message}`);
  }
  return data ? { propertyId: data.books.property_id } : null;
}

// API-05。版のページの画像（T-10.webp）を読む。ページか画像が無ければ null。
// PostgREST の JSON では bytea は Postgres の hex 形式（\x で始まる文字列）で返る
export async function findPageImage(input: {
  versionId: string;
  page: number;
}): Promise<Buffer | null> {
  const { data, error } = await db()
    .from("pages")
    .select("id, page_images(webp)")
    .eq("version_id", input.versionId)
    .eq("page_number", input.page)
    .maybeSingle<{ id: string; page_images: { webp: string } | null }>();
  if (error) {
    throw new Error(`page_images を読めませんでした: ${error.message}`);
  }
  const hex = data?.page_images?.webp;
  if (!hex) return null;
  if (!hex.startsWith("\\x")) {
    throw new Error("page_images.webp が hex 形式ではありません");
  }
  return Buffer.from(hex.slice(2), "hex");
}
