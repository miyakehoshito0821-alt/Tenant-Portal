// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import {
  ingestBook,
  type IngestDeps,
  type OpenedPdf,
  type PageResponse,
} from "@/app/staff/_components/browser-ingest";
import type { ActionResult } from "@/domain/errors";

// TC-52 ブラウザの取り込みの段取り（ANS-01・ANS-02・S-12.E-33）と TC-49 #1〜#3。PDF.js と送信は偽物

function pdfFile(size = 1_000_000, name = "設備利用ガイド.pdf"): File {
  const file = new File(["%PDF"], name, { type: "application/pdf" });
  Object.defineProperty(file, "size", { value: size });
  return file;
}

// pageCount ページの PDF の偽物。描画した幅と、描画を失敗させるページを指定できる
function fakePdf(pageCount: number, failRender: number[] = []) {
  const widths: number[] = [];
  const pdf: OpenedPdf = {
    pageCount,
    async getPage(n) {
      return {
        text: `p.${n} の文字`,
        async toWebp(width) {
          widths.push(width);
          if (failRender.includes(n)) throw new Error("描画できません");
          return new Blob([`page-${n}`], { type: "image/webp" });
        },
      };
    },
    close: vi.fn(async () => {}),
  };
  return { pdf, widths };
}

type Sent = { page: number; type: string; pdfText: string };

// 送信の偽物。respond でページごとの応答を決める（既定は成功）。同時に送っている数の最大を数える
function fakeDeps(
  respond: (page: number, attempt: number) => PageResponse = () => ({
    ok: true,
  }),
  complete: (
    outcome: "completed" | "failed",
    calls: number,
  ) => ActionResult<{ status: "ready" | "failed" }> = (outcome) => ({
    ok: true,
    data: { status: outcome === "completed" ? "ready" : "failed" },
  }),
) {
  const sent: Sent[] = [];
  const attempts = new Map<number, number>();
  const progress: [number, number][] = [];
  const completes: string[] = [];
  const starts: unknown[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const deps: IngestDeps = {
    async start(file) {
      starts.push(file);
      return { ok: true, data: { bookId: "b-1", versionId: "v-1" } };
    },
    async sendPage(versionId, page, image, pdfText) {
      expect(versionId).toBe("v-1");
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight--;
      const attempt = (attempts.get(page) ?? 0) + 1;
      attempts.set(page, attempt);
      sent.push({ page, type: image.type, pdfText });
      return respond(page, attempt);
    },
    async complete(input) {
      expect(input.versionId).toBe("v-1");
      completes.push(input.outcome);
      return complete(input.outcome, completes.length);
    },
    onStarted: vi.fn(),
    onProgress: (n, total) => progress.push([n, total]),
  };
  return {
    deps,
    sent,
    attempts,
    progress,
    completes,
    starts,
    maxInFlight: () => maxInFlight,
  };
}

describe("TC-52 ブラウザの取り込みの段取り", () => {
  it("TC-52 #1 10 ページの PDF: API-26 が 1 回、API-31 が 10 回（同時に最大 4 ページ）、各ページは幅 1,200px の WebP と PDF の文字、最後に API-32（completed）が 1 回", async () => {
    const { pdf, widths } = fakePdf(10);
    const f = fakeDeps();

    const result = await ingestBook(pdfFile(), async () => pdf, f.deps);

    expect(result).toEqual({ kind: "done", status: "ready" });
    expect(f.starts).toEqual([
      { fileName: "設備利用ガイド.pdf", fileSize: 1_000_000, pageCount: 10 },
    ]);
    expect(f.sent.map((s) => s.page).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
    expect(f.maxInFlight()).toBe(4);
    expect(new Set(widths)).toEqual(new Set([1200]));
    expect(f.sent.every((s) => s.type === "image/webp")).toBe(true);
    expect(f.sent.find((s) => s.page === 3)?.pdfText).toBe("p.3 の文字");
    expect(f.completes).toEqual(["completed"]);
    expect(f.deps.onStarted).toHaveBeenCalledWith(10);
    expect(pdf.close).toHaveBeenCalled();
  });

  it("TC-52 #2 E-33 の「{n} / 10 ページ」は送り終えたページ数で 0 から 10 まで増える", async () => {
    const { pdf } = fakePdf(10);
    const f = fakeDeps();

    await ingestBook(pdfFile(), async () => pdf, f.deps);

    expect(f.progress[0]).toEqual([0, 10]);
    expect(f.progress.map(([n]) => n)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
  });

  it("TC-52 #3 p.4 が 500 を 2 回返して 3 回目に成功すると、p.4 は 3 回送られ取り込みは成功", async () => {
    const { pdf } = fakePdf(10);
    const f = fakeDeps((page, attempt) =>
      page === 4 && attempt < 3
        ? { ok: false, status: 500, code: "E-INTERNAL" }
        : { ok: true },
    );

    const result = await ingestBook(pdfFile(), async () => pdf, f.deps);

    expect(f.attempts.get(4)).toBe(3);
    expect(result).toEqual({ kind: "done", status: "ready" });
    expect(f.completes).toEqual(["completed"]);
  });

  it("TC-52 #4 p.4 が 500 を 3 回返すと取り込みを止め、API-32（failed）が 1 回", async () => {
    const { pdf } = fakePdf(10);
    const f = fakeDeps((page) =>
      page === 4
        ? { ok: false, status: 500, code: "E-INTERNAL" }
        : { ok: true },
    );

    const result = await ingestBook(pdfFile(), async () => pdf, f.deps);

    expect(f.attempts.get(4)).toBe(3);
    expect(result).toEqual({ kind: "done", status: "failed" });
    expect(f.completes).toEqual(["failed"]);
  });

  it("通信が切れた（status 0）ときも 500 と同じく送り直す", async () => {
    const { pdf } = fakePdf(2);
    const f = fakeDeps((page, attempt) =>
      page === 2 && attempt === 1 ? { ok: false, status: 0 } : { ok: true },
    );

    const result = await ingestBook(pdfFile(), async () => pdf, f.deps);

    expect(f.attempts.get(2)).toBe(2);
    expect(result).toEqual({ kind: "done", status: "ready" });
  });

  it("TC-52 #5 p.4 が 502 E-UPSTREAM を返すと取り込みを止め、API-32 は呼ばない（版はサーバーが失敗にした）", async () => {
    const { pdf } = fakePdf(10);
    const f = fakeDeps((page) =>
      page === 4
        ? { ok: false, status: 502, code: "E-UPSTREAM" }
        : { ok: true },
    );

    const result = await ingestBook(pdfFile(), async () => pdf, f.deps);

    expect(f.attempts.get(4)).toBe(1);
    expect(result).toEqual({ kind: "done", status: "failed" });
    expect(f.completes).toEqual([]);
    // 止めたあとは新しいページを送らない
    expect(f.sent.length).toBeLessThan(10);
  });

  it("400（画像が受け付けられない）は止めて API-32（failed）、404・409（版が無い・取り込み中でない）は止めて API-32 を呼ばない", async () => {
    const bad = fakeDeps((page) =>
      page === 2
        ? { ok: false, status: 400, code: "E-VALIDATION" }
        : { ok: true },
    );
    const gone = fakeDeps((page) =>
      page === 2
        ? { ok: false, status: 409, code: "E-CONFLICT" }
        : { ok: true },
    );

    const badResult = await ingestBook(
      pdfFile(),
      async () => fakePdf(3).pdf,
      bad.deps,
    );
    const goneResult = await ingestBook(
      pdfFile(),
      async () => fakePdf(3).pdf,
      gone.deps,
    );

    expect(badResult).toEqual({ kind: "done", status: "failed" });
    expect(bad.completes).toEqual(["failed"]);
    expect(goneResult).toEqual({ kind: "done", status: "stopped" });
    expect(gone.completes).toEqual([]);
  });

  it("TC-46 #5 ブラウザでページの描画に失敗したら止めて API-32（failed）", async () => {
    const { pdf } = fakePdf(5, [3]);
    const f = fakeDeps();

    const result = await ingestBook(pdfFile(), async () => pdf, f.deps);

    expect(result).toEqual({ kind: "done", status: "failed" });
    expect(f.sent.some((s) => s.page === 3)).toBe(false);
    expect(f.completes).toEqual(["failed"]);
  });

  it("TC-52 #6 API-32 が E-CONFLICT（missingPages = [7]）なら p.7 を送り直し、API-32 をもう一度呼ぶ", async () => {
    const { pdf } = fakePdf(10);
    const f = fakeDeps(undefined, (outcome, calls) =>
      calls === 1
        ? {
            ok: false,
            error: {
              code: "E-CONFLICT",
              message: "保存できませんでした。もう一度お試しください。",
              details: { missingPages: [7] },
            },
          }
        : {
            ok: true,
            data: { status: outcome === "completed" ? "ready" : "failed" },
          },
    );

    const result = await ingestBook(pdfFile(), async () => pdf, f.deps);

    expect(f.attempts.get(7)).toBe(2);
    expect(f.completes).toEqual(["completed", "completed"]);
    expect(result).toEqual({ kind: "done", status: "ready" });
  });

  it("TC-52 #7 API-32 が通信エラー（Server Action が reject）なら止める（版は 30 分で失敗になる）", async () => {
    const completedFails = fakeDeps();
    completedFails.deps.complete = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    const failedFails = fakeDeps((page) =>
      page === 2
        ? { ok: false, status: 400, code: "E-VALIDATION" }
        : { ok: true },
    );
    failedFails.deps.complete = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });

    const completed = await ingestBook(
      pdfFile(),
      async () => fakePdf(3).pdf,
      completedFails.deps,
    );
    const failed = await ingestBook(
      pdfFile(),
      async () => fakePdf(3).pdf,
      failedFails.deps,
    );

    expect(completed).toEqual({ kind: "done", status: "stopped" });
    expect(failed).toEqual({ kind: "done", status: "stopped" });
  });

  it("API-26・API-27 が拒んだら、その結果を返してページは送らない（モーダルが E-25・E-27・E-31・E-32 を出す）", async () => {
    const { pdf } = fakePdf(3);
    const f = fakeDeps();
    const rejected: ActionResult<never> = {
      ok: false,
      error: {
        code: "E-VALIDATION",
        message: "この物件には、同じ冊名のマニュアルがすでにあります",
        fields: { name: "この物件には、同じ冊名のマニュアルがすでにあります" },
      },
    };
    f.deps.start = vi.fn(async () => rejected);

    const result = await ingestBook(pdfFile(), async () => pdf, f.deps);

    expect(result).toEqual({ kind: "rejected", error: rejected.error });
    expect(f.sent).toEqual([]);
    expect(f.deps.onStarted).not.toHaveBeenCalled();
  });
});

describe("TC-49 PDF 以外・大きすぎる・ページが多すぎるファイルは受け付けない", () => {
  it("TC-49 #1 PDF.js が開けない（画像・壊れた PDF・パスワード付き）なら E-27「PDF 以外のファイルは追加できません」で、API-26 は呼ばない", async () => {
    const f = fakeDeps();

    const result = await ingestBook(
      pdfFile(),
      async () => {
        throw new Error("Invalid PDF structure");
      },
      f.deps,
    );

    expect(result).toEqual({
      kind: "invalid",
      fields: { file: "PDF 以外のファイルは追加できません" },
    });
    expect(f.starts).toEqual([]);
  });

  it("TC-49 #2 51MB のファイルは開く前に E-27「PDF ファイルは 50MB 以内にしてください」", async () => {
    const f = fakeDeps();
    const open = vi.fn();

    const result = await ingestBook(pdfFile(51 * 1024 * 1024), open, f.deps);

    expect(result).toEqual({
      kind: "invalid",
      fields: { file: "PDF ファイルは 50MB 以内にしてください" },
    });
    expect(open).not.toHaveBeenCalled();
    expect(f.starts).toEqual([]);
  });

  it("TC-49 #3 151 ページなら E-27「PDF は 150 ページまでにしてください。冊を分けて追加してください。」", async () => {
    const { pdf } = fakePdf(151);
    const f = fakeDeps();

    const result = await ingestBook(pdfFile(), async () => pdf, f.deps);

    expect(result).toEqual({
      kind: "invalid",
      fields: {
        file: "PDF は 150 ページまでにしてください。冊を分けて追加してください。",
      },
    });
    expect(f.starts).toEqual([]);
    expect(pdf.close).toHaveBeenCalled();
  });
});
