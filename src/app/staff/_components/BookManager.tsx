"use client";

import {
  CircleX,
  FlaskConical,
  LoaderCircle,
  Trash2,
  TriangleAlert,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { formatJstDateTime } from "@/domain/datetime";
import { MESSAGES, type ActionResult } from "@/domain/errors";
import { parseBookName, type BookFile } from "@/domain/schemas/book";
import type { PropertyDetail } from "@/domain/services/properties";

import { trialPath } from "../paths";

import {
  ingestBook,
  type IngestDeps,
  type IngestResult,
  type OpenPdf,
} from "./browser-ingest";
import { Modal } from "./Modal";

// S-12 物件の詳細のマニュアルの部分（画面設計書 S-12 の E-09〜E-13・E-17・E-18・E-22〜E-33、モック #S-12）

type Book = PropertyDetail["books"][number];
type Started = ActionResult<{ bookId: string; versionId: string }>;

export type BookActions = {
  // API-26・API-27・API-28・API-32（Server Action）
  startAddition: (
    input: { propertyId: string; name: string } & BookFile,
  ) => Promise<Started>;
  startReplacement: (input: { bookId: string } & BookFile) => Promise<Started>;
  deleteBook: (bookId: string) => Promise<ActionResult<{ bookId: string }>>;
  complete: IngestDeps["complete"];
};

// PDF.js と API-31 の送信（本物は ingest-client、テストは偽物）
export type IngestParts = { open: OpenPdf; sendPage: IngestDeps["sendPage"] };

// 反映中の冊があるあいだ読み直す間隔
const POLL_MS = 30_000;

type Dialog =
  | { kind: "add" }
  | { kind: "replace"; book: Book }
  | { kind: "delete"; book: Book };

type Progress = { name: string; sent: number; total: number };

export function BookManager({
  propertyId,
  active,
  books,
  actions,
  ingest,
}: {
  propertyId: string;
  active: boolean;
  books: Book[];
  actions: BookActions;
  ingest: IngestParts;
}) {
  const router = useRouter();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const close = useCallback(() => setDialog(null), []);
  const processing = books.some((b) => b.status === "processing");

  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(() => router.refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [processing, router]);

  // E-28。PDF を開いて版を作り、ページを送る。モーダルに出すエラーを返す（null は版ができた）
  async function upload(
    name: string,
    file: File,
    start: (file: BookFile) => Promise<Started>,
  ): Promise<ModalErrors | null> {
    let result: IngestResult;
    try {
      result = await ingestBook(file, ingest.open, {
        start,
        sendPage: ingest.sendPage,
        complete: actions.complete,
        onStarted: (total) => {
          setDialog(null);
          setProgress({ name, sent: 0, total });
          router.refresh();
        },
        onProgress: (sent, total) => setProgress({ name, sent, total }),
      });
    } finally {
      // 取り込みを進めていなければ E-33 は出さない（モーダルを閉じたあとに失敗しても残さない）
      setProgress(null);
    }
    if (result.kind === "invalid") return { fields: result.fields };
    if (result.kind === "rejected") {
      const { error } = result;
      if (error.code === "E-UNAUTHENTICATED") router.refresh();
      if (error.code === "E-VALIDATION" && error.fields) {
        return { fields: error.fields };
      }
      if (error.message === MESSAGES["S-12.E-32"]) return { inactive: true };
      return { failed: true };
    }
    router.refresh();
    return null;
  }

  return (
    <div className="card p-5 flex flex-col gap-4" data-id="S-12.E-09">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">マニュアル</h2>
        {active && (
          <div className="flex gap-2">
            <Link
              className="btn-secondary btn-sm"
              href={trialPath(propertyId)}
              data-id="S-12.E-10"
            >
              <FlaskConical className="size-4" />
              試し質問で確かめる
            </Link>
            <button
              type="button"
              className="btn-primary btn-sm"
              data-id="S-12.E-11"
              onClick={() => setDialog({ kind: "add" })}
            >
              <Upload className="size-4" />
              冊を追加
            </button>
          </div>
        )}
      </div>
      <p className="text-xs text-fg-meta">
        追加・差し替えた PDF は、30
        分以内に回答に使われるようになります。反映が終わるまでは、差し替え前の版で回答します。
      </p>
      {books.length > 0 && (
        <div className="overflow-x-auto">
          <table className="list-table" data-id="S-12.E-12">
            <thead>
              <tr>
                <th>冊名</th>
                <th>ファイル</th>
                <th>ページ</th>
                <th>更新日時</th>
                <th>反映状態</th>
                <th className="text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {books.map((book) => (
                <tr key={book.id}>
                  <td className="font-bold">{book.name}</td>
                  <td className="break-all">{book.fileName}</td>
                  <td>{book.pageCount}</td>
                  <td className="whitespace-nowrap">
                    {formatJstDateTime(new Date(book.updatedAt))}
                  </td>
                  <td>
                    <BookStatus book={book} />
                  </td>
                  <td className="text-right whitespace-nowrap">
                    {active && (
                      <>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          data-id="S-12.E-17"
                          onClick={() => setDialog({ kind: "replace", book })}
                        >
                          <Upload className="size-4" />
                          差し替え
                        </button>{" "}
                        <button
                          type="button"
                          className="btn-danger btn-sm"
                          data-id="S-12.E-18"
                          onClick={() => setDialog({ kind: "delete", book })}
                        >
                          <Trash2 className="size-4" />
                          削除
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {progress && (
        <div className="notice" data-id="S-12.E-33" role="status">
          <LoaderCircle className="size-4 shrink-0 mt-0.5 animate-spin" />
          <p>
            「{progress.name}」を取り込み中です（<b>{progress.sent}</b> /{" "}
            {progress.total} ページ）。
            <b>終わるまでこの画面を閉じないでください。</b>
            閉じると取り込みが止まり、30 分後に「失敗」になります。
          </p>
        </div>
      )}
      {books.length === 0 && (
        <p className="text-sm text-fg-muted" data-id="S-12.E-13">
          まだマニュアルがありません。マニュアルが 1
          冊も反映されるまで、この物件のテナントの質問には答えられません。
        </p>
      )}

      {dialog?.kind === "add" && (
        <UploadDialog
          dataId="S-12.E-23"
          title="冊を追加"
          submitLabel="追加する"
          existingNames={books.map((b) => b.name)}
          onClose={close}
          submit={(name, file) =>
            upload(name, file, (f) =>
              actions.startAddition({ propertyId, name, ...f }),
            )
          }
        />
      )}
      {dialog?.kind === "replace" && (
        <UploadDialog
          dataId="S-12.E-22"
          title={`「${dialog.book.name}」を差し替える`}
          submitLabel="差し替える"
          current={dialog.book}
          onClose={close}
          submit={(_, file) =>
            upload(dialog.book.name, file, (f) =>
              actions.startReplacement({ bookId: dialog.book.id, ...f }),
            )
          }
        />
      )}
      {dialog?.kind === "delete" && (
        <DeleteDialog
          book={dialog.book}
          last={books.length === 1}
          onClose={close}
          run={async () => {
            const result = await actions.deleteBook(dialog.book.id);
            if (result.ok || result.error.code === "E-UNAUTHENTICATED") {
              router.refresh();
            }
            if (result.ok) setDialog(null);
            return result.ok;
          }}
        />
      )}
    </div>
  );
}

// E-12 の反映状態。文字で示し、回転アイコンは補助（画面設計書 S-12 アクセシビリティ）
function BookStatus({ book }: { book: Book }) {
  if (book.status === "ready") {
    return <span className="badge badge-ok">反映済み</span>;
  }
  if (book.status === "processing") {
    return (
      <>
        <span className="badge badge-busy">
          <LoaderCircle className="size-3 animate-spin" />
          反映中
        </span>
        {book.hasActiveVersion && (
          <p className="text-xs text-fg-meta mt-1">
            差し替え前の版で回答しています
          </p>
        )}
      </>
    );
  }
  return (
    <>
      <span className="badge badge-fail">失敗</span>
      <p className="text-xs text-fg-meta mt-1">
        {book.hasActiveVersion
          ? "反映できませんでした。差し替え前の版で回答しています。もう一度差し替えてください"
          : "反映できませんでした。この冊は回答に使われていません。もう一度追加してください"}
      </p>
    </>
  );
}

type ModalErrors = {
  fields?: { name?: string; file?: string };
  inactive?: boolean;
  failed?: boolean;
};

// E-22 差し替え / E-23 冊の追加
function UploadDialog({
  dataId,
  title,
  submitLabel,
  current,
  existingNames,
  onClose,
  submit,
}: {
  dataId: string;
  title: string;
  submitLabel: string;
  // 差し替えのときの冊（冊名の入力は出さない）
  current?: Book;
  existingNames?: string[];
  onClose: () => void;
  submit: (name: string, file: File) => Promise<ModalErrors | null>;
}) {
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<ModalErrors>({});
  const [sending, setSending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (sending) return;
    const fields: { name?: string; file?: string } = {};
    let bookName = current?.name ?? "";
    if (!current) {
      const parsed = parseBookName(name);
      if (!parsed.ok) fields.name = parsed.fields.name;
      else if (existingNames?.includes(parsed.name)) {
        fields.name = MESSAGES["S-12.book.duplicate"];
      } else bookName = parsed.name;
    }
    if (!file) fields.file = MESSAGES["S-12.file.required"];
    if (fields.name || fields.file || !file) {
      setErrors({ fields });
      return;
    }
    setErrors({});
    setSending(true);
    try {
      const result = await submit(bookName, file);
      if (result) setErrors(result);
    } catch {
      setErrors({ failed: true });
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal dataId={dataId} title={title} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => void onSubmit(e)}
        noValidate
      >
        {current ? (
          <p className="text-sm text-fg-muted">
            いまのファイル: {current.fileName}（{current.pageCount}{" "}
            ページ）。反映が終わるまでは、いまの版で回答を続けます。
          </p>
        ) : (
          <div className="field">
            <label className="field-label" htmlFor="mm-name">
              冊名<span className="req">必須</span>
            </label>
            <input
              id="mm-name"
              className="input"
              placeholder="例: 設備利用ガイド"
              data-id="S-12.E-24"
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={errors.fields?.name ? true : undefined}
            />
            {errors.fields?.name && (
              <FieldError dataId="S-12.E-25" message={errors.fields.name} />
            )}
          </div>
        )}
        <div className="field">
          <label className="field-label" htmlFor="mm-file">
            PDF ファイル<span className="req">必須</span>
          </label>
          <input
            id="mm-file"
            type="file"
            accept="application/pdf,.pdf"
            className="input"
            data-id="S-12.E-26"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            aria-invalid={errors.fields?.file ? true : undefined}
          />
          {errors.fields?.file && (
            <FieldError dataId="S-12.E-27" message={errors.fields.file} />
          )}
        </div>
        {errors.inactive && (
          <Notice dataId="S-12.E-32" message={MESSAGES["S-12.E-32"]} />
        )}
        {errors.failed && (
          <Notice dataId="S-12.E-31" message={MESSAGES["S-12.E-31"]} />
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            やめる
          </button>
          <button
            type="submit"
            className="btn-primary"
            data-id="S-12.E-28"
            disabled={sending}
          >
            <Upload className="size-4" />
            {submitLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// E-29 削除の確認
function DeleteDialog({
  book,
  last,
  onClose,
  run,
}: {
  book: Book;
  last: boolean;
  onClose: () => void;
  // 成功したら true
  run: () => Promise<boolean>;
}) {
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState(false);

  async function onConfirm(): Promise<void> {
    if (sending) return;
    setFailed(false);
    setSending(true);
    try {
      if (!(await run())) setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal
      dataId="S-12.E-29"
      title={`「${book.name}」を削除しますか`}
      onClose={onClose}
    >
      <p className="text-sm text-fg-muted">
        削除した時点から、この冊は回答の根拠に使われません。元に戻すには、もう一度追加してください。
      </p>
      {last && (
        <Notice message="この物件の最後の 1 冊です。削除すると、この物件のテナントの質問には答えられなくなります。" />
      )}
      {failed && <Notice dataId="S-12.E-31" message={MESSAGES["S-12.E-31"]} />}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onClose}>
          やめる
        </button>
        <button
          type="button"
          className="btn-danger"
          data-id="S-12.E-30"
          data-autofocus
          disabled={sending}
          onClick={() => void onConfirm()}
        >
          削除する
        </button>
      </div>
    </Modal>
  );
}

function FieldError({ dataId, message }: { dataId: string; message: string }) {
  return (
    <p className="field-error" data-id={dataId}>
      <CircleX className="size-4" />
      {message}
    </p>
  );
}

function Notice({ dataId, message }: { dataId?: string; message: string }) {
  return (
    <div className="notice notice-error" data-id={dataId}>
      <TriangleAlert className="size-4 shrink-0 mt-0.5" />
      <p>{message}</p>
    </div>
  );
}
