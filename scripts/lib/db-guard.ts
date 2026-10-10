// 接続先のガード。結合テスト（TRUNCATE）とシーダー（全行を消して入れ直す）は、
// 検証用のプロジェクトにだけ流す（検証設計書 前提環境、データモデル設計書 §5「開発環境だけ」）

type Env = Record<string, string | undefined>;

// 接続先が検証用のプロジェクトでなければ、消す前に止める（検証設計書 前提環境、インフラ・実行環境設計書 §4）。
// ref は URL のホストかユーザー名の位置で確かめる。部分一致だとパスワードに含まれる ref でも通ってしまう
export function assertTestDatabase(
  env: Env = process.env,
  purpose = "結合テスト",
): void {
  const ref = env.TEST_SUPABASE_PROJECT_REF?.trim();
  if (!ref) {
    throw new Error(
      `TEST_SUPABASE_PROJECT_REF が未設定です。検証用の Supabase プロジェクトの ref を .env.local に入れてください。${purpose}を中止します`,
    );
  }

  const dbUrl = parseUrl(env.SUPABASE_DB_URL);
  const pointsToRef =
    dbUrl !== null &&
    (decodeURIComponent(dbUrl.username) === `postgres.${ref}` ||
      dbUrl.hostname === `db.${ref}.supabase.co`);
  if (!pointsToRef) {
    throw new Error(
      `SUPABASE_DB_URL が TEST_SUPABASE_PROJECT_REF のプロジェクトを指していません。${purpose}を中止します`,
    );
  }

  // テスト中のアプリのコードは supabase-js でこちらにつなぐので、同じプロジェクトであることも確かめる
  const apiUrl = parseUrl(env.NEXT_PUBLIC_SUPABASE_URL);
  if (apiUrl === null || apiUrl.hostname !== `${ref}.supabase.co`) {
    throw new Error(
      `NEXT_PUBLIC_SUPABASE_URL が TEST_SUPABASE_PROJECT_REF のプロジェクトを指していません。${purpose}を中止します`,
    );
  }
}

function parseUrl(value: string | undefined): URL | null {
  if (!value) return null;
  try {
    return new URL(value.trim());
  } catch {
    return null;
  }
}
