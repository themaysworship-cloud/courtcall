import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { keyboardState, nearBottom } from "@/lib/viewport";

const root = path.resolve(__dirname, "..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");
const css = read("app/globals.css");
const rule = (sel: string) => {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const all = [...css.matchAll(new RegExp(`(^|\\n)${esc}\\s*\\{([^}]*)\\}`, "g"))].map((m) => m[2]);
  return all.join(";");
};

describe("keyboardState", () => {
  it("iPhone with the keyboard open: only the visual viewport shrinks", () => {
    expect(keyboardState(852, 516, 0)).toEqual({ height: 516, top: 0, open: true });
  });
  it("iOS panned the page up to reach a text box: follow the visible area", () => {
    expect(keyboardState(852, 516, 120)).toEqual({ height: 516, top: 120, open: true });
  });
  it("Safari's toolbar showing or hiding isn't a keyboard", () => {
    expect(keyboardState(745, 680, 0).open).toBe(false);
  });
  it("no keyboard", () => {
    expect(keyboardState(667, 667, 0)).toEqual({ height: 667, top: 0, open: false });
  });
  it("ignores a negative bounce offset", () => {
    expect(keyboardState(852, 852, -30).top).toBe(0);
  });
});

describe("nearBottom", () => {
  it("at the bottom", () => expect(nearBottom(500, 300, 800)).toBe(true));
  it("a few pixels up still counts", () => expect(nearBottom(440, 300, 800)).toBe(true));
  it("scrolled up reading older messages", () => expect(nearBottom(100, 300, 800)).toBe(false));
});

describe("keyboard and top edge layout", () => {
  it("the app follows the visible area above the keyboard", () => {
    expect(read("components/AppShell.tsx")).toMatch(/<ViewportWatcher\s*\/>/);
    expect(rule(".sheet-backdrop")).toMatch(/var\(--vvh/);
    expect(rule(".sheet-backdrop")).toMatch(/var\(--vv-top/);
    expect(rule(".chat")).toMatch(/var\(--vvh/);
    expect(rule(".chat")).toMatch(/position:\s*fixed/);
    expect(rule(".chat.dm")).toMatch(/var\(--vvh/);
  });
  it("the tab bar gets out of the way while typing", () => {
    expect(rule("html.kb-open .tabbar")).toMatch(/display:\s*none/);
  });
  it("New message is a tall sheet: search on top, names scroll underneath", () => {
    expect(rule(".picker")).toMatch(/height:\s*calc\(var\(--vvh/);
    expect(rule(".picker-list")).toMatch(/flex:\s*1/);
    expect(rule(".picker-list")).toMatch(/min-height:\s*0/);
    expect(rule(".picker .search")).toMatch(/flex-shrink:\s*0/);
  });
  it("sheets never run up under the status bar or notch", () => {
    expect(rule(".sheet")).toMatch(/safe-area-inset-top/);
  });
  it("chat screens scroll only the message list, never the whole page", () => {
    for (const f of ["app/chat/page.tsx", "app/chat/dm/page.tsx"]) {
      expect(read(f)).not.toMatch(/scrollIntoView\(\{\s*block:\s*"end"/);
      expect(read(f)).toMatch(/useStickToBottom/);
    }
  });
});
