import { crc32 } from "node:zlib";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import type { Cell, ReportTable } from "../shared/reports.ts";

const table = (r: ReportTable): Cell[][] => [r.head, ...r.rows, ...r.total ? [r.total] : []];

export function toCsv(r: ReportTable) {
  // A leading =, +, - or @ in text would run as a formula when the file is opened.
  const cell = (c: Cell) => typeof c === "number" ? String(c) : /[",\r\n]|^[=+\-@\t]/.test(c) ? '"' + (/^[=+\-@\t]/.test(c) ? "'" : "") + c.replace(/"/g, '""') + '"' : c;
  return "\uFEFF" + table(r).map(row => row.map(cell).join(",")).join("\r\n") + "\r\n";
}

const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[<>&"]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]!);
/** A one-sheet Excel workbook. Numbers stay numbers and text is never read as a formula. */
export function toXlsx(r: ReportTable) {
  const row = (cells: Cell[], style = 0) => "<row>" + cells.map(c => typeof c === "number" ? `<c s="${style}"><v>${c}</v></c>` : `<c s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(c)}</t></is></c>`).join("") + "</row>";
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const files: [string, string][] = [
    ["[Content_Types].xml", head + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ["_rels/.rels", head + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", head + `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Report" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", head + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", head + `<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`],
    ["xl/worksheets/sheet1.xml", head + `<worksheet xmlns="${main}"><cols><col min="1" max="${r.head.length}" width="20" customWidth="1"/></cols><sheetData>${row([r.title], 1)}${row([r.period])}${row(r.head, 1)}${r.rows.map(x => row(x)).join("")}${r.total ? row(r.total, 1) : ""}</sheetData></worksheet>`],
  ];
  // A zip archive with stored (uncompressed) entries.
  const parts: Buffer[] = [], index: Buffer[] = [];
  let offset = 0;
  for (const [name, body] of files) {
    const data = Buffer.from(body), path = Buffer.from(name), local = Buffer.alloc(30), central = Buffer.alloc(46), crc = crc32(data);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x21, 12); local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(path.length, 26);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x21, 14); central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(path.length, 28); central.writeUInt32LE(offset, 42);
    parts.push(local, path, data); index.push(central, path);
    offset += 30 + path.length + data.length;
  }
  const directory = Buffer.concat(index), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

export async function toPdf(r: ReportTable, organisation: string) {
  const pdf = await PDFDocument.create(), normal = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  // The built-in PDF font covers Western letters only.
  const known = new Set(normal.getCharacterSet()), safe = (s: string) => [...s].map(c => known.has(c.codePointAt(0)!) ? c : "?").join("");
  const width = 842, height = 595, margin = 36, size = 9, span = width - margin * 2;
  const show = (c: Cell) => typeof c === "number" ? c.toLocaleString("en-GB", { maximumFractionDigits: 3 }) : c;
  const natural = r.head.map((_, i) => Math.min(240, 12 + Math.max(...table(r).map(row => bold.widthOfTextAtSize(safe(show(row[i] ?? "")), size)))));
  const scale = Math.min(1, span / natural.reduce((n, w) => n + w, 0)), widths = natural.map(w => w * scale);
  const numeric = r.head.map((_, i) => r.rows.length > 0 && r.rows.every(row => typeof row[i] === "number"));
  let page = pdf.addPage([width, height]), y = height - margin;
  const write = (value: string, x: number, font: PDFFont, max: number, at = size, right = false) => {
    let s = safe(value);
    if (font.widthOfTextAtSize(s, at) > max) { while (s && font.widthOfTextAtSize(s + "...", at) > max) s = s.slice(0, -1); s += "..."; }
    page.drawText(s, { x: right ? x + max - font.widthOfTextAtSize(s, at) : x, y, size: at, font, color: rgb(.1, .18, .3) });
  };
  const line = (cells: Cell[], font: PDFFont) => {
    let x = margin;
    cells.forEach((c, i) => { write(show(c), x, font, widths[i] - 8, size, numeric[i]); x += widths[i]; });
    page.drawLine({ start: { x: margin, y: y - 4 }, end: { x: width - margin, y: y - 4 }, thickness: .4, color: rgb(.8, .85, .9) });
    y -= 16;
  };
  write(r.title, margin, bold, span, 16); y -= 16;
  write(organisation + " · " + r.period, margin, normal, span); y -= 24;
  line(r.head, bold);
  for (const row of r.rows) { if (y < margin + 16) { page = pdf.addPage([width, height]); y = height - margin; line(r.head, bold); } line(row, normal); }
  if (r.total) line(r.total, bold);
  return Buffer.from(await pdf.save());
}
