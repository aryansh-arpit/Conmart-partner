"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

export type CategoryItem = {
  id: number;
  parentId: number | null;
  name: string;
  slug: string;
  sort: number;
  gst: number;
  enabled: number;
  imageUrl: string | null;
  description: string;
  productCount: number;
};

export type CategoryDraft = { mode: "edit"; category: CategoryItem } | { mode: "add"; parentId: number | null };

type SaveAction = (formData: FormData) => void | Promise<void>;

type CategoryNode = CategoryItem & { depth: number; children: CategoryNode[] };

const field = "h-11 w-full rounded-lg border border-line bg-white px-3 text-base";

function gstLabel(bps: number): string {
  const percent = bps / 100;
  if (!Number.isFinite(percent)) return "0%";
  const rounded = Math.round(percent * 100) / 100;
  return `${rounded}%`;
}

function buildTree(rows: CategoryItem[]): CategoryNode[] {
  const nodes = new Map<number, CategoryNode>();
  for (const row of rows) nodes.set(row.id, { ...row, depth: 0, children: [] });
  const roots: CategoryNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId != null ? nodes.get(node.parentId) : undefined;
    if (parent && parent.id !== node.id) parent.children.push(node);
    else roots.push(node);
  }
  const sortNodes = (list: CategoryNode[], depth: number) => {
    list.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
    for (const node of list) {
      node.depth = depth;
      sortNodes(node.children, depth + 1);
    }
  };
  sortNodes(roots, 0);
  return roots;
}

function flattenTree(nodes: CategoryNode[]): CategoryNode[] {
  const out: CategoryNode[] = [];
  const walk = (list: CategoryNode[]) => {
    for (const node of list) {
      out.push(node);
      walk(node.children);
    }
  };
  walk(nodes);
  return out;
}

function descendantSet(rows: CategoryItem[], root: number): Set<number> {
  const children = new Map<number, number[]>();
  for (const row of rows) {
    if (row.parentId == null) continue;
    const list = children.get(row.parentId) || [];
    list.push(row.id);
    children.set(row.parentId, list);
  }
  const out = new Set<number>();
  const stack = [root];
  while (stack.length) {
    const id = stack.pop();
    if (id == null || out.has(id)) continue;
    out.add(id);
    for (const child of children.get(id) || []) stack.push(child);
  }
  return out;
}

function parentIdsWithChildren(rows: CategoryItem[]): number[] {
  const ids = new Set<number>();
  for (const row of rows) if (row.parentId != null) ids.add(row.parentId);
  return [...ids];
}

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button className="h-11 flex-1 rounded-lg bg-navy text-sm font-semibold text-white disabled:opacity-60" disabled={pending}>
      {pending ? "Saving…" : label}
    </button>
  );
}

export function CategoryEditor({ categories, draft, action, onClose }: { categories: CategoryItem[]; draft: CategoryDraft; action: SaveAction; onClose: () => void }) {
  const nameRef = useRef<HTMLInputElement>(null);
  const category = draft.mode === "edit" ? draft.category : undefined;
  const parentValue = draft.mode === "edit" ? category?.parentId ?? "" : draft.parentId ?? "";
  const options = useMemo(() => {
    const blocked = draft.mode === "edit" ? descendantSet(categories, draft.category.id) : new Set<number>();
    return flattenTree(buildTree(categories)).filter((row) => !blocked.has(row.id));
  }, [categories, draft]);
  const parentName = draft.mode === "add" && draft.parentId != null ? categories.find((row) => row.id === draft.parentId)?.name : undefined;

  useEffect(() => {
    nameRef.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="category-editor-title"
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-4 shadow-xl sm:p-5"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <form key={category ? `edit-${category.id}` : `add-${parentValue}`} action={action} autoComplete="off" className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <h2 id="category-editor-title" className="text-xl font-extrabold">{category ? "Edit category" : parentName ? "Add sub-category" : "Add category"}</h2>
            {category ? <p className="mt-1 text-sm text-steel">{category.name}</p> : parentName ? <p className="mt-1 text-sm text-steel">Under {parentName}</p> : null}
          </div>
          {category ? <input type="hidden" name="id" value={category.id} /> : null}
          <label className="grid gap-1 text-sm font-semibold">
            Name
            <input ref={nameRef} name="name" required defaultValue={category?.name || ""} className={field} />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Slug
            <input name="slug" defaultValue={category?.slug || ""} placeholder="Optional" className={field} />
          </label>
          <label className="grid gap-1 text-sm font-semibold sm:col-span-2">
            Parent
            <select name="parent_id" defaultValue={String(parentValue)} className={field}>
              <option value="">No parent</option>
              {options.map((row) => (
                <option key={row.id} value={row.id}>
                  {"— ".repeat(row.depth)}
                  {row.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            Sort
            <input name="sort" type="number" defaultValue={category?.sort ?? 0} className={field} />
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            GST %
            <input name="gst_rate" type="number" step="0.01" defaultValue={category ? category.gst / 100 : 18} className={field} />
          </label>
          <label className="grid gap-1 text-sm font-semibold sm:col-span-2">
            Description
            <textarea name="description" defaultValue={category?.description || ""} rows={3} className="w-full rounded-lg border border-line px-3 py-2 text-base" />
          </label>
          <label className="grid gap-1 text-sm font-semibold sm:col-span-2">
            Image URL
            <input name="image_url" defaultValue={category?.imageUrl || ""} placeholder="https:// or /uploads/" className={field} />
          </label>
          <label className="grid gap-1 text-sm font-semibold sm:col-span-2">
            Image file
            <input name="file" type="file" accept="image/jpeg,image/png,image/webp" className="text-sm" />
          </label>
          {category?.imageUrl ? <img src={category.imageUrl} alt="" className="h-16 w-16 rounded-lg object-cover" /> : null}
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" name="enabled" defaultChecked={category ? Boolean(category.enabled) : true} /> Enabled
          </label>
          {category ? (
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" name="apply_gst" /> Apply GST to products
            </label>
          ) : null}
          <div className="flex gap-2 sm:col-span-2">
            <button type="button" className="h-11 flex-1 rounded-lg border border-line text-sm font-semibold" onClick={onClose}>
              Cancel
            </button>
            <SubmitButton label={category ? "Save" : "Add"} />
          </div>
        </form>
      </div>
    </div>
  );
}

function CategoryBranch({
  node,
  openIds,
  onToggle,
  onEdit,
  onAdd,
}: {
  node: CategoryNode;
  openIds: Set<number>;
  onToggle: (id: number) => void;
  onEdit: (category: CategoryItem) => void;
  onAdd: (parentId: number) => void;
}) {
  const hasKids = node.children.length > 0;
  const open = hasKids && openIds.has(node.id);
  return (
    <>
      <tr>
        <td>
          {hasKids ? (
            <button type="button" aria-expanded={open} aria-label={`${open ? "Collapse" : "Expand"} ${node.name}`} onClick={() => onToggle(node.id)}>
              {open ? "▾" : "▸"}
            </button>
          ) : null}
        </td>
        <td style={node.depth ? { paddingLeft: 8 + node.depth * 16 } : undefined}>
          {node.imageUrl ? <img src={node.imageUrl} alt="" width={36} height={36} loading="lazy" /> : <span className="cm-ph">{node.name.slice(0, 1).toUpperCase()}</span>}
          {node.name}
          {hasKids ? <span className="cm-sub">{` ${node.children.length} sub`}</span> : null}
        </td>
        <td>{node.productCount}</td>
        <td>{gstLabel(node.gst)}</td>
        <td>{node.sort}</td>
        <td>
          <span className={node.enabled ? "cm-cat-on" : "cm-cat-off"}>{node.enabled ? "On" : "Off"}</span>
        </td>
        <td>
          <button type="button" onClick={() => onEdit(node)}>
            Edit
          </button>
          <button type="button" onClick={() => onAdd(node.id)}>
            Add sub
          </button>
        </td>
      </tr>
      {open ? node.children.map((child) => <CategoryBranch key={child.id} node={child} openIds={openIds} onToggle={onToggle} onEdit={onEdit} onAdd={onAdd} />) : null}
    </>
  );
}

export function CategoryManager({ categories, action }: { categories: CategoryItem[]; action: SaveAction }) {
  const tree = useMemo(() => buildTree(categories), [categories]);
  const groupIds = useMemo(() => parentIdsWithChildren(categories), [categories]);
  const [openIds, setOpenIds] = useState<Set<number>>(() => new Set());
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<CategoryDraft | null>(null);
  const needle = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!needle) return [];
    return categories
      .filter((row) => row.name.toLowerCase().includes(needle) || row.slug.toLowerCase().includes(needle))
      .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  }, [categories, needle]);
  const byId = useMemo(() => new Map(categories.map((row) => [row.id, row])), [categories]);

  function crumb(row: CategoryItem): string {
    const names = [row.name];
    const seen = new Set<number>([row.id]);
    let parent = row.parentId;
    while (parent != null && !seen.has(parent)) {
      seen.add(parent);
      const node = byId.get(parent);
      if (!node) break;
      names.push(node.name);
      parent = node.parentId;
    }
    return names.reverse().join(" / ");
  }

  function toggle(id: number) {
    setOpenIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const close = () => setDraft(null);
  const onAdd = (parentId: number) => setDraft({ mode: "add", parentId });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search categories"
          aria-label="Search categories"
          className="h-11 min-w-[12rem] flex-1 rounded-lg border border-line bg-white px-3 text-base"
        />
        <button type="button" className="h-11 rounded-lg border border-line bg-white px-3 text-sm font-semibold" onClick={() => setOpenIds(new Set(groupIds))}>
          Expand
        </button>
        <button type="button" className="h-11 rounded-lg border border-line bg-white px-3 text-sm font-semibold" onClick={() => setOpenIds(new Set())}>
          Collapse
        </button>
        <button type="button" className="h-11 rounded-lg bg-navy px-3 text-sm font-semibold text-white" onClick={() => setDraft({ mode: "add", parentId: null })}>
          Add category
        </button>
      </div>
      <p className="text-sm text-steel">{needle ? `${matches.length} of ${categories.length} categories` : `${categories.length} categories`}</p>
      <div className="cm-cat-scroll">
        <table className="cm-cats">
          <thead>
            <tr>
              <th />
              <th>Category</th>
              <th>Products</th>
              <th>GST</th>
              <th>Sort</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {needle ? (
              matches.length ? (
                matches.map((row) => (
                  <CategoryBranch
                    key={row.id}
                    node={{ ...row, depth: 0, children: [], name: crumb(row) }}
                    openIds={openIds}
                    onToggle={toggle}
                    onEdit={() => setDraft({ mode: "edit", category: row })}
                    onAdd={onAdd}
                  />
                ))
              ) : (
                <tr>
                  <td colSpan={7}>No categories match.</td>
                </tr>
              )
            ) : tree.length ? (
              tree.map((node) => <CategoryBranch key={node.id} node={node} openIds={openIds} onToggle={toggle} onEdit={(category) => setDraft({ mode: "edit", category })} onAdd={onAdd} />)
            ) : (
              <tr>
                <td colSpan={7}>No categories yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {draft ? <CategoryEditor categories={categories} draft={draft} action={action} onClose={close} /> : null}
    </div>
  );
}
