import { createHmac, randomBytes } from "node:crypto";

// テナントコード（API・IPO 契約書「認証」、R-01-1、R-08-2）。
// 見間違えやすい I・O・0・1 を除いた 32 文字から 12 文字を選び、4 文字ずつハイフンで区切って見せる
export const TENANT_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 12;
const GROUP = 4;

// 乱数源はテストで差し替える（検証設計書 前提環境）。既定は暗号論的乱数
export type RandomBytes = (size: number) => Uint8Array;

export function generateTenantCode(random: RandomBytes = randomBytes): string {
  const bytes = random(CODE_LENGTH);
  // 256 は 32 で割り切れるので、下位 5 ビットで選べば偏らない
  return Array.from(bytes, (b) => TENANT_CODE_ALPHABET[b & 31]).join("");
}

export function formatTenantCode(code: string): string {
  return code.match(new RegExp(`.{1,${GROUP}}`, "g"))?.join("-") ?? code;
}

// かな入力の「-」キーで入る長音と、ダッシュ・マイナスの類（NFKC では半角のハイフンにならないもの）
const SEPARATORS = /[-\s‐‑‒–—―−ー]/g;

// 正規化する前の生の入力の上限（API-01 の Input）。NFKC は結合文字が続くと長さの 2 乗の時間がかかるので、
// 長い入力は正規化せずに空（誤ったコード）として扱う。全角や区切りを足しても 12 文字のコードには十分
const MAX_RAW_LENGTH = 128;

// 照合の前に NFKC で全角の英数字・ハイフン・空白を半角にし、大文字にそろえ、ハイフン・長音・ダッシュ類と空白を除く
// （API-01 の手順 2。コードの 32 文字にはどれも含まれない）
export function normalizeTenantCode(input: string): string {
  if (input.length > MAX_RAW_LENGTH) return "";
  return input.normalize("NFKC").toUpperCase().replace(SEPARATORS, "");
}

// DB にはコードそのものではなく、この HMAC-SHA256（16 進）だけを持つ（T-02.code_hmac）
export function hashTenantCode(code: string, key: string): string {
  return createHmac("sha256", key)
    .update(normalizeTenantCode(code))
    .digest("hex");
}
