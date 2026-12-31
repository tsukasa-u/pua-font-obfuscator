# React SSR Example

Wrap text in `<Obfuscate>` in [Page.tsx](src/Page.tsx). The server in [main.tsx](main.tsx) targets `OBFUSCATE_SELECTOR` and serves the generated font. The page does not hydrate.

`/` transforms HTML per request. `/pre-encoded` reuses a rotating precomputed page and issues a fresh font URL per response.

Numeric counter demos are intentionally omitted. Use string-based state or server-issued obfuscated transitions for protected dynamic values.

## Run

From the repository root:

```bash
pnpm install --frozen-lockfile
pnpm example:react
```
