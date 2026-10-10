import { describe, expect, it } from "vitest";

import { assertTestDatabase, resetDatabase } from "./setup";

const ref = "testprojectref000001";
const otherRef = "prodprojectref000002";

describe("結合テストの準備: 接続先が検証用のプロジェクトのときだけ始める（検証設計書 前提環境）", () => {
  it("TEST_SUPABASE_PROJECT_REF が無ければ止まる", () => {
    expect(() =>
      assertTestDatabase({
        SUPABASE_DB_URL: `postgresql://postgres.${ref}:pw@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres`,
      }),
    ).toThrow(/TEST_SUPABASE_PROJECT_REF/);
  });

  it("SUPABASE_DB_URL が別のプロジェクトを指していれば止まる", () => {
    expect(() =>
      assertTestDatabase({
        TEST_SUPABASE_PROJECT_REF: ref,
        SUPABASE_DB_URL: `postgresql://postgres.${otherRef}:pw@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres`,
        NEXT_PUBLIC_SUPABASE_URL: `https://${ref}.supabase.co`,
      }),
    ).toThrow(/SUPABASE_DB_URL/);
  });

  it("パスワードに ref が入っているだけでは通さない", () => {
    expect(() =>
      assertTestDatabase({
        TEST_SUPABASE_PROJECT_REF: ref,
        SUPABASE_DB_URL: `postgresql://postgres.${otherRef}:${ref}@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres`,
        NEXT_PUBLIC_SUPABASE_URL: `https://${ref}.supabase.co`,
      }),
    ).toThrow(/SUPABASE_DB_URL/);
  });

  it("アプリが使う NEXT_PUBLIC_SUPABASE_URL が別のプロジェクトなら止まる", () => {
    expect(() =>
      assertTestDatabase({
        TEST_SUPABASE_PROJECT_REF: ref,
        SUPABASE_DB_URL: `postgresql://postgres.${ref}:pw@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres`,
        NEXT_PUBLIC_SUPABASE_URL: `https://${otherRef}.supabase.co`,
      }),
    ).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it("Session pooler の URI と直接接続の URI のどちらでも、検証用の ref なら通す", () => {
    const url = `https://${ref}.supabase.co`;
    expect(() =>
      assertTestDatabase({
        TEST_SUPABASE_PROJECT_REF: ref,
        SUPABASE_DB_URL: `postgresql://postgres.${ref}:pw@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres`,
        NEXT_PUBLIC_SUPABASE_URL: url,
      }),
    ).not.toThrow();
    expect(() =>
      assertTestDatabase({
        TEST_SUPABASE_PROJECT_REF: ref,
        SUPABASE_DB_URL: `postgresql://postgres:pw@db.${ref}.supabase.co:5432/postgres`,
        NEXT_PUBLIC_SUPABASE_URL: url,
      }),
    ).not.toThrow();
  });

  it("別のプロジェクトを指しているときは TRUNCATE の前に止まる", async () => {
    await expect(
      resetDatabase({
        TEST_SUPABASE_PROJECT_REF: ref,
        SUPABASE_DB_URL: `postgresql://postgres.${otherRef}:pw@127.0.0.1:1/postgres`,
        NEXT_PUBLIC_SUPABASE_URL: `https://${ref}.supabase.co`,
      }),
    ).rejects.toThrow(/SUPABASE_DB_URL/);
  });
});
