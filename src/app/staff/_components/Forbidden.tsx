import Link from "next/link";

// C.E-12 権限なしの表示（画面設計書「共通レイアウト」）。権限の無い職員画面を URL で開いたとき、画面本体の代わりに出す

const ROLE_LABEL = {
  inquiry: "問い合わせ担当",
  maintainer: "マニュアル保守担当",
} as const;

export function Forbidden({
  role,
  home,
}: {
  role: keyof typeof ROLE_LABEL;
  // 最初の画面（S-07 または S-11）
  home: string;
}) {
  return (
    <div className="p-8">
      <div
        className="card p-6 max-w-[520px] flex flex-col gap-3"
        data-id="C.E-12"
      >
        <h1 className="text-lg font-bold">このページを開く権限がありません</h1>
        <p className="text-sm text-fg-muted">
          この画面は「{ROLE_LABEL[role]}
          」の権限を持つ職員だけが使えます。権限が必要な場合は、システムの運用担当に依頼してください。
        </p>
        <Link className="btn-secondary self-start" href={home}>
          最初の画面へ
        </Link>
      </div>
    </div>
  );
}
