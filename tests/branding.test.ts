import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (f: string) => readFileSync(path.resolve(__dirname, "..", f), "utf8");

describe("RYVL RIVALS name", () => {
  it("is the home screen icon name", () => {
    expect(JSON.parse(read("public/manifest.webmanifest")).short_name).toBe("RYVL RIVALS");
  });
  it("is the iPhone home screen title and page title", () => {
    const layout = read("app/layout.tsx");
    expect(layout).toContain('title: "RYVL RIVALS"');
  });
  it("is on the install screen and sign-in screen", () => {
    expect(read("components/InstallGate.tsx")).toContain("Add RYVL RIVALS to your home screen");
    expect(read("app/login/page.tsx")).toContain("<h1>RYVL RIVALS</h1>");
  });
});
