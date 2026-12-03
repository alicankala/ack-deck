const SAFE_HTML_TAGS = new Set([
  "A", "B", "BLOCKQUOTE", "BR", "CAPTION", "CODE", "DIV", "EM", "H1", "H2", "H3", "H4", "H5", "H6",
  "HR", "I", "IMG", "LI", "OL", "P", "PRE", "S", "SPAN", "STRONG", "SUB", "SUP", "TABLE", "TBODY",
  "TD", "TFOOT", "TH", "THEAD", "TR", "U", "UL",
]);
const DROP_HTML_CONTENT = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "SVG", "MATH", "TEMPLATE"]);

/** Keeps document formatting while removing executable markup and unsafe URLs. */
export function sanitizeDocumentHtml(html: string): string {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const output = document.createElement("div");
  const copyNode = (source: Node, parent: Node) => {
    if (source.nodeType === Node.TEXT_NODE) {
      parent.appendChild(document.createTextNode(source.textContent ?? ""));
      return;
    }
    if (!(source instanceof Element)) return;
    if (DROP_HTML_CONTENT.has(source.tagName)) return;
    if (!SAFE_HTML_TAGS.has(source.tagName)) {
      source.childNodes.forEach((child) => copyNode(child, parent));
      return;
    }
    const clean = document.createElement(source.tagName.toLowerCase());
    const allowedAttributes = ["alt", "title", "width", "height", "colspan", "rowspan"];
    for (const name of allowedAttributes) {
      const value = source.getAttribute(name);
      if (value && /^[\p{L}\p{N}\s.,%-]{1,200}$/u.test(value)) clean.setAttribute(name, value);
    }
    if (source.tagName === "A") {
      const href = source.getAttribute("href")?.trim() ?? "";
      if (/^(https?:|mailto:|#)/i.test(href)) {
        clean.setAttribute("href", href);
        clean.setAttribute("rel", "noopener noreferrer");
      }
    }
    if (source.tagName === "IMG") {
      const src = source.getAttribute("src")?.trim() ?? "";
      if (/^data:image\/(?:png|jpeg|gif|webp);base64,[a-z\d+/=]+$/i.test(src)) clean.setAttribute("src", src);
      else return;
    }
    source.childNodes.forEach((child) => copyNode(child, clean));
    parent.appendChild(clean);
  };
  parsed.body.childNodes.forEach((child) => copyNode(child, output));
  return output.innerHTML;
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') {
      if (field.length) throw new Error("CSV içinde beklenmeyen tırnak bulundu.");
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(field);
      field = "";
      if (row.some((value) => value.length > 0) || row.length > 1) rows.push(row);
      row = [];
    } else field += char;
  }
  if (quoted) throw new Error("CSV içindeki tırnaklı alan kapanmamış.");
  row.push(field);
  if (row.some((value) => value.length > 0) || row.length > 1) rows.push(row);
  return rows;
}

export function csvRowsToJson(rows: string[][]): string {
  if (rows.length === 0) return "[]";
  const headers = rows[0].map((header) => header.trim());
  const result = rows.slice(1).map((values) => {
    const record: Record<string, string> = {};
    headers.forEach((header, index) => { record[header] = values[index] ?? ""; });
    return record;
  });
  return JSON.stringify(result, null, 2);
}

export function escapeHtmlText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
