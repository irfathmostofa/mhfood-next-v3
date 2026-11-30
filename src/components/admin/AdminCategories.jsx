"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Plus,
  Pencil,
  Trash2,
  Save,
  Loader2,
  Search,
  Eye,
  EyeOff,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import ImageUploader from "./ImageUploader";
import Modal from "./Modal";
import Pagination from "./Pagination";

const PAGE_SIZES = [10, 25, 50];
const DELETE_CHUNK = 50;

function slugify(str) {
  return str
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-");
}

// How many levels below the top a category sits (0 = top level).
function depthOf(cat, byId) {
  let depth = 0;
  let cur = cat;
  const seen = new Set();
  while (cur?.parent_id && byId.has(cur.parent_id) && !seen.has(cur.id)) {
    seen.add(cur.id);
    cur = byId.get(cur.parent_id);
    depth += 1;
  }
  return depth;
}

export default function AdminCategories() {
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);

  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");

  const [selected, setSelected] = useState(() => new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);

  useEffect(() => {
    loadAll();
  }, []);

  async function loadAll() {
    setLoading(true);
    const { data } = await supabase
      .from("categories")
      .select("*")
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true });
    const list = data || [];
    setCategories(list);
    // Drop selections that no longer exist.
    setSelected((prev) => {
      const ids = new Set(list.map((c) => c.id));
      const next = new Set([...prev].filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
    setLoading(false);
  }

  function showFlash(msg) {
    setFlash(msg);
    setTimeout(() => setFlash(""), 2500);
  }

  function openNew() {
    setError("");
    const nextOrder =
      categories.reduce(
        (max, c) => Math.max(max, Number(c.sort_order) || 0),
        0,
      ) + 1;
    setEditing({
      id: null,
      name: "",
      slug: "",
      image_url: "",
      parent_id: null,
      sort_order: nextOrder,
      is_active: true,
    });
  }

  function openEdit(cat) {
    setError("");
    setEditing({
      id: cat.id,
      name: cat.name,
      slug: cat.slug,
      image_url: cat.image_url || "",
      parent_id: cat.parent_id || null,
      sort_order: cat.sort_order ?? 0,
      is_active: cat.is_active !== false,
    });
  }

  async function saveCategory(e) {
    e.preventDefault();
    if (!editing?.name) return;
    setSaving(true);
    setError("");

    const payload = {
      name: editing.name,
      slug: editing.slug || slugify(editing.name),
      image_url: editing.image_url || null,
      parent_id: editing.parent_id || null,
      sort_order: Number(editing.sort_order) || 0,
      is_active: editing.is_active !== false,
    };

    const { error: saveError } = editing.id
      ? await supabase.from("categories").update(payload).eq("id", editing.id)
      : await supabase.from("categories").insert(payload);

    if (saveError) {
      setError(saveError.message);
      setSaving(false);
      return;
    }

    setEditing(null);
    showFlash(editing.id ? "Category updated." : "Category added.");
    await loadAll();
    setSaving(false);
  }

  async function deleteCategory(id) {
    if (!confirm("Delete this category? Products in it will keep their data."))
      return;
    const { error: deleteError } = await supabase
      .from("categories")
      .delete()
      .eq("id", id);
    if (deleteError) {
      setError(deleteError.message);
      return;
    }
    showFlash("Category deleted.");
    await loadAll();
  }

  async function toggleActive(cat) {
    const { error: updateError } = await supabase
      .from("categories")
      .update({ is_active: !cat.is_active })
      .eq("id", cat.id);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    setCategories((prev) =>
      prev.map((c) =>
        c.id === cat.id ? { ...c, is_active: !cat.is_active } : c,
      ),
    );
  }

  /* ---------------------------- Bulk selection ---------------------------- */

  function toggleOne(id) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function togglePage() {
    setSelected((prev) => {
      const next = new Set(prev);
      const allOnPage = paged.length > 0 && paged.every((c) => next.has(c.id));
      paged.forEach((c) => (allOnPage ? next.delete(c.id) : next.add(c.id)));
      return next;
    });
  }

  function selectAllFiltered() {
    setSelected(new Set(filtered.map((c) => c.id)));
  }

  function clearSelection() {
    setSelected(new Set());
  }

  async function bulkDelete() {
    const ids = [...selected];
    if (ids.length === 0) return;

    const selectedSet = new Set(ids);
    const subLeft = categories.filter(
      (c) =>
        c.parent_id && selectedSet.has(c.parent_id) && !selectedSet.has(c.id),
    ).length;

    let message = `Delete ${ids.length} categor${ids.length === 1 ? "y" : "ies"}? Products in them will keep their data.`;
    if (subLeft > 0) {
      message += `\n\n${subLeft} sub-categor${subLeft === 1 ? "y" : "ies"} you did not select belong to these parents and may be affected.`;
    }
    message += "\n\nThis cannot be undone.";
    if (!confirm(message)) return;

    setBulkDeleting(true);
    setError("");

    // Delete children before parents so parent_id constraints never block it.
    const byId = new Map(categories.map((c) => [c.id, c]));
    const ordered = ids.sort(
      (a, b) => depthOf(byId.get(b), byId) - depthOf(byId.get(a), byId),
    );

    let deleted = 0;
    for (let i = 0; i < ordered.length; i += DELETE_CHUNK) {
      const chunk = ordered.slice(i, i + DELETE_CHUNK);
      const { error: deleteError } = await supabase
        .from("categories")
        .delete()
        .in("id", chunk);
      if (deleteError) {
        setError(
          `Deleted ${deleted} of ${ids.length}. Stopped because: ${deleteError.message}`,
        );
        await loadAll();
        setBulkDeleting(false);
        return;
      }
      deleted += chunk.length;
    }

    setSelected(new Set());
    setPage(1);
    showFlash(`${deleted} categor${deleted === 1 ? "y" : "ies"} deleted.`);
    await loadAll();
    setBulkDeleting(false);
  }

  /* ------------------------------- Derived -------------------------------- */

  const filtered = useMemo(
    () =>
      categories.filter(
        (c) =>
          c.name.toLowerCase().includes(search.toLowerCase()) ||
          c.slug.toLowerCase().includes(search.toLowerCase()),
      ),
    [categories, search],
  );

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const paged = filtered.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  const selectedOnPage = paged.filter((c) => selected.has(c.id)).length;
  const allOnPageSelected = paged.length > 0 && selectedOnPage === paged.length;
  const someOnPageSelected = selectedOnPage > 0 && !allOnPageSelected;
  const allFilteredSelected =
    filtered.length > 0 && filtered.every((c) => selected.has(c.id));

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-display text-ink">Categories</h1>
          <p className="text-sm text-muted mt-1">
            {categories.length} categor{categories.length === 1 ? "y" : "ies"}{" "}
            for organizing products.
          </p>
        </div>
        <button onClick={openNew} className="btn btn-primary">
          <Plus size={16} /> Add Category
        </button>
      </div>

      {flash && (
        <p className="mb-4 text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2">
          {flash}
        </p>
      )}
      {error && (
        <p className="mb-4 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-2">
          {error}
        </p>
      )}

      <div className="relative mb-4 max-w-sm">
        <Search
          size={15}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
        />
        <input
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search categories..."
          className="input pl-9"
        />
      </div>

      {loading ? (
        <p className="text-sm text-muted py-10 text-center">Loading...</p>
      ) : (
        <div className="card overflow-hidden">
          {filtered.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 px-5 py-2.5 border-b border-line bg-slate-50/60">
              <input
                type="checkbox"
                aria-label="Select all categories on this page"
                checked={allOnPageSelected}
                ref={(el) => {
                  if (el) el.indeterminate = someOnPageSelected;
                }}
                onChange={togglePage}
                disabled={bulkDeleting}
                className="h-4 w-4 rounded border-line accent-primary cursor-pointer"
              />
              <span className="text-xs text-muted">
                {selected.size > 0
                  ? `${selected.size} selected`
                  : "Select all on this page"}
              </span>

              {selected.size > 0 && (
                <div className="ml-auto flex flex-wrap items-center gap-2">
                  {!allFilteredSelected && filtered.length > paged.length && (
                    <button
                      type="button"
                      onClick={selectAllFiltered}
                      disabled={bulkDeleting}
                      className="text-xs text-primary hover:underline"
                    >
                      Select all {filtered.length}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={clearSelection}
                    disabled={bulkDeleting}
                    className="text-xs text-muted hover:text-ink"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={bulkDelete}
                    disabled={bulkDeleting}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-60"
                  >
                    {bulkDeleting ? (
                      <>
                        <Loader2 size={13} className="animate-spin" />{" "}
                        Deleting...
                      </>
                    ) : (
                      <>
                        <Trash2 size={13} /> Delete selected ({selected.size})
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}

          {filtered.length === 0 ? (
            <p className="text-sm text-muted py-12 text-center">
              {search
                ? "No categories match your search."
                : "No categories yet — click “Add Category” to create one."}
            </p>
          ) : (
            <div className="divide-y divide-line">
              {paged.map((cat) => {
                const parent = categories.find((c) => c.id === cat.parent_id);
                const childCount = categories.filter(
                  (c) => c.parent_id === cat.id,
                ).length;
                const isSelected = selected.has(cat.id);
                return (
                  <div
                    key={cat.id}
                    className={`flex items-center gap-4 px-5 py-3.5 ${
                      isSelected ? "bg-primary/5" : ""
                    }`}
                  >
                    <input
                      type="checkbox"
                      aria-label={`Select ${cat.name}`}
                      checked={isSelected}
                      onChange={() => toggleOne(cat.id)}
                      disabled={bulkDeleting}
                      className="h-4 w-4 rounded border-line accent-primary cursor-pointer shrink-0"
                    />

                    <div className="w-12 h-12 rounded-lg bg-primary/5 overflow-hidden shrink-0">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={
                          cat.image_url ||
                          "https://placehold.co/100x100?text=No+Image"
                        }
                        alt={cat.name}
                        className="w-full h-full object-cover"
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-ink truncate">
                        {cat.name}
                      </p>
                      <p className="text-xs text-muted truncate">
                        {parent
                          ? `Sub-category of ${parent.name}`
                          : "Top level"}
                        {childCount > 0 &&
                          ` · ${childCount} sub-categor${childCount === 1 ? "y" : "ies"}`}
                        {` · Order ${cat.sort_order ?? 0}`}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleActive(cat)}
                      className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors shrink-0 ${
                        cat.is_active !== false
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-slate-100 text-muted border-line"
                      }`}
                    >
                      {cat.is_active !== false ? (
                        <>
                          <Eye size={11} /> Active
                        </>
                      ) : (
                        <>
                          <EyeOff size={11} /> Hidden
                        </>
                      )}
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => openEdit(cat)}
                        aria-label="Edit category"
                        className="p-2 text-muted hover:text-ink"
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        onClick={() => deleteCategory(cat.id)}
                        disabled={bulkDeleting}
                        aria-label="Delete category"
                        className="p-2 text-muted hover:text-red-600 disabled:opacity-50"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <Pagination
            page={currentPage}
            pageSize={pageSize}
            total={filtered.length}
            onChange={(p, ps) => {
              setPage(p);
              setPageSize(ps);
            }}
            pageSizeOptions={PAGE_SIZES}
          />
        </div>
      )}

      <Modal
        open={!!editing}
        onClose={() => !saving && setEditing(null)}
        title={editing?.id ? "Edit Category" : "New Category"}
        subtitle={editing?.id ? editing.name : "Create a new product category."}
        size="md"
      >
        {editing && (
          <form onSubmit={saveCategory} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="label">Name</label>
                <input
                  value={editing.name || ""}
                  onChange={(e) =>
                    setEditing({ ...editing, name: e.target.value })
                  }
                  className="input"
                  required
                />
              </div>
              <div>
                <label className="label">Slug (URL)</label>
                <input
                  value={editing.slug || ""}
                  onChange={(e) =>
                    setEditing({ ...editing, slug: e.target.value })
                  }
                  placeholder="auto-generated from name"
                  className="input"
                />
              </div>
            </div>

            <div>
              <label className="label">Parent Category</label>
              <select
                value={editing.parent_id || ""}
                onChange={(e) =>
                  setEditing({ ...editing, parent_id: e.target.value || null })
                }
                className="input"
              >
                <option value="">— No parent (top level) —</option>
                {categories
                  .filter((c) => !editing.id || c.id !== editing.id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="label">Sort Order</label>
                <input
                  type="number"
                  min="0"
                  value={editing.sort_order ?? 0}
                  onChange={(e) =>
                    setEditing({ ...editing, sort_order: e.target.value })
                  }
                  className="input"
                />
                <p className="mt-1.5 text-[11px] text-muted">
                  Lower numbers appear first on the storefront.
                </p>
              </div>
              <div>
                <label className="label">Status</label>
                <select
                  value={editing.is_active ? "active" : "hidden"}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      is_active: e.target.value === "active",
                    })
                  }
                  className="input"
                >
                  <option value="active">Active</option>
                  <option value="hidden">Hidden</option>
                </select>
                <p className="mt-1.5 text-[11px] text-muted">
                  Hidden categories are not shown in the shop or menus.
                </p>
              </div>
            </div>

            <div>
              <ImageUploader
                value={editing.image_url || ""}
                onChange={(v) => setEditing({ ...editing, image_url: v })}
                folder="categories"
                label="Image (optional)"
                aspect="square"
              />
            </div>

            {error && (
              <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-line">
              <button
                type="button"
                onClick={() => setEditing(null)}
                disabled={saving}
                className="btn btn-ghost"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="btn btn-primary disabled:opacity-60"
              >
                {saving ? (
                  <>
                    <Loader2 size={16} className="animate-spin" /> Saving...
                  </>
                ) : (
                  <>
                    <Save size={16} />{" "}
                    {editing.id ? "Save Category" : "Add Category"}
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
