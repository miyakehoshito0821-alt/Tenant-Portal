// 共通の電話番号の形式（API・IPO 契約書「共通の入力規則」）: 数字とハイフンだけで、数字が 10〜11 桁。
// T-01 の連絡先と T-13.contact_tel の CHECK と同じ
const TEL_CHARS = /^[0-9-]+$/;

export function isTel(value: string): boolean {
  const digits = value.replace(/-/g, "").length;
  return TEL_CHARS.test(value) && digits >= 10 && digits <= 11;
}
