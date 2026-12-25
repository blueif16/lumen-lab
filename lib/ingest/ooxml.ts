// What a .docx is made of: a zip with XML files that name each other through "relationships". Opened within limits, so a
// small file that unpacks to gigabytes costs nothing, and read into a plain tree.
import path from "node:path";
import JSZip from "jszip";
import { withoutBetween } from "./between";
import { BadFile } from "./pptx";

const MB = 1024 * 1024;
const LIMITS = { entries: 6_000, xml: 40 * MB, media: 40 * MB, depth: 400 };

export interface Node { name: string; attrs: Record<string, string>; children: (Node | string)[] }

/** The names every program uses for these, whatever prefix a file gives them. */
const KNOWN: [RegExp, string][] = [
  [/wordprocessingml.*\/main$/, "w"], [/officeDocument.*\/math$/, "m"], [/drawingml.*\/main$/, "a"], [/officeDocument.*\/relationships$/, "r"], [/markup-compatibility/, "mc"],
];
const ENTITIES: Record<string, string> = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };
export const unescape = (s: string) => (s.includes("&") ? s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec, hex, name: string) => {
  if (name) return ENTITIES[name] ?? all;
  const code = dec ? Number(dec) : parseInt(hex, 16);
  return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code < 0xe000) ? String.fromCodePoint(code) : "";
}) : s);

const TOKEN = /<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
const escaped = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
/** Only tags and text: comments, instructions and declarations say nothing about the document. */
const plain = (xml: string) => withoutBetween(withoutBetween(withoutBetween(withoutBetween(xml, "<!--", "-->"), "<![CDATA[", "]]>", escaped), "<?", "?>"), "<!DOCTYPE", ">");

/** The root element. Nothing outside the text is read: no entities of its own, no other files. */
export function parseXml(xml: string): Node {
  const root: Node = { name: "", attrs: {}, children: [] };
  const open: Node[] = [root];
  const prefixes = new Map<string, string>();
  const named = (name: string) => {
    const at = name.indexOf(":");
    return at < 0 ? name : `${prefixes.get(name.slice(0, at)) ?? name.slice(0, at)}:${name.slice(at + 1)}`;
  };
  for (const m of plain(xml).matchAll(TOKEN)) {
    const [, closed, opened, attrs, empty, text] = m;
    const parent = open.at(-1)!;
    if (text !== undefined) { if (open.length > 1) parent.children.push(unescape(text)); }
    else if (closed) { if (open.length > 1) open.pop(); }
    else if (opened) {
      const own: [string, string][] = [];
      for (const [, k, a, b] of (attrs ?? "").matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        const value = unescape(a ?? b ?? "");
        const known = k.startsWith("xmlns:") ? KNOWN.find(([uri]) => uri.test(value)) : undefined;
        if (known) prefixes.set(k.slice(6), known[1]);
        else if (!k.startsWith("xmlns")) own.push([k, value]);
      }
      const node: Node = { name: named(opened), attrs: Object.fromEntries(own.map(([k, v]) => [named(k), v])), children: [] };
      parent.children.push(node);
      if (!empty) open.push(node);
      if (open.length > LIMITS.depth) throw new BadFile("nested too deep");
    }
  }
  const first = root.children.find((c): c is Node => typeof c !== "string");
  if (!first) throw new BadFile("no XML inside");
  return first;
}

export const nodes = (n: Node | undefined): Node[] => (n?.children.filter((c) => typeof c !== "string") ?? []) as Node[];
export const child = (n: Node | undefined, name: string): Node | undefined => nodes(n).find((c) => c.name === name);
/** Follows names down from `n`: at(p, "w:pPr", "w:pStyle"). */
export const at = (n: Node | undefined, ...names: string[]): Node | undefined => names.reduce<Node | undefined>((now, name) => child(now, name), n);
export const val = (n: Node | undefined): string | undefined => n?.attrs["w:val"] ?? n?.attrs["m:val"];
/** An on/off property: there and not "0". */
export const on = (n: Node | undefined): boolean => !!n && !/^(0|false|off|none)$/.test(val(n) ?? "1");
export const textIn = (n: Node | undefined): string => n?.children.map((c) => (typeof c === "string" ? c : textIn(c))).join("") ?? "";

export interface Package {
  has(name: string): boolean;
  xml(name: string): Promise<Node>;
  /** null: it isn't there, or larger than a picture should be. */
  bytes(name: string): Promise<Buffer | null>;
  /** The parts that `part` names, by their ids. Nothing outside the file. */
  relations(part: string): Promise<Map<string, { type: string; target: string }>>;
}

/** Inflates one entry and gives up as soon as it is larger than it should be, whatever the zip claims. */
function inflate(entry: JSZip.JSZipObject, most: number): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let size = 0;
    const stream = entry.nodeStream();
    stream.on("data", (d: Buffer) => {
      size += d.length;
      if (size <= most) return void parts.push(d);
      stream.pause();
      parts.length = 0;
      resolve(null);
    });
    stream.on("end", () => resolve(Buffer.concat(parts)));
    stream.on("error", (e) => reject(new BadFile(String(e))));
  });
}

export async function openPackage(data: Uint8Array): Promise<Package> {
  const zip = await JSZip.loadAsync(data).catch((e) => { throw new BadFile(String(e)); });
  if (Object.keys(zip.files).length > LIMITS.entries) throw new BadFile("too many files inside");
  const pack: Package = {
    has: (name) => !!zip.file(name),
    async xml(name) {
      const entry = zip.file(name);
      if (!entry) throw new BadFile(`missing ${name}`);
      const body = await inflate(entry, LIMITS.xml);
      if (!body) throw new BadFile("too large");
      return parseXml(body.toString("utf8"));
    },
    bytes: async (name) => { const entry = zip.file(name); return entry ? inflate(entry, LIMITS.media) : null; },
    async relations(part) {
      const file = path.posix.join(path.posix.dirname(part), "_rels", `${path.posix.basename(part)}.rels`);
      const out = new Map<string, { type: string; target: string }>();
      if (!zip.file(file)) return out;
      for (const { attrs: { Id, Type, Target, TargetMode } } of nodes(await pack.xml(file))) {
        if (Id && Type && Target && TargetMode !== "External") out.set(Id, { type: Type.split("/").pop()!, target: Target.startsWith("/") ? Target.slice(1) : path.posix.join(path.posix.dirname(part), Target) });
      }
      return out;
    },
  };
  return pack;
}
