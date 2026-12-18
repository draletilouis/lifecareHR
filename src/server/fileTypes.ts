import path from "node:path";

/** Works out the real file type from its first bytes; the name and the browser's claim are not trusted. */
export function sniffType(buf: Buffer, fileName: string): { contentType: string; ext: string } | undefined {
  const head = buf.subarray(0, 8);
  if (head.subarray(0, 5).toString("latin1") === "%PDF-") return { contentType: "application/pdf", ext: "pdf" };
  if (head[0] === 0x89 && head.subarray(1, 4).toString("latin1") === "PNG") return { contentType: "image/png", ext: "png" };
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { contentType: "image/jpeg", ext: "jpg" };
  const isZip = head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
  if (isZip && /\.docx$/i.test(fileName) && buf.includes(Buffer.from("word/"))) {
    return { contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx" };
  }
  return undefined;
}

export function cleanFileName(name: string, ext: string) {
  const base = path.basename(name.replace(/\\/g, "/"))
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, "")
    .trim()
    .slice(0, 150);
  const stem = base.replace(/\.[^.]*$/, "") || "file";
  return `${stem}.${ext}`;
}
