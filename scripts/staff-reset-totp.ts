import { parseArgs } from "node:util";

import { envFileArg } from "./lib/env-file";
import { resetStaffTotp, runStaffScript } from "./lib/staff";

// 認証アプリの登録のやり直し（R-12-6）。その職員のログイン状態をすべて消し、次のログインで登録し直す（R-12-5）
// npx tsx scripts/staff-reset-totp.ts [--env <ファイル>] --email sato@example.com
const { envFile, rest } = envFileArg(process.argv.slice(2));
const { values } = parseArgs({
  args: rest,
  options: { email: { type: "string" } },
});

runStaffScript(async (client) => {
  if (!values.email) {
    throw new Error(
      "使い方: npx tsx scripts/staff-reset-totp.ts [--env <ファイル>] --email <メールアドレス>",
    );
  }
  await resetStaffTotp(client, { email: values.email });
  console.log(`認証アプリの登録を消しました: ${values.email}`);
  console.log("次のログインで認証アプリを登録し直します");
}, envFile);
