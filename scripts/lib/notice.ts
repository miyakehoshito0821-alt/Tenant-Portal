import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { parse } from "dotenv";
import { Client } from "pg";

// 計画停止の告知（T-14、N-02、画面設計書 S5）の運用者のスクリプト（API・IPO 契約書「認証」の運用者のスクリプト）。
// npm run notice -- add --start "YYYY-MM-DD HH:MM" --end "YYYY-MM-DD HH:MM" [--message <告知文>] [--env <ファイル>]
// npm run notice -- list [--env <ファイル>]
// npm run notice -- cancel <ID> [--env <ファイル>]
// 日時はすべて日本時間。失敗したら理由を出して終了コード 1 で止まり、DB は変えない

const USAGE = [
  "使い方:",
  '  npm run notice -- add --start "YYYY-MM-DD HH:MM" --end "YYYY-MM-DD HH:MM" [--message <告知文>] [--env <ファイル>]',
  "  npm run notice -- list [--env <ファイル>]",
  "  npm run notice -- cancel <ID> [--env <ファイル>]",
].join("\n");

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
// 告知は停止の 7 日前から出す（N-02）
const LEAD_MS = 7 * DAY;
// 停止は 2 時〜5 時のあいだで 2 時間以内（N-02）
const WINDOW_START_MIN = 2 * 60;
const WINDOW_END_MIN = 5 * 60;
const MAX_LENGTH_MS = 2 * 60 * MIN;
// 告知文の長さ（T-14.message）
const MESSAGE_MAX = 200;
// 日本時間（UTC+9、夏時間なし）
const JST_OFFSET_MS = 9 * 60 * MIN;
const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

class NoticeError extends Error {}

type Deps = {
  now: Date;
  print: (line: string) => void;
  // 接続先を開く。省けば --env のファイルの SUPABASE_DB_URL に接続する
  connect?: (envFile: string) => Promise<Client>;
};

type Notice = {
  id: string;
  message: string;
  showFrom: Date;
  showUntil: Date;
};

// npm run notice の本体。終了コードを返す
export async function runNotice(argv: string[], deps: Deps): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        start: { type: "string" },
        end: { type: "string" },
        message: { type: "string" },
        env: { type: "string", default: ".env.local" },
      },
    });
  } catch (error) {
    deps.print(`${error instanceof Error ? error.message : error}\n${USAGE}`);
    return 1;
  }
  const { values, positionals } = parsed;
  const [command, ...rest] = positionals;
  if (!["add", "list", "cancel"].includes(command ?? "")) {
    deps.print(USAGE);
    return 1;
  }

  let client: Client | undefined;
  const ownsClient = !deps.connect;
  try {
    client = await (deps.connect ?? connectFromEnvFile)(values.env!);
    if (command === "add") {
      const notice = await addNotice(client, values, deps.now);
      deps.print("告知を登録しました:");
      deps.print(describe(notice));
    } else if (command === "list") {
      const notices = await listNotices(client, deps.now);
      deps.print(
        notices.length === 0
          ? "表示中・これからの告知はありません"
          : notices.map(describe).join("\n"),
      );
    } else {
      const notice = await cancelNotice(client, rest[0], deps.now);
      deps.print("告知を取り消しました（行は残し、表示を止めました）:");
      deps.print(describe(notice));
    }
    return 0;
  } catch (error) {
    if (error instanceof NoticeError) {
      deps.print(error.message);
      return 1;
    }
    deps.print(
      `失敗しました: ${error instanceof Error ? error.message : String(error)}`,
    );
    return 1;
  } finally {
    if (client && ownsClient) await client.end();
  }
}

async function connectFromEnvFile(envFile: string): Promise<Client> {
  let text: Buffer;
  try {
    text = readFileSync(envFile);
  } catch {
    throw new NoticeError(`${envFile} を読めません`);
  }
  const connectionString = parse(text).SUPABASE_DB_URL?.trim();
  if (!connectionString) {
    throw new NoticeError(`${envFile} に SUPABASE_DB_URL がありません`);
  }
  const client = new Client({
    connectionString,
    // Supabase の sslmode=require 相当（暗号化する、証明書は検証しない）
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  return client;
}

// add。N-02 の規則に反したら NoticeError
async function addNotice(
  client: Client,
  input: { start?: string; end?: string; message?: string },
  now: Date,
): Promise<Notice> {
  if (!input.start || !input.end) {
    throw new NoticeError(`--start と --end が要ります\n${USAGE}`);
  }
  const start = parseJst(input.start, "--start");
  const end = parseJst(input.end, "--end");
  if (jstDate(start) !== jstDate(end)) {
    throw new NoticeError("開始と終了は同じ日にしてください（2:00〜5:00）");
  }
  if (
    minutesOfDay(start) < WINDOW_START_MIN ||
    minutesOfDay(end) > WINDOW_END_MIN
  ) {
    throw new NoticeError("停止は 2:00〜5:00 のあいだに収めてください");
  }
  if (end.getTime() <= start.getTime()) {
    throw new NoticeError("終了は開始より後にしてください");
  }
  if (end.getTime() - start.getTime() > MAX_LENGTH_MS) {
    throw new NoticeError("停止は 2 時間以内にしてください");
  }
  if (start.getTime() - now.getTime() < LEAD_MS) {
    throw new NoticeError(
      "告知は停止の 7 日前から出すので、開始は今から 7 日以上先にしてください",
    );
  }
  const message = input.message ?? defaultMessage(start, end);
  if (message.length < 1 || message.length > MESSAGE_MAX) {
    throw new NoticeError(`告知文は 1〜${MESSAGE_MAX} 字にしてください`);
  }
  const month = jstDate(start).slice(0, 7);
  const sameMonth = (await allNotices(client)).filter(
    (n) => !cancelled(n) && jstDate(stopStart(n)).slice(0, 7) === month,
  );
  if (sameMonth.length > 0) {
    throw new NoticeError(
      `${month} にはほかの停止があります（月 1 回まで）: ${sameMonth.map((n) => n.id).join(", ")}`,
    );
  }
  const { rows } = await client.query<Row>(
    `insert into notices (message, show_from, show_until) values ($1, $2, $3)
     returning id, message, show_from, show_until`,
    [message, new Date(start.getTime() - LEAD_MS), end],
  );
  return toNotice(rows[0]);
}

// list。表示中とこれからの告知（show_until が今より後）を show_from の早い順に
async function listNotices(client: Client, now: Date): Promise<Notice[]> {
  const { rows } = await client.query<Row>(
    `select id, message, show_from, show_until from notices
     where show_until > $1 order by show_from`,
    [now],
  );
  return rows.map(toNotice);
}

// cancel。行は消さず（T-14 は削除しない）、show_until を今、show_from を「今の 1 秒前」とそれまでの早い方にする
async function cancelNotice(
  client: Client,
  id: string | undefined,
  now: Date,
): Promise<Notice> {
  if (
    !id ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  ) {
    throw new NoticeError(`取り消す告知の ID を渡してください\n${USAGE}`);
  }
  const { rows } = await client.query<Row>(
    `update notices
     set show_until = $2, show_from = least(show_from, $3)
     where id = $1 and show_until > $2
     returning id, message, show_from, show_until`,
    [id, now, new Date(now.getTime() - 1000)],
  );
  if (rows.length === 0) {
    throw new NoticeError(
      `表示中・これからの告知に ${id} はありません（終わった・取り消し済みの告知は取り消せません）`,
    );
  }
  return toNotice(rows[0]);
}

type Row = { id: string; message: string; show_from: Date; show_until: Date };

function toNotice(row: Row): Notice {
  return {
    id: row.id,
    message: row.message,
    showFrom: row.show_from,
    showUntil: row.show_until,
  };
}

async function allNotices(client: Client): Promise<Notice[]> {
  const { rows } = await client.query<Row>(
    "select id, message, show_from, show_until from notices",
  );
  return rows.map(toNotice);
}

// 停止の開始と終了は、show_from + 7 日と show_until として読み戻す
function stopStart(n: Notice): Date {
  return new Date(n.showFrom.getTime() + LEAD_MS);
}

// 取り消すと show_until が停止の開始（show_from + 7 日）以前になる
function cancelled(n: Notice): boolean {
  return n.showUntil.getTime() <= stopStart(n).getTime();
}

function describe(n: Notice): string {
  const start = stopStart(n);
  return [
    n.id,
    `停止 ${formatJst(start)}〜${formatJst(n.showUntil).slice(11)}`,
    `表示 ${formatJst(n.showFrom)}〜${formatJst(n.showUntil)}`,
    n.message,
  ].join("  ");
}

// C.E-01 の例と同じ形の告知文
function defaultMessage(start: Date, end: Date): string {
  const s = new Date(start.getTime() + JST_OFFSET_MS);
  const time = (d: Date) => {
    const j = new Date(d.getTime() + JST_OFFSET_MS);
    return `${j.getUTCHours()}:${String(j.getUTCMinutes()).padStart(2, "0")}`;
  };
  return `${s.getUTCMonth() + 1}月${s.getUTCDate()}日（${WEEKDAYS[s.getUTCDay()]}）${time(start)}〜${time(end)} は、メンテナンスのため利用できません。`;
}

// 日本時間の "YYYY-MM-DD HH:MM"。形が違う・無い日時なら NoticeError
function parseJst(text: string, name: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(text);
  if (m) {
    const date = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+09:00`);
    if (!Number.isNaN(date.getTime()) && formatJst(date) === text) return date;
  }
  throw new NoticeError(
    `${name} は日本時間の "YYYY-MM-DD HH:MM" で渡してください: ${text}`,
  );
}

// 日本時間の "YYYY-MM-DD HH:MM"
function formatJst(date: Date): string {
  return new Date(date.getTime() + JST_OFFSET_MS)
    .toISOString()
    .slice(0, 16)
    .replace("T", " ");
}

function jstDate(date: Date): string {
  return formatJst(date).slice(0, 10);
}

function minutesOfDay(date: Date): number {
  const j = new Date(date.getTime() + JST_OFFSET_MS);
  return j.getUTCHours() * 60 + j.getUTCMinutes();
}
