# Examples

Run `pnpm install --frozen-lockfile` at the repository root, then choose one command below. Each command builds the package before serving the demo. The first request downloads Noto Sans JP.

| Example | Command | URL | What to look for |
| --- | --- | --- | --- |
| [Fetch](fetch/main.ts) | `pnpm example:fetch` | http://localhost:8003/ | Compare `.secret` with the unchanged `.plain` in the HTML source. |
| [Hono](hono/main.ts) | `pnpm example:hono` | http://localhost:8001/ | One adapter handles both `/` and `/pre-encoded` plus font requests. |
| [React SSR](react/main.tsx) | `pnpm example:react` | http://localhost:8020/ | Compare per-request transformation on `/` with a rotating precomputed page on `/pre-encoded`. |

Only server-rendered HTML is transformed. Hydration and subsequent client-side DOM changes are not covered.

## Verification

Stop the demo servers first. The smoke check builds the package and fetches HTML and fonts. The optional browser check also verifies font loading in Chromium.

```bash
pnpm verify:examples
pnpm exec playwright install chromium --only-shell
pnpm exec tsx scripts/playwright-browser-test.ts
```

## Supplementary PUA

Each entry point creates a `FontObfuscator`. If the default BMP capacity (6,400 slots) is insufficient, set `puaPlaneMode: "bmp+supplementary"` (137,468 slots) in its constructor. This is experimental; verify rendering in your target browsers.
