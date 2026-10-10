// @vitest-environment node
import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  decryptTotpSecret,
  encryptTotpSecret,
  parseTotpKey,
} from "@/domain/crypto/totp-secret";

// 認証アプリの秘密鍵の暗号化（AES-256-GCM、TOTP_ENCRYPTION_KEY は 32 バイトを base64 で書いた値）
describe("認証アプリの秘密鍵の暗号化", () => {
  const key = parseTotpKey(randomBytes(32).toString("base64"));

  it("暗号化した値は元の秘密鍵を含まず、毎回ちがい、復号すると元に戻る", () => {
    const secret = "JBSWY3DPEHPK3PXP";

    const a = encryptTotpSecret(secret, key);
    const b = encryptTotpSecret(secret, key);

    expect(a).not.toContain(secret);
    expect(a).not.toBe(b);
    expect(decryptTotpSecret(a, key)).toBe(secret);
    expect(decryptTotpSecret(b, key)).toBe(secret);
  });

  it("別の鍵や書き換えた値では復号できない（GCM の認証タグ）", () => {
    const enc = encryptTotpSecret("JBSWY3DPEHPK3PXP", key);
    const other = parseTotpKey(randomBytes(32).toString("base64"));
    // 暗号文の先頭の 1 バイトを反転させる
    const [version, iv, tag, encrypted] = enc.split(".");
    const bytes = Buffer.from(encrypted, "base64url");
    bytes[0] ^= 0xff;
    const tampered = [version, iv, tag, bytes.toString("base64url")].join(".");

    expect(() => decryptTotpSecret(enc, other)).toThrow();
    expect(() => decryptTotpSecret(tampered, key)).toThrow();
  });

  it("鍵が 32 バイトの base64 でなければ止まる", () => {
    expect(() => parseTotpKey(undefined)).toThrow(/TOTP_ENCRYPTION_KEY/);
    expect(() => parseTotpKey(randomBytes(16).toString("base64"))).toThrow(
      /TOTP_ENCRYPTION_KEY/,
    );
  });
});
