import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { CategoryEditor, CategoryManager, type CategoryItem } from "../src/app/admin/(panel)/categories/category-manager";

function sampleCategories(count = 309): CategoryItem[] {
  const parents = 28;
  const rows: CategoryItem[] = [];
  for (let id = 1; id <= count; id += 1) {
    const parentId = id <= parents ? null : ((id - parents - 1) % parents) + 1;
    rows.push({
      id,
      parentId,
      name: parentId ? `Sub material ${id}` : `Category ${id}`,
      slug: `cat-${id}`,
      sort: id % 7,
      gst: id % 5 === 0 ? 500 : 1800,
      enabled: id % 11 === 0 ? 0 : 1,
      imageUrl: id % 2 === 0 ? `/uploads/categories/cat-${id}.jpg` : null,
      description: `Materials group ${id} for site work and billing`,
      productCount: id % 4,
    });
  }
  return rows;
}

test("admin categories list renders 309 rows once, with no repeated parent selects", () => {
  const rows = sampleCategories();
  const html = renderToString(createElement(CategoryManager, { categories: rows, action: () => undefined }));
  const bytes = Buffer.byteLength(html);
  const roots = rows.filter((row) => row.parentId == null);
  assert.ok(bytes < 40_000, `category list html is ${bytes} bytes`);
  assert.equal((html.match(/<form\b/g) || []).length, 0);
  assert.equal((html.match(/<select\b/g) || []).length, 0);
  assert.equal((html.match(/<option\b/g) || []).length, 0);
  assert.equal((html.match(/\bEdit</g) || []).length, roots.length);
  assert.match(html, /Category 1/);
  assert.equal(html.includes("Sub material 29"), false);
  assert.match(html, /10 sub|11 sub/);
  assert.match(html, />18%<\/td>/);
  assert.match(html, />5%<\/td>/);
  assert.match(html, /<th>Products<\/th>/);
  assert.match(html, /<th>GST<\/th>/);
  assert.match(html, /<th>Sort<\/th>/);
  assert.match(html, /<th>Status<\/th>/);
  assert.match(html, /cm-cat-on/);
  assert.match(html, /cm-cat-off/);
  assert.match(html, /\/uploads\/categories\/cat-2\.jpg/);

  const leaf = rows[rows.length - 1];
  const editor = renderToString(createElement(CategoryEditor, { categories: rows, draft: { mode: "edit", category: leaf }, action: () => undefined, onClose: () => undefined }));
  assert.equal((editor.match(/<form\b/g) || []).length, 1);
  assert.equal((editor.match(/<select\b/g) || []).length, 1);
  assert.equal((editor.match(/<option\b/g) || []).length, rows.length);
  assert.match(editor, /name="parent_id"/);
  assert.match(editor, /name="apply_gst"/);
  assert.match(editor, /name="file"/);
  assert.match(editor, /name="gst_rate"/);
  assert.match(editor, /Apply GST to products/);

  const parent = rows[0];
  const parentEditor = renderToString(createElement(CategoryEditor, { categories: rows, draft: { mode: "edit", category: parent }, action: () => undefined, onClose: () => undefined }));
  assert.equal((parentEditor.match(/<select\b/g) || []).length, 1);
  assert.equal(parentEditor.includes("Sub material 29<"), false);
  assert.match(parentEditor, /No parent/);

  const page = fs.readFileSync(path.join(process.cwd(), "src/app/admin/(panel)/categories/page.tsx"), "utf8");
  const manager = fs.readFileSync(path.join(process.cwd(), "src/app/admin/(panel)/categories/category-manager.tsx"), "utf8");
  assert.equal(page.includes("<select"), false);
  assert.equal(page.includes("<option"), false);
  assert.equal((manager.match(/<select\b/g) || []).length, 1);
});
