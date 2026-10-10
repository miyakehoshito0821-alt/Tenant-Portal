// @vitest-environment node
import { describe, expect, it } from "vitest";

import { buildRefusal } from "@/domain/services/answering/refusal";

// ANS-09 断りの組み立て（R-03-2 決まった文面、R-03-3 物件に登録した連絡先）。LLM は呼ばない
describe("buildRefusal: ANS-09", () => {
  it("文面は画面設計書 S-02.E-17 と一字一句同じで、連絡先は物件に登録した値", () => {
    const refusal = buildRefusal({
      emergencyName: "防災センター（24 時間）",
      emergencyTel: "03-3241-5510",
      officeName: "管理課",
      officeTel: "03-3241-5500",
    });

    expect(refusal).toEqual({
      message:
        "ガス・電気・消防設備の操作手順は、安全のため、このポータルではご案内していません。緊急のときは緊急連絡先へ、それ以外は管理会社へご連絡ください。",
      emergency: { name: "防災センター（24 時間）", tel: "03-3241-5510" },
      office: { name: "管理課", tel: "03-3241-5500" },
    });
  });
});
