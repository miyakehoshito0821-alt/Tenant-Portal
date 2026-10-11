// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  bookVersionCanBecome,
  staffStageAllows,
} from "@/domain/state-transitions";

// TC-68 状態遷移の不変条件（データモデル設計書 §3）。#1（T-01）・#4（T-13）・#5（T-02）は、
// その表を扱うタスクでここに足す
describe("TC-68 状態遷移の不変条件", () => {
  it("TC-68 #3 T-04 が pending_mfa なら、API-09・API-10・API-11 のほかの職員の操作は認可しない", () => {
    for (const op of ["API-09", "API-10", "API-11"] as const) {
      expect(staffStageAllows("pending_mfa", op)).toBe(true);
    }
    for (const op of ["API-30", "API-13", "API-04", "API-05", "API-32"]) {
      expect(staffStageAllows("pending_mfa", op)).toBe(false);
    }
  });

  it("T-04 が active なら、ログインの途中の操作（API-09・API-10・API-11）には戻れず、ほかの操作は認可する", () => {
    for (const op of ["API-09", "API-10", "API-11"]) {
      expect(staffStageAllows("active", op)).toBe(false);
    }
    for (const op of ["API-30", "API-13", "API-04", "API-05", "API-32"]) {
      expect(staffStageAllows("active", op)).toBe(true);
    }
  });

  it("TC-68 #2 T-08 が active / failed なら processing に戻す遷移は無い。processing からは active か failed にだけなる", () => {
    expect(bookVersionCanBecome("active", "processing")).toBe(false);
    expect(bookVersionCanBecome("failed", "processing")).toBe(false);
    expect(bookVersionCanBecome("active", "failed")).toBe(false);
    expect(bookVersionCanBecome("failed", "active")).toBe(false);
    expect(bookVersionCanBecome("processing", "active")).toBe(true);
    expect(bookVersionCanBecome("processing", "failed")).toBe(true);
  });
});
