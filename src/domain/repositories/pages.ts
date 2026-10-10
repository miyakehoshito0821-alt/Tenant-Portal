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
