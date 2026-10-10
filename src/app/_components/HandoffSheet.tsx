"use client";

import { CircleX, Info, LoaderCircle, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import type { ActionResult } from "@/domain/errors";
import {
  parseHandoffInput,
  type HandoffFields,
} from "@/domain/schemas/handoff";
import type { HandoffResult } from "@/domain/services/handoff";

// S-04 管理会社につなぐ（画面設計書 S-04、モック #S-04）。S-02 の上に下から出るシート。
// 入力の確かめは API-07 と同じ parseHandoffInput で行い、反すれば送らずに各項目の直下にエラーを出す

const SEND_ERROR =
  "送信できませんでした。入力した内容はそのままです。通信状況を確かめて、もう一度送ってください。";

type Submit = (input: {
  name: string;
  dept: string;
  tel: string;
  email: string;
  callback: string | null;
}) => Promise<ActionResult<HandoffResult>>;

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p className="field-error" data-id={id}>
      <CircleX className="size-4" />
      {message}
    </p>
  );
}

export function HandoffSheet({
  questionCount,
  submit,
  onClose,
  onDone,
}: {
  // E-04 の「質問 {n} 件」
  questionCount: number;
  // API-07（E-UNAUTHENTICATED の読み直しは呼ぶ側が行う）
  submit: Submit;
  onClose: () => void;
  onDone: (result: HandoffResult) => void;
}) {
  const [values, setValues] = useState({
    name: "",
    dept: "",
    tel: "",
    email: "",
  });
  const [callback, setCallback] = useState<"tel" | "mail">("tel");
  const [fields, setFields] = useState<HandoffFields>({});
  const [sendFailed, setSendFailed] = useState(false);
  const [sending, setSending] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // 開いたら E-05 にフォーカス（画面設計書 S-04 アクセシビリティ）
  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  // Esc で閉じる（入力は捨てる）
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  // 入力エラーを出したら、最初のエラーまでスクロールする
  useEffect(() => {
    if (Object.keys(fields).length === 0) return;
    formRef.current
      ?.querySelector(".field-error")
      ?.scrollIntoView?.({ block: "center" });
  }, [fields]);

  function change(name: keyof typeof values, value: string): void {
    setValues((prev) => ({ ...prev, [name]: value }));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (sending) return;
    const input = { ...values, callback };
    const checked = parseHandoffInput(input);
    setSendFailed(false);
    if (!checked.ok) {
      setFields(checked.fields);
      return;
    }
    setFields({});
    setSending(true);
    try {
      const result = await submit(input);
      if (result.ok) {
        onDone(result.data);
        return;
      }
      if (result.error.code === "E-VALIDATION" && result.error.fields) {
        setFields(result.error.fields);
      } else {
        setSendFailed(true);
      }
    } catch {
      // 通信エラー（画面設計書 S-04 エラー・例外表示）
      setSendFailed(true);
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="s04-title"
        data-id="S-04.E-01"
      >
        <form
          ref={formRef}
          className="p-5 flex flex-col gap-4"
          onSubmit={(event) => void onSubmit(event)}
          noValidate
        >
          <div className="flex items-start justify-between gap-3">
            <h2
              id="s04-title"
              className="text-lg font-bold"
              data-id="S-04.E-02"
            >
              管理会社につなぐ
            </h2>
            <button
              type="button"
              className="btn-ghost"
              aria-label="閉じる"
              data-id="S-04.E-03"
              onClick={onClose}
            >
              <X className="size-5" />
            </button>
          </div>
          {/* 夜間・休日の案内は時間帯によらず常に出す（R-05-6） */}
          <div className="notice" data-id="S-04.E-04">
            <Info className="size-4 shrink-0 mt-0.5" />
            <p>
              このやりとり（質問 <b>{questionCount}</b>{" "}
              件）を、管理会社の問い合わせ担当に引き継ぎます。返答は電話かメールで届きます。
              <b>夜間・休日に引き継いだ場合は、翌営業日の対応になります。</b>
            </p>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="s04-name">
              氏名<span className="req">必須</span>
            </label>
            <input
              ref={nameRef}
              id="s04-name"
              className="input"
              autoComplete="name"
              data-id="S-04.E-05"
              value={values.name}
              onChange={(e) => change("name", e.target.value)}
              aria-invalid={fields.name ? true : undefined}
            />
            <FieldError id="S-04.E-06" message={fields.name} />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="s04-dept">
              部署<span className="opt">任意</span>
            </label>
            <input
              id="s04-dept"
              className="input"
              autoComplete="organization-title"
              data-id="S-04.E-07"
              value={values.dept}
              onChange={(e) => change("dept", e.target.value)}
              aria-invalid={fields.dept ? true : undefined}
            />
            <FieldError id="S-04.E-19" message={fields.dept} />
          </div>
          <fieldset className="flex flex-col gap-3" data-id="S-04.E-08">
            <legend className="field-label mb-1">
              連絡先
              <span className="req">
                電話番号かメールアドレスのどちらかは必須
              </span>
            </legend>
            <div className="field">
              <label className="field-label" htmlFor="s04-tel">
                電話番号
              </label>
              <input
                id="s04-tel"
                className="input"
                type="tel"
                autoComplete="tel"
                data-id="S-04.E-09"
                value={values.tel}
                onChange={(e) => change("tel", e.target.value)}
                aria-invalid={fields.tel || fields.either ? true : undefined}
              />
              <FieldError id="S-04.E-10" message={fields.tel} />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="s04-mail">
                メールアドレス
              </label>
              <input
                id="s04-mail"
                className="input"
                type="email"
                autoComplete="email"
                data-id="S-04.E-11"
                value={values.email}
                onChange={(e) => change("email", e.target.value)}
                aria-invalid={fields.email || fields.either ? true : undefined}
              />
              <FieldError id="S-04.E-12" message={fields.email} />
            </div>
            <FieldError id="S-04.E-13" message={fields.either} />
          </fieldset>
          <fieldset className="flex flex-col gap-2" data-id="S-04.E-14">
            <legend className="field-label mb-1">
              折り返しの方法<span className="req">必須</span>
            </legend>
            <div className="flex gap-3">
              {(
                [
                  ["tel", "電話"],
                  ["mail", "メール"],
                ] as const
              ).map(([value, label]) => (
                <label
                  key={value}
                  className="card px-4 min-h-[44px] flex items-center gap-2 cursor-pointer"
                >
                  <input
                    type="radio"
                    name="s04-how"
                    value={value}
                    checked={callback === value}
                    onChange={() => setCallback(value)}
                  />{" "}
                  {label}
                </label>
              ))}
            </div>
            <FieldError id="S-04.E-15" message={fields.callback} />
          </fieldset>
          {sendFailed && (
            <div className="notice notice-error" data-id="S-04.E-16">
              <TriangleAlert className="size-4 shrink-0 mt-0.5" />
              <p>{SEND_ERROR}</p>
            </div>
          )}
          <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end pt-1">
            <button
              type="button"
              className="btn-secondary"
              data-id="S-04.E-17"
              onClick={onClose}
            >
              やめる
            </button>
            <button
              type="submit"
              className="btn-primary"
              data-id="S-04.E-18"
              disabled={sending}
            >
              {sending ? (
                <>
                  <LoaderCircle className="size-4 animate-spin" />
                  送っています
                </>
              ) : (
                "引き継ぐ"
              )}
            </button>
          </div>
        </form>
      </div>
    </>
  );
}
