import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FontObfuscator, UnmappedCharacterError } from "../lib/index.ts";
import {
  createTestFontBytes,
  installTestFontFetchMock,
  TEST_FONT_URL,
} from "./helpers/fontFixture.ts";

beforeEach(installTestFontFetchMock);
afterEach(() => vi.unstubAllGlobals());

function createObfuscator(): FontObfuscator {
  return new FontObfuscator({ fontUrl: TEST_FONT_URL });
}

it("aggregates unmapped source-glyph occurrences once across nested selectors and opted-in attributes", async () => {
  const obfuscator = createObfuscator();
  const events: Array<{ reason: string; occurrenceCount: number; uniqueCount: number }> = [];
  const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  const html =
    `<html><head></head><body><div class="secret">A🧪<span class="secret">🧪` +
    `<input title="🧪" data-obf-note="🧪"></span></div><p>🧪</p></body></html>`;

  try {
    const output = await obfuscator.obfuscateHtml(html, {
      selectors: [".secret"],
      obfuscatedAttributes: ["DATA-OBF-NOTE", "data-obf-note"],
      onUnmappedCharacter: (event) => events.push(event),
    });

    expect(output).toContain("@font-face");
    expect(events).toEqual([{
      reason: "missing-source-glyph",
      occurrenceCount: 4,
      uniqueCount: 1,
    }]);
    expect(JSON.stringify(events)).not.toContain("🧪");
    expect(warnSpy).not.toHaveBeenCalled();
  } finally {
    warnSpy.mockRestore();
  }
});

it("encodes only explicitly selected data-obf attributes inside protected elements", async () => {
  const obfuscator = createObfuscator();
  const html =
    `<html><head></head><body><div class="secret" data-obf-label="Hello"></div>` +
    `<div data-obf-label="World"></div></body></html>`;
  const output = await obfuscator.obfuscateHtml(html, {
    selectors: [".secret"],
    obfuscatedAttributes: ["DATA-OBF-LABEL", "data-obf-label"],
  });
  const values = [...output.matchAll(/data-obf-label="([^"]*)"/g)].map((match) => match[1]);

  expect(values).toHaveLength(2);
  expect(values[0]).not.toBe("Hello");
  expect(Array.from(values[0]).every((character) => {
    const codePoint = character.codePointAt(0)!;
    return codePoint >= 0xe000 && codePoint <= 0xf8ff;
  })).toBe(true);
  expect(values[1]).toBe("World");
});

it("reports source-glyph failures without exposing characters or issuing a ticket in error mode", async () => {
  const obfuscator = createObfuscator();
  const callback = vi.fn();
  const html = `<html><head></head><body><p class="secret">🧪&nbsp;</p></body></html>`;
  let caught: unknown;

  try {
    await obfuscator.obfuscateHtml(html, {
      selectors: [".secret"],
      unmappedCharacterPolicy: "error",
      onUnmappedCharacter: callback,
    });
  } catch (error) {
    caught = error;
  }

  expect(caught).toBeInstanceOf(UnmappedCharacterError);
  if (!(caught instanceof UnmappedCharacterError)) throw caught;
  expect(caught.code).toBe("ERR_UNMAPPED_CHARACTERS");
  expect(caught.events).toEqual([{
    reason: "missing-source-glyph",
    occurrenceCount: 2,
    uniqueCount: 2,
  }]);
  expect(caught.message).not.toContain("🧪");
  expect(caught.message).not.toContain("U+1F9EA");
  expect(JSON.stringify(caught.events)).not.toContain("🧪");
  expect(callback).not.toHaveBeenCalled();

  const internalState = obfuscator as unknown as { fontTickets: Map<string, unknown> };
  expect(internalState.fontTickets.size).toBe(0);
});

it("classifies a source-supported character missing from a mapping separately", async () => {
  const obfuscator = createObfuscator();
  const events: Array<{ reason: string; occurrenceCount: number; uniqueCount: number }> = [];
  const internal = obfuscator as unknown as {
    buildScramble: (
      seed: number,
      candidateAlphabet: string[],
      candidateFrequencies?: Record<string, number>,
    ) => Promise<{
      fontBytes: Uint8Array;
      mapping: Record<string, number>;
      variants: Record<string, number[]>;
    }>;
  };
  vi.spyOn(internal, "buildScramble").mockResolvedValue({
    fontBytes: new Uint8Array([0]),
    mapping: {},
    variants: {},
  });

  await obfuscator.obfuscateHtml(
    `<html><head></head><body><p class="secret">A</p></body></html>`,
    {
      selectors: [".secret"],
      onUnmappedCharacter: (event) => events.push(event),
    },
  );

  expect(events).toEqual([{
    reason: "missing-from-mapping",
    occurrenceCount: 1,
    uniqueCount: 1,
  }]);
});

it("rejects characters missing from a fixed mapping without issuing a ticket", async () => {
  const obfuscator = createObfuscator();
  const internal = obfuscator as unknown as {
    buildScramble: (
      seed: number,
      candidateAlphabet: string[],
      candidateFrequencies?: Record<string, number>,
    ) => Promise<{
      fontBytes: Uint8Array;
      mapping: Record<string, number>;
      variants: Record<string, number[]>;
    }>;
  };
  vi.spyOn(internal, "buildScramble").mockResolvedValue({
    fontBytes: new Uint8Array([0]),
    mapping: {},
    variants: {},
  });

  await expect(obfuscator.obfuscateHtml(
    `<html><head></head><body><p class="secret">A</p></body></html>`,
    { selectors: [".secret"], unmappedCharacterPolicy: "error" },
  )).rejects.toMatchObject({
    name: "UnmappedCharacterError",
    code: "ERR_UNMAPPED_CHARACTERS",
    events: [{
      reason: "missing-from-mapping",
      occurrenceCount: 1,
      uniqueCount: 1,
    }],
  });

  const internalState = obfuscator as unknown as { fontTickets: Map<string, unknown> };
  expect(internalState.fontTickets.size).toBe(0);
});

it("warns with aggregated details but never logs the unmapped character itself", async () => {
  const obfuscator = createObfuscator();
  const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

  try {
    await obfuscator.obfuscateHtml(
      `<html><head></head><body><p class="secret">🧪🧪</p></body></html>`,
      { selectors: [".secret"] },
    );

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const warning = String(warnSpy.mock.calls[0]?.[0]);
    expect(warning).toContain("reason=missing-source-glyph");
    expect(warning).toContain("occurrences=2 unique=1");
    expect(warning).not.toContain("🧪");
    expect(warning).not.toContain("U+1F9EA");
  } finally {
    warnSpy.mockRestore();
  }
});

it("validates new HTML options even when no selectors are configured", async () => {
  const obfuscator = createObfuscator();

  await expect(obfuscator.obfuscateHtml("<p>plain</p>", {
    selectors: [],
    obfuscatedAttributes: ["data-obf-*"],
  })).rejects.toThrow("exact data-obf-* names");
  await expect(obfuscator.obfuscateHtml("<p>plain</p>", {
    selectors: [],
    unmappedCharacterPolicy: "ignore" as never,
  })).rejects.toThrow('unmappedCharacterPolicy must be "preserve" or "error"');
});

it.each(["data-obf-label", "title"])(
  "keeps entity-decoded whitespace inside the unquoted %s attribute",
  async (attribute) => {
    const bytes = createTestFontBytes(["漢"]);
    vi.stubGlobal("fetch", async () => new Response(bytes.slice()));
    const obfuscator = new FontObfuscator({ fontUrl: TEST_FONT_URL, alphabet: ["漢"] });
    const notify = vi.fn();
    const output = await obfuscator.obfuscateHtml(
      `<div class=secret ${attribute}=x&#32;onmouseover&#61;alert(1)>漢</div>`,
      {
        selectors: [".secret"],
        obfuscatedAttributes: ["data-obf-label"],
        onUnmappedCharacter: notify,
      },
    );

    expect(output).toContain(`${attribute}="x onmouseover=alert(1)"`);
    expect(output).toContain("@font-face");
    expect(notify).toHaveBeenCalled();
  },
);

it.each(['"', "'"])("preserves the %s attribute boundary with literal and encoded quotes", async (quote) => {
  const bytes = createTestFontBytes(["漢"]);
  vi.stubGlobal("fetch", async () => new Response(bytes.slice()));
  const obfuscator = new FontObfuscator({ fontUrl: TEST_FONT_URL, alphabet: ["漢"] });
  const otherQuote = quote === '"' ? "'" : '"';
  const output = await obfuscator.obfuscateHtml(
    `<div class=secret data-obf-label=${quote}${otherQuote}&quot;&apos;&amp;&lt;${quote}>漢</div>`,
    {
      selectors: [".secret"],
      obfuscatedAttributes: ["data-obf-label"],
      onUnmappedCharacter: vi.fn(),
    },
  );
  const escapedOtherQuote = otherQuote === '"' ? "&quot;" : "&apos;";
  expect(output).toContain(
    `data-obf-label=${quote}${escapedOtherQuote}&quot;&apos;&amp;&lt;${quote}`,
  );
});

it("preserves and notifies when no candidate glyph is usable, without issuing a ticket", async () => {
  const obfuscator = new FontObfuscator({ fontUrl: TEST_FONT_URL, alphabet: [] });
  const notify = vi.fn();
  const html = '<p class="secret">🧪</p>';
  const output = await obfuscator.obfuscateHtml(html, {
    selectors: [".secret"], onUnmappedCharacter: notify,
  });
  expect(output).toBe(html);
  expect(notify).toHaveBeenCalledExactlyOnceWith({
    reason: "missing-source-glyph", occurrenceCount: 1, uniqueCount: 1,
  });
  expect(Reflect.get(obfuscator, "fontTickets")).toHaveProperty("size", 0);
});

it("accepts HTML whitespace without requiring an unused font glyph", async () => {
  const obfuscator = new FontObfuscator({ fontUrl: TEST_FONT_URL, alphabet: [] });
  const html = '<p class="secret"> \t\r\n\f</p>';
  expect(await obfuscator.obfuscateHtml(html, {
    selectors: [".secret"], unmappedCharacterPolicy: "error",
  })).toBe(html);
});

it("rejects all-missing text with the structured error even when the candidate font is empty", async () => {
  const obfuscator = new FontObfuscator({ fontUrl: TEST_FONT_URL, alphabet: [] });
  await expect(obfuscator.obfuscateHtml('<p class="secret">🧪</p>', {
    selectors: [".secret"], unmappedCharacterPolicy: "error",
  })).rejects.toMatchObject({
    code: "ERR_UNMAPPED_CHARACTERS",
    events: [{ reason: "missing-source-glyph", occurrenceCount: 1, uniqueCount: 1 }],
  });
});

it("does not swallow callback exceptions when every candidate glyph is missing", async () => {
  const obfuscator = new FontObfuscator({ fontUrl: TEST_FONT_URL, alphabet: [] });
  const failure = new Error("notification failed");
  await expect(obfuscator.obfuscateHtml('<p class="secret">🧪</p>', {
    selectors: [".secret"],
    onUnmappedCharacter: () => { throw failure; },
  })).rejects.toBe(failure);
});
