import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

// Sheets, menus and the photo viewer live inside <main className="chat">. Since .chat is
// position: fixed, it is its own layer, so anything inside it can only cover the tab bar
// if .chat sits above the tab bar. These tests render the real globals.css in Chrome and
// ask the browser what is on top where the tab bar is.

const root = path.resolve(__dirname, "..");
const css = readFileSync(path.join(root, "app/globals.css"), "utf8");

/** The last z-index the stylesheet gives a selector on its own (later rules win). */
function zIndexOf(selector: string): number | null {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let z: number | null = null;
  for (const m of css.matchAll(new RegExp(`(^|\\n)${esc}\\s*\\{([^}]*)\\}`, "g"))) {
    const v = /z-index:\s*(-?\d+)/.exec(m[2]);
    if (v) z = Number(v[1]);
  }
  return z;
}

describe("chat screens sit above the tab bar", () => {
  it("the fixed chat screen is layered above the tab bar, and sheets above that", () => {
    const tab = zIndexOf(".tabbar");
    const chat = zIndexOf(".chat");
    expect(tab).not.toBeNull();
    expect(chat).not.toBeNull();
    expect(chat!).toBeGreaterThan(tab!);
  });

  it("every sheet and photo viewer on a chat screen is inside main.chat", () => {
    for (const f of ["app/chat/page.tsx", "app/chat/dm/page.tsx", "app/chat/messages/page.tsx"]) {
      const src = readFileSync(path.join(root, f), "utf8");
      if (!/sheet-backdrop|className="viewer"/.test(src)) continue;
      expect(src, f).toMatch(/<main className="chat[ "]/);
    }
  });
});

// Real render in headless Chrome. Runs when Chrome and playwright-core are on this machine.
const req = createRequire(import.meta.url);
function findPlaywright() {
  for (const p of ["playwright-core", "/opt/1hc/node_modules/playwright-core"]) {
    try {
      return req(p);
    } catch {
      /* try the next one */
    }
  }
  return null;
}
const pw = findPlaywright();
const chromePath = [process.env.CHROME_PATH, "/opt/chrome/chrome"].find((p) => p && existsSync(p));
const canRender = !!(pw && chromePath);

// Same nesting as AppShell + the chat pages.
const page = (inside: string) => `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<style>${css}</style></head><body>
<div class="shell"><div class="content">
  <main class="chat"><header class="chat-head"><div><h1>Chat</h1></div></header>
    <div class="messages"></div>
    <form class="composer"><textarea></textarea></form>
    ${inside}
  </main>
</div>
<nav class="tabbar"><a class="tab" href="#">Courts</a><a class="tab" href="#">Chat</a><a class="tab" href="#">Me</a></nav>
</div></body></html>`;

const SHEET = `<div class="sheet-backdrop"><div class="sheet msg-menu" id="layer">
  <button class="menu-item">Copy text</button><button class="menu-item">Pin to top</button>
  <button class="menu-item">Delete message</button><button class="menu-item">Cancel</button>
</div></div>`;
const PICKER = `<div class="sheet-backdrop"><div class="sheet picker" id="layer">
  <div class="picker-head"><h2>New message</h2></div><input class="search">
  <ul class="picker-list">${Array.from({ length: 12 }, (_, i) => `<li><button>Person ${i}</button></li>`).join("")}</ul>
</div></div>`;
const VIEWER = `<div class="viewer" id="layer"><img alt="" style="width:200px;height:200px"></div>`;

describe.skipIf(!canRender)("real render: what is on top where the tab bar is", () => {
  let browser: any;
  beforeAll(async () => {
    browser = await pw.chromium.launch({ executablePath: chromePath, args: ["--no-sandbox"] });
  });
  afterAll(async () => {
    await browser?.close();
  });

  for (const [w, h] of [
    [375, 667],
    [393, 852],
  ]) {
    for (const [name, html] of [
      ["group chat long-press menu", SHEET],
      ["New message picker (keyboard closed)", PICKER],
      ["photo viewer", VIEWER],
    ] as const) {
      it(`${w}x${h}: the ${name} covers the tab bar`, async () => {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true });
        const p = await ctx.newPage();
        await p.setContent(page(html));
        await p.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
        const onTop = await p.evaluate(() => {
          const bar = document.querySelector(".tabbar")!.getBoundingClientRect();
          const el = document.elementFromPoint(bar.left + bar.width / 2, bar.top + bar.height / 2);
          return el?.closest(".tabbar") ? "tabbar" : el?.closest(".sheet-backdrop, .viewer") ? "layer" : String(el?.className);
        });
        await ctx.close();
        expect(onTop).toBe("layer");
      });
    }

    it(`${w}x${h}: with nothing open, the tab bar is on top and tappable`, async () => {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true });
      const p = await ctx.newPage();
      await p.setContent(page(""));
      const onTop = await p.evaluate(() => {
        const bar = document.querySelector(".tabbar")!.getBoundingClientRect();
        const el = document.elementFromPoint(bar.left + bar.width / 2, bar.top + bar.height / 2);
        return !!el?.closest(".tabbar");
      });
      await ctx.close();
      expect(onTop).toBe(true);
    });
  }
});
