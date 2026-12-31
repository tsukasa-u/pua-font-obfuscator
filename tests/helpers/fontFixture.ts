import * as opentypeModule from "opentype.js";
import { vi } from "vitest";

const opentype = (opentypeModule as { default?: any }).default ?? opentypeModule;

export const TEST_FONT_URL = "https://font-fixture.invalid/source.ttf";

const DEFAULT_TEST_ALPHABET = [
  ...Array.from({ length: 0x7f - 0x20 }, (_, i) => String.fromCodePoint(0x20 + i)),
  ...Array.from({ length: 0x3096 - 0x3041 + 1 }, (_, i) => String.fromCodePoint(0x3041 + i)),
  ...Array.from({ length: 0x30fa - 0x30a1 + 1 }, (_, i) => String.fromCodePoint(0x30a1 + i)),
  ...Array.from({ length: 10 }, (_, i) => String.fromCodePoint(0xff10 + i)),
  ...Array.from({ length: 26 }, (_, i) => String.fromCodePoint(0xff21 + i)),
  ...Array.from({ length: 26 }, (_, i) => String.fromCodePoint(0xff41 + i)),
];

const TEST_TEXT = "感じと漢字の確認このテキストは難読化されますこんにちは開始世界価格¥秘密外側©★☆♪";
const FIXTURE_CHARACTERS = [
  ...new Set([
    ...DEFAULT_TEST_ALPHABET,
    ...Array.from({ length: 500 }, (_, i) => String.fromCodePoint(0x4e00 + i)),
    ...TEST_TEXT,
  ]),
].sort((a, b) => a.codePointAt(0)! - b.codePointAt(0)!);

function addRect(path: any, x: number, y: number, width: number, height: number): void {
  path.moveTo(x, y);
  path.lineTo(x + width, y);
  path.lineTo(x + width, y + height);
  path.lineTo(x, y + height);
  path.closePath();
}

function createTestGlyph(ch: string): any {
  const codePoint = ch.codePointAt(0)!;
  const path = new opentype.Path();

  if (ch !== " ") {
    for (let bit = 0; bit < 16; bit++) {
      if ((codePoint & (1 << bit)) === 0) continue;
      const column = bit % 4;
      const row = Math.floor(bit / 4);
      addRect(path, 60 + column * 125, 80 + row * 155, 85, 105);
    }
  }

  return new opentype.Glyph({
    name: `fixture-${codePoint.toString(16)}`,
    unicode: codePoint,
    advanceWidth: ch === " " ? 300 : 600,
    path,
  });
}

export function createTestFontBytes(characters: readonly string[] = FIXTURE_CHARACTERS): Uint8Array {
  const notdefPath = new opentype.Path();
  addRect(notdefPath, 60, 80, 450, 600);
  const glyphs = [
    new opentype.Glyph({
      name: ".notdef",
      unicode: 0,
      advanceWidth: 600,
      path: notdefPath,
    }),
    ...characters.map(createTestGlyph),
  ];
  const font = new opentype.Font({
    familyName: "PUA Font Obfuscator Test Fixture",
    styleName: "Regular",
    unitsPerEm: 1000,
    ascender: 800,
    descender: -200,
    glyphs,
  });

  font.names.windows = {
    copyright: { en: "Copyright 2026 PUA Font Obfuscator test fixture" },
    license: { en: "MIT" },
    licenseURL: { en: "https://opensource.org/licenses/MIT" },
    trademark: { en: "PUA Font Obfuscator test fixture" },
    manufacturer: { en: "PUA Font Obfuscator project" },
    manufacturerURL: { en: "https://github.com/tsukasa-u/pua-font-obfuscator" },
    designer: { en: "PUA Font Obfuscator project" },
    designerURL: { en: "https://github.com/tsukasa-u/pua-font-obfuscator" },
    description: { en: "A deterministic generated font used only by the test suite." },
    version: { en: "Version 1.0" },
  };

  return new Uint8Array(font.toArrayBuffer());
}

const TEST_FONT_BYTES = createTestFontBytes();

export function installTestFontFetchMock(): void {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL): Promise<Response> => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL
      ? input.href
      : input.url;

    if (url !== TEST_FONT_URL) {
      throw new Error(`[font fixture] Unexpected network request blocked: ${url}`);
    }

    return new Response(TEST_FONT_BYTES.slice(), {
      headers: { "content-type": "font/ttf" },
    });
  });
}

export function getTestFontBytes(): Uint8Array {
  return TEST_FONT_BYTES.slice();
}
