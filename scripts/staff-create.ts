import { parseArgs } from "node:util";

import { envFileArg } from "./lib/env-file";
import { createStaff, runStaffScript } from "./lib/staff";

// 職員の作成（R-12-6）。初期パスワードはここで 1 度だけ表示する。初回ログインで認証アプリを登録する（R-12-5）
// npx tsx scripts/staff-create.ts [--env <ファイル>] --email sato@example.com --name "佐藤 一郎" --inquiry [--maintainer]
const { envFile, rest } = envFileArg(process.argv.slice(2));
const { values } = parseArgs({
  args: rest,
  options: {
    email: { type: "string" },
    name: { type: "string" },
    inquiry: { type: "boolean", default: false },
    maintainer: { type: "boolean", default: false },
  },
});

runStaffScript(async (client) => {
  if (!values.email || !values.name) {
    throw new Error(
      "使い方: npx tsx scripts/staff-create.ts [--env <ファイル>] --email <メールアドレス> --name <表示名> [--inquiry] [--maintainer]",
    );
  }
  const { password } = await createStaff(client, {
    email: values.email,
    name: values.name,
    inquiry: values.inquiry,
    maintainer: values.maintainer,
  });
  console.log(`職員を作りました: ${values.name} <${values.email}>`);
  console.log("初期パスワード（DB には残りません。職員に渡してください）:");
  console.log(`  ${password}`);
  console.log("初回ログインで認証アプリを登録します");
}, envFile);
