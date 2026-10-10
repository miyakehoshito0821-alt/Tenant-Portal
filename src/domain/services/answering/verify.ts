import type { LabeledPage } from "./compose";

// ANS-08 根拠の確かめ（R-02-2、D-10）。LLM が挙げた根拠のうち、渡したページ（冊とページ番号の組）に
// 含まれるものだけを残す。1 つも残らなければ「根拠なし」にする（LLM が作ったページ番号を出さない）

export type VerifiedSource = {
  bookId: string;
  bookName: string;
  versionId: string;
  page: number;
};

export type Verified =
  | { result: "answered"; answer: string; sources: VerifiedSource[] }
  | { result: "no_evidence" };

export function verifySources(
  composed: { answer: string; sources: { book: string; page: number }[] },
  given: LabeledPage[],
): Verified {
  const kept = new Map<string, VerifiedSource>();
  for (const source of composed.sources) {
    const page = given.find(
      (g) => g.label === source.book && g.page === source.page,
    );
    if (page) {
      kept.set(`${page.versionId}:${page.page}`, {
        bookId: page.bookId,
        bookName: page.bookName,
        versionId: page.versionId,
        page: page.page,
      });
    }
  }
  if (kept.size === 0) return { result: "no_evidence" };
  // 回答の本文の書式（改行と太字以外）は画面で文字として扱う（HTML として解釈しない）
  return {
    result: "answered",
    answer: composed.answer,
    sources: [...kept.values()],
  };
}
