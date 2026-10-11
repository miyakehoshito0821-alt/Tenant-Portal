// @vitest-environment node
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { envFileArg, readDbUrl } from "../../../scripts/lib/env-file";

// 運用者のスクリプト（マイグレーション・職員）の接続先（インフラ・実行環境設計書 §4・§5）。
// --env のファイルの SUPABASE_DB_URL だけを読む（既定は .env.local の検証用、本番は本番用のファイル）
describe("readDbUrl", () => {
  const dir = mkdtempSync(join(tmpdir(), "env-file-"));

  it("ファイルの SUPABASE_DB_URL を返す（前後の空白は除く）", () => {
    const file = join(dir, "prod.env");
    writeFileSync(
      file,
      "OTHER=1\nSUPABASE_DB_URL = postgresql://u:p@h:5432/postgres \n",
    );

    expect(readDbUrl(file)).toBe("postgresql://u:p@h:5432/postgres");
  });

  it("ファイルが無い・SUPABASE_DB_URL が無いならエラー（ファイル名を出し、値は出さない）", () => {
    const empty = join(dir, "empty.env");
    writeFileSync(empty, "OTHER=1\n");

    expect(() => readDbUrl(join(dir, "none.env"))).toThrow(
      "none.env を読めません",
    );
    expect(() => readDbUrl(empty)).toThrow(
      "empty.env に SUPABASE_DB_URL がありません",
    );
  });
});

describe("envFileArg", () => {
  it("--env の値を返し、残りの引数から取り除く。無ければ .env.local", () => {
    expect(
      envFileArg(["--email", "a@example.com", "--env", ".env.prod-db"]),
    ).toEqual({
      envFile: ".env.prod-db",
      rest: ["--email", "a@example.com"],
    });
    expect(envFileArg(["--env=.env.prod-db"])).toEqual({
      envFile: ".env.prod-db",
      rest: [],
    });
    expect(envFileArg(["--email", "a@example.com"])).toEqual({
      envFile: ".env.local",
      rest: ["--email", "a@example.com"],
    });
  });
});
