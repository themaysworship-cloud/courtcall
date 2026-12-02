/** The About page is plain text: "## " starts a heading, "- " starts a list item, blank lines split paragraphs. */
export type AboutBlock =
  | { kind: "heading"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "para"; text: string };

export function parseAbout(body: string): AboutBlock[] {
  const blocks: AboutBlock[] = [];
  let para: string[] = [];
  let list: string[] | null = null;
  const flush = () => {
    if (para.length) blocks.push({ kind: "para", text: para.join(" ") });
    if (list) blocks.push({ kind: "list", items: list });
    para = [];
    list = null;
  };
  for (const raw of body.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) {
      flush();
    } else if (line.startsWith("## ") || line === "##") {
      flush();
      const text = line.slice(2).trim();
      if (text) blocks.push({ kind: "heading", text });
    } else if (line.startsWith("- ")) {
      if (para.length) flush();
      (list ??= []).push(line.slice(2).trim());
    } else {
      if (list) flush();
      para.push(line);
    }
  }
  flush();
  return blocks;
}

/** Split text into plain parts and web links (http and https only), so links can be tapped. */
export function splitLinks(text: string): { text: string; href?: string }[] {
  const out: { text: string; href?: string }[] = [];
  const re = /https?:\/\/[^\s<>"]+/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    let url = m[0];
    // A link at the end of a sentence shouldn't swallow the period or comma.
    const trail = url.match(/[.,;:!?)]+$/)?.[0] ?? "";
    if (trail) url = url.slice(0, -trail.length);
    const start = m.index ?? 0;
    if (start > last) out.push({ text: text.slice(last, start) });
    out.push({ text: url, href: url });
    last = start + url.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out.length ? out : [{ text }];
}
