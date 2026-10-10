# ADR-012: 土台で最新から下げた版（TypeScript・ESLint・@types/node）

## Status
Accepted

## Date
2026-10-10

## Context
要求定義書 §6「版の方針」は、Next.js と Tailwind CSS 以外を、土台を作る時点で互換性を確かめた最新の安定版にすると決めている。2026-10-10 のレジストリの最新は TypeScript 7.0.2、ESLint 10.12.0、@types/node 26.6.5 だった。`create-next-app@16.4.0` は `--eslint` で `eslint-config-next@16.4.0` を入れ、その中の `typescript-eslint@8.71.1`、`eslint-plugin-react@7.37.5`、`eslint-plugin-import@2.32.0`、`eslint-plugin-jsx-a11y@6.10.2` に依存する。

最新で入れると npm が次の peer の不一致を出した。

- `typescript-eslint@8.71.1` の peer は `typescript@">=4.8.4 <6.1.0"`（TypeScript 7 は JavaScript のコンパイラ API を持たない）
- `eslint-plugin-react`・`eslint-plugin-import`・`eslint-plugin-jsx-a11y` の peer は `eslint@"... || ^9"` まで

Next.js 16.4 自体は TypeScript 7 に対応している（https://nextjs.org/docs/app/api-reference/config/typescript 「Using TypeScript 7」）。

## Decision
1. **TypeScript は 6.0.3**（`typescript-eslint` が受け付ける `<6.1.0` の中で最新）
2. **ESLint は 9.39.5**（`eslint-config-next` の plugin が受け付ける 9 系の最新）
3. **@types/node は 24.19.2**（実行する Node.js に型を合わせる。Node.js の現行の LTS は v24 で、Vercel の既定も 24.x。`package.json` の `engines.node` を `24.x` にした。確かめた資料: https://nodejs.org/en/about/previous-releases 、https://vercel.com/docs/functions/runtimes/node-js/node-js-versions ）

## Alternatives Considered

### 最新のまま peer の不一致を無視して入れる
- Pros: 版の方針に字面どおり従う
- Cons: lint が TypeScript 7 の上で動く保証が無く、型を使うルールが壊れても気づきにくい
- Rejected: 検査の道具が保証の外で動くことになる

### lint を Biome にする（`create-next-app --biome`）
- Pros: TypeScript 7 と ESLint の両方の制約から外れる
- Cons: 要求定義書 §6 と実装上の注意が ESLint（flat config、`--eslint`）を名指ししている
- Rejected: 与件に反する

## Consequences
- `typescript-eslint` が TypeScript 7 に、`eslint-config-next` の plugin が ESLint 10 に対応したら、両方を上げてこの ADR を置き換える
- 開発者の PC の Node.js が v24 でないと `npm install` が `EBADENGINE` の警告を出す（警告だけで止まらない）
