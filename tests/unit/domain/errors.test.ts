import { describe, expect, it } from "vitest";

import { summarizeError } from "@/domain/errors";
import { newRequestId } from "@/domain/request-id";

describe("T-15 に書く要約（例外の種類と短い説明、1〜500 文字）", () => {
  it("例外の種類とメッセージをつなぐ", () => {
    expect(summarizeError(new TypeError("読めません"))).toBe(
      "TypeError: 読めません",
    );
  });

  it("500 文字で切る", () => {
    const summary = summarizeError(new Error("あ".repeat(600)));
    expect(summary).toHaveLength(500);
  });

  it("Error でない値も空にしない", () => {
    expect(summarizeError(undefined)).toBe("Unknown: undefined");
    expect(summarizeError(new Error(""))).toBe("Error");
  });
});

describe("リクエストごとの ID（T-15.request_id は 1〜64 文字）", () => {
  it("毎回違う、64 文字以内の ID を振る", () => {
    const a = newRequestId();
    const b = newRequestId();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThan(0);
    expect(a.length).toBeLessThanOrEqual(64);
  });
});
