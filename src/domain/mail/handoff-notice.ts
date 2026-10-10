// S-15 引き継ぎの通知メール（画面設計書 S-15、モック #S-15）。テキストメールで、モックの見え方を行に直す。
// テナントの氏名・部署・電話番号・メールアドレスは載せない（ADR-005）

const jst = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function buildHandoffNotice(input: {
  propertyName: string;
  tenantName: string;
  handedOffAt: Date;
  firstQuestion: string;
  callback: "tel" | "mail";
  // S-08 の URL（E-08）
  detailUrl: string;
}): { subject: string; text: string } {
  return {
    // E-04。MAIL_REDIRECT_TO の「【デモ】」は送信口（sender.ts）が付ける
    subject: `【テナントポータル】引き継ぎ: ${input.propertyName}／${input.tenantName}`,
    text: [
      // E-05
      "テナントポータルから、問い合わせが引き継がれました。",
      "",
      // E-06。引き継ぎ日時は日本時間の YYYY-MM-DD HH:MM
      `物件: ${input.propertyName}`,
      `テナント: ${input.tenantName}`,
      `引き継ぎ日時: ${jst.format(input.handedOffAt)}`,
      `最初の質問: ${input.firstQuestion}`,
      `折り返しの方法: ${input.callback === "tel" ? "電話" : "メール"}`,
      "",
      // E-07
      "テナントの連絡先と、やりとりの全体は、ポータルの引き継ぎの詳細で確かめてください。夜間・休日の引き継ぎは、翌営業日の対応になるとテナントに案内しています。",
      "",
      // E-08
      "引き継ぎの詳細を開く",
      input.detailUrl,
      "",
      // E-09
      "このメールは送信専用です。返信しても届きません。",
    ].join("\n"),
  };
}
