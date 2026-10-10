import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// 認証アプリの秘密鍵の暗号化（T-03.totp_secret_enc、T-04.pending_totp_secret_enc）。AES-256-GCM。
// 鍵 TOTP_ENCRYPTION_KEY は 32 バイトを base64 で書いた値（インフラ・実行環境設計書 §3）。
// 保存する形は「v1.{IV}.{認証タグ}.{暗号文}」（どれも base64url）。IV は 12 バイトを毎回新しく作る
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const VERSION = "v1";

export function parseTotpKey(value: string | undefined): Buffer {
  const key = Buffer.from(value?.trim() ?? "", "base64");
  if (key.length !== 32) {
    throw new Error(
      "TOTP_ENCRYPTION_KEY が 32 バイトを base64 で書いた値ではありません",
    );
  }
  return key;
}

export function encryptTotpSecret(secret: string, key: Buffer): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, {
    authTagLength: TAG_BYTES,
  });
  const encrypted = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final(),
  ]);
  // 認証タグは final() のあとでだけ取れる
  const tag = cipher.getAuthTag();
  return [VERSION, iv, tag, encrypted]
    .map((part) =>
      typeof part === "string" ? part : part.toString("base64url"),
    )
    .join(".");
}

// 鍵が違うか値が書き換えられていれば、final() が例外を投げる
export function decryptTotpSecret(value: string, key: Buffer): string {
  const [version, iv, tag, encrypted] = value.split(".");
  if (version !== VERSION || !iv || !tag || encrypted === undefined) {
    throw new Error("暗号化した秘密鍵の形が違います");
  }
  const decipher = createDecipheriv(
    ALGORITHM,
    key,
    Buffer.from(iv, "base64url"),
    { authTagLength: TAG_BYTES },
  );
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}
