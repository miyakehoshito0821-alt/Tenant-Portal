import type { NextConfig } from "next";

// 応答ヘッダー（インフラ・実行環境設計書 §3「応答ヘッダー」、N-06）。nonce を使わない CSP
// （node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md「Without Nonces」と
// 01-app/03-api-reference/05-config/01-next-config-js/headers.md）。nonce は全画面を動的にするので使わない。
// 'wasm-unsafe-eval' は PDF.js が画像の復号に WebAssembly を使うとき、font-src の data: は PDF.js のフォントのため
const isDev = process.env.NODE_ENV === "development";

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  // 開発（http://localhost）では https に上げない
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "same-origin" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains",
  },
];

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
