# サンプル

リポジトリ直下で `pnpm install --frozen-lockfile` を実行し、目的に合うコマンドを1つ選びます。各コマンドは本体をビルドしてからサーバーを起動します。初回アクセス時に Noto Sans JP をダウンロードします。

| サンプル | コマンド | URL | 確認できること |
| --- | --- | --- | --- |
| [Fetch](fetch/main.ts) | `pnpm example:fetch` | http://localhost:8003/ | HTML ソースで難読化した `.secret` と変換しない `.plain` を比較できます。 |
| [Hono](hono/main.ts) | `pnpm example:hono` | http://localhost:8001/ | 1つのアダプターで `/` と `/pre-encoded` の両方とフォント要求を処理します。 |
| [React SSR](react/main.tsx) | `pnpm example:react` | http://localhost:8020/ | `/` のリクエストごとの変換と、`/pre-encoded` の事前計算済みページの再利用を比較できます。 |

変換対象はサーバーが返す HTML です。ハイドレーションやその後のクライアント側の DOM 更新は対象外です。

## 検証

起動中のサンプルを停止してから実行します。最初のコマンドで本体のビルドと HTML・フォントの取得を確認します。後半の2行は Chromium でフォントの読み込みまで確認する場合に実行します。

```bash
pnpm verify:examples
pnpm exec playwright install chromium --only-shell
pnpm exec tsx scripts/playwright-browser-test.ts
```

## 補助PUA

既定の BMP（6,400枠）では足りない場合、各エントリーポイントの `FontObfuscator` 生成時に `puaPlaneMode: "bmp+supplementary"`（137,468枠）を指定できます。実験的な機能のため、対象ブラウザで表示を確認してください。
