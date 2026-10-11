// 職員側の画面の URL（画面設計書 §1 の画面一覧。S-06・S-14・S-07・S-11 はタスク 18、S-09・S-10・S-13 はタスク 20 で補足）
export const STAFF_PATHS = {
  "S-05": "/staff",
  "S-06": "/staff/one-time-code",
  "S-14": "/staff/authenticator",
  "S-07": "/staff/handoffs",
  "S-09": "/staff/unanswered",
  "S-10": "/staff/tenants",
  "S-11": "/staff/properties",
  "S-13": "/staff/trial",
} as const;

// 職員の最初の画面（API-09・API-11 の手順 5、C.E-12 の「最初の画面へ」）。問い合わせ担当なら S-07、そうでなければ S-11
export function staffHome(staff: { isInquiry: boolean }): string {
  return staff.isInquiry ? STAFF_PATHS["S-07"] : STAFF_PATHS["S-11"];
}

// S-07 の絞り込み（URL のクエリ）。S-08 の「一覧に戻る」にも残す
export type HandoffFilters = { property?: string; from?: string; to?: string };

// 物件・開始日・終了日の順で、空の値は付けない
export function handoffQuery(filters: HandoffFilters): string {
  const params = new URLSearchParams();
  for (const key of ["property", "from", "to"] as const) {
    const value = filters[key];
    if (value) params.set(key, value);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

// S-09 の絞り込み（URL のクエリ）。kinds はカンマ区切りで、省略は 3 つすべて、空文字は 0 件（API-15）
export type UnansweredFilters = HandoffFilters & { kinds?: string };

export function unansweredQuery(filters: UnansweredFilters): string {
  const params = new URLSearchParams(handoffQuery(filters));
  if (filters.kinds !== undefined) params.set("kinds", filters.kinds);
  const query = params.toString();
  return query ? `?${query}` : "";
}

// S-12.E-10「試し質問で確かめる」。その物件を選んだ S-13 を開く（S-13 はタスク 30 で property を読む）
export function trialPath(propertyId: string): string {
  return `${STAFF_PATHS["S-13"]}?${new URLSearchParams({ property: propertyId })}`;
}
