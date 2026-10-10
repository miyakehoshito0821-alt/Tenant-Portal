import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Client } from "pg";

import { verifyPassword } from "@/domain/crypto/password";

import {
  createStaff,
  resetStaffPassword,
  resetStaffTotp,
} from "../../scripts/lib/staff";

import { connectTestDatabase, resetDatabase } from "./setup";

// TC-79 運用者のスクリプト（R-12-6, R-12-5）。scripts/staff-*.ts が呼ぶ処理を検証用 DB に対して呼ぶ。
// 「新しいパスワードでログインでき、古いパスワードは E-CREDENTIALS」「初回ログインで S-14 に進む」は
// ログイン（API-08、タスク 18）で確かめる。ここではハッシュの照合と totp_secret_enc で確かめる
let client: Client;

beforeAll(async () => {
  client = await connectTestDatabase();
});

afterAll(async () => {
  await client.end();
});

beforeEach(async () => {
  await resetDatabase();
});

type UserRow = {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  totp_secret_enc: string | null;
  is_inquiry: boolean;
  is_maintainer: boolean;
  status: string;
};

async function users(): Promise<UserRow[]> {
  const { rows } = await client.query<UserRow>(
    "select id, email, name, password_hash, totp_secret_enc, is_inquiry, is_maintainer, status from users",
  );
  return rows;
}

async function sessionCount(userId: string): Promise<number> {
  const { rows } = await client.query<{ n: string }>(
    "select count(*) as n from staff_sessions where user_id = $1",
    [userId],
  );
  return Number(rows[0].n);
}

// ログイン中（active）とワンタイムコード待ち（pending_mfa）のセッションを 1 つずつ作る
async function addSessions(userId: string): Promise<void> {
  await client.query(
    "insert into staff_sessions (token_hash, user_id, stage, authenticated_at) values ($1, $2, 'active', now())",
    [`active-${userId}`, userId],
  );
  await client.query(
    "insert into staff_sessions (token_hash, user_id) values ($1, $2)",
    [`pending-${userId}`, userId],
  );
}

describe("TC-79 運用者のスクリプト", () => {
  it("TC-79 #1 職員の作成: T-03 に 1 行（Argon2id、秘密鍵なし、問い合わせ担当だけ）。初期パスワードを 1 度だけ返す", async () => {
    const created = await createStaff(client, {
      email: "sato@example.com",
      name: "佐藤 一郎",
      inquiry: true,
      maintainer: false,
    });

    const rows = await users();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      email: "sato@example.com",
      name: "佐藤 一郎",
      totp_secret_enc: null,
      is_inquiry: true,
      is_maintainer: false,
      status: "active",
    });
    expect(rows[0].password_hash).toMatch(/^\$argon2id\$/);
    expect(rows[0].password_hash).not.toContain(created.password);
    expect(await verifyPassword(rows[0].password_hash, created.password)).toBe(
      true,
    );
  });

  it("TC-79 #2 パスワードの再設定: password_hash が変わり、その職員の T-04 がすべて消える（ほかの職員のは残る）", async () => {
    const old = await createStaff(client, {
      email: "sato@example.com",
      name: "佐藤",
      inquiry: true,
      maintainer: false,
    });
    await createStaff(client, {
      email: "suzuki@example.com",
      name: "鈴木",
      inquiry: false,
      maintainer: true,
    });
    const [sato, suzuki] = (await users()).sort((a, b) =>
      a.email.localeCompare(b.email),
    );
    await addSessions(sato.id);
    await addSessions(suzuki.id);

    // メールアドレスは大文字と小文字を区別しない（uq_users_email）
    const reset = await resetStaffPassword(client, {
      email: "Sato@Example.com",
    });

    const after = (await users()).find((u) => u.id === sato.id);
    expect(after?.password_hash).not.toBe(sato.password_hash);
    expect(
      await verifyPassword(after?.password_hash ?? "", reset.password),
    ).toBe(true);
    expect(await verifyPassword(after?.password_hash ?? "", old.password)).toBe(
      false,
    );
    expect(await sessionCount(sato.id)).toBe(0);
    expect(await sessionCount(suzuki.id)).toBe(2);
  });

  it("TC-79 #3 認証アプリの登録のやり直し: totp_secret_enc が空になり、T-04 がすべて消える", async () => {
    await createStaff(client, {
      email: "sato@example.com",
      name: "佐藤",
      inquiry: true,
      maintainer: true,
    });
    const [sato] = await users();
    await client.query(
      "update users set totp_secret_enc = 'v1.a.b.c' where id = $1",
      [sato.id],
    );
    await addSessions(sato.id);

    await resetStaffTotp(client, { email: "sato@example.com" });

    const [after] = await users();
    expect(after.totp_secret_enc).toBeNull();
    expect(after.password_hash).toBe(sato.password_hash);
    expect(await sessionCount(sato.id)).toBe(0);
  });

  it("TC-79 #4 権限を 1 つも付けずに作成すると、エラーで止まり T-03 は増えない", async () => {
    await expect(
      createStaff(client, {
        email: "sato@example.com",
        name: "佐藤",
        inquiry: false,
        maintainer: false,
      }),
    ).rejects.toThrow(/権限/);
    expect(await users()).toHaveLength(0);
  });

  it("登録されていないメールアドレスの再設定・やり直しは、エラーで止まる", async () => {
    await expect(
      resetStaffPassword(client, { email: "nobody@example.com" }),
    ).rejects.toThrow(/nobody@example.com/);
    await expect(
      resetStaffTotp(client, { email: "nobody@example.com" }),
    ).rejects.toThrow(/nobody@example.com/);
  });

  it("同じメールアドレス（大文字と小文字の違いだけ）の職員は作れず、T-03 は増えない（R-12-1）", async () => {
    await createStaff(client, {
      email: "sato@example.com",
      name: "佐藤",
      inquiry: true,
      maintainer: false,
    });

    await expect(
      createStaff(client, {
        email: "SATO@example.com",
        name: "佐藤",
        inquiry: true,
        maintainer: false,
      }),
    ).rejects.toThrow(/uq_users_email/);
    expect(await users()).toHaveLength(1);
  });

  it("メールアドレスの形でなければ、エラーで止まり T-03 は増えない", async () => {
    await expect(
      createStaff(client, {
        email: "sato",
        name: "佐藤",
        inquiry: true,
        maintainer: false,
      }),
    ).rejects.toThrow(/メールアドレス/);
    expect(await users()).toHaveLength(0);
  });
});
