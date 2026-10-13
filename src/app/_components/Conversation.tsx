"use client";

import {
  ArrowUp,
  Building2,
  Check,
  CircleX,
  LoaderCircle,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";

import type { ActionResult } from "@/domain/errors";
import { QUESTION_MAX } from "@/domain/schemas/question";
import type { AskResult } from "@/domain/services/answering/ask";
import type { HandoffResult } from "@/domain/services/handoff";

import { AnswerCard } from "./AnswerCard";
import { HandoffSheet } from "./HandoffSheet";
import { PageViewer, type PageSource } from "./PageViewer";

// S-02 質問とやりとり（画面設計書 S-02、モック #S-02）。やりとりはこの画面の useState だけに持ち、
// 開き直すと新しいやりとりになる（R-02-4、API-03 の conversationId は Q10）

// 全物件共通の固定の例文（ADR-006）
const EXAMPLES = [
  "平日の夜に空調を延長したい",
  "ごみの出し方は？",
  "荷物の搬入はできる？",
];
const LENGTH_ERROR = "質問は 500 文字以内で入力してください";
const ANSWER_ERROR =
  "回答を取得できませんでした。通信状況を確かめて、もう一度送ってください。";

type Ask = (input: {
  conversationId?: string;
  question: string;
}) => Promise<ActionResult<AskResult>>;

type MarkUnresolved = (input: {
  questionId: string;
}) => Promise<ActionResult<{ questionId: string }>>;

type Handoff = (input: {
  conversationId: string;
  name: string;
  dept: string;
  tel: string;
  email: string;
  callback: string | null;
}) => Promise<ActionResult<HandoffResult>>;

type Item =
  | { key: number; question: string; state: "pending" | "error" }
  | {
      key: number;
      question: string;
      state: "done";
      result: AskResult["question"];
    };

export function Conversation({
  propertyName,
  tenantName,
  ask,
  markUnresolved,
  handoff,
}: {
  propertyName: string;
  tenantName: string;
  ask: Ask;
  markUnresolved: MarkUnresolved;
  handoff: Handoff;
}) {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [draft, setDraft] = useState("");
  const [lengthError, setLengthError] = useState(false);
  // S-03 で開いている根拠のページ
  const [openSource, setOpenSource] = useState<PageSource | null>(null);
  const closeSource = useCallback(() => setOpenSource(null), []);
  // S-04 を開いているか。引き継いだら、その結果と、何件目の質問のあとで引き継いだか（E-19 を出す位置）
  const [handoffOpen, setHandoffOpen] = useState(false);
  const closeHandoff = useCallback(() => setHandoffOpen(false), []);
  const [handedOff, setHandedOff] = useState<{
    result: HandoffResult;
    afterIndex: number;
  } | null>(null);
  // やりとりの項目のキー（連番）
  const nextKey = useRef(0);
  const pending = items.some((item) => item.state === "pending");

  async function run(key: number, question: string): Promise<void> {
    let result: ActionResult<AskResult>;
    try {
      result = await ask(
        conversationId ? { conversationId, question } : { question },
      );
    } catch {
      // 通信エラー（Server Action が reject）も E-21（画面設計書 S-02 エラー・例外表示）
      showError(key, question);
      return;
    }
    if (result.ok) {
      setConversationId(result.data.conversationId);
      setItems((prev) =>
        prev.map((item) =>
          item.key === key
            ? { key, question, state: "done", result: result.data.question }
            : item,
        ),
      );
      return;
    }
    if (result.error.code === "E-UNAUTHENTICATED") {
      // 入場が無効・失効。読み直すとサーバーが API-02 で S-01（E-04 / E-05）を出す
      router.refresh();
      return;
    }
    if (result.error.code === "E-VALIDATION") {
      setItems((prev) => prev.filter((item) => item.key !== key));
      setLengthError(true);
      return;
    }
    showError(key, question);
  }

  function showError(key: number, question: string): void {
    setItems((prev) =>
      prev.map((item) =>
        item.key === key ? { key, question, state: "error" } : item,
      ),
    );
  }

  async function send(text: string): Promise<void> {
    const question = text.trim();
    // 空なら何もしない。500 文字を超えたら送らずに E-24（画面設計書 S-02 入力バリデーション）
    if (question === "" || pending) return;
    if (question.length > QUESTION_MAX) {
      setLengthError(true);
      return;
    }
    setLengthError(false);
    setDraft("");
    const key = nextKey.current++;
    setItems((prev) => [
      ...prev.filter((item) => item.state !== "error"),
      { key, question, state: "pending" },
    ]);
    await run(key, question);
  }

  async function retry(item: Item): Promise<void> {
    setItems((prev) =>
      prev.map((i) =>
        i.key === item.key
          ? { key: i.key, question: i.question, state: "pending" }
          : i,
      ),
    );
    await run(item.key, item.question);
  }

  // S-03 を開く。ブラウザの戻るで閉じられるよう、履歴を 1 つ積む（画面設計書 S-03 操作「閉じる」）
  function openPage(source: PageSource): void {
    window.history.pushState(null, "");
    setOpenSource(source);
  }

  // API-06。入場が無効・失効なら読み直して S-01 に移る
  async function unresolve(
    questionId: string,
  ): Promise<ActionResult<{ questionId: string }>> {
    const result = await markUnresolved({ questionId });
    if (!result.ok && result.error.code === "E-UNAUTHENTICATED") {
      router.refresh();
    }
    return result;
  }

  // API-07。やりとり ID はこの画面が持つもの。入場が無効・失効なら読み直して S-01 に移る
  async function sendHandoff(input: {
    name: string;
    dept: string;
    tel: string;
    email: string;
    callback: string | null;
  }): Promise<ActionResult<HandoffResult>> {
    if (!conversationId) throw new Error("やりとり ID がありません");
    const result = await handoff({ conversationId, ...input });
    if (!result.ok && result.error.code === "E-UNAUTHENTICATED") {
      router.refresh();
    }
    return result;
  }

  function onHandedOff(result: HandoffResult): void {
    setHandedOff({ result, afterIndex: items.length - 1 });
    setHandoffOpen(false);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void send(draft);
  }

  // Enter で送り、Shift+Enter で改行。変換中の Enter は送らない（画面設計書 S-02.E-08）
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    ) {
      return;
    }
    event.preventDefault();
    void send(draft);
  }

  return (
    <div className="min-h-dvh flex flex-col">
      <header
        className="sticky top-0 z-10 bg-surface border-b border-main-300"
        data-id="S-02.E-01"
      >
        <div className="max-w-[720px] mx-auto px-4 py-3 flex items-center gap-3">
          <Building2 className="size-5 text-main-500 shrink-0" />
          <div className="min-w-0">
            <p className="text-md font-bold truncate" data-id="S-02.E-02">
              {propertyName}
            </p>
            <p className="text-xs text-fg-meta truncate" data-id="S-02.E-03">
              {tenantName} 様
            </p>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[720px] mx-auto px-4 pt-6 pb-40">
        {items.length === 0 && (
          <div className="flex flex-col gap-4" data-id="S-02.E-04">
            <h1 className="text-lg font-bold">
              {propertyName}のマニュアルから答えます
            </h1>
            <p className="text-md text-fg-muted">
              設備の使い方、ビルのルール、手続きなどを、ふだんの言葉で質問してください。答えには、マニュアルの該当ページが付きます。
            </p>
            <div className="flex flex-col gap-2" data-id="S-02.E-05">
              <p className="text-sm text-fg-meta">たとえば</p>
              <div className="flex flex-wrap gap-2">
                {EXAMPLES.map((example) => (
                  <button
                    key={example}
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => void send(example)}
                  >
                    {example}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
        <div
          className="flex flex-col gap-4 mt-6"
          data-id="S-02.E-06"
          aria-live="polite"
        >
          {items.map((item, index) => [
            <p key={`${item.key}-q`} className="bubble-q" data-id="S-02.E-20">
              {item.question}
            </p>,
            item.state === "done" ? (
              <AnswerCard
                key={`${item.key}-a`}
                propertyName={propertyName}
                question={item.result}
                onOpenSource={openPage}
                onUnresolved={() => unresolve(item.result.id)}
                onHandoff={() => setHandoffOpen(true)}
                handedOff={handedOff !== null}
              />
            ) : item.state === "pending" ? (
              <div
                key={`${item.key}-p`}
                className="answer-card is-none flex items-center gap-2 text-fg-muted"
                data-id="S-02.E-22"
              >
                <LoaderCircle className="size-4 animate-spin" />
                マニュアルを確認しています
              </div>
            ) : (
              <div
                key={`${item.key}-e`}
                className="notice notice-error"
                data-id="S-02.E-21"
              >
                <TriangleAlert className="size-4 shrink-0 mt-0.5" />
                <div>
                  <p>{ANSWER_ERROR}</p>
                  <button
                    type="button"
                    className="btn-secondary btn-sm mt-2"
                    onClick={() => void retry(item)}
                  >
                    <RefreshCw className="size-4" />
                    もう一度送る
                  </button>
                </div>
              </div>
            ),
            handedOff?.afterIndex === index && (
              <HandoffDone key="handoff" result={handedOff.result} />
            ),
          ])}
        </div>
      </main>

      <div
        className="fixed bottom-0 left-0 right-0 z-20 bg-surface border-t border-main-300"
        data-id="S-02.E-07"
      >
        <form
          className="max-w-[720px] mx-auto px-4 pt-3 pb-3 flex flex-col gap-2"
          onSubmit={onSubmit}
          noValidate
        >
          <div className="flex gap-2 items-end">
            <label htmlFor="s02-q" className="sr-only">
              質問
            </label>
            <textarea
              id="s02-q"
              rows={1}
              className="input resize-none max-h-40"
              placeholder="質問を入力"
              data-id="S-02.E-08"
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                // 入力に合わせて伸ばす（最大 160px、max-h-40）
                event.target.style.height = "auto";
                event.target.style.height = `${event.target.scrollHeight}px`;
              }}
              onKeyDown={onKeyDown}
            />
            <button
              className="btn-primary shrink-0 px-3"
              type="submit"
              aria-label="送る"
              data-id="S-02.E-09"
              disabled={pending}
            >
              <ArrowUp className="size-5" />
            </button>
          </div>
          {lengthError && (
            <p className="field-error" data-id="S-02.E-24">
              <CircleX className="size-4" />
              {LENGTH_ERROR}
            </p>
          )}
          <p className="text-xs text-fg-meta" data-id="S-02.E-10">
            答えはこのビルのマニュアルだけに基づきます。ガス・電気・消防設備の操作手順にはお答えできません。この画面を閉じると、やりとりは消えます。
          </p>
        </form>
      </div>

      {openSource && <PageViewer source={openSource} onClose={closeSource} />}
      {handoffOpen && (
        <HandoffSheet
          questionCount={items.length}
          submit={sendHandoff}
          onClose={closeHandoff}
          onDone={onHandedOff}
        />
      )}
    </div>
  );
}

// S-02.E-19 引き継ぎ完了カード（モックの cardHtml の handoff）
function HandoffDone({ result }: { result: HandoffResult }) {
  const contact =
    result.callback === "tel"
      ? `電話（${result.contact}）`
      : `メール（${result.contact}）`;
  return (
    <div className="card p-4 flex gap-3 items-start" data-id="S-02.E-19">
      <Check className="size-6 text-main-500 shrink-0" />
      <div>
        <p className="font-bold">管理会社に引き継ぎました</p>
        <p className="text-sm text-fg-muted mt-1">
          問い合わせ担当から、{contact}
          でご連絡します。夜間・休日に引き継いだ場合は、翌営業日の対応になります。
        </p>
        <p className="text-sm text-fg-muted mt-1">
          この画面を閉じると、このやりとりは表示されなくなります。
        </p>
      </div>
    </div>
  );
}
