import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  FontObfuscator,
  encodeText,
  UnmappedCharacterError,
  type PrecomputedPage,
} from "../lib/index.ts";
import { installTestFontFetchMock, TEST_FONT_URL } from "./helpers/fontFixture.ts";

beforeEach(installTestFontFetchMock);
afterEach(() => vi.unstubAllGlobals());

function createObfuscator(alphabet?: string[]): FontObfuscator {
  return new FontObfuscator({ fontUrl: TEST_FONT_URL, ...(alphabet ? { alphabet } : {}) });
}

it("precomputes and serves explicitly opted-in data attributes", async () => {
  const obfuscator = createObfuscator(["A"]);
  const html =
    `<html><head></head><body><input class="secret" data-obf-label="秘密"></body></html>`;
  const page = await obfuscator.precomputeHtml(html, [".secret"], {
    obfuscatedAttributes: ["DATA-OBF-LABEL"],
  });
  const output = await obfuscator.servePrecomputed(page);
  const value = output.match(/data-obf-label="([^"]*)"/)?.[1] ?? "";

  expect(page.obfuscatedAttributes).toEqual(["data-obf-label"]);
  expect(value).not.toBe("秘密");
  expect([...value].every((character) => {
    const codePoint = character.codePointAt(0)!;
    return codePoint >= 0xe000 && codePoint <= 0xf8ff;
  })).toBe(true);
});

it("rechecks edited rawHtml at delivery and rejects before creating a font ticket", async () => {
  const obfuscator = createObfuscator();
  const page = await obfuscator.precomputeHtml(
    `<html><head></head><body><p class="secret">Hello</p></body></html>`,
    [".secret"],
    { unmappedCharacterPolicy: "error" },
  );
  page.rawHtml = page.rawHtml.replace("Hello", "Hello🧪");
  const callback = vi.fn();

  await expect(obfuscator.servePrecomputed(page, {
    onUnmappedCharacter: callback,
  })).rejects.toBeInstanceOf(UnmappedCharacterError);
  expect(callback).not.toHaveBeenCalled();
  expect(Reflect.get(obfuscator, "fontTickets").size).toBe(0);
});

it("reports preserve-policy changes on each precomputed delivery", async () => {
  const obfuscator = createObfuscator();
  const page = await obfuscator.precomputeHtml(
    `<html><head></head><body><p class="secret">Hello</p></body></html>`,
    [".secret"],
  );
  page.rawHtml = page.rawHtml.replace("Hello", "Hello🧪🧪");
  const callback = vi.fn();

  const output = await obfuscator.servePrecomputed(page, {
    onUnmappedCharacter: callback,
  });

  expect(output).toContain("🧪🧪");
  expect(callback).toHaveBeenCalledExactlyOnceWith({
    reason: "missing-source-glyph",
    occurrenceCount: 2,
    uniqueCount: 1,
  });
});

it("validates strict unmapped content during precomputation before producing a page", async () => {
  const obfuscator = createObfuscator();
  await expect(obfuscator.precomputeHtml(
    `<html><head></head><body><p class="secret">Hello🧪</p></body></html>`,
    [".secret"],
    { unmappedCharacterPolicy: "error" },
  )).rejects.toMatchObject({
    code: "ERR_UNMAPPED_CHARACTERS",
    events: [{ reason: "missing-source-glyph", occurrenceCount: 1, uniqueCount: 1 }],
  });
  expect(Reflect.get(obfuscator, "fontTickets").size).toBe(0);
});

it("distinguishes rotating precomputed pages by body, attributes and policy", async () => {
  const obfuscator = createObfuscator();
  const selectors = [".secret"];
  const first = await obfuscator.getRotatingPrecomputedPage(
    `<html><head></head><body><p class="secret">First</p></body></html>`,
    selectors,
    "shared",
  );
  const second = await obfuscator.getRotatingPrecomputedPage(
    `<html><head></head><body><p class="secret">Second</p></body></html>`,
    selectors,
    "shared",
  );
  const withAttributes = await obfuscator.getRotatingPrecomputedPage(
    `<html><head></head><body><input class="secret" data-obf-label="秘密"></body></html>`,
    selectors,
    "shared",
    { obfuscatedAttributes: ["data-obf-label"] },
  );
  const strictPage = await obfuscator.getRotatingPrecomputedPage(
    `<html><head></head><body><p class="secret">First</p></body></html>`,
    selectors,
    "shared",
    { unmappedCharacterPolicy: "error" },
  );

  expect(second).not.toBe(first);
  expect(second.rawHtml).toContain("Second");
  expect(withAttributes).not.toBe(first);
  expect(withAttributes.obfuscatedAttributes).toEqual(["data-obf-label"]);
  expect(strictPage).not.toBe(first);
  expect(strictPage.unmappedCharacterPolicy).toBe("error");
});

it("includes configured data attributes in rotating mapping hints", async () => {
  const obfuscator = createObfuscator(["A"]);
  const hint = `<script>const marker = "<!--";</script><input data-obf-label="漢">`;
  const withoutAttribute = await obfuscator.getRotatingMapping(hint);
  const withAttribute = await obfuscator.getRotatingMapping(hint, {
    obfuscatedAttributes: ["data-obf-label"],
  });

  expect(withoutAttribute.mapping["漢"]).toBeUndefined();
  expect(withAttribute.mapping["漢"]).toBeDefined();
});

it("accepts existing primary and variant glyphs at delivery but rejects unrelated PUA", async () => {
  const obfuscator = new FontObfuscator({ fontUrl: TEST_FONT_URL, alphabet: ["A"], variantCount: 2 });
  const selectors = [".secret"];
  const options = { unmappedCharacterPolicy: "error", devMode: true } as const;
  const page = await obfuscator.precomputeHtml('<p class="secret">A</p>', selectors, options);
  const mapping = await obfuscator.precomputeMapping("A");
  function encodedHtml(current: typeof mapping) {
    const encoded = encodeText("A", current.mapping) + String.fromCodePoint(current.variants.A[1]);
    return `<p class="secret">${encoded}</p>`;
  }
  const mapped = await obfuscator.serveWithMapping(encodedHtml(mapping), selectors, mapping, options);
  const served = await obfuscator.servePrecomputed({ ...page, rawHtml: encodedHtml(page) }, options);
  expect(mapped).toContain(encodedHtml(mapping));
  expect(served).toContain(encodedHtml(page));
  for (const output of [mapped, served]) {
    expect(output).toContain("@font-face");
    expect(output).not.toContain("_dev_warning");
  }
  await expect(obfuscator.serveWithMapping(
    '<p class="secret">\u{F0000}</p>', selectors, mapping, options,
  )).rejects.toThrow(UnmappedCharacterError);
});

it("propagates mapping-hint attributes through precomputeMapping and serveWithMapping", async () => {
  const obfuscator = createObfuscator(["A"]);
  const hint = `<textarea><!--</textarea><input data-obf-label="秘密">`;
  const mapping = await obfuscator.precomputeMapping(hint, {
    obfuscatedAttributes: ["data-obf-label"],
  });
  const output = await obfuscator.serveWithMapping(
    `<html><head></head><body><input class="secret" data-obf-label="秘密"></body></html>`,
    [".secret"],
    mapping,
    {
      obfuscatedAttributes: ["data-obf-label"],
      unmappedCharacterPolicy: "error",
    },
  );
  const value = output.match(/data-obf-label="([^"]*)"/)?.[1] ?? "";

  expect(value).not.toBe("秘密");
  expect([...value].every((character) => {
    const codePoint = character.codePointAt(0)!;
    return codePoint >= 0xe000 && codePoint <= 0xf8ff;
  })).toBe(true);
});

it("reports a missing fixed mapping and rejects it before ticket creation in strict mode", async () => {
  const obfuscator = createObfuscator(["A"]);
  const mapping = await obfuscator.precomputeMapping("<p>A</p>");
  const callback = vi.fn();
  const html = `<html><head></head><body><p class="secret">B</p></body></html>`;

  const output = await obfuscator.serveWithMapping(html, [".secret"], mapping, {
    onUnmappedCharacter: callback,
  });
  expect(output).toContain(">B<");
  expect(callback).toHaveBeenCalledExactlyOnceWith({
    reason: "missing-from-mapping",
    occurrenceCount: 1,
    uniqueCount: 1,
  });
  expect(Reflect.get(obfuscator, "fontTickets").size).toBe(1);

  const strictObfuscator = createObfuscator(["A"]);
  const strictMapping = await strictObfuscator.precomputeMapping("<p>A</p>");
  await expect(strictObfuscator.serveWithMapping(html, [".secret"], strictMapping, {
    unmappedCharacterPolicy: "error",
    onUnmappedCharacter: callback,
  })).rejects.toMatchObject({
    code: "ERR_UNMAPPED_CHARACTERS",
    events: [{ reason: "missing-from-mapping", occurrenceCount: 1, uniqueCount: 1 }],
  });
  expect(Reflect.get(strictObfuscator, "fontTickets").size).toBe(0);
});

it("keeps cached and delivered attribute configuration isolated from caller mutation", async () => {
  const obfuscator = createObfuscator(["A"]);
  const attributes = ["data-obf-label"];
  const options = { obfuscatedAttributes: attributes };
  const pagePromise = obfuscator.precomputeHtml(
    `<html><head></head><body><input class="secret" data-obf-label="秘密"></body></html>`,
    [".secret"],
    options,
  );
  attributes[0] = "data-obf-other";
  const page = await pagePromise;
  const output = await obfuscator.servePrecomputed(page);

  expect(page.obfuscatedAttributes).toEqual(["data-obf-label"]);
  expect(output.match(/data-obf-label="([^"]*)"/)?.[1]).not.toBe("秘密");
  expect(output).toContain('data-obf-label="');
});

it("supports legacy precomputed page objects with preserve defaults", async () => {
  const obfuscator = createObfuscator();
  const page = await obfuscator.precomputeHtml(
    `<html><head></head><body><p class="secret">Hello</p></body></html>`,
    [".secret"],
  );
  const { obfuscatedAttributes: _attributes, unmappedCharacterPolicy: _policy, ...legacyPage } = page;

  const output = await obfuscator.servePrecomputed(legacyPage as PrecomputedPage);
  expect(output).toContain("@font-face");
  expect(output).not.toContain(">Hello<");
});

it("HTML-escapes a request-specific nonce in one-shot and both precomputed serving paths", async () => {
  const obfuscator = createObfuscator();
  const nonce = `n&<>"'`;
  const escapedNonce = `n&amp;&lt;&gt;&quot;&apos;`;
  const html = `<html><head></head><body><p class="secret">Hello</p></body></html>`;

  const oneShot = await obfuscator.obfuscateHtml(html, {
    selectors: [".secret"],
    styleNonce: nonce,
  });
  expect(oneShot).toContain(`<style nonce="${escapedNonce}">`);

  const page = await obfuscator.precomputeHtml(html, [".secret"]);
  const firstDelivery = await obfuscator.servePrecomputed(page, { styleNonce: nonce });
  const secondDelivery = await obfuscator.servePrecomputed(page, { styleNonce: "next-request" });
  expect(firstDelivery).toContain(`<style nonce="${escapedNonce}">`);
  expect(secondDelivery).toContain('<style nonce="next-request">');
  expect(secondDelivery).not.toContain(escapedNonce);

  const mapping = await obfuscator.precomputeMapping(html);
  const mappedDelivery = await obfuscator.serveWithMapping(
    html,
    [".secret"],
    mapping,
    { styleNonce: nonce },
  );
  expect(mappedDelivery).toContain(`<style nonce="${escapedNonce}">`);
});

it("adds the same escaped nonce to the dev-mode warning style", async () => {
  const obfuscator = createObfuscator();
  const callback = vi.fn();
  const output = await obfuscator.obfuscateHtml(
    `<html><head></head><body><p class="secret">🧪</p></body></html>`,
    {
      selectors: [".secret"],
      devMode: true,
      styleNonce: "dev&nonce",
      onUnmappedCharacter: callback,
    },
  );

  expect(output.match(/<style nonce="dev&amp;nonce">/g)).toHaveLength(2);
  expect(output).toContain("_dev_warning");
  expect(callback).toHaveBeenCalled();
});

it("validates nonce values before any no-op early return", async () => {
  const obfuscator = createObfuscator();
  await expect(obfuscator.obfuscateHtml("<p>plain</p>", {
    selectors: [],
    styleNonce: 42 as never,
  })).rejects.toThrow("styleNonce must be a string");
  await expect(obfuscator.serveWithMapping(
    "<p>plain</p>",
    [],
    { seed: 1, mapping: {}, variants: {}, candidateAlphabet: [], candidateFrequencies: {} },
    { styleNonce: false as never },
  )).rejects.toThrow("styleNonce must be a string");
});
