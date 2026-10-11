import { formatJstDateTime } from "@/domain/datetime";

// JOB-01 の手順 7 のエラーの要約メール（インフラ・実行環境設計書 §7 エラーの知らせ）。テキストメールで、宛先は開発者。
// T-15 には個人情報を書かないので、要約をそのまま載せる（N-06）

export function buildErrorDigest(input: {
  // 日本時間の YYYY-MM-DD（前日）
  day: string;
  counts: { code: string; count: number }[];
  latest: {
    occurredAt: Date;
    operation: string;
    code: string;
    message: string;
  }[];
}): { subject: string; text: string } {
  const total = input.counts.reduce((sum, c) => sum + c.count, 0);
  return {
    subject: `【テナントポータル】前日のエラー ${total} 件（${input.day}）`,
    text: [
      `テナントポータルで、${input.day}（日本時間）に ${total} 件のエラーを記録しました。`,
      "",
      "種類別の件数",
      ...input.counts.map((c) => `${c.code}: ${c.count} 件`),
      "",
      `新しい順に ${input.latest.length} 件`,
      ...input.latest.map(
        (e) =>
          `${formatJstDateTime(e.occurredAt)} ${e.operation} ${e.code} ${e.message}`,
      ),
      "",
      "詳しくは Supabase の error_events と、Vercel のログで確かめてください。",
      "このメールは送信専用です。返信しても届きません。",
    ].join("\n"),
  };
}
