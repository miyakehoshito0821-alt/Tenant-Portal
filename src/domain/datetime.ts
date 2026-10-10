// 画面とメールの日時の表示（日本時間の YYYY-MM-DD HH:MM。画面設計書 S-07.E-08・S-08.E-05・S-15.E-06）
const jst = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function formatJstDateTime(date: Date): string {
  return jst.format(date);
}

// 日本時間の YYYY-MM-DD（API-16 のファイル名）
export function formatJstDate(date: Date): string {
  return formatJstDateTime(date).slice(0, 10);
}
