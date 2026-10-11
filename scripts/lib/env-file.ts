import { readFileSync } from "node:fs";

import { parse } from "dotenv";

// 運用者のスクリプト（マイグレーション・職員）の接続先（インフラ・実行環境設計書 §4・§5）。
// 既定は .env.local（検証用）。本番は開発者の PC の本番用のファイル（例: .env.prod-db、Git 管理外）を --env で渡す。
// .env.production.local などの Next.js が読む名前は、手元のビルドに本番の値が入るので使わない

export const DEFAULT_ENV_FILE = ".env.local";

// ファイルの SUPABASE_DB_URL。読めない・無いならエラー（値は出さない）
export function readDbUrl(envFile: string): string {
  let text: Buffer;
  try {
    text = readFileSync(envFile);
  } catch {
    throw new Error(`${envFile} を読めません`);
  }
  const url = parse(text).SUPABASE_DB_URL?.trim();
  if (!url) throw new Error(`${envFile} に SUPABASE_DB_URL がありません`);
  return url;
}

// 引数から --env <ファイル>（または --env=<ファイル>）を取り出す。残りはそれぞれのスクリプトの引数
export function envFileArg(argv: string[]): {
  envFile: string;
  rest: string[];
} {
  const rest: string[] = [];
  let envFile = DEFAULT_ENV_FILE;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--env" && i + 1 < argv.length) {
      envFile = argv[++i];
    } else if (arg.startsWith("--env=")) {
      envFile = arg.slice("--env=".length);
    } else {
      rest.push(arg);
    }
  }
  return { envFile, rest };
}
