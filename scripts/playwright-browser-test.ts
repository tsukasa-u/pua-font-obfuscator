import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, type Browser } from "playwright";

const examples = [
  { file: "fetch/main.ts", port: 8003, paths: ["/"] },
  { file: "hono/main.ts", port: 8001, paths: ["/", "/pre-encoded"] },
  { file: "react/main.tsx", port: 8020, paths: ["/", "/pre-encoded"] },
];

async function verifyPage(url: string, browser?: Browser) {
  const plaintext = url.endsWith("/pre-encoded") ? "workflow-state: cedar" : "Hello World";
  if (browser) {
    const page = await browser.newPage();
    try {
      const font = page.waitForResponse((response) => response.url().includes("/_obf/font/"));
      const [response, fontResponse] = await Promise.all([page.goto(url), font]);
      assert.equal(response?.status(), 200);
      assert.equal(fontResponse.status(), 200);
      assert.ok(await page.evaluate(async () => {
        await document.fonts.ready;
        return Array.from(document.fonts).some((face) => face.status === "loaded");
      }), "generated font did not load");
      const texts = await page.locator(".secret, .pua-obf").allTextContents();
      assert.ok(texts.length > 0);
      for (const text of texts) {
        assert.match(text, /[\uE000-\uF8FF]/);
        assert.ok(!text.includes(plaintext));
      }
    } finally {
      await page.close();
    }
  } else {
    const response = await fetch(url, { signal: AbortSignal.timeout(45000) });
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /@font-face/);
    assert.match(html, /class="(?:secret|pua-obf)">[^<]*[\uE000-\uF8FF]/);
    assert.ok(!html.includes(plaintext));
    const route = html.match(/src:url\("(\/_obf\/font\/[^"]+)"\)/)?.[1];
    assert.ok(route, "missing font URL");
    const font = await fetch(new URL(route, url), { signal: AbortSignal.timeout(10000) });
    assert.equal(font.status, 200);
    assert.match(font.headers.get("content-type") ?? "", /^font\//);
    assert.ok((await font.arrayBuffer()).byteLength > 0);
  }
  console.log(`${url}:OK`);
}

const browser = process.argv.includes("--smoke") ? undefined : await chromium.launch();
try {
  for (const { file, port, paths } of examples) {
    const server = spawn(process.execPath, ["--import", "tsx", `examples/${file}`], {
      cwd: new URL("../", import.meta.url),
      stdio: "inherit",
    });
    const exited = once(server, "exit");
    const origin = `http://127.0.0.1:${port}`;
    try {
      for (let attempt = 0; ; attempt++) {
        assert.equal(server.exitCode, null, `${file} exited before startup`);
        try {
          await fetch(origin, { method: "HEAD", signal: AbortSignal.timeout(45000) });
          break;
        } catch (error) {
          if (!(error instanceof TypeError) || attempt >= 100) throw error;
          await delay(100);
        }
      }
      for (const path of paths) await verifyPage(origin + path, browser);
    } finally {
      server.kill();
      await exited;
    }
  }
} finally {
  await browser?.close();
}
