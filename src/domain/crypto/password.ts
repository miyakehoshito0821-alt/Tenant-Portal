import { randomBytes } from "node:crypto";

import { hash, verify } from "@node-rs/argon2";

import { TENANT_CODE_ALPHABET, type RandomBytes } from "@/domain/tenant-code";

// 職員のパスワード（API・IPO 契約書「認証」）。Argon2id、メモリ 19MiB・反復 2・並列 1（OWASP の推奨値）。
// アルゴリズムは @node-rs/argon2 の既定の Argon2id（Algorithm は const enum で isolatedModules では import できない）
const OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

// 壊れたハッシュとの照合は、例外ではなく「違う」として扱う
export async function verifyPassword(
  passwordHash: string,
  password: string,
): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

// 運用者のスクリプトが作る初期パスワード（R-12-6）。テナントコードと同じ見間違えにくい 32 文字から 20 文字（100 ビット）を選び、
// 4 文字ずつハイフンで区切る。ハイフンもパスワードの一部
const PASSWORD_LENGTH = 20;
const GROUP = 4;

export function generatePassword(random: RandomBytes = randomBytes): string {
  // 256 は 32 で割り切れるので、下位 5 ビットで選べば偏らない
  const chars = Array.from(
    random(PASSWORD_LENGTH),
    (b) => TENANT_CODE_ALPHABET[b & 31],
  ).join("");
  return chars.match(new RegExp(`.{${GROUP}}`, "g"))?.join("-") ?? chars;
}
