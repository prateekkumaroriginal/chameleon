// Finds the hosts that CSS would load files from. Agent-written CSS may only load from hosts the
// user allowed: a remote url() can track visits or leak attribute values one character at a time.
//
// The scan errs toward finding too much. A small tokenizer reads the CSS the way the browser does
// (escapes, strings, comments), and a looser regex pass over the escape-decoded text backs it up.
// Every host either one finds is reported.

// Two bases, because "https:host" is relative on an https page but absolute on an http one.
const BASES = ["https://chameleon-relative.invalid/", "http://chameleon-relative.invalid/"];
const BASE_HOST = "chameleon-relative.invalid";

const URL_FUNCTIONS = new Set(["url", "src"]);
const isImageSet = (name: string) => name === "image-set" || name === "-webkit-image-set";
const isNewline = (char: string) => char === "\n" || char === "\r" || char === "\f";
const isWhitespace = (char: string) => char === " " || char === "\t" || isNewline(char);
const isNameChar = (char: string) => /[a-zA-Z0-9_-]/.test(char) || char.charCodeAt(0) >= 0x80;

/** Reads the escape at `css[pos]` (a backslash). Returns the character and the position after it. */
function readEscape(css: string, pos: number): [string, number] {
  const hex = /^[0-9a-fA-F]{1,6}/.exec(css.slice(pos + 1, pos + 7));
  if (!hex) return pos + 1 < css.length ? [css[pos + 1], pos + 2] : ["�", pos + 1];
  const code = parseInt(hex[0], 16);
  let next = pos + 1 + hex[0].length;
  if (css[next] === "\r" && css[next + 1] === "\n") next += 2;
  else if (next < css.length && isWhitespace(css[next])) next++;
  const valid = code !== 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
  return [valid ? String.fromCodePoint(code) : "�", next];
}

/** Decodes CSS escapes: \hex (1–6 digits, one optional trailing space), \newline and \char. */
export function decodeCssEscapes(css: string): string {
  let out = "";
  for (let pos = 0; pos < css.length;) {
    if (css[pos] !== "\\") { out += css[pos++]; continue; }
    if (isNewline(css[pos + 1] ?? "")) { pos += css[pos + 1] === "\r" && css[pos + 2] === "\n" ? 3 : 2; continue; }
    const [char, next] = readEscape(css, pos);
    out += char;
    pos = next;
  }
  return out;
}

function readName(css: string, pos: number): [string, number] {
  let name = "";
  while (pos < css.length) {
    if (isNameChar(css[pos])) name += css[pos++];
    else if (css[pos] === "\\" && !isNewline(css[pos + 1] ?? "")) {
      const [escaped, next] = readEscape(css, pos);
      name += escaped;
      pos = next;
    } else break;
  }
  return [name, pos];
}

/** Reads a string starting after its opening quote. Returns its decoded value and the position after it. */
function readString(css: string, pos: number, quote: string): [string, number] {
  let value = "";
  while (pos < css.length) {
    const char = css[pos];
    if (char === quote) return [value, pos + 1];
    if (isNewline(char)) return [value, pos];
    if (char === "\\") {
      if (isNewline(css[pos + 1] ?? "")) { pos += css[pos + 1] === "\r" && css[pos + 2] === "\n" ? 3 : 2; continue; }
      const [escaped, next] = readEscape(css, pos);
      value += escaped;
      pos = next;
      continue;
    }
    value += char;
    pos++;
  }
  return [value, pos];
}

/** Reads an unquoted url( ... ) value starting after any leading whitespace. */
function readUnquotedUrl(css: string, pos: number): [string, number] {
  let value = "";
  while (pos < css.length && css[pos] !== ")") {
    if (css[pos] === "\\" && !isNewline(css[pos + 1] ?? "")) {
      const [escaped, next] = readEscape(css, pos);
      value += escaped;
      pos = next;
    } else if (isWhitespace(css[pos])) pos++;
    else value += css[pos++];
  }
  return [value, pos + 1];
}

/** URLs as the browser reads them: url() and src() values, @import strings and strings in image-set(). */
function tokenizeUrls(css: string): string[] {
  const urls: string[] = [];
  const open: string[] = [];
  let afterImport = false;
  let pos = 0;
  while (pos < css.length) {
    const char = css[pos];
    if (char === "/" && css[pos + 1] === "*") {
      const end = css.indexOf("*/", pos + 2);
      pos = end < 0 ? css.length : end + 2;
    } else if (isWhitespace(char)) {
      pos++;
    } else if (char === '"' || char === "'") {
      const [value, next] = readString(css, pos + 1, char);
      if (afterImport || URL_FUNCTIONS.has(open.at(-1) ?? "") || open.some(isImageSet)) urls.push(value);
      afterImport = false;
      pos = next;
    } else if (char === "@") {
      const [name, next] = readName(css, pos + 1);
      afterImport = name.toLowerCase() === "import";
      pos = next;
    } else if (isNameChar(char) || (char === "\\" && !isNewline(css[pos + 1] ?? ""))) {
      const [rawName, next] = readName(css, pos);
      const name = rawName.toLowerCase();
      afterImport = false;
      pos = next;
      if (css[pos] !== "(") continue;
      pos++;
      if (URL_FUNCTIONS.has(name)) {
        let start = pos;
        while (start < css.length && isWhitespace(css[start])) start++;
        if (css[start] !== '"' && css[start] !== "'") {
          const [value, after] = readUnquotedUrl(css, start);
          urls.push(value);
          pos = after;
          continue;
        }
      }
      open.push(name);
    } else {
      if (char === "(") open.push("");
      else if (char === ")") open.pop();
      else afterImport = false;
      pos++;
    }
  }
  return urls;
}

// The backup pass: plain patterns over decoded text.
const URL_FUNCTION = /\b(?:url|src)\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))/gi;
const IMPORT_STRING = /@import\s*(?:"([^"]*)"|'([^']*)')/gi;
const IMAGE_SET = /(?:-webkit-)?image-set\(([^)]*)/gi;
const STRING = /"([^"]*)"|'([^']*)'/g;
const COMMENT = /\/\*[\s\S]*?(?:\*\/|$)/g;

function matchUrls(css: string): string[] {
  const urls: string[] = [];
  for (const match of css.matchAll(URL_FUNCTION)) urls.push(match[1] ?? match[2] ?? match[3] ?? "");
  for (const match of css.matchAll(IMPORT_STRING)) urls.push(match[1] ?? match[2] ?? "");
  for (const match of css.matchAll(IMAGE_SET)) {
    for (const string of match[1].matchAll(STRING)) urls.push(string[1] ?? string[2] ?? "");
  }
  return urls;
}

/** Returns the hostname a URL in CSS would load from, or null for relative, data: and #fragment URLs. */
export function remoteHostOf(raw: string): string | null {
  const value = raw.trim();
  if (!value || value.startsWith("#")) return null;
  for (const base of BASES) {
    let url: URL;
    try { url = new URL(value, base); } catch { continue; }
    if (url.protocol === "data:") return null;
    if (url.hostname === BASE_HOST && (url.protocol === "http:" || url.protocol === "https:")) continue;
    // Schemes without a host, such as blob:, are reported by scheme so they can't slip through.
    return url.hostname || url.protocol;
  }
  return null;
}

/** Every distinct host the CSS could load a file from, lowercased, in the order found. */
export function findRemoteHosts(css: string): string[] {
  const decoded = decodeCssEscapes(css);
  const urls = [...tokenizeUrls(css), ...matchUrls(decoded), ...matchUrls(decoded.replace(COMMENT, " "))];
  const hosts = new Set<string>();
  for (const url of urls) {
    const host = remoteHostOf(url);
    if (host) hosts.add(host.toLowerCase());
  }
  return [...hosts];
}

/** Hosts the CSS loads from that aren't on the allowlist. Matching is exact and ignores case. */
export function findBlockedHosts(css: string, allowedHosts: readonly string[]): string[] {
  const allowed = new Set(allowedHosts.map((host) => host.trim().toLowerCase()));
  return findRemoteHosts(css).filter((host) => !allowed.has(host));
}
