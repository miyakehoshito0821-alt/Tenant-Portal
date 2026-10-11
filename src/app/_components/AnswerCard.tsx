import { Check, CircleX, Headset, ShieldAlert } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";

import { IndexTab } from "@/components/IndexTab";
import type { ActionResult } from "@/domain/errors";
import type { AskResult } from "@/domain/services/answering/ask";

// S-02 の回答・根拠なし・断りのカード（画面設計書 S-02 の E-11〜E-18・E-23、モックの cardHtml）。
// 引き継いだあとは、E-16 の代わりに「引き継ぎ済み」の文を出す（二重に送れない）。
// trial は S-13 の試し質問（E-08〜E-12）: 「解決しなかった」は出さず、「管理会社につなぐ」の代わりに注記を出す

const TRIAL_NOTE = "（テナントには、ここに「管理会社につなぐ」が表示されます）";

// 画面ごとの data-id（S-02 / S-13）
const IDS = {
  tenant: {
    answer: "S-02.E-11",
    tab: "S-02.E-12",
    none: "S-02.E-15",
    refusal: "S-02.E-17",
    contacts: "S-02.E-18",
  },
  trial: {
    answer: "S-13.E-08",
    tab: "S-13.E-09",
    none: "S-13.E-10",
    refusal: "S-13.E-11",
    contacts: "S-13.E-12",
  },
} as const;

const UNRESOLVED_ERROR = "記録できませんでした。もう一度押してください。";

type Question = Omit<AskResult["question"], "id">;

export function AnswerCard({
  propertyName,
  question,
  onOpenSource,
  onUnresolved,
  onHandoff,
  handedOff = false,
  trial = false,
}: {
  propertyName: string;
  question: Question;
  onOpenSource?: (source: Question["sources"][number]) => void;
  // API-06。E-UNAUTHENTICATED の読み直しは呼ぶ側が行う
  onUnresolved?: () => Promise<ActionResult<{ questionId: string }>>;
  onHandoff?: () => void;
  // このやりとりを S-04 で引き継いだあと
  handedOff?: boolean;
  // S-13 の試し質問
  trial?: boolean;
}) {
  const ids = IDS[trial ? "trial" : "tenant"];
  // E-13 →（記録できた）E-14 /（失敗）E-23 を出して E-13 は押せるまま
  const [unresolved, setUnresolved] = useState<"idle" | "recorded" | "failed">(
    "idle",
  );

  async function markUnresolved(): Promise<void> {
    if (!onUnresolved) return;
    try {
      const result = await onUnresolved();
      setUnresolved(result.ok ? "recorded" : "failed");
    } catch {
      // 通信エラー（画面設計書 S-02 エラー・例外表示）
      setUnresolved("failed");
    }
  }

  const handoffButton = trial ? (
    <p className="text-sm text-fg-muted mt-3">{TRIAL_NOTE}</p>
  ) : handedOff ? (
    <p className="text-sm text-fg-meta mt-3">
      このやりとりは管理会社に引き継ぎ済みです。
    </p>
  ) : (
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
      <div className="answer-card" data-id={ids.answer}>
        <div>{formatAnswer(question.answer ?? "")}</div>
        <div className="flex flex-wrap gap-2 mt-3">
          {question.sources.map((source) => (
            <IndexTab
              key={`${source.versionId}:${source.page}`}
              dataId={ids.tab}
              bookName={source.bookName}
              page={source.page}
              onClick={onOpenSource ? () => onOpenSource(source) : undefined}
            />
          ))}
        </div>
        {trial ? null : unresolved === "recorded" ? (
          <div
            className="mt-3 pt-3 border-t border-main-300 flex flex-col gap-1"
            data-id="S-02.E-14"
          >
            <p className="text-sm text-fg-muted flex items-center gap-1">
              <Check className="size-4" />
              「解決しなかった」と記録しました。
            </p>
            {handoffButton}
          </div>
        ) : (
          <div
            className={`mt-2 flex justify-end${unresolved === "failed" ? " items-center" : ""}`}
          >
            {unresolved === "failed" && (
              <p className="field-error mr-2" data-id="S-02.E-23">
                <CircleX className="size-4" />
                {UNRESOLVED_ERROR}
              </p>
            )}
            <button
              type="button"
              className="btn-ghost"
              data-id="S-02.E-13"
              onClick={() => void markUnresolved()}
            >
              解決しなかった
            </button>
          </div>
        )}
      </div>
    );
  }

  if (question.result === "no_evidence") {
    return (
      <div className="answer-card is-none" data-id={ids.none}>
        <p className="font-bold">
          {propertyName}
          のマニュアルには、この質問に当たる記載が見つかりませんでした。
        </p>
        <p className="text-sm text-fg-muted mt-1">
          {trial ? TRIAL_NOTE : "管理会社の担当者に引き継ぐことができます。"}
        </p>
        {!trial && handoffButton}
      </div>
    );
  }

  const refusal = question.refusal;
  return (
    <div className="answer-card is-refusal" data-id={ids.refusal}>
      <p className="font-bold flex items-center gap-2 text-error">
        <ShieldAlert className="size-5" />
        この質問にはお答えできません
      </p>
      {/* 決まった文面（R-03-2）。サーバー（ANS-09）が返したものをそのまま出す */}
      <p className="mt-2">{refusal?.message}</p>
      {refusal && (
        <dl className="mt-3 grid gap-2" data-id={ids.contacts}>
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

// 回答の本文で使える書式は改行と **太字** だけ（ANS-07）。それ以外は文字として出す（HTML として解釈しない、ANS-08）。
// S-08 の回答カードでも使う
export function formatAnswer(text: string): ReactNode {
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
