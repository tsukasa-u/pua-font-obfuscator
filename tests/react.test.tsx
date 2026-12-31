import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FontObfuscator, withFetchObfuscation } from "../lib/index.ts";
import { Obfuscate, OBFUSCATE_SELECTOR } from "../lib/react.ts";
import { installTestFontFetchMock, TEST_FONT_URL } from "./helpers/fontFixture.ts";

beforeEach(installTestFontFetchMock);
afterEach(() => vi.unstubAllGlobals());

it("transforms only marked SSR content, including nested elements", async () => {
  const source = renderToStaticMarkup(
    <main>
      Before
      <Obfuscate as="div" id="card" className="price pua-obf">
        <strong>Hello</strong><Obfuscate>123</Obfuscate>
      </Obfuscate>
      After
    </main>,
  );
  expect(source).toContain('<div id="card" class="pua-obf price">');
  const handler = withFetchObfuscation(
    () => new Response(source, { headers: { "content-type": "text/html" } }),
    new FontObfuscator({ fontUrl: TEST_FONT_URL }),
    { selectors: [OBFUSCATE_SELECTOR] },
  );
  const html = await (await handler(new Request("https://example.test/"))).text();
  expect(html).toMatch(/<main>Before<div[^>]*><strong>[\uE000-\uF8FF]{5}<\/strong><span class="pua-obf">[\uE000-\uF8FF]{3}<\/span><\/div>After<\/main>/);
  expect(html).toContain("@font-face");
});

it("omits hidden children and skips font loading when only the fallback remains", async () => {
  const source = renderToStaticMarkup(
    <main>
      <Obfuscate when={false}>Private</Obfuscate>
      <Obfuscate when={false} fallback={<em>Unavailable</em>}>Secret</Obfuscate>
    </main>,
  );
  expect(source).toBe("<main><em>Unavailable</em></main>");
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const obfuscator = new FontObfuscator({ fontUrl: TEST_FONT_URL });
  expect(await obfuscator.obfuscateHtml(source, { selectors: [OBFUSCATE_SELECTOR] })).toBe(source);
  expect(fetch).not.toHaveBeenCalled();
});
