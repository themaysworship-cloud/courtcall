import { describe, expect, it } from "vitest";
import { parseAbout, splitLinks } from "@/lib/about";

describe("parseAbout", () => {
  it("turns ## lines into headings, - lines into lists, and the rest into paragraphs", () => {
    const blocks = parseAbout("## Rules\n- One\n- Two\n\nPlain text\nsame paragraph\n\n## Next\nMore");
    expect(blocks).toEqual([
      { kind: "heading", text: "Rules" },
      { kind: "list", items: ["One", "Two"] },
      { kind: "para", text: "Plain text same paragraph" },
      { kind: "heading", text: "Next" },
      { kind: "para", text: "More" },
    ]);
  });
  it("handles Windows line endings and extra blank lines", () => {
    expect(parseAbout("\r\n\r\n- A\r\n\r\n\r\n- B\r\n")).toEqual([
      { kind: "list", items: ["A"] },
      { kind: "list", items: ["B"] },
    ]);
  });
  it("gives nothing for empty text", () => {
    expect(parseAbout("   \n ")).toEqual([]);
  });
});

describe("splitLinks", () => {
  it("finds web links so they can be tapped", () => {
    expect(splitLinks("RYVL: https://ryvl.example/club. See you")).toEqual([
      { text: "RYVL: " },
      { text: "https://ryvl.example/club", href: "https://ryvl.example/club" },
      { text: ". See you" },
    ]);
  });
  it("leaves text without links alone", () => {
    expect(splitLinks("No links here")).toEqual([{ text: "No links here" }]);
  });
  it("doesn't link other kinds of addresses", () => {
    expect(splitLinks("javascript:alert(1)")).toEqual([{ text: "javascript:alert(1)" }]);
  });
});
