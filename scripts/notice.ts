import { runNotice } from "./lib/notice";

// npm run notice -- <add | list | cancel> ...（計画停止の告知 T-14 の運用者のスクリプト。使い方は lib/notice.ts）
runNotice(process.argv.slice(2), {
  now: new Date(),
  print: (line) => console.log(line),
}).then((code) => {
  process.exitCode = code;
});
