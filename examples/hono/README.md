# Hono Example

Hono example with route/view separation for obfuscation demos.

- Routes: `src/routes/registerDemoRoutes.ts`
- Views: `src/views/demoViews.tsx`
- Supported pages: `/`, `/pre-encoded`

Numeric counter demos are intentionally omitted. Use string-based state if you need client-visible examples.

## Run

From the repository root:

```bash
pnpm install --frozen-lockfile
pnpm example:hono
```
