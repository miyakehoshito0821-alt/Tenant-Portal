// エラーコードと文言の定義（1 か所）。API・IPO 契約書「共通エラー形式」「エラーコード一覧」。
// 画面の文言は画面設計書からそのまま写し、使う操作を作るタスクでここに足す

export const ERROR_CODES = [
  "E-VALIDATION",
  "E-UNAUTHENTICATED",
  "E-FORBIDDEN",
  "E-NOT-FOUND",
  "E-VERSION-DELETED",
  "E-CONFLICT",
  "E-CODE-INVALID",
  "E-CREDENTIALS",
  "E-RATE-LIMITED",
  "E-TIMEOUT",
  "E-UPSTREAM",
  "E-INTERNAL",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

// Route Handler で返すときの HTTP ステータス。null は Server Action だけが返すコード
export const HTTP_STATUS: Record<ErrorCode, number | null> = {
  "E-VALIDATION": 400,
  "E-UNAUTHENTICATED": 401,
  "E-FORBIDDEN": 403,
  "E-NOT-FOUND": 404,
  "E-VERSION-DELETED": 404,
  "E-CONFLICT": 409,
  "E-CODE-INVALID": null,
  "E-CREDENTIALS": null,
  "E-RATE-LIMITED": null,
  "E-TIMEOUT": null,
  "E-UPSTREAM": 502,
  "E-INTERNAL": 500,
};

export type AppError = {
  code: ErrorCode;
  message: string;
  // 入力欄の名前ごとのメッセージ（E-VALIDATION）
  fields?: Record<string, string>;
  // E-RATE-LIMITED の解除時刻（ISO 8601）、E-UNAUTHENTICATED の理由（API-02）、欠けたページ（API-32）
  details?: {
    until?: string;
    reason?: "none" | "expired" | "revoked";
    // API-32 の E-CONFLICT。そろっていないページ番号（ブラウザが送り直す、Q10）
    missingPages?: number[];
  };
};

export type ActionResult<T> =
  { ok: true; data: T } | { ok: false; error: AppError };

export type RouteErrorBody = { error: { code: ErrorCode; message: string } };

export const MESSAGES = {
  // API-33 の 503。画面には出ず、読むのは開発者だけ（2026-10-10 タスク 3 で合意）
  "API-33.E-INTERNAL": "データベースに問い合わせられませんでした。",
  // S-01 テナントコードの入力（画面設計書 S-01 の要素と入力バリデーション）
  "S-01.E-04":
    "前回の入力から 90 日が過ぎたため、テナントコードをもう一度入力してください。",
  "S-01.E-05":
    "このブラウザに保存されていたテナントコードは使えなくなりました。新しいテナントコードを入力してください。",
  "S-01.E-09":
    "テナントコードが正しくありません。入居時の書類に記載のコードを確かめてください。",
  "S-01.E-13":
    "接続できませんでした。通信状況を確かめて、もう一度お試しください。",
  // S-02 質問とやりとり（画面設計書 S-02 の要素と入力バリデーション）
  "S-02.E-21":
    "回答を取得できませんでした。通信状況を確かめて、もう一度送ってください。",
  "S-02.E-23": "記録できませんでした。もう一度押してください。",
  "S-02.E-24": "質問は 500 文字以内で入力してください",
  // S-03 根拠ページの表示（画面設計書 S-03 の要素）
  "S-03.E-06":
    "ページの画像を表示できませんでした。「やりとりに戻る」を押してから、もう一度開いてください。",
  "S-03.E-07":
    "このページは、マニュアルの差し替えか削除により、表示できなくなりました。いまのマニュアルは「物件とマニュアル」で確かめてください。",
  // S-04 管理会社につなぐ（画面設計書 S-04 の入力バリデーションと E-16）
  "S-04.name.required": "氏名を入力してください",
  "S-04.name.max": "氏名は 50 文字以内で入力してください",
  "S-04.dept.max": "部署は 50 文字以内で入力してください",
  "S-04.tel.format":
    "電話番号は数字とハイフンで入力してください（例: 03-1234-5678）",
  "S-04.email.format": "メールアドレスの形式が正しくありません",
  "S-04.either": "電話番号かメールアドレスのどちらかを入力してください",
  "S-04.tel.callback":
    "折り返しに電話を選んだときは、電話番号を入力してください",
  "S-04.email.callback":
    "折り返しにメールを選んだときは、メールアドレスを入力してください",
  "S-04.callback": "折り返しの方法を選んでください",
  "S-04.E-16":
    "送信できませんでした。入力した内容はそのままです。通信状況を確かめて、もう一度送ってください。",
  // S-07 引き継ぎの一覧・S-08 引き継ぎの詳細（画面設計書 S-07・S-08）
  "S-07.E-10":
    "引き継ぎを読み込めませんでした。時間をおいて、ページを読み込み直してください。",
  "S-08.E-15":
    "引き継ぎを読み込めませんでした。一覧に戻って、もう一度開いてください。",
  // S-09 答えられなかった質問（画面設計書 S-09）
  "S-09.E-12":
    "質問の一覧を読み込めませんでした。時間をおいて、ページを読み込み直してください。",
  "S-09.E-16": "CSV を書き出せませんでした。もう一度お試しください。",
  // S-11 物件の一覧・S-12 物件の詳細（画面設計書 S-11・S-12 の入力バリデーション）
  "S-11.name.required": "物件名を入力してください",
  "S-11.emergencyName.required": "緊急連絡先の名称を入力してください",
  "S-11.emergencyTel.required": "緊急連絡先の電話番号を入力してください",
  "S-11.officeName.required": "管理会社の連絡先の名称を入力してください",
  "S-11.officeTel.required": "管理会社の電話番号を入力してください",
  "S-11.name.max": "物件名は 100 文字以内で入力してください",
  "S-11.emergencyName.max": "緊急連絡先の名称は 100 文字以内で入力してください",
  "S-11.officeName.max":
    "管理会社の連絡先の名称は 100 文字以内で入力してください",
  "S-11.tel.format":
    "電話番号は数字とハイフンで入力してください（例: 03-1234-5678）",
  "S-11.E-05":
    "物件を読み込めませんでした。時間をおいて、ページを読み込み直してください。",
  "S-11.E-09": "保存できませんでした。もう一度お試しください。",
  "S-12.E-16":
    "物件を読み込めませんでした。一覧に戻って、もう一度開いてください。",
  "S-12.E-31": "保存できませんでした。もう一度お試しください。",
  // S-12 のマニュアル（画面設計書 S-12 の入力バリデーションと E-32）
  "S-12.book.required": "冊名を入力してください",
  "S-12.book.duplicate": "この物件には、同じ冊名のマニュアルがすでにあります",
  "S-12.book.max": "冊名は 100 文字以内で入力してください",
  "S-12.file.required": "PDF ファイルを選んでください",
  "S-12.file.size": "PDF ファイルは 50MB 以内にしてください",
  "S-12.file.pages":
    "PDF は 150 ページまでにしてください。冊を分けて追加してください。",
  "S-12.file.type": "PDF 以外のファイルは追加できません",
  "S-12.E-32": "無効な物件のマニュアルは変更できません",
  // S-10 テナント（画面設計書 S-10）
  "S-10.name.required": "テナント名を入力してください",
  "S-10.name.max": "テナント名は 100 文字以内で入力してください",
  "S-10.E-06":
    "テナントを読み込めませんでした。時間をおいて、ページを読み込み直してください。",
  "S-10.E-24": "保存できませんでした。もう一度お試しください。",
  "S-10.E-25": "無効な物件にはテナントを登録できません",
  // 職員の操作の認証・権限（API-30 の「画面の扱い」、C.E-12）
  "staff.unauthenticated": "ログインし直してください。",
  "C.E-12.inquiry":
    "この画面は「問い合わせ担当」の権限を持つ職員だけが使えます。権限が必要な場合は、システムの運用担当に依頼してください。",
  "C.E-12.maintainer":
    "この画面は「マニュアル保守担当」の権限を持つ職員だけが使えます。権限が必要な場合は、システムの運用担当に依頼してください。",
  // S-05 職員ログイン・S-06 ワンタイムコード（画面設計書 S-05・S-06 の要素と入力バリデーション）
  "S-05.E-08": "メールアドレスまたはパスワードが正しくありません",
  "S-05.E-11":
    "接続できませんでした。通信状況を確かめて、もう一度お試しください。",
  "S-06.E-05":
    "ワンタイムコードが正しくありません。認証アプリの最新のコードを入力してください",
  "S-06.E-08":
    "接続できませんでした。通信状況を確かめて、もう一度お試しください。",
  // S-14 認証アプリの登録（画面設計書 S-14 の要素と入力バリデーション）
  "S-14.E-08":
    "コードが正しくありません。アプリに表示されている最新のコードを入力してください",
  "S-14.E-10":
    "接続できませんでした。通信状況を確かめて、もう一度お試しください。",
  "S-14.E-11": "登録の準備ができませんでした。ページを読み込み直してください。",
} as const;

const jstTime = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

// S-01.E-10。{HH:MM} は解除時刻の日本時間
export function rateLimitedMessage(until: Date): string {
  return `入力の誤りが続いたため、15 分間は入力を受け付けません。${jstTime.format(until)} 以降にもう一度お試しください。`;
}

// T-15 に書く種類のコード（データモデル設計書 T-15.code）
export type RecordedErrorCode =
  "E-INTERNAL" | "E-UPSTREAM" | "E-MAIL-FAILED" | "E-JOB-FAILED";

const SUMMARY_MAX = 500;

// T-15.message の要約（例外の種類と短い説明）。cause や DB の detail は入れない。
// 例外のメッセージに連絡先や質問の文を入れないのは、例外を投げる側（repository・services）の決まり（N-06）
export function summarizeError(error: unknown): string {
  const summary =
    error instanceof Error
      ? error.message
        ? `${error.name}: ${error.message}`
        : error.name
      : `Unknown: ${String(error)}`;
  return summary.slice(0, SUMMARY_MAX);
}

// S-05.E-12・S-06.E-09・S-14.E-12（R-12-7）。{HH:MM} は解除時刻の日本時間
export function staffLoginLockedMessage(until: Date): string {
  return `ログインの誤りが続いたため、15 分間はログインできません。${jstTime.format(until)} 以降にもう一度お試しください。`;
}
