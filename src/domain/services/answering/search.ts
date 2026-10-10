import { searchActivePages, type FoundPage } from "@/domain/repositories/pages";

// ANS-06 根拠ページの検索。入居物件（API-04 では選んだ物件）の反映済みの版から上位 8 ページ（D-9）
const TOP_PAGES = 8;

export async function searchPages(input: {
  propertyId: string;
  keywords: string[];
}): Promise<FoundPage[]> {
  if (input.keywords.length === 0) return [];
  return searchActivePages({ ...input, limit: TOP_PAGES });
}
