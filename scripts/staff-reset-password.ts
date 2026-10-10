import { parseArgs } from "node:util";

import { resetStaffPassword, runStaffScript } from "./lib/staff";

// パスワードの再設定（R-12-6）。新しいパスワードを 1 度だけ表示し、その職員のログイン状態をすべて消す
// npx tsx scripts/staff-reset-password.ts --email sato@example.com
const { values } = parseArgs({ options: { email: { type: "string" } } });

runStaffScript(async (client) => {
  if (!values.email) {
    throw new Error(
      "使い方: npx tsx scripts/staff-reset-password.ts --email <メールアドレス>",
    );
  }
  const { password } = await resetStaffPassword(client, {
    email: values.email,
  });
  console.log(`パスワードを再設定しました: ${values.email}`);
  console.log("新しいパスワード（DB には残りません。職員に渡してください）:");
  console.log(`  ${password}`);
  console.log("ログイン中の画面はすべてログアウトしました");
});
