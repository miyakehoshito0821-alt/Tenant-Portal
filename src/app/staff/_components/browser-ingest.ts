import type { ActionResult, AppError } from "@/domain/errors";
import { MESSAGES } from "@/domain/errors";
import {
  BOOK_FILE_MAX_BYTES,
  PAGE_IMAGE_WIDTH,
  PDF_TEXT_MAX_CHARS,
  parseBookFile,
  type BookFile,
} from "@/domain/schemas/book";

// S-12 の冊の追加・差し替えの段取り（ANS-01・ANS-02、ADR-008、D-16）。職員のブラウザで動く。
// PDF を開いてページ数を数え（ANS-01）、API-26・API-27 で版を作り、ページごとに幅 1,200px の WebP と PDF の文字を作って
// API-31 に同時 4 ページずつ送り（ANS-02）、最後に API-32 を送る。PDF.js と送信は引数で受け取る（テストでは偽物）

// 開いた PDF の 1 ページ（ANS-01 の出力）
export type PdfPage = {
  // PDF の文字の層（画像だけのページは空）
  text: string;
  // 幅 width px の WebP に描く（ANS-02）。描けなければ reject
  toWebp(width: number): Promise<Blob>;
};

export type OpenedPdf = {
  pageCount: number;
  getPage(n: number): Promise<PdfPage>;
  close(): Promise<void>;
};

// PDF として開く。開けなければ reject（R-10-7）
export type OpenPdf = (file: File) => Promise<OpenedPdf>;

// API-31 の応答。status 0 は通信できなかった
export type PageResponse =
  { ok: true } | { ok: false; status: number; code?: string };

export type IngestDeps = {
  // API-26（追加）か API-27（差し替え）。呼び出し側が冊名・冊を束ねて渡す
  start(
    file: BookFile,
  ): Promise<ActionResult<{ bookId: string; versionId: string }>>;
  // API-31
  sendPage(
    versionId: string,
    page: number,
    image: Blob,
    pdfText: string,
  ): Promise<PageResponse>;
  // API-32
  complete(input: {
    versionId: string;
    outcome: "completed" | "failed";
  }): Promise<ActionResult<{ status: "ready" | "failed" }>>;
  // 版ができてページを送り始めるとき（モーダルを閉じて E-33 を出す）
  onStarted(total: number): void;
  // E-33 の「{n} / {総ページ数} ページ」
  onProgress(sent: number, total: number): void;
};

// invalid: モーダルの E-27 に出す（API-26・API-27 は呼ばない）/ rejected: API-26・API-27 のエラー（E-25・E-27・E-31・E-32）/
// done: ready（反映済み）・failed（失敗にした、またはサーバーが失敗にした）・stopped（止めた。版は 30 分で失敗になる）
export type IngestResult =
  | { kind: "invalid"; fields: { file: string } }
  | { kind: "rejected"; error: AppError }
  | { kind: "done"; status: "ready" | "failed" | "stopped" };

// 同時に送るページ数（D-16）
const CONCURRENCY = 4;
// 500・通信の失敗のとき、そのページを送り直す回数（API-31 の E-INTERNAL「2 回まで送り直し」）
const RESENDS = 2;
// API-32 が欠けたページを返したときに、送り直してもう一度完了を送る回数（Q10）
const COMPLETE_ROUNDS = 2;

export async function ingestBook(
  file: File,
  open: OpenPdf,
  deps: IngestDeps,
): Promise<IngestResult> {
  // 大きさは開く前に確かめる（50MB を超えるファイルをブラウザで開かない）
  if (file.size > BOOK_FILE_MAX_BYTES) {
    return { kind: "invalid", fields: { file: MESSAGES["S-12.file.size"] } };
  }
  let pdf: OpenedPdf;
  try {
    pdf = await open(file);
  } catch {
    return { kind: "invalid", fields: { file: MESSAGES["S-12.file.type"] } };
  }
  try {
    const parsed = parseBookFile({
      fileName: file.name,
      fileSize: file.size,
      pageCount: pdf.pageCount,
    });
    if (!parsed.ok) return { kind: "invalid", fields: parsed.fields };
    const started = await deps.start(parsed.data);
    if (!started.ok) return { kind: "rejected", error: started.error };
    deps.onStarted(pdf.pageCount);
    const status = await sendAll(pdf, started.data.versionId, deps);
    return { kind: "done", status };
  } finally {
    await pdf.close().catch(() => {});
  }
}

type Outcome = "sent" | "fail" | "upstream" | "stop";

async function sendAll(
  pdf: OpenedPdf,
  versionId: string,
  deps: IngestDeps,
): Promise<"ready" | "failed" | "stopped"> {
  const total = pdf.pageCount;
  let sent = 0;
  deps.onProgress(sent, total);
  let pages = Array.from({ length: total }, (_, i) => i + 1);

  for (let round = 0; ; round++) {
    const outcome = await sendPages(pdf, versionId, pages, deps, () => {
      sent = Math.min(total, sent + 1);
      deps.onProgress(sent, total);
    });
    if (outcome === "upstream") return "failed"; // 版はサーバーが失敗にした
    if (outcome === "stop") return "stopped";
    if (outcome === "fail") return finish(versionId, "failed", deps);

    const done = await sendComplete(versionId, "completed", deps);
    if (!done) return "stopped";
    if (done.ok) return done.data.status;
    const missing = done.error.details?.missingPages;
    if (
      done.error.code !== "E-CONFLICT" ||
      !Array.isArray(missing) ||
      round >= COMPLETE_ROUNDS
    ) {
      return "stopped";
    }
    pages = missing;
  }
}

async function finish(
  versionId: string,
  outcome: "failed",
  deps: IngestDeps,
): Promise<"failed" | "stopped"> {
  const done = await sendComplete(versionId, outcome, deps);
  return done?.ok ? "failed" : "stopped";
}

// API-32。通信エラー（Server Action が reject）は null。止めるだけで、版は 30 分で失敗になる（TC-52 #7）
async function sendComplete(
  versionId: string,
  outcome: "completed" | "failed",
  deps: IngestDeps,
): Promise<ActionResult<{ status: "ready" | "failed" }> | null> {
  try {
    return await deps.complete({ versionId, outcome });
  } catch {
    return null;
  }
}

// pages を同時 4 ページずつ送る。1 ページでも止める理由があれば、新しいページは送らない
async function sendPages(
  pdf: OpenedPdf,
  versionId: string,
  pages: number[],
  deps: IngestDeps,
  onSent: () => void,
): Promise<Outcome> {
  const queue = [...pages];
  let stopped: Outcome | null = null;

  async function worker(): Promise<void> {
    while (!stopped && queue.length > 0) {
      const n = queue.shift()!;
      const outcome = await sendPage(pdf, versionId, n, deps);
      if (outcome === "sent") onSent();
      else stopped ??= outcome;
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, pages.length) }, worker),
  );
  return stopped ?? "sent";
}

async function sendPage(
  pdf: OpenedPdf,
  versionId: string,
  n: number,
  deps: IngestDeps,
): Promise<Outcome> {
  let image: Blob;
  let text: string;
  try {
    const page = await pdf.getPage(n);
    image = await page.toWebp(PAGE_IMAGE_WIDTH);
    // API-31 の上限。読み取り（ANS-03）は画像を正とし、PDF の文字は確かめに使うだけ
    text = page.text.slice(0, PDF_TEXT_MAX_CHARS);
  } catch {
    return "fail"; // 描画の失敗（TC-46 #5）
  }
  for (let attempt = 0; attempt <= RESENDS; attempt++) {
    let response: PageResponse;
    try {
      response = await deps.sendPage(versionId, n, image, text);
    } catch {
      response = { ok: false, status: 0 };
    }
    if (response.ok) return "sent";
    if (response.status === 0 || response.status === 500) continue;
    if (response.status === 502) return "upstream";
    // 400 は画像を受け付けられない（版を失敗にする）。401・403・404・409 は止めるだけ（画面を読み直す）
    return response.status === 400 ? "fail" : "stop";
  }
  return "fail";
}
