"use client";

import { useEffect, useState } from "react";

// 受付停止（E-RATE-LIMITED）の解除時刻まで true。過ぎたら送信ボタンを押せるように戻す
export function useLocked(until: string | undefined): boolean {
  const [unlockedUntil, setUnlockedUntil] = useState<string | null>(null);
  useEffect(() => {
    if (!until) return;
    const timer = setTimeout(
      () => setUnlockedUntil(until),
      Math.max(new Date(until).getTime() - Date.now(), 0),
    );
    return () => clearTimeout(timer);
  }, [until]);
  return until !== undefined && unlockedUntil !== until;
}

// 受付停止の通知の {HH:MM} をモックどおり太字にする（文言はサーバーのエラー定義のまま）
export function withBoldTime(message: string) {
  return message
    .split(/(\d{1,2}:\d{2})/)
    .map((part, i) => (i % 2 === 1 ? <b key={i}>{part}</b> : part));
}
