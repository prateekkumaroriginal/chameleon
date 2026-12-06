// Reads the page for the MCP page tools. Runs in the content script.
// Never returns form values, password or hidden inputs, script or style contents, or attributes
// other than id, class, role and aria-label.
import {
  MCP_DEFAULT_STYLE_PROPERTIES,
  MCP_PAGE_RESULT_LIMIT_BYTES,
  MCP_PAGE_TEXT_LIMIT,
  MCP_STYLE_VALUE_LIMIT,
} from "@/config";

export type PageRequest =
  | { kind: "outline"; selector?: string; depth: number }
  | { kind: "styles"; selector: string; properties?: string[]; limit: number };

export type OutlineNode = {
  tag: string;
  id?: string;
  classes?: string[];
  role?: string;
  ariaLabel?: string;
  text?: string;
  /** Child elements left out because the depth limit was reached. */
  hiddenChildren?: number;
  children?: OutlineNode[];
};

export type PageOutline = { outline: OutlineNode; nodes: number; truncated: boolean };

export type ElementStyles = {
  tag: string;
  id?: string;
  classes?: string[];
  styles: Record<string, string>;
};

export type PageStyles = { matched: number; elements: ElementStyles[]; truncated: boolean };

export type PageResponse =
  | { ok: true; url: string; title: string; result: PageOutline | PageStyles }
  | { ok: false; error: string };

/** Elements whose contents are never read. */
const SKIPPED_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "LINK", "META"]);
/** Form fields: their structure is shown, never their value or text. */
const FIELD_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT", "OPTION", "OPTGROUP", "DATALIST"]);
/** Elements shown without their children. */
const LEAF_TAGS = new Set(["SVG", "MATH", "IFRAME", "CANVAS", "VIDEO", "AUDIO", "OBJECT", "EMBED"]);

const byteLength = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

function isLeftOut(element: Element): boolean {
  const tag = element.tagName.toUpperCase();
  if (SKIPPED_TAGS.has(tag)) return true;
  if (tag === "INPUT") {
    const type = (element.getAttribute("type") ?? "").trim().toLowerCase();
    return type === "password" || type === "hidden";
  }
  return false;
}

function clip(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

/** The element's own text, without its descendants' text, collapsed and capped. */
function ownText(element: Element): string | undefined {
  if (FIELD_TAGS.has(element.tagName.toUpperCase())) return undefined;
  let text = "";
  for (const node of element.childNodes) {
    if (node.nodeType === 3) text += ` ${node.textContent ?? ""}`;
  }
  const collapsed = text.replace(/\s+/g, " ").trim();
  return collapsed ? clip(collapsed, MCP_PAGE_TEXT_LIMIT) : undefined;
}

function describe(element: Element): Omit<OutlineNode, "children" | "hiddenChildren"> {
  const node: OutlineNode = { tag: element.tagName.toLowerCase() };
  const id = element.getAttribute("id");
  if (id) node.id = clip(id, MCP_PAGE_TEXT_LIMIT);
  const classes = [...element.classList].map((name) => clip(name, MCP_PAGE_TEXT_LIMIT));
  if (classes.length) node.classes = classes;
  const role = element.getAttribute("role");
  if (role) node.role = clip(role, MCP_PAGE_TEXT_LIMIT);
  const label = element.getAttribute("aria-label");
  if (label) node.ariaLabel = clip(label, MCP_PAGE_TEXT_LIMIT);
  return node;
}

function visibleChildren(element: Element): Element[] {
  const tag = element.tagName.toUpperCase();
  if (FIELD_TAGS.has(tag) || LEAF_TAGS.has(tag)) return [];
  return [...element.children].filter((child) => !isLeftOut(child));
}

/**
 * Builds an outline of `root` down to `depth` levels below it. Stops adding nodes once the
 * result would pass the size limit, and says so with `truncated`.
 */
export function buildPageOutline(
  root: Element,
  depth: number,
  limitBytes = MCP_PAGE_RESULT_LIMIT_BYTES
): PageOutline {
  let used = 0;
  let nodes = 0;
  let truncated = false;

  const visit = (element: Element, level: number): OutlineNode | null => {
    const node: OutlineNode = describe(element);
    const text = ownText(element);
    if (text) node.text = text;
    const size = byteLength(node) + 16;
    if (used + size > limitBytes) {
      truncated = true;
      return null;
    }
    used += size;
    nodes++;
    const children = visibleChildren(element);
    if (!children.length) return node;
    if (level >= depth) {
      node.hiddenChildren = children.length;
      return node;
    }
    const kept: OutlineNode[] = [];
    for (const child of children) {
      if (truncated) break;
      const childNode = visit(child, level + 1);
      if (childNode) kept.push(childNode);
    }
    if (kept.length) node.children = kept;
    if (kept.length < children.length) node.hiddenChildren = children.length - kept.length;
    return node;
  };

  if (isLeftOut(root)) {
    return { outline: { tag: root.tagName.toLowerCase() }, nodes: 1, truncated: false };
  }
  const outline = visit(root, 0) ?? { tag: root.tagName.toLowerCase() };
  return { outline, nodes, truncated };
}

/** Reads computed styles for the first `limit` elements matching `selector`. */
export function readElementStyles(
  doc: Document,
  selector: string,
  properties: string[] | undefined,
  limit: number,
  limitBytes = MCP_PAGE_RESULT_LIMIT_BYTES
): PageStyles {
  const matches = [...doc.querySelectorAll(selector)];
  const names = properties?.length ? properties : MCP_DEFAULT_STYLE_PROPERTIES;
  const view = doc.defaultView;
  const elements: ElementStyles[] = [];
  let used = 0;
  let truncated = false;
  for (const element of matches.slice(0, limit)) {
    const computed = view?.getComputedStyle(element);
    const styles: Record<string, string> = {};
    for (const name of names) {
      const property = name.trim();
      if (!property) continue;
      styles[property] = clip((computed?.getPropertyValue(property) ?? "").trim(), MCP_STYLE_VALUE_LIMIT);
    }
    const { tag, id, classes } = describe(element);
    const entry: ElementStyles = { tag, ...(id ? { id } : {}), ...(classes ? { classes } : {}), styles };
    const size = byteLength(entry);
    if (used + size > limitBytes) {
      truncated = true;
      break;
    }
    used += size;
    elements.push(entry);
  }
  return { matched: matches.length, elements, truncated };
}

/** Handles a page request in the content script. Selector errors come back as messages. */
export function handlePageRequest(request: PageRequest, doc: Document = document): PageResponse {
  const meta = { url: doc.location?.href ?? "", title: clip(doc.title, 200) };
  try {
    if (request.kind === "outline") {
      const root = request.selector ? doc.querySelector(request.selector) : doc.body ?? doc.documentElement;
      if (!root) return { ok: false, error: `No element matches the selector ${request.selector}. Try a broader selector, or omit it to read the whole page.` };
      return { ok: true, ...meta, result: buildPageOutline(root, request.depth) };
    }
    const styles = readElementStyles(doc, request.selector, request.properties, request.limit);
    if (!styles.matched) return { ok: false, error: `No element matches the selector ${request.selector}. Use inspect_page to find a selector.` };
    return { ok: true, ...meta, result: styles };
  } catch (error) {
    if (error instanceof DOMException && error.name === "SyntaxError") {
      return { ok: false, error: `The selector is not valid CSS: ${request.selector}` };
    }
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
