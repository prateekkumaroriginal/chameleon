// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { buildPageOutline, handlePageRequest, readElementStyles } from "@/lib/page-inspect";
import type { OutlineNode, PageOutline, PageStyles } from "@/lib/page-inspect";

const SECRETS = [
  "typed-into-text-input",
  "attribute-value-of-input",
  "typed-into-textarea",
  "textarea-default-text",
  "chosen-select-option",
  "hunter2-password",
  "csrf-hidden-token",
  "SECRET_SCRIPT_BODY",
  "SECRET_STYLE_BODY",
  "data-attribute-secret",
  "title-attribute-secret",
  "https://link.example/secret-href",
  "placeholder-secret",
];

const FIXTURE = `
  <header id="top" class="site-header sticky" role="banner" aria-label="Site header" data-user="data-attribute-secret" title="title-attribute-secret">
    <h1 class="brand">Example   Docs</h1>
    <a href="https://link.example/secret-href" class="nav-link">Guide</a>
  </header>
  <main id="content">
    <p class="lead">${"Long text ".repeat(20)}</p>
    <form id="login" class="form">
      <input id="name" class="field" type="text" value="attribute-value-of-input" placeholder="placeholder-secret">
      <input id="pw" class="field" type="password" value="hunter2-password">
      <input id="csrf" type="hidden" name="token" value="csrf-hidden-token">
      <textarea id="bio" class="field">textarea-default-text</textarea>
      <select id="plan" aria-label="Plan"><option>basic</option><option selected>chosen-select-option</option></select>
      <button type="submit" class="btn primary">Sign in</button>
    </form>
    <script>window.x = "SECRET_SCRIPT_BODY"</script>
    <style>.SECRET_STYLE_BODY { color: red }</style>
    <svg class="icon"><text>inside svg</text></svg>
  </main>
`;

function setupPage() {
  document.title = "Example page";
  document.body.innerHTML = FIXTURE;
  (document.getElementById("name") as HTMLInputElement).value = "typed-into-text-input";
  (document.getElementById("bio") as HTMLTextAreaElement).value = "typed-into-textarea";
}

function find(node: OutlineNode, id: string): OutlineNode | undefined {
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return undefined;
}

beforeEach(setupPage);

describe("buildPageOutline", () => {
  it("never returns form values, password or hidden inputs, script or style contents, or other attributes", () => {
    const response = handlePageRequest({ kind: "outline", depth: 6 });
    const json = JSON.stringify(response);
    for (const secret of SECRETS) expect(json).not.toContain(secret);
    expect(json).not.toMatch(/"(href|type|value|name|placeholder|data-user)":/);

    expect(response.ok).toBe(true);
    if (!response.ok) return;
    expect(response.title).toBe("Example page");
    const { outline } = response.result as PageOutline;
    expect(find(outline, "pw")).toBeUndefined();
    expect(find(outline, "csrf")).toBeUndefined();
    expect(json).not.toMatch(/"tag":"(script|style)"/);
    expect(find(outline, "name")).toEqual({ tag: "input", id: "name", classes: ["field"] });
    expect(find(outline, "bio")).toEqual({ tag: "textarea", id: "bio", classes: ["field"] });
    expect(find(outline, "plan")).toEqual({ tag: "select", id: "plan", ariaLabel: "Plan" });
  });

  it("keeps id, class, role, aria-label and short own text", () => {
    const { outline } = buildPageOutline(document.body, 6);
    expect(find(outline, "top")).toMatchObject({
      tag: "header", id: "top", classes: ["site-header", "sticky"], role: "banner", ariaLabel: "Site header",
      children: [{ tag: "h1", classes: ["brand"], text: "Example Docs" }, { tag: "a", classes: ["nav-link"], text: "Guide" }],
    });
    const lead = find(outline, "content")!.children![0];
    expect(lead.text!.length).toBe(80);
    expect(lead.text!.endsWith("…")).toBe(true);
    expect(find(outline, "content")!.children!.at(-1)).toEqual({ tag: "svg", classes: ["icon"] });
  });

  it("stops at the depth limit and reports the children left out", () => {
    const { outline } = buildPageOutline(document.body, 1);
    expect(find(outline, "content")).toEqual({ tag: "main", id: "content", hiddenChildren: 3 });
  });

  it("cuts the result short at the size limit and says so", () => {
    document.body.innerHTML = `<ul>${"<li class='item'>entry</li>".repeat(2000)}</ul>`;
    const result = buildPageOutline(document.body, 6, 4096);
    expect(result.truncated).toBe(true);
    expect(JSON.stringify(result.outline).length).toBeLessThan(4096);
    expect(result.outline.children![0].hiddenChildren).toBeGreaterThan(0);
    expect(buildPageOutline(document.body, 6).truncated).toBe(false);
  });

  it("outlines a selected element and reports bad selectors", () => {
    const form = handlePageRequest({ kind: "outline", selector: "#login", depth: 6 });
    expect(form.ok && (form.result as PageOutline).outline.id).toBe("login");
    expect(handlePageRequest({ kind: "outline", selector: "#missing", depth: 6 })).toMatchObject({ ok: false, error: expect.stringMatching(/No element matches/) });
    expect(handlePageRequest({ kind: "outline", selector: "[[", depth: 6 })).toMatchObject({ ok: false, error: expect.stringMatching(/not valid CSS/) });
  });
});

describe("readElementStyles", () => {
  it("reads computed styles for the first matches, without form values", () => {
    const style = document.createElement("style");
    style.textContent = ".field { color: rgb(255, 0, 0); }";
    document.head.appendChild(style);
    const result = readElementStyles(document, ".field", ["color"], 2);
    expect(result).toMatchObject({ matched: 3, truncated: false });
    expect(result.elements).toEqual([
      { tag: "input", id: "name", classes: ["field"], styles: { color: "rgb(255, 0, 0)" } },
      { tag: "input", id: "pw", classes: ["field"], styles: { color: "rgb(255, 0, 0)" } },
    ]);
    const all = handlePageRequest({ kind: "styles", selector: "input, textarea", limit: 10 });
    const json = JSON.stringify(all);
    for (const secret of SECRETS) expect(json).not.toContain(secret);
    expect(all.ok && Object.keys((all.result as PageStyles).elements[0].styles)).toContain("background-color");
    style.remove();
  });
});
