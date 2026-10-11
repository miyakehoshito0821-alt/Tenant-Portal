import { parseArgs } from "node:util";

import { envFileArg } from "./lib/env-file";
import { resetStaffPassword, runStaffScript } from "./lib/staff";

// パスワードの再設定（R-12-6）。新しいパスワードを 1 度だけ表示し、その職員のログイン状態をすべて消す
// npx tsx scripts/staff-reset-password.ts [--env <ファイル>] --email sato@example.com
const { envFile, rest } = envFileArg(process.argv.slice(2));
const { values } = parseArgs({
  args: rest,
  options: { email: { type: "string" } },
});

runStaffScript(async (client) => {
  if (!values.email) {
    throw new Error(
      "使い方: npx tsx scripts/staff-reset-password.ts [--env <ファイル>] --email <メールアドレス>",
    );
  }
  const { password } = await resetStaffPassword(client, {
    email: values.email,
  });
  console.log(`パスワードを再設定しました: ${values.email}`);
  console.log("新しいパスワード（DB には残りません。職員に渡してください）:");
  console.log(`  ${password}`);
  console.log("ログイン中の画面はすべてログアウトしました");
}, envFile);
