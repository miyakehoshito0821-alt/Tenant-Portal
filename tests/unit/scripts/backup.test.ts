// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  backupFileName,
  backupsToRemove,
  restoreHeader,
} from "../../../scripts/lib/backup";

// npm run db:backup（インフラ・実行環境設計書 §6 データストア運用）のファイル名・残す数・復元の前置き
describe("backupFileName", () => {
  it("接続先のユーザー名（Supabase の Session pooler ではプロジェクトの ID を含む）と、日本時間の日時（秒まで）を名前にする", () => {
    expect(
      backupFileName(
        "postgresql://postgres.abcdefgh:secret@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres",
        new Date("2026-10-11T19:05:09Z"),
      ),
    ).toBe("postgres.abcdefgh-20261012-040509.sql");
  });
});

describe("backupsToRemove（直近 3 回分を残す）", () => {
  it("同じ接続先のファイルのうち、新しい 3 つより古いものを返す。ほかの接続先と関係ないファイルは触らない", () => {
    const files = [
      "postgres.abc-20261001-040000.sql",
      "postgres.abc-20261008-040000.sql",
      "postgres.abc-20261009-040000.sql",
      "postgres.abc-20261011-040000.sql",
      "postgres.xyz-20260901-040000.sql",
      "memo.txt",
    ];

    expect(backupsToRemove(files, "postgres.abc", 3)).toEqual([
      "postgres.abc-20261001-040000.sql",
    ]);
  });

  it("3 つ以下なら何も消さない", () => {
    expect(
      backupsToRemove(["postgres.abc-20261001-040000.sql"], "postgres.abc", 3),
    ).toEqual([]);
  });
});

describe("restoreHeader", () => {
  it("トリガーを止め、public の表を空にしてから流し込む前置きを作る（表の名前は引用符で囲む）", () => {
    expect(restoreHeader(["books", "schema_migrations"])).toBe(
      [
        "-- npm run db:backup のファイル。psql --single-transaction -v ON_ERROR_STOP=1 -f <このファイル> で、同じマイグレーションを当てた DB に戻す",
        "SET session_replication_role = replica;",
        'TRUNCATE TABLE public."books", public."schema_migrations" CASCADE;',
        "",
      ].join("\n"),
    );
  });
});
