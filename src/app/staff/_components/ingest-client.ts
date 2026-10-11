import type { OpenPdf, PageResponse } from "./browser-ingest";

// browser-ingest の本物の部品。PDF.js（pdfjs-dist）で PDF を開いて描き（ANS-01・ANS-02）、API-31 に送る。
// ブラウザでだけ動く（jsdom では動かないので、手での確かめ TC-77 で確かめる）。
// PDF.js の使い方は同梱の型（types/src/display/api.d.ts の getDocument・RenderParameters・TextContent、
// worker_options.d.ts の GlobalWorkerOptions）と https://mozilla.github.io/pdf.js/examples/ で確かめた

// WebP の画質（文字が読める範囲で小さく。ページ画像は 3MB まで）
const WEBP_QUALITY = 0.85;

export const openPdf: OpenPdf = async (file) => {
  // PDF.js は大きいので、取り込みを始めたときに読み込む
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerPort) {
    pdfjs.GlobalWorkerOptions.workerPort = new Worker(
      new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url),
      { type: "module" },
    );
  }
  // 開けない（PDF でない・壊れている・パスワード付き）ときは reject する（R-10-7）
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
  });
  const doc = await task.promise;
  return {
    pageCount: doc.numPages,
    async getPage(n) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) =>
          "str" in item ? item.str + (item.hasEOL ? "\n" : "") : "",
        )
        .join("");
      return {
        text,
        async toWebp(width) {
          // 幅 width px（縦は比率どおり）に描く
          const scale = width / page.getViewport({ scale: 1 }).width;
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = Math.round(viewport.height);
          try {
            await page.render({ canvas, viewport }).promise;
            const blob = await new Promise<Blob | null>((resolve) =>
              canvas.toBlob(resolve, "image/webp", WEBP_QUALITY),
            );
            // WebP に書き出せないブラウザは PNG を返すので、描けなかったとして扱う
            if (!blob || blob.type !== "image/webp") {
              throw new Error("WebP に書き出せませんでした");
            }
            return blob;
          } finally {
            page.cleanup();
          }
        },
      };
    },
    // 文書を閉じてメモリを返す（6.x では読み込みのタスクの destroy）
    close: () => task.destroy(),
  };
};

// API-31 に 1 ページ送る。通信できなければ status 0
export async function postPage(
  versionId: string,
  page: number,
  image: Blob,
  pdfText: string,
): Promise<PageResponse> {
  const body = new FormData();
  body.set("image", image, "page.webp");
  body.set("pdfText", pdfText);
  try {
    const res = await fetch(
      `/api/book-versions/${encodeURIComponent(versionId)}/pages/${page}`,
      { method: "POST", body },
    );
    if (res.ok) return { ok: true };
    const json: unknown = await res.json().catch(() => null);
    const code =
      json && typeof json === "object" && "error" in json
        ? (json.error as { code?: string }).code
        : undefined;
    return { ok: false, status: res.status, code };
  } catch {
    return { ok: false, status: 0 };
  }
}
