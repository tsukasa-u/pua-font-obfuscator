import * as opentypeModule from "opentype.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  getTestFontBytes,
  installTestFontFetchMock,
  TEST_FONT_URL,
} from "./helpers/fontFixture.ts";

const opentype = (opentypeModule as { default?: any }).default ?? opentypeModule;

beforeEach(installTestFontFetchMock);
afterEach(() => vi.unstubAllGlobals());

it("provides a deterministic local font fixture with glyph and attribution coverage", async () => {
  const firstResponse = await fetch(TEST_FONT_URL);
  const secondResponse = await fetch(TEST_FONT_URL);
  const firstBytes = new Uint8Array(await firstResponse.arrayBuffer());
  const secondBytes = new Uint8Array(await secondResponse.arrayBuffer());
  const font = opentype.parse(firstBytes.buffer);

  expect(firstBytes).toEqual(getTestFontBytes());
  expect(secondBytes).toEqual(firstBytes);
  for (const character of ["A", "0", "０", "こんにちは", "漢", "¥", "©", "★"]) {
    for (const codePoint of character) {
      expect(font.charToGlyphIndex(codePoint), `fixture glyph for ${codePoint}`).toBeGreaterThan(0);
    }
  }
  expect(font.charToGlyphIndex("🧪")).toBe(0);
  expect(font.names.windows.license.en).toBe("MIT");
  expect(font.names.windows.copyright.en).toContain("test fixture");
});

it("blocks unexpected fetches instead of reaching external hosts", async () => {
  await expect(fetch("https://example.invalid/unexpected.ttf")).rejects.toThrow(
    "Unexpected network request blocked",
  );
});
