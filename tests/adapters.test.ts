import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { installTestFontFetchMock, TEST_FONT_URL } from "./helpers/fontFixture.ts";
import {
  FontObfuscator,
  UnmappedCharacterError,
  obfuscateHtmlResponse,
  withAstroEndpointObfuscation,
  withFetchObfuscation,
  withHonoObfuscation,
  withNextRouteHandlerObfuscation,
  withRemixRequestHandlerObfuscation,
  withSvelteKitHandleObfuscation,
} from "../lib/index.ts";

const fontUrl = TEST_FONT_URL;

beforeEach(installTestFontFetchMock);
afterEach(() => vi.unstubAllGlobals());

function createObfuscator() {
  return new FontObfuscator({ fontUrl, fontRoutePrefix: "/_obf/font" });
}

it("withFetchObfuscation injects obfuscation into html responses", async () => {
  const obfuscator = createObfuscator();
  const wrapped = withFetchObfuscation(
    () =>
      new Response("<html><head></head><body><p class='t'>Hello</p></body></html>", {
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
    obfuscator,
    { selectors: [".t"] },
  );

  const res = await wrapped(new Request("http://localhost/"));
  const html = await res.text();
  expect(res.status).toBe(200);
  expect(html).toContain("@font-face");
  expect(html).toContain("_obf/font/");
  expect(html).not.toContain("MutationObserver");
  // Obfuscated HTML must never be cached — the embedded font ticket is one-time use with a 5s TTL.
  expect(res.headers.get("cache-control")).toBe("no-store");
});

it("withFetchObfuscation does not touch non-html responses", async () => {
  const obfuscator = createObfuscator();
  const wrapped = withFetchObfuscation(
    () =>
      new Response("plain", {
        headers: { "content-type": "text/plain; charset=utf-8" },
      }),
    obfuscator,
    { selectors: [".x"] },
  );

  const res = await wrapped(new Request("http://localhost/"));
  expect(await res.text()).toBe("plain");
});

it("skips HTML unchanged on repeated matches in Fetch and SvelteKit", async () => {
  const obfuscator = createObfuscator();
  const options = { selectors: [".t"], skipPathPatterns: [/^\/static\//g] };
  const request = new Request("http://localhost/static/index.html");
  const response = new Response("<p class='t'>Hello</p>", {
    headers: { "content-type": "text/html" },
  });
  const wrapped = withFetchObfuscation(() => response, obfuscator, options);
  const handle = withSvelteKitHandleObfuscation(
    ({ event, resolve }) => resolve(event), obfuscator, options,
  );
  for (let i = 0; i < 2; i++) {
    expect(await obfuscateHtmlResponse(response, obfuscator, options, request)).toBe(response);
    expect(await wrapped(request)).toBe(response);
    expect(await handle({ event: { request }, resolve: async () => response })).toBe(response);
  }
  expect(response.bodyUsed).toBe(false);
});

it("preserves explicit page and fingerprint options without a Request", async () => {
  const obfuscator = createObfuscator();
  const transform = vi.spyOn(obfuscator, "obfuscateHtml").mockResolvedValue("result");
  const options = { selectors: [".t"], pageKey: "/article", clientFingerprint: "client" };
  await obfuscateHtmlResponse(
    new Response("source", { headers: { "content-type": "text/html" } }), obfuscator, options,
  );
  expect(transform).toHaveBeenCalledWith("source", expect.objectContaining(options));
});

it.each([204, 205, 304])("passes through bodyless HTML status %i", async (status) => {
  const response = new Response(null, { status, headers: { "content-type": "text/html" } });
  expect(await obfuscateHtmlResponse(response, createObfuscator(), { selectors: [".t"] }))
    .toBe(response);
});

it("does not treat a different MIME type containing text/html as HTML", async () => {
  const response = new Response("unmodified", { headers: { "content-type": "text/html+xml" } });
  expect(await obfuscateHtmlResponse(response, createObfuscator(), { selectors: [".t"] }))
    .toBe(response);
});

it("withFetchObfuscation preserves HEAD semantics for html responses", async () => {
  const obfuscator = createObfuscator();
  const wrapped = withFetchObfuscation(
    () =>
      new Response("<html><head></head><body><p class='t'>Hello</p></body></html>", {
        headers: { "content-type": "text/html; charset=utf-8", "content-length": "999" },
      }),
    obfuscator,
    { selectors: [".t"] },
  );

  const res = await wrapped(new Request("http://localhost/", { method: "HEAD" }));
  expect(res.status).toBe(200);
  expect(await res.text()).toBe("");
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(res.headers.get("content-length")).toBeNull();
});

it("framework aliases (Next/Remix/Astro/Hono) behave like fetch wrapper", async () => {
  const html = "<html><head></head><body><div id='a'>x</div></body></html>";

  for (
    const factory of [
      withNextRouteHandlerObfuscation,
      withRemixRequestHandlerObfuscation,
      withAstroEndpointObfuscation,
      withHonoObfuscation,
    ]
  ) {
    const obfuscator = createObfuscator();
    const wrapped = factory(
      () =>
        new Response(html, {
          headers: { "content-type": "text/html" },
        }),
      obfuscator,
      { selectors: ["#a"] },
    );
    const out = await (await wrapped(new Request("http://localhost/"))).text();
    expect(out).toContain("@font-face");
  }
});

it("withSvelteKitHandleObfuscation wraps handle and preserves font endpoint", async () => {
  const obfuscator = createObfuscator();

  const handle = withSvelteKitHandleObfuscation(
    async ({ event, resolve }) => resolve(event),
    obfuscator,
    { selectors: [".secret"] },
  );

  const htmlEvent = {
    event: {
      request: new Request("http://localhost/page"),
    },
    resolve: async () =>
      new Response("<html><head></head><body><p class='secret'>A</p></body></html>", {
        headers: { "content-type": "text/html" },
      }),
  };

  const htmlRes = await handle(htmlEvent);
  const text = await htmlRes.text();
  expect(text).toContain("@font-face");
  expect(htmlRes.headers.get("cache-control")).toBe("no-store");

  const fontHit = await handle({
    event: {
      request: new Request("http://localhost/_obf/font/not-a-token"),
    },
    resolve: async () => new Response("should-not-be-used"),
  });

  expect(fontHit.status).toBe(404);
  expect(await fontHit.text()).toContain("Not Found");
});

it("forwards nonce and HTML content options through direct and framework adapter paths", async () => {
  const html =
    `<html><head></head><body><input class="secret" data-obf-label="Hello"></body></html>`;
  const options = {
    selectors: [".secret"],
    obfuscatedAttributes: ["data-obf-label"],
    unmappedCharacterPolicy: "error" as const,
    styleNonce: "nonce & value",
  };
  const factories = [
    withFetchObfuscation,
    withNextRouteHandlerObfuscation,
    withRemixRequestHandlerObfuscation,
    withAstroEndpointObfuscation,
    withHonoObfuscation,
  ];

  const direct = await obfuscateHtmlResponse(
    new Response(html, { headers: { "content-type": "text/html" } }),
    createObfuscator(),
    options,
    new Request("http://localhost/direct"),
  );
  expect(await direct.text()).toContain('<style nonce="nonce &amp; value">');

  for (const factory of factories) {
    const wrapped = factory(
      () => new Response(html, { headers: { "content-type": "text/html" } }),
      createObfuscator(),
      options,
    );
    const response = await wrapped(new Request("http://localhost/page"));
    const output = await response.text();
    expect(output).toContain('<style nonce="nonce &amp; value">');
    const value = output.match(/data-obf-label="([^"]*)"/)?.[1] ?? "";
    expect(value).not.toBe("Hello");
  }

  const handle = withSvelteKitHandleObfuscation(
    ({ event, resolve }) => resolve(event),
    createObfuscator(),
    options,
  );
  const response = await handle({
    event: { request: new Request("http://localhost/svelte") },
    resolve: async () => new Response(html, { headers: { "content-type": "text/html" } }),
  });
  expect(await response.text()).toContain('<style nonce="nonce &amp; value">');
});

it("propagates strict unmapped failures through adapters without issuing a ticket", async () => {
  const obfuscator = createObfuscator();
  const wrapped = withFetchObfuscation(
    () =>
      new Response(
        `<html><head></head><body><p class="secret">🧪</p></body></html>`,
        { headers: { "content-type": "text/html" } },
      ),
    obfuscator,
    {
      selectors: [".secret"],
      unmappedCharacterPolicy: "error",
      styleNonce: "request-nonce",
    },
  );

  await expect(wrapped(new Request("http://localhost/page")))
    .rejects.toBeInstanceOf(UnmappedCharacterError);
  expect(Reflect.get(obfuscator, "fontTickets").size).toBe(0);
});

it("resolves adapter nonce providers separately for each request", async () => {
  const obfuscator = createObfuscator();
  const requests: string[] = [];
  const wrapped = withFetchObfuscation(
    () =>
      new Response(
        `<html><head></head><body><p class="secret">Hello</p></body></html>`,
        { headers: { "content-type": "text/html" } },
      ),
    obfuscator,
    {
      selectors: [".secret"],
      styleNonce: (request) => {
        requests.push(new URL(request.url).pathname);
        return `nonce-${new URL(request.url).pathname.slice(1)}`;
      },
    },
  );

  const first = await wrapped(new Request("http://localhost/first"));
  const second = await wrapped(new Request("http://localhost/second"));
  const firstHtml = await first.text();
  const secondHtml = await second.text();

  expect(requests).toEqual(["/first", "/second"]);
  expect(firstHtml).toContain('<style nonce="nonce-first">');
  expect(secondHtml).toContain('<style nonce="nonce-second">');
  expect(secondHtml).not.toContain("nonce-first");

  const svelteHandle = withSvelteKitHandleObfuscation(
    ({ event, resolve }) => resolve(event),
    createObfuscator(),
    {
      selectors: [".secret"],
      styleNonce: (request) => `nonce-${new URL(request.url).pathname.slice(1)}`,
    },
  );
  const svelteResponse = await svelteHandle({
    event: { request: new Request("http://localhost/svelte") },
    resolve: async () =>
      new Response(
        `<html><head></head><body><p class="secret">Hello</p></body></html>`,
        { headers: { "content-type": "text/html" } },
      ),
  });
  expect(await svelteResponse.text()).toContain('<style nonce="nonce-svelte">');
});

it("requires request context when a low-level adapter nonce provider is used", async () => {
  await expect(obfuscateHtmlResponse(
    new Response(
      `<html><head></head><body><p class="secret">Hello</p></body></html>`,
      { headers: { "content-type": "text/html" } },
    ),
    createObfuscator(),
    { selectors: [".secret"], styleNonce: () => "nonce" },
  )).rejects.toThrow("a request is required when styleNonce is a provider");
});

it.each([undefined, null, 42])(
  "rejects a nonce provider returning %s before consuming the body or issuing a ticket",
  async (value) => {
    const obfuscator = createObfuscator();
    const response = new Response(
      `<html><head></head><body><p class="secret">Hello</p></body></html>`,
      { headers: { "content-type": "text/html" } },
    );

    await expect(obfuscateHtmlResponse(
      response,
      obfuscator,
      { selectors: [".secret"], styleNonce: () => value as never },
      new Request("http://localhost/page"),
    )).rejects.toThrow("styleNonce provider must return a string");

    expect(response.bodyUsed).toBe(false);
    expect(Reflect.get(obfuscator, "fontTickets").size).toBe(0);
  },
);

it("propagates nonce provider errors before consuming the body or issuing a ticket", async () => {
  const obfuscator = createObfuscator();
  const response = new Response(
    `<html><head></head><body><p class="secret">Hello</p></body></html>`,
    { headers: { "content-type": "text/html" } },
  );
  const error = new Error("nonce generation failed");

  await expect(obfuscateHtmlResponse(
    response,
    obfuscator,
    {
      selectors: [".secret"],
      styleNonce: () => { throw error; },
    },
    new Request("http://localhost/page"),
  )).rejects.toBe(error);

  expect(response.bodyUsed).toBe(false);
  expect(Reflect.get(obfuscator, "fontTickets").size).toBe(0);
});
