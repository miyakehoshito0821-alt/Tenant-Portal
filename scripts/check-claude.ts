import { config } from "dotenv";

import { runCheckClaude } from "./lib/check-claude";

// .env.local は Next.js の実行時にしか読まれないので明示的に読む（要求定義書 §6 実装上の注意）
config({ path: ".env.local", quiet: true });

runCheckClaude({ env: process.env, log: (line) => console.log(line) })
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
