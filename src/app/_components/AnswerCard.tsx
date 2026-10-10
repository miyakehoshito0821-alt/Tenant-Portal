import { Headset, ShieldAlert } from "lucide-react";
import { Fragment, type ReactNode } from "react";

import { IndexTab } from "@/components/IndexTab";
import type { AskResult } from "@/domain/services/answering/ask";

// S-02 の回答・根拠なし・断りのカード（画面設計書 S-02 の E-11〜E-18、モックの cardHtml）。
// 「解決しなかった」（API-06）はタスク 16、「管理会社につなぐ」（S-04）はタスク 22、
// インデックスタブ（S-03）はタスク 15 で押したときの動きをつなぐ

type Question = Omit<AskResult["question"], "id">;

export function AnswerCard({
  propertyName,
  question,
  onOpenSource,
  onUnresolved,
  onHandoff,
}: {
  propertyName: string;
  question: Question;
  onOpenSource?: (source: Question["sources"][number]) => void;
  onUnresolved?: () => void;
  onHandoff?: () => void;
}) {
  const handoffButton = (
    <button
      type="button"
      className="btn-primary btn-sm mt-3"
      data-id="S-02.E-16"
      onClick={onHandoff}
    >
      <Headset className="size-4" />
      管理会社につなぐ
    </button>
  );

  if (question.result === "answered") {
    return (
      <div className="answer-card" data-id="S-02.E-11">
        <div>{formatAnswer(question.answer ?? "")}</div>
        <div className="flex flex-wrap gap-2 mt-3">
          {question.sources.map((source) => (
            <IndexTab
              key={`${source.versionId}:${source.page}`}
              dataId="S-02.E-12"
              bookName={source.bookName}
              page={source.page}
              onClick={onOpenSource ? () => onOpenSource(source) : undefined}
            />
          ))}
        </div>
        <div className="mt-2 flex justify-end">
          <button
            type="button"
            className="btn-ghost"
            data-id="S-02.E-13"
            onClick={onUnresolved}
          >
            解決しなかった
          </button>
        </div>
      </div>
    );
  }

  if (question.result === "no_evidence") {
    return (
      <div className="answer-card is-none" data-id="S-02.E-15">
        <p className="font-bold">
          {propertyName}
          のマニュアルには、この質問に当たる記載が見つかりませんでした。
        </p>
        <p className="text-sm text-fg-muted mt-1">
          管理会社の担当者に引き継ぐことができます。
        </p>
        {handoffButton}
      </div>
    );
  }

  const refusal = question.refusal;
  return (
    <div className="answer-card is-refusal" data-id="S-02.E-17">
      <p className="font-bold flex items-center gap-2 text-error">
        <ShieldAlert className="size-5" />
        この質問にはお答えできません
      </p>
      {/* 決まった文面（R-03-2）。サーバー（ANS-09）が返したものをそのまま出す */}
      <p className="mt-2">{refusal?.message}</p>
      {refusal && (
        <dl className="mt-3 grid gap-2" data-id="S-02.E-18">
          <Contact label="緊急連絡先" contact={refusal.emergency} />
          <Contact label="管理会社" contact={refusal.office} />
        </dl>
      )}
      {handoffButton}
    </div>
  );
}

function Contact({
  label,
  contact,
}: {
  label: string;
  contact: { name: string; tel: string };
}) {
  return (
    <div className="card p-3">
      <dt className="text-xs text-fg-meta">{label}</dt>
      <dd className="text-sm">{contact.name}</dd>
      <dd>
        <a
          className="text-lg font-bold text-main-700 underline"
          href={`tel:${contact.tel}`}
        >
          {contact.tel}
        </a>
      </dd>
    </div>
  );
}

// 回答の本文で使える書式は改行と **太字** だけ（ANS-07）。それ以外は文字として出す（HTML として解釈しない、ANS-08）
function formatAnswer(text: string): ReactNode {
  return text.split("\n").map((line, i) => (
    <Fragment key={i}>
      {i > 0 && <br />}
      {line
        .split(/(\*\*[^*]+\*\*)/)
        .map((part, j) =>
          /^\*\*[^*]+\*\*$/.test(part) ? (
            <strong key={j}>{part.slice(2, -2)}</strong>
          ) : (
            part
          ),
        )}
    </Fragment>
  ));
}
