"use client";

import {
  CircleX,
  Info,
  LoaderCircle,
  RefreshCw,
  Send,
  TriangleAlert,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState, type FormEvent } from "react";

import { AnswerCard } from "@/app/_components/AnswerCard";
import { PageViewer, type PageSource } from "@/app/_components/PageViewer";
import { MESSAGES, type ActionResult } from "@/domain/errors";
import { QUESTION_MAX } from "@/domain/schemas/question";
import type { AskResult } from "@/domain/services/answering/ask";

// S-13 試し質問（画面設計書 S-13、モック #S-13）。やりとりはこの画面の useState だけに持ち、物件を変えると消す

type Ask = (input: {
  propertyId: string;
  conversationId?: string;
  question: string;
}) => Promise<ActionResult<AskResult>>;

type Item =
  | { key: number; question: string; state: "pending" | "error" }
  | {
      key: number;
      question: string;
      state: "done";
      result: AskResult["question"];
    };

export function TrialView({
  options,
  initialPropertyId,
  ask,
}: {
  // 有効な物件（API-21）
  options: { id: string; name: string }[];
  // S-12 の「試し質問で確かめる」から来たときの物件（選択肢に無ければ選ばない）
  initialPropertyId?: string;
  // API-04（Server Action）
  ask: Ask;
}) {
  const router = useRouter();
  const [propertyId, setPropertyId] = useState(
    options.some((o) => o.id === initialPropertyId) ? initialPropertyId! : "",
  );
  const [items, setItems] = useState<Item[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [draft, setDraft] = useState("");
  const [lengthError, setLengthError] = useState(false);
  const [openSource, setOpenSource] = useState<PageSource | null>(null);
  const closeSource = useCallback(() => setOpenSource(null), []);
  const nextKey = useRef(0);
  // 物件を変えたら、それより前に送った質問の応答は捨てる
  const generation = useRef(0);
  const pending = items.some((item) => item.state === "pending");
  const propertyName = options.find((o) => o.id === propertyId)?.name ?? "";

  function selectProperty(id: string): void {
    generation.current++;
    setPropertyId(id);
    setItems([]);
    setConversationId(undefined);
    setDraft("");
    setLengthError(false);
  }

  async function run(key: number, question: string): Promise<void> {
    const current = generation.current;
    let result: ActionResult<AskResult>;
    try {
      result = await ask({
        propertyId,
        ...(conversationId ? { conversationId } : {}),
        question,
      });
    } catch {
      // 通信エラー（Server Action が reject）も E-14（画面設計書 S-13 エラー・例外表示）
      if (current === generation.current) showError(key, question);
      return;
    }
    if (current !== generation.current) return;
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
      // ログインが切れた。読み直すとガードが S-05（E-03 / E-04）へ移す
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
    // 空なら何もしない。500 文字を超えたら送らずに E-16（画面設計書 S-13 入力バリデーション）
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

  // S-03 を開く。ブラウザの戻るで閉じられるよう、履歴を 1 つ積む
  function openPage(source: PageSource): void {
    window.history.pushState(null, "");
    setOpenSource(source);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void send(draft);
  }

  return (
    <section id="S-13" className="p-6 lg:p-8">
      <div className="flex flex-col gap-5 max-w-[760px]">
        <h1 className="text-xl font-bold" data-id="S-13.E-01">
          試し質問
        </h1>
        <div className="field max-w-[360px]">
          <label className="field-label" htmlFor="s13-prop">
            物件
          </label>
          <select
            id="s13-prop"
            className="input"
            data-id="S-13.E-02"
            value={propertyId}
            onChange={(e) => selectProperty(e.target.value)}
          >
            <option value="">物件を選ぶ</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
        </div>
        <div className="notice" data-id="S-13.E-03">
          <Info className="size-4 shrink-0 mt-0.5" />
          <p>
            選んだ物件のテナントと同じ規則で回答します。試し質問は「答えられなかった質問」に載らず、管理会社への引き継ぎもできません。物件を変えると、やりとりは消えます。
          </p>
        </div>
        {propertyId === "" ? (
          <div
            className="card p-8 text-center text-sm text-fg-muted"
            data-id="S-13.E-04"
          >
            物件を選ぶと、質問できます。
          </div>
        ) : (
          <>
            <div
              className="flex flex-col gap-4"
              data-id="S-13.E-05"
              aria-live="polite"
            >
              {items.map((item) => [
                <p
                  key={`${item.key}-q`}
                  className="bubble-q"
                  data-id="S-13.E-13"
                >
                  {item.question}
                </p>,
                item.state === "done" ? (
                  <AnswerCard
                    key={`${item.key}-a`}
                    propertyName={propertyName}
                    question={item.result}
                    onOpenSource={openPage}
                    trial
                  />
                ) : item.state === "pending" ? (
                  <div
                    key={`${item.key}-p`}
                    className="answer-card is-none flex items-center gap-2 text-fg-muted"
                    data-id="S-13.E-15"
                  >
                    <LoaderCircle className="size-4 animate-spin" />
                    マニュアルを確認しています
                  </div>
                ) : (
                  <div
                    key={`${item.key}-e`}
                    className="notice notice-error"
                    data-id="S-13.E-14"
                  >
                    <TriangleAlert className="size-4 shrink-0 mt-0.5" />
                    <div>
                      <p>{MESSAGES["S-02.E-21"]}</p>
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
              ])}
            </div>
            {lengthError && (
              <p className="field-error" data-id="S-13.E-16">
                <CircleX className="size-4" />
                {MESSAGES["S-02.E-24"]}
              </p>
            )}
            <form
              className="flex gap-2 items-end"
              onSubmit={onSubmit}
              noValidate
            >
              <label htmlFor="s13-q" className="sr-only">
                質問
              </label>
              <textarea
                id="s13-q"
                rows={2}
                className="input resize-none"
                placeholder="質問を入力"
                data-id="S-13.E-06"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              <button
                className="btn-primary shrink-0"
                type="submit"
                data-id="S-13.E-07"
                disabled={pending}
              >
                <Send className="size-4" />
                送る
              </button>
            </form>
          </>
        )}
      </div>
      {openSource && <PageViewer source={openSource} onClose={closeSource} />}
    </section>
  );
}
