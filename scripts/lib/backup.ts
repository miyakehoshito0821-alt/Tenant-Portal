// npm run db:backup の部品（インフラ・実行環境設計書 §6 データストア運用）。ファイル名・残す数・復元の前置き

// 日本時間（UTC+9、夏時間なし）
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

// 接続先の名前。Supabase の Session pooler はホスト名が地域で共通なので、プロジェクトの ID を含むユーザー名を使う
export function backupPrefix(connectionString: string): string {
  const url = new URL(connectionString);
  const name = decodeURIComponent(url.username) || url.hostname.split(".")[0];
  // ファイル名に使えない文字は _ にする
  return name.replace(/[^A-Za-z0-9._-]/g, "_");
}

// {接続先}-{YYYYMMDD}-{HHMMSS}.sql（日本時間）。名前の順が時刻の順になる
export function backupFileName(connectionString: string, now: Date): string {
  const jst = new Date(now.getTime() + JST_OFFSET_MS).toISOString();
  const stamp = `${jst.slice(0, 10).replace(/-/g, "")}-${jst.slice(11, 19).replace(/:/g, "")}`;
  return `${backupPrefix(connectionString)}-${stamp}.sql`;
}

// 同じ接続先のバックアップのうち、新しい keep 個より古いもの（消す対象）
export function backupsToRemove(
  files: string[],
  prefix: string,
  keep: number,
): string[] {
  const pattern = new RegExp(
    `^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-\\d{8}-\\d{6}\\.sql$`,
  );
  const mine = files.filter((f) => pattern.test(f)).sort();
  return mine.slice(0, Math.max(0, mine.length - keep));
}

// ファイルの先頭に置く前置き。トリガー（外部キーの確かめを含む）を止め、public の表を空にしてから、
// pg_dump のデータ（COPY）を流す。スキーマはマイグレーションで作るので、データだけを持つ
export function restoreHeader(tables: string[]): string {
  const list = tables
    .map((t) => `public."${t.replace(/"/g, '""')}"`)
    .join(", ");
  return [
    "-- npm run db:backup のファイル。psql --single-transaction -v ON_ERROR_STOP=1 -f <このファイル> で、同じマイグレーションを当てた DB に戻す",
    "SET session_replication_role = replica;",
    `TRUNCATE TABLE ${list} CASCADE;`,
    "",
  ].join("\n");
}
