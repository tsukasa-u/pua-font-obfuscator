# PUA Font Obfuscator

Language:

- 日本語 (このファイル)
- English: [README.md](README.md)

PUA Font Obfuscator は、サーバーサイドHTML難読化ライブラリです。
選択テキストをPUAへ再マップし、ワンタイムフォントチケットを注入することで、
画面表示を維持しながら生テキスト抽出の難易度を上げます。

## 最短導入

### Step 1: インストール

```bash
pnpm add pua-font-obfuscator
```

### Step 2: HTMLレスポンスハンドラをラップ

```ts
import { FontObfuscator, withFetchObfuscation } from "pua-font-obfuscator";

const obfuscator = new FontObfuscator({
  fontUrl: "https://.../NotoSansJP[wght].ttf",
  fontRoutePrefix: "/_obf/font",
});

const handler = withFetchObfuscation(
  async () =>
    new Response("<html><head></head><body><p class='secret'>Hello</p></body></html>", {
      headers: { "content-type": "text/html; charset=utf-8" },
    }),
  obfuscator,
  { selectors: [".secret"] },
);
```

### Step 3: アダプタを使わない場合はフォントリクエストを先に処理

```ts
const fontRes = await obfuscator.maybeHandleFontRequest(req);
if (fontRes) return fontRes;
```

## React SSR：囲んだ部分だけを難読化する

React 18・19 向けの任意の機能です。サーバー側で一度 `OBFUSCATE_SELECTOR` を設定すると、以降は対象のテキストを `<Obfuscate>` で囲むだけです。

```tsx
import { renderToStaticMarkup } from "react-dom/server";
import { Obfuscate, OBFUSCATE_SELECTOR } from "pua-font-obfuscator/react";
import { withFetchObfuscation } from "pua-font-obfuscator";

// 上の例で作成した obfuscator を使用
const handler = withFetchObfuscation(
  () => new Response(renderToStaticMarkup(
    <p>価格：<Obfuscate>1,200円</Obfuscate></p>
  ), { headers: { "content-type": "text/html; charset=utf-8" } }),
  obfuscator,
  { selectors: [OBFUSCATE_SELECTOR] },
);
```

```tsx
<Obfuscate when={canShow} fallback="非表示" as="div" className="details">
  <strong>{details}</strong>
</Obfuscate>
```

`when` は既定で `true` です。`false` なら子要素を出力せず、代わりに `fallback`（既定は何も表示しない）を返します。通常は `span`、ブロックには `as="div"` を使えます。

**コンポーネント単体では難読化されません。** サーバーで HTML を変換し、同じハンドラーでフォントも配信してください。アクセス権はサーバーで判定します。ハイドレーション用データ、RSC、クライアントでの再描画は変換対象外です。[実行例](examples/react/main.tsx)

## どこを難読化するか

- 機密性のあるサーバー描画テキストだけを `selectors` で指定
- 通常のアプリ状態はフレームワーク標準の状態管理で扱う
- hydration後や client-side DOM 更新後のクライアント表示を難読化保証として扱わない
- 動的な状態遷移は設計上の境界として扱ってください。機密な状態値を扱う場合は、サーバー側で次状態を計算し、クライアントには難読化済み文字列だけを返す構成にしてください。
- クライアント側の状態更新は UX のための非機密状態に限定し、初期HTMLを難読化したことを理由にクライアント遷移まで保護されるとみなさないでください。

## APIガイド（用途別）

一覧を覚えるより、用途ごとに選ぶ方が分かりやすいように整理しています。

### 1) まず使う基本API

- `new FontObfuscator(options)`
用途: 難読化インスタンスを作る。
- `obfuscateHtml(html, { selectors })`
用途: 1回限りのHTML難読化。
- `maybeHandleFontRequest(request)`
用途: `/_obf/font/...` のフォントチケット要求を先に処理する。

#### 未マップ文字と任意属性（`obfuscateHtml`）

1回限りの `obfuscateHtml` は後方互換性のため、既定で
`unmappedCharacterPolicy: "preserve"` です。未マップ文字が平文で残る場合があり、
コールバック未指定時に文字そのものを含めない理由別の件数警告を出します。
保護対象の平文を返したくない場合は
`"error"` を指定してください。マッピングできない文字があればHTMLを返しません。

```ts
import { UnmappedCharacterError } from "pua-font-obfuscator";

try {
  const html = await obfuscator.obfuscateHtml(sourceHtml, {
    selectors: [".secret"],
    obfuscatedAttributes: ["data-obf-label"],
    unmappedCharacterPolicy: "error",
  });
  return new Response(html, { headers: { "content-type": "text/html" } });
} catch (error) {
  if (error instanceof UnmappedCharacterError) {
    return new Response("Protected content unavailable", { status: 500 });
  }
  throw error;
}
```

`onUnmappedCharacter` には文字を含めず、理由別の出現数・種類数だけを通知します。
コールバックを指定した場合、既定の警告ログは出しません。
`UnmappedCharacterError.code` は `ERR_UNMAPPED_CHARACTERS` です。
`obfuscatedAttributes` には完全な `data-obf-*` 属性名だけを指定でき、
選択した要素の内側でのみ変換します。
引用符のない入力属性も、変換後は安全な引用符で囲みます。
候補グリフがすべて未対応でも、`"preserve"` は未マップ文字を通知し、
フォントチケットを発行せずに内容を保持して返します。
HTML空白（TAB/LF/FF/CR/SPACE）だけを理由に `"error"` が失敗することはありません。
`obfuscateHtml` と事前計算APIの `styleNonce` は文字列で指定します。
アダプタではリクエストごとにnonceを解決する `(request: Request) => string` も指定できます。
低レベルの `obfuscateHtmlResponse` で関数を使う場合は `req` 引数が必要です。
nonceは生成するstyle要素へHTMLエスケープして設定します。CSPヘッダーやnonce値自体は生成しません。
nonce関数は文字列を返す必要があります。不正な戻り値や関数内の例外がある場合は、
本文の読み取り・チケット発行前にレスポンス変換を失敗させます。

### 2) 静的テンプレートを高速配信したい

- `precomputeHtml(html, selectors, options?)`
用途: テンプレートを事前計算。
- `getRotatingPrecomputedPage(html, selectors, key?, options?)`
用途: 本文・セレクタ・難読化設定ごとにページを分離してローテーション。
- `servePrecomputed(precomputedPage, options?)`
用途: 配信時点の本文を再検査し、リクエストごとのチケットを発行。

### 3) 動的SSR（ページ本文が毎回変わる）

- `precomputeMapping(hintHtml?, options?)`
用途: 文字マッピングだけ事前生成。
- `getRotatingMapping(hintHtml?, options?)`
用途: ローテーション付きでマッピングを取得。
- `serveWithMapping(html, selectors, precomputedMapping, options?)`
用途: リクエストごとのHTMLを検査し、既知のマッピングで難読化して返す。

事前計算APIでは、mapping/pageの作成時と配信時に同じ追加属性を指定してください。
どちらの配信APIも、同じマッピングで事前エンコードした文字（バリアントを含む）を受け付けます。
それ以外のPUA文字には引き続き未マップ文字のポリシーが適用されます。
`precomputeHtml` は属性とポリシーをページに保存し、`servePrecomputed` は毎回現在の
`rawHtml` を再検査します。`precomputeMapping` / `getRotatingMapping` は
`{ obfuscatedAttributes }` でヒント内の属性文字を抽出し、
`serveWithMapping` は属性・未マップポリシー・通知コールバックを受け取ります。
`"error"` の場合、未マップ文字があればフォントチケット発行前に失敗します。

```ts
const page = await obfuscator.precomputeHtml(template, [".secret"], {
  obfuscatedAttributes: ["data-obf-label"],
  unmappedCharacterPolicy: "error",
});
const html = await obfuscator.servePrecomputed(page, {
  onUnmappedCharacter: (event) => metrics.count("unmapped", event),
});
```

### 4) 辞書や状態データを難読化して埋め込みたい

- `encodeText(text, mapping, options?)`
用途: 単一文字列を難読化。
- `preEncodeShuffled(values, mapping, options?)`
用途: 値配列をシャッフル+デコイ混在で事前難読化。
- `obfuscateDictionary(dict, mapping, options?)`
用途: フラットな辞書（`Record<string, string>`）の値を難読化。
- `obfuscateI18nDictionary(dictionaries, mapping, options?)`
用途: `ja/en` など多言語辞書の値をまとめて難読化。
- `obfuscateStringLeaves(state, mapping, options?)`
用途: JSON-like状態の「文字列leafだけ」を難読化（数値/真偽値は保持）。

`obfuscateStringLeaves` は数値や真偽値をそのまま残します。クライアントから見える数値状態やカウンタを保護対象として扱うのは推奨しません。数値遷移を守りたい場合は、サーバー側で次状態を計算し、次の難読化済み文字列だけを返してください。

既存のi18n辞書・状態構造を保ったまま、クライアントへ渡す値だけを難読化したい場合に使います。

```ts
import {
  FontObfuscator,
  obfuscateI18nDictionary,
  obfuscateStringLeaves,
} from "pua-font-obfuscator";

const obfuscator = new FontObfuscator({ fontUrl: "https://.../font.ttf" });
const pm = await obfuscator.getRotatingMapping("<p>hint text</p>");

const obfI18n = obfuscateI18nDictionary(
  {
    ja: { title: "こんにちは" },
    en: { title: "Hello" },
  },
  pm.mapping,
  { variants: pm.variants, variantSeed: pm.seed },
);

const obfState = obfuscateStringLeaves(
  { status: "idle", phase: "review", labels: ["Start", "Done"] },
  pm.mapping,
  { variants: pm.variants, variantSeed: pm.seed },
);
```

### 5) フレームワークのレスポンスをラップしたい

- `obfuscateHtmlResponse(response, obfuscator, options)`
用途: 既存Responseを後段で難読化。
- `withFetchObfuscation(...)`
用途: 汎用Fetchハンドラをラップ。
- `withNextRouteHandlerObfuscation(...)`
用途: Next.js Route Handler向け。
- `withRemixRequestHandlerObfuscation(...)`
用途: Remix loader/action/handler向け。
- `withAstroEndpointObfuscation(...)`
用途: Astro endpoint向け。
- `withSvelteKitHandleObfuscation(...)`
用途: SvelteKit `handle` 向け。
- `withHonoObfuscation(...)`
用途: Hono handler向け。

公開されている型（`FontObfuscatorOptions` など）は TypeScript で補完されます。
完全なexport一覧を確認したい場合は `lib/index.ts` を参照してください。

## PUA容量モード

`FontObfuscator` は `puaPlaneMode` で PUA の使用範囲を選べます。

- `bmp`（既定）: BMP PUA のみ（6400）
- `bmp+supplementary`: 補助PUA（Plane 15/16）を含む（137468）

```ts
const obfuscator = new FontObfuscator({
  fontUrl: "https://.../NotoSansJP[wght].ttf",
  fontRoutePrefix: "/_obf/font",
  puaPlaneMode: "bmp+supplementary",
});
```

補助PUAは実験的オプションです。対象デバイスで表示検証してから本番投入してください。

## アダプタ

- 汎用Fetch: `withFetchObfuscation`, `obfuscateHtmlResponse`
- Next.js: `withNextRouteHandlerObfuscation`
- Remix: `withRemixRequestHandlerObfuscation`
- Astro: `withAstroEndpointObfuscation`
- SvelteKit: `withSvelteKitHandleObfuscation`
- Hono: `withHonoObfuscation`

## 注意

- DRMではなく抽出コストを上げる仕組みです。
- サーバー描画HTMLに適用してください。
- TTLを短めにし、APIや埋め込みJSONへの平文残存を避けてください。
- 動的な値を守りたい場合、クライアントから見える数値カウンタや算術ベースの状態は避け、サーバーから次の難読化済み文字列を返してください。
- この注意は数値以外の状態にも当てはまります。status/flag/label なども、クライアント側で計算・露出すると遷移パターンの漏えいにつながる可能性があります。

## サンプル

[examples/README.ja.md](examples/README.ja.md) を参照してください。

- Fetch：HTML レスポンスを変換する最小構成
- Hono：複数のルートに同じアダプターを適用する例
- React SSR：リクエストごとの変換と、定期更新する事前計算済みページの比較

他のフレームワーク向けの公開アダプターも引き続き利用できます。`skipPathPatterns` に一致するパスではフォント要求の処理も HTML の変換も行いません。

## ローカル検証

```bash
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm verify:examples
pnpm exec playwright install chromium --only-shell
pnpm exec tsx scripts/playwright-browser-test.ts
```

## Deno Deploy向けメモ

サンプルの依存はルートの開発依存に集約しています。実行時の依存だけをインストールする場合は次を指定します。

```bash
pnpm install --prod --frozen-lockfile
```
