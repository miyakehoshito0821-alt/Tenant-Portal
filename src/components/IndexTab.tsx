import { BookOpen } from "lucide-react";

// シグネチャ部品: 根拠のインデックスタブ（画面設計書 §3 部品 .index-tab、モックの tabsHtml）
export function IndexTab({
  dataId,
  bookName,
  page,
  onClick,
}: {
  dataId: string;
  bookName: string;
  page: number;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      className="index-tab"
      data-id={dataId}
      onClick={onClick}
    >
      <BookOpen className="size-4 self-center" />
      <span>{bookName}</span>
      <span className="page">p.{page}</span>
    </button>
  );
}
