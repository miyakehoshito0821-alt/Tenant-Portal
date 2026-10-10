import { Megaphone } from "lucide-react";

// C.E-01 計画停止の告知帯（S5、N-02）。告知文は API-29 から受け取り、運用者が登録した文面をそのまま出す。
// 期間が重なる告知は show_from の早い順に、モックの 1 行の形を告知ごとに重ねる
export function NoticeBanner({ messages }: { messages: string[] }) {
  if (messages.length === 0) return null;
  return (
    <div className="notice-stop" data-id="C.E-01" role="status">
      <Megaphone className="size-4 shrink-0 mt-0.5" />
      <div>
        {messages.map((message, i) => (
          <p key={i}>
            <b>計画停止のお知らせ</b>　{message}
          </p>
        ))}
      </div>
    </div>
  );
}
