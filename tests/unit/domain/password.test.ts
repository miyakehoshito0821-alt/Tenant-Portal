// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  generatePassword,
  hashPassword,
  verifyPassword,
} from "@/domain/crypto/password";

// API・IPO 契約書「認証」: Argon2id（メモリ 19MiB・反復 2・並列 1）。運用者のスクリプトが初期パスワードを作る（R-12-6）
describe("パスワード", () => {
  it("ハッシュは Argon2id の PHC 形式で、メモリ 19MiB・反復 2・並列 1", async () => {
    const hash = await hashPassword("ABCD-EFGH-JKLM-NPQR-STUV");

    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });

  it("同じパスワードでも毎回ちがうハッシュ（ソルト）で、照合は正しいパスワードだけ通る", async () => {
    const a = await hashPassword("ABCD-EFGH-JKLM-NPQR-STUV");
    const b = await hashPassword("ABCD-EFGH-JKLM-NPQR-STUV");

    expect(a).not.toBe(b);
    expect(await verifyPassword(a, "ABCD-EFGH-JKLM-NPQR-STUV")).toBe(true);
    expect(await verifyPassword(a, "ABCD-EFGH-JKLM-NPQR-STUW")).toBe(false);
  });

  it("壊れたハッシュとの照合は通らない（例外にしない）", async () => {
    expect(await verifyPassword("not-a-hash", "ABCD")).toBe(false);
  });

  it("初期パスワードは 32 文字の集合から 20 文字を選び、4 文字ずつハイフンで区切る", () => {
    const password = generatePassword();

    expect(password).toMatch(
      /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}(-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}){4}$/,
    );
    expect(generatePassword()).not.toBe(password);
  });

  it("乱数源を差し替えると決まった文字列になる（下位 5 ビットで選ぶ）", () => {
    const password = generatePassword((size) =>
      Uint8Array.from({ length: size }, (_, i) => i),
    );

    expect(password).toBe("ABCD-EFGH-JKLM-NPQR-STUV");
  });
});
