// Writes small but real .pptx files for the tests: theme colours, layout and master placeholders, notes, a picture,
// a table, a chart, a group, maths and a hidden slide. The content is neutral on purpose; nothing in the app knows it.
import JSZip from "jszip";

const EMU = 9525; // per pixel at 96 dpi
const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A 2×2 red PNG. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP8z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==", "base64",
);

type Box = [x: number, y: number, w: number, h: number];
const xfrm = ([x, y, w, h]: Box, tag = "a") =>
  `<${tag}:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></${tag}:xfrm>`;

export type Item =
  | { kind: "title" | "body"; lines: string[] }
  | { kind: "box"; at: Box; text: string; fill?: string }
  | { kind: "power"; at: Box; base: string; exponent: string }
  | { kind: "picture"; at: Box; alt: string }
  | { kind: "table"; at: Box; rows: string[][] }
  | { kind: "chart"; at: Box; series: string; categories: string[]; values: number[] }
  | { kind: "fraction"; at: Box; over: string; under: string }
  | { kind: "group"; items: { at: Box; text: string }[] };

export interface FixtureSlide {
  items: Item[];
  notes?: string;
  hidden?: boolean;
}

const para = (t: string) => `<a:p><a:r><a:rPr lang="en-US"/><a:t>${esc(t)}</a:t></a:r></a:p>`;

export async function makePptx(
  slides: FixtureSlide[],
  opts: { width?: number; height?: number; extra?: Record<string, string | Buffer> } = {},
): Promise<Buffer> {
  const { width = 1280, height = 720 } = opts;
  const zip = new JSZip();
  const types: string[] = [];
  const add = (path: string, xml: string, type?: string) => {
    zip.file(path, XML + xml);
    if (type) types.push(`<Override PartName="/${path}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`);
  };
  const rels = (path: string, list: [id: string, type: string, target: string][]) =>
    add(path, `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list
      .map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join("")}</Relationships>`);

  const tree = (inner: string) =>
    `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inner}</p:spTree>`;
  const placeholder = (id: number, type: string, box: Box | null, body: string) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${type} ${id}"/><p:cNvSpPr/><p:nvPr><p:ph type="${type}"${type === "body" ? ' idx="1"' : ""}/></p:nvPr></p:nvSpPr><p:spPr>${box ? xfrm(box) : ""}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>${body}</p:txBody></p:sp>`;
  const shape = (id: number, box: Box, body: string, fill?: string) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Box ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(box)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${
      fill ? `<a:solidFill><a:schemeClr val="${fill}"/></a:solidFill>` : "<a:noFill/>"}</p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>${body}</p:txBody></p:sp>`;

  const chartXml = (c: Extract<Item, { kind: "chart" }>) => {
    const pts = (v: (string | number)[]) => `<c:ptCount val="${v.length}"/>${v.map((x, i) => `<c:pt idx="${i}"><c:v>${esc(String(x))}</c:v></c:pt>`).join("")}`;
    return `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" ${NS}><c:chart><c:plotArea><c:layout/><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:strRef><c:f>S!B1</c:f><c:strCache>${pts([c.series])}</c:strCache></c:strRef></c:tx><c:cat><c:strRef><c:f>S!A2</c:f><c:strCache>${pts(c.categories)}</c:strCache></c:strRef></c:cat><c:val><c:numRef><c:f>S!B2</c:f><c:numCache><c:formatCode>General</c:formatCode>${pts(c.values)}</c:numCache></c:numRef></c:val></c:ser><c:axId val="1"/><c:axId val="2"/></c:barChart><c:catAx><c:axId val="1"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>`;
  };

  let charts = 0;
  slides.forEach((s, i) => {
    const n = i + 1;
    const links: [string, string, string][] = [["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"]];
    let id = 2;
    const xml = s.items.map((it): string => {
      switch (it.kind) {
        case "title":
        case "body":
          return placeholder(id++, it.kind, null, it.lines.map(para).join(""));
        case "box":
          return shape(id++, it.at, para(it.text), it.fill);
        case "power":
          return shape(id++, it.at, `<a:p><a:r><a:rPr lang="en-US"/><a:t>${esc(it.base)}</a:t></a:r><a:r><a:rPr lang="en-US" baseline="30000"/><a:t>${esc(it.exponent)}</a:t></a:r></a:p>`);
        case "fraction":
          // PowerPoint wraps the whole shape like this, with a picture for programs that can't do maths.
          return `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" Requires="a14">${shape(id++, it.at,
            `<a:p><a14:m><m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:f><m:num><m:r><m:t>${esc(it.over)}</m:t></m:r></m:num><m:den><m:r><m:t>${esc(it.under)}</m:t></m:r></m:den></m:f></m:oMath></a14:m></a:p>`)}</mc:Choice><mc:Fallback>${shape(id++, it.at, para(" "))}</mc:Fallback></mc:AlternateContent>`;
        case "picture":
          links.push(["rIdPic", "image", "../media/image1.png"]);
          return `<p:pic><p:nvPicPr><p:cNvPr id="${id++}" name="Picture" descr="${esc(it.alt)}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdPic"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(it.at)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
        case "table": {
          const [, , w, h] = it.at;
          const cols = it.rows[0].length;
          return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id++}" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xfrm(it.at, "p")}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${`<a:gridCol w="${Math.round((w / cols) * EMU)}"/>`.repeat(cols)}</a:tblGrid>${it.rows
            .map((r) => `<a:tr h="${Math.round((h / it.rows.length) * EMU)}">${r.map((c) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${para(c)}</a:txBody><a:tcPr/></a:tc>`).join("")}</a:tr>`).join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
        }
        case "chart": {
          const c = ++charts;
          add(`ppt/charts/chart${c}.xml`, chartXml(it), "drawingml.chart");
          links.push([`rIdChart${c}`, "chart", `../charts/chart${c}.xml`]);
          return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id++}" name="Chart"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xfrm(it.at, "p")}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rIdChart${c}"/></a:graphicData></a:graphic></p:graphicFrame>`;
        }
        case "group": {
          const xs = it.items.map((g) => g.at);
          const x0 = Math.min(...xs.map((b) => b[0])), y0 = Math.min(...xs.map((b) => b[1]));
          const x1 = Math.max(...xs.map((b) => b[0] + b[2])), y1 = Math.max(...xs.map((b) => b[1] + b[3]));
          const box = `<a:off x="${x0 * EMU}" y="${y0 * EMU}"/><a:ext cx="${(x1 - x0) * EMU}" cy="${(y1 - y0) * EMU}"/>`;
          return `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id++}" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm>${box}${box.replace("a:off", "a:chOff").replace("a:ext", "a:chExt")}</a:xfrm></p:grpSpPr>${it.items.map((g) => shape(id++, g.at, para(g.text), "accent2")).join("")}</p:grpSp>`;
        }
      }
    }).join("");
    if (s.notes !== undefined) {
      links.push(["rIdNotes", "notesSlide", `../notesSlides/notesSlide${n}.xml`]);
      add(`ppt/notesSlides/notesSlide${n}.xml`, `<p:notes ${NS}><p:cSld>${tree(`${placeholder(2, "body", null, s.notes.split("\n").map(para).join(""))}${placeholder(3, "sldNum", null, para(String(n)))}`)}</p:cSld></p:notes>`, "presentationml.notesSlide");
      rels(`ppt/notesSlides/_rels/notesSlide${n}.xml.rels`, [["rId1", "slide", `../slides/slide${n}.xml`]]);
    }
    add(`ppt/slides/slide${n}.xml`, `<p:sld ${NS}${s.hidden ? ' show="0"' : ""}><p:cSld>${tree(xml)}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`, "presentationml.slide");
    rels(`ppt/slides/_rels/slide${n}.xml.rels`, links);
  });

  add("ppt/slideLayouts/slideLayout1.xml", `<p:sldLayout ${NS} type="obj"><p:cSld name="Title and content">${tree(
    placeholder(2, "title", [80, 40, 1120, 90], para("Click to edit")) + placeholder(3, "body", [80, 170, 560, 480], para("Click to edit")),
  )}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`, "presentationml.slideLayout");
  rels("ppt/slideLayouts/_rels/slideLayout1.xml.rels", [["rId1", "slideMaster", "../slideMasters/slideMaster1.xml"]]);

  const level = (tag: string, size: number, color: string, bullet: string) =>
    `<p:${tag}><a:lvl1pPr${bullet ? ' marL="342900" indent="-342900"' : ""}>${bullet || "<a:buNone/>"}<a:defRPr sz="${size * 100}"><a:solidFill><a:schemeClr val="${color}"/></a:solidFill><a:latin typeface="${tag === "titleStyle" ? "+mj-lt" : "+mn-lt"}"/></a:defRPr></a:lvl1pPr></p:${tag}>`;
  add("ppt/slideMasters/slideMaster1.xml", `<p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>${tree(
    shape(9, [0, 690, 1280, 30], para("Footer on every slide"), "accent1") + placeholder(2, "title", [80, 40, 1120, 90], para("Title")) + placeholder(3, "body", [80, 170, 1120, 480], para("Text")),
  )}</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles>${
    level("titleStyle", 36, "accent1", "")}${level("bodyStyle", 22, "tx1", '<a:buFont typeface="Arial"/><a:buChar char="•"/>')}<p:otherStyle/></p:txStyles></p:sldMaster>`, "presentationml.slideMaster");
  rels("ppt/slideMasters/_rels/slideMaster1.xml.rels", [["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"], ["rId2", "theme", "../theme/theme1.xml"]]);

  const colors = { dk1: "202124", lt1: "FFFDF7", dk2: "3B3B4F", lt2: "EFEAE0", accent1: "0B6E99", accent2: "F2C14E", accent3: "6B8F71", accent4: "B5495B", accent5: "7E6B8F", accent6: "A37B45", hlink: "0B6E99", folHlink: "7E6B8F" };
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const font = (tag: string, name: string) => `<a:${tag}><a:latin typeface="${name}"/><a:ea typeface=""/><a:cs typeface=""/></a:${tag}>`;
  add("ppt/theme/theme1.xml", `<a:theme ${NS} name="Fixture"><a:themeElements><a:clrScheme name="Fixture">${Object.entries(colors)
    .map(([k, v]) => `<a:${k}><a:srgbClr val="${v}"/></a:${k}>`).join("")}</a:clrScheme><a:fontScheme name="Fixture">${font("majorFont", "Georgia")}${font("minorFont", "Arial")}</a:fontScheme><a:fmtScheme name="Fixture"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${`<a:ln w="9525">${fill}</a:ln>`.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${"<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`, "theme");

  add("ppt/presentation.xml", `<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rIdM"/></p:sldMasterIdLst><p:sldIdLst>${slides
    .map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join("")}</p:sldIdLst><p:sldSz cx="${width * EMU}" cy="${height * EMU}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, "presentationml.presentation.main");
  rels("ppt/_rels/presentation.xml.rels", [["rIdM", "slideMaster", "slideMasters/slideMaster1.xml"], ...slides.map((_, i): [string, string, string] => [`rId${i + 1}`, "slide", `slides/slide${i + 1}.xml`])]);
  rels("_rels/.rels", [["rId1", "officeDocument", "ppt/presentation.xml"]]);
  zip.file("ppt/media/image1.png", PNG);
  zip.file("[Content_Types].xml", `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${types.join("")}</Types>`);
  for (const [name, data] of Object.entries(opts.extra ?? {})) zip.file(name, data);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
