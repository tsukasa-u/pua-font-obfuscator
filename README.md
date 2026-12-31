# PUA Font Obfuscator

Language:

- English (this file)
- Japanese: [README.ja.md](README.ja.md)

PUA Font Obfuscator is a server-side HTML obfuscation library.
It remaps selected text to PUA code points and injects a one-time font ticket,
so text remains readable on screen but harder to extract from copied raw text.

## Quick Start

### Step 1: Install

```bash
pnpm add pua-font-obfuscator
```

### Step 2: Wrap your HTML response handler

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

### Step 3: If you are not using adapter wrappers, handle font token requests early

```ts
const fontRes = await obfuscator.maybeHandleFontRequest(req);
if (fontRes) return fontRes;
```

## React SSR: mark just the text to transform

React 18 and 19 are optional. Configure `OBFUSCATE_SELECTOR` once on the server, then wrap the desired text with `<Obfuscate>`.

```tsx
import { renderToStaticMarkup } from "react-dom/server";
import { Obfuscate, OBFUSCATE_SELECTOR } from "pua-font-obfuscator/react";
import { withFetchObfuscation } from "pua-font-obfuscator";

// Reuse the obfuscator from the quick start.
const handler = withFetchObfuscation(
  () => new Response(renderToStaticMarkup(
    <p>Price: <Obfuscate>$12.00</Obfuscate></p>
  ), { headers: { "content-type": "text/html; charset=utf-8" } }),
  obfuscator,
  { selectors: [OBFUSCATE_SELECTOR] },
);
```

```tsx
<Obfuscate when={canShow} fallback="Hidden" as="div" className="details">
  <strong>{details}</strong>
</Obfuscate>
```

`when` defaults to `true`. When false, children are omitted and only `fallback` (nothing by default) is rendered. The wrapper defaults to `span`; use `as="div"` for blocks.

**The component alone does not obfuscate text.** Transform the server HTML and serve fonts through the same handler. Authorize access on the server. Hydration data, RSC payloads and client re-renders are not transformed. [Runnable example](examples/react/main.tsx)

## What To Obfuscate

- Obfuscate only sensitive server-rendered text (minimal selector scope).
- Keep normal app state in framework-native state management.
- Do not treat hydration-managed or client-side DOM updates as obfuscation guarantees.
- Treat dynamic state transitions as a design boundary: when state values are sensitive, compute the next state on the server and return only obfuscated strings to the client.
- Keep client-side state updates for ergonomics only (non-sensitive UI state). Do not assume client-side transitions are protected just because the initial HTML was obfuscated.

## Core APIs

Choose APIs by use case rather than memorizing a flat list.

### 1) Baseline APIs

- `new FontObfuscator(options)`
Use: create the obfuscator instance.
- `obfuscateHtml(html, { selectors })`
Use: one-shot server-side obfuscation for an HTML string.
- `maybeHandleFontRequest(request)`
Use: early return for `/_obf/font/...` ticket requests.

#### Unmapped text and opt-in attributes (`obfuscateHtml`)

The one-shot `obfuscateHtml` API defaults to `unmappedCharacterPolicy: "preserve"` for
backward compatibility. Unmapped characters can therefore remain plaintext; the
library emits aggregated reason/count warnings without logging the characters when
no callback is supplied.
Use `"error"` when protected content must not be returned unless every selected
character is mapped:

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

`onUnmappedCharacter` receives reason-specific occurrence and unique counts without
character values instead of warning when supplied. `UnmappedCharacterError.code`
is `ERR_UNMAPPED_CHARACTERS`. `obfuscatedAttributes` accepts exact `data-obf-*`
names only; those attributes are transformed only inside the selected elements.
Rewritten attribute values retain safe quoting even when the input used unquoted
values. If no candidate glyph can be mapped, `"preserve"` still reports unmapped
characters and returns the preserved content without issuing a font ticket.
HTML whitespace (TAB/LF/FF/CR/SPACE) alone does not cause `"error"` to fail.
Pass a request-specific `styleNonce` to `obfuscateHtml` or cached serving methods
as a string. Adapter wrappers also accept `(request: Request) => string` when the
nonce must be resolved separately for each request; the low-level
`obfuscateHtmlResponse` helper needs its `req` argument for this form. The nonce
is HTML-escaped before being added to generated style elements. The library does
not create CSP headers or nonce values.
Nonce providers must return a string; an invalid return value or a thrown error
fails the response transformation before the body is consumed or a ticket is issued.

### 2) Cached static templates

- `precomputeHtml(html, selectors, options?)`
Use: precompute once for mostly-static templates.
- `getRotatingPrecomputedPage(html, selectors, key?, options?)`
Use: cache and rotate pages by body, selectors, and obfuscation policy.
- `servePrecomputed(precomputedPage, options?)`
Use: revalidate the actual template and issue a per-request ticket.

### 3) Dynamic SSR pages

- `precomputeMapping(hintHtml?, options?)`
Use: prepare mapping ahead of runtime rendering.
- `getRotatingMapping(hintHtml?, options?)`
Use: get rotation-aware mapping for better replay resistance.
- `serveWithMapping(html, selectors, precomputedMapping, options?)`
Use: validate request-time HTML and obfuscate it with a known mapping.

For cached and dynamic APIs, configure the same exact additional attributes
when building the page/mapping and when serving. `precomputeHtml` stores the
policy and attribute snapshot on its page; `servePrecomputed` rechecks the
current `rawHtml` on every delivery. `precomputeMapping` and
`getRotatingMapping` accept `{ obfuscatedAttributes }` for hint extraction,
while `serveWithMapping` accepts both `HtmlContentOptions` and the delivery
callback. An `"error"` policy rejects before a font ticket is issued.
Both delivery APIs accept text already encoded with the same mapping, including its variants.
Other PUA characters are still checked against the unmapped character policy.

```ts
const page = await obfuscator.precomputeHtml(template, [".secret"], {
  obfuscatedAttributes: ["data-obf-label"],
  unmappedCharacterPolicy: "error",
});
const html = await obfuscator.servePrecomputed(page, {
  onUnmappedCharacter: (event) => metrics.count("unmapped", event),
});
```

### Obfuscated Dictionary / State Helpers

Use these helpers when you want framework-friendly i18n/state structures while
keeping client payload values obfuscated.

- `encodeText(text, mapping, options?)`
Use: obfuscate a single string.
- `preEncodeShuffled(values, mapping, options?)`
Use: pre-obfuscate value arrays with shuffle + decoys.
- `obfuscateDictionary(dict, mapping, options?)`
Use: obfuscate values of a flat string dictionary.
- `obfuscateI18nDictionary(dictionaries, mapping, options?)`
Use: obfuscate nested language dictionaries (`{ ja, en, ... }`).
- `obfuscateStringLeaves(state, mapping, options?)`
Use: obfuscate only string leaves in JSON-like state.

`obfuscateStringLeaves` leaves numbers and booleans untouched. Do not treat client-visible numeric state or counters as protected data; if a numeric transition matters, compute it server-side and return the next obfuscated string instead.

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

### 5) Framework wrappers

- `obfuscateHtmlResponse(response, obfuscator, options)`
Use: post-process an existing `Response`.
- `withFetchObfuscation(...)`
Use: generic Fetch handler wrapper.
- `withNextRouteHandlerObfuscation(...)`
Use: Next.js Route Handler wrapper.
- `withRemixRequestHandlerObfuscation(...)`
Use: Remix request handler wrapper.
- `withAstroEndpointObfuscation(...)`
Use: Astro endpoint wrapper.
- `withSvelteKitHandleObfuscation(...)`
Use: SvelteKit `handle` wrapper.
- `withHonoObfuscation(...)`
Use: Hono handler wrapper.

Type exports (such as `FontObfuscatorOptions`) are available via TypeScript
autocomplete. If you need the full export surface, see `lib/index.ts`.

## PUA Capacity Modes

`FontObfuscator` supports `puaPlaneMode` to choose PUA pool capacity.

- `bmp` (default): BMP PUA only (6400)
- `bmp+supplementary`: BMP + Supplementary PUA Plane 15/16 (137468)

```ts
const obfuscator = new FontObfuscator({
  fontUrl: "https://.../NotoSansJP[wght].ttf",
  fontRoutePrefix: "/_obf/font",
  puaPlaneMode: "bmp+supplementary",
});
```

Supplementary mode is experimental. Validate rendering on your target devices before production.

## Adapter Helpers

- Generic Fetch: `withFetchObfuscation`, `obfuscateHtmlResponse`
- Next.js: `withNextRouteHandlerObfuscation`
- Remix: `withRemixRequestHandlerObfuscation`
- Astro: `withAstroEndpointObfuscation`
- SvelteKit: `withSvelteKitHandleObfuscation`
- Hono: `withHonoObfuscation`

## Security Notes

- This library raises extraction cost; it is not DRM.
- Apply on server-rendered HTML responses.
- Keep token/session TTL short for better resistance.
- Avoid leaking plaintext in API payloads or embedded JSON.
- Avoid client-visible numeric counters or arithmetic-derived state when you are trying to protect dynamic values; return the next obfuscated string from the server instead.
- Apply the same caution to non-numeric state as well: status/flags/labels can also leak transition patterns if the client computes or exposes them directly.

## Examples

See [examples/README.md](examples/README.md).

- Fetch: minimal HTML response wrapping.
- Hono: apply one adapter to multiple routes.
- React SSR: compare per-request transformation with a rotating precomputed page.

The other framework adapters remain available. Use `skipPathPatterns` to pass matching requests through without intercepting font URLs or rewriting HTML.

## Local Verification

```bash
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm verify:examples
pnpm exec playwright install chromium --only-shell
pnpm exec tsx scripts/playwright-browser-test.ts
```

## Deno Deploy Note

Examples use root development dependencies. To install runtime dependencies only:

```bash
pnpm install --prod --frozen-lockfile
```
