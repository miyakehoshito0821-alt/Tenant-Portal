"use client";

import { ChevronLeft, Info, Mail, Phone, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";

import { formatAnswer } from "@/app/_components/AnswerCard";
import { PageViewer, type PageSource } from "@/app/_components/PageViewer";
import { IndexTab } from "@/components/IndexTab";
import { formatJstDateTime } from "@/domain/datetime";
import type { HandedOffQuestion } from "@/domain/repositories/questions";
import type { HandoffDetail } from "@/domain/services/handoff-list";

// S-08 引き継ぎの詳細（画面設計書 S-08、モック #S-08）。根拠のタブ（E-17）から S-03 を開く

function cardClass(question: HandedOffQuestion): string {
  if (question.result === "refused") return "answer-card is-refusal";
  return question.result === "answered" ? "answer-card" : "answer-card is-none";
}

export function HandoffDetailView({
  detail,
  backHref,
}: {
  // API-14 の結果。null は読み込めない・存在しない（E-15）
  detail: HandoffDetail | null;
  // S-07 へ戻るリンク（絞り込みはそのまま）
  backHref: string;
}) {
  const [openSource, setOpenSource] = useState<PageSource | null>(null);
  const closeSource = useCallback(() => setOpenSource(null), []);

  // S-03 を開く。ブラウザの戻るで閉じられるよう、履歴を 1 つ積む（画面設計書 S-03 操作「閉じる」）
  function openPage(source: PageSource): void {
    window.history.pushState(null, "");
    setOpenSource(source);
  }

  return (
    <section id="S-08" className="p-6 lg:p-8">
      <div className="flex flex-col gap-5 max-w-[1100px]">
        <Link
          href={backHref}
          className="btn-ghost self-start"
          data-id="S-08.E-01"
        >
          <ChevronLeft className="size-4" />
          引き継ぎの一覧に戻る
        </Link>
        {detail ? (
          <div className="grid lg:grid-cols-[1fr_320px] gap-6 items-start">
            <div className="flex flex-col gap-4 min-w-0">
              <h1 className="text-xl font-bold" data-id="S-08.E-02">
                やりとり
              </h1>
              <div className="flex flex-col gap-4" data-id="S-08.E-03">
                {detail.questions.map((question, i) => [
                  <p key={`${i}-q`} className="bubble-q" data-id="S-08.E-16">
                    {question.body}
                  </p>,
                  <div
                    key={`${i}-a`}
                    className={cardClass(question)}
                    data-id="S-08.E-18"
                  >
                    <Badges question={question} />
                    <CardBody question={question} onOpenSource={openPage} />
                  </div>,
                ])}
              </div>
            </div>
            <aside
              className="card p-5 flex flex-col gap-4 lg:sticky lg:top-6"
              data-id="S-08.E-04"
            >
              <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-2 text-sm">
                <dt className="text-fg-meta">引き継ぎ日時</dt>
                <dd data-id="S-08.E-05">
                  {formatJstDateTime(detail.createdAt)}
                </dd>
                <dt className="text-fg-meta">物件</dt>
                <dd data-id="S-08.E-06">{detail.propertyName}</dd>
                <dt className="text-fg-meta">テナント</dt>
                <dd data-id="S-08.E-07">{detail.tenantName}</dd>
              </dl>
              {detail.contact ? (
                <div
                  className="border-t border-main-300 pt-4 flex flex-col gap-2"
                  data-id="S-08.E-08"
                >
                  <p className="text-xs text-fg-meta">折り返しの方法</p>
                  <p
                    className="text-lg font-bold flex items-center gap-2"
                    data-id="S-08.E-09"
                  >
                    {detail.callback === "tel" ? (
                      <>
                        <Phone className="size-5" />
                        電話で折り返す
                      </>
                    ) : (
                      <>
                        <Mail className="size-5" />
                        メールで折り返す
                      </>
                    )}
                  </p>
                  <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-2 text-sm mt-2">
                    <dt className="text-fg-meta">氏名</dt>
                    <dd data-id="S-08.E-10">{detail.contact.name ?? "—"}</dd>
                    <dt className="text-fg-meta">部署</dt>
                    <dd data-id="S-08.E-11">{detail.contact.dept ?? "—"}</dd>
                    <dt className="text-fg-meta">電話番号</dt>
                    <dd data-id="S-08.E-12">{detail.contact.tel ?? "—"}</dd>
                    <dt className="text-fg-meta">メール</dt>
                    <dd className="break-all" data-id="S-08.E-13">
                      {detail.contact.email ?? "—"}
                    </dd>
                  </dl>
                </div>
              ) : (
                <div className="notice" data-id="S-08.E-14">
                  <Info className="size-4 shrink-0 mt-0.5" />
                  <p>
                    連絡先は、引き継いだ日から 1
                    年の保存期間を過ぎたため削除しました。
                  </p>
                </div>
              )}
            </aside>
          </div>
        ) : (
          <div className="notice notice-error" data-id="S-08.E-15">
            <TriangleAlert className="size-4 shrink-0 mt-0.5" />
            <p>
              引き継ぎを読み込めませんでした。一覧に戻って、もう一度開いてください。
            </p>
          </div>
        )}
      </div>
      {openSource && <PageViewer source={openSource} onClose={closeSource} />}
    </section>
  );
}

// E-18 の印（テキストで出し、色だけに頼らない）
function Badges({ question }: { question: HandedOffQuestion }) {
  const badges = [
    question.result === "refused" ? ["断った", "badge-fail"] : null,
    question.result === "no_evidence" ? ["根拠なし", "badge-busy"] : null,
    question.unresolved ? ["解決しなかった", "badge-busy"] : null,
  ].filter((b): b is string[] => b !== null);
  if (badges.length === 0) return null;
  return (
    <div className="flex gap-2 mb-2">
      {badges.map(([label, cls]) => (
        <span key={label} className={`badge ${cls}`}>
          {label}
        </span>
      ))}
    </div>
  );
}

function CardBody({
  question,
  onOpenSource,
}: {
  question: HandedOffQuestion;
  onOpenSource: (source: PageSource) => void;
}) {
  switch (question.result) {
    case "answered":
      return (
        <>
          <div>{formatAnswer(question.answer ?? "")}</div>
          {question.sources.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-3">
              {question.sources.map((source) => (
                <IndexTab
                  key={`${source.versionId}:${source.page}`}
                  dataId="S-08.E-17"
                  bookName={source.bookName}
                  page={source.page}
                  onClick={() => onOpenSource(source)}
                />
              ))}
            </div>
          )}
        </>
      );
    case "refused":
      return (
        <p className="text-fg-muted">
          （決まった断りの文と、物件の緊急連絡先・管理会社の連絡先を表示）
        </p>
      );
    case "no_evidence":
      return (
        <p className="text-fg-muted">
          （マニュアルに当たる記載が見つからず、回答なし）
        </p>
      );
    default:
      // 時間切れ・失敗（タスク 23 で利用者と合意）
      return (
        <p className="text-fg-muted">
          （回答を返せなかった質問。テナントには通信エラーを表示）
        </p>
      );
  }
}
