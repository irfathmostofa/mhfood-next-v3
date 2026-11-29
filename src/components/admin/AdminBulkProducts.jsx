"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, Upload, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { slugify } from "@/lib/slugify";
import { useToast } from "@/components/Toast";
import {
  BULK_COLUMNS,
  parseBulkProducts,
  templateCsv,
} from "@/lib/bulkProducts";

const CHUNK = 25;
const PREVIEW_LIMIT = 100;

function suffix() {
  return Date.now().toString(36).slice(-4);
}

async function loadAllSlugs() {
  const slugs = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("products")
      .select("slug")
      .range(from, from + 999);
    if (error) throw error;
    slugs.push(...(data || []).map((p) => p.slug));
    if (!data || data.length < 1000) break;
  }
  return slugs;
}

// Creates any category/brand names that don't exist yet (when enabled).
async function resolveNames(table, names, existing, createMissing, notes) {
  const map = new Map(
    existing.map((x) => [String(x.name).trim().toLowerCase(), x.id]),
  );
  if (!createMissing) return map;

  for (const name of names) {
    const key = name.toLowerCase();
    if (map.has(key)) continue;
    const base = slugify(name) || `item-${suffix()}`;
    let res = await supabase
      .from(table)
      .insert({ name, slug: base, sort_order: 0, is_active: true })
      .select("id")
      .single();
    if (res.error?.code === "23505") {
      res = await supabase
        .from(table)
        .insert({
          name,
          slug: `${base}-${suffix()}`,
          sort_order: 0,
          is_active: true,
        })
        .select("id")
        .single();
    }
    if (res.error) {
      notes.push(
        `Could not create "${name}" in ${table}: ${res.error.message}`,
      );
      continue;
    }
    map.set(key, res.data.id);
  }
  return map;
}

// Batch insert; if the batch fails, retry row by row so one bad row
// never blocks the others, and report exactly which rows failed.
async function insertChunk(chunk, toPayload, failed) {
  const { data, error } = await supabase
    .from("products")
    .insert(chunk.map(toPayload))
    .select("id, slug");

  if (!error) {
    const bySlug = new Map((data || []).map((p) => [p.slug, p.id]));
    return chunk
      .map((row) => ({ row, id: bySlug.get(row.data.slug) }))
      .filter((x) => x.id);
  }

  const saved = [];
  for (const row of chunk) {
    let payload = toPayload(row);
    let res = await supabase
      .from("products")
      .insert(payload)
      .select("id")
      .single();
    if (res.error?.code === "23505") {
      payload = { ...payload, slug: `${payload.slug}-${suffix()}` };
      res = await supabase
        .from("products")
        .insert(payload)
        .select("id")
        .single();
    }
    if (res.error) {
      failed.push({
        line: row.line,
        name: row.data.name,
        error: res.error.message,
      });
    } else {
      saved.push({ row, id: res.data.id });
    }
  }
  return saved;
}

export default function AdminBulkProducts() {
  const { success, error: toastError } = useToast();
  const inputRef = useRef(null);

  const [categories, setCategories] = useState([]);
  const [brands, setBrands] = useState([]);
  const [slugs, setSlugs] = useState([]);
  const [ready, setReady] = useState(false);
  const [refError, setRefError] = useState("");

  const [fileName, setFileName] = useState("");
  const [text, setText] = useState("");
  const [createMissing, setCreateMissing] = useState(true);

  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState(null);

  async function loadRefs() {
    setReady(false);
    setRefError("");
    try {
      const [cats, brs, existing] = await Promise.all([
        supabase.from("categories").select("id, name"),
        supabase.from("brands").select("id, name"),
        loadAllSlugs(),
      ]);
      if (cats.error) throw cats.error;
      setCategories(cats.data || []);
      // brands table is optional; ignore its error
      setBrands(brs.error ? [] : brs.data || []);
      setSlugs(existing);
      setReady(true);
    } catch (err) {
      setRefError(err.message || "Could not load categories and products.");
    }
  }

  useEffect(() => {
    loadRefs();
  }, []);

  const parsed = useMemo(() => {
    if (!text || !ready) return null;
    return parseBulkProducts(text, {
      categories,
      brands,
      existingSlugs: slugs,
    });
  }, [text, ready, categories, brands, slugs]);

  const rows = parsed?.rows || [];
  const validRows = rows.filter((r) => r.errors.length === 0);
  const invalidCount = rows.length - validRows.length;

  function rowWarnings(r) {
    const w = [...r.warnings];
    if (r.data.newCategory && !createMissing) {
      w.push(`Category "${r.data.newCategory}" not found — left empty.`);
    }
    if (r.data.newBrand && !createMissing) {
      w.push(`Brand "${r.data.newBrand}" not found — left empty.`);
    }
    return w;
  }

  function downloadTemplate() {
    const blob = new Blob([templateCsv()], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "bulk-products-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function onFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!/\.csv$/i.test(file.name)) {
      toastError("Please choose a .csv file (Excel: Save As → CSV UTF-8).");
      return;
    }
    setResult(null);
    setFileName(file.name);
    setText(await file.text());
  }

  function reset() {
    setText("");
    setFileName("");
    setResult(null);
    setProgress(0);
  }

  async function runImport() {
    if (importing || validRows.length === 0) return;
    setImporting(true);
    setResult(null);
    setProgress(0);

    const failed = [];
    const notes = [];
    let created = 0;

    try {
      const newCats = [
        ...new Set(validRows.map((r) => r.data.newCategory).filter(Boolean)),
      ];
      const newBrands = [
        ...new Set(validRows.map((r) => r.data.newBrand).filter(Boolean)),
      ];
      const catMap = await resolveNames(
        "categories",
        newCats,
        categories,
        createMissing,
        notes,
      );
      const brandMap = await resolveNames(
        "brands",
        newBrands,
        brands,
        createMissing,
        notes,
      );

      const toPayload = (r) => {
        const d = r.data;
        return {
          name: d.name,
          slug: d.slug,
          short_description: d.short_description,
          description: d.description,
          cost: d.cost,
          regular_price: d.regular_price,
          price: d.price,
          stock: d.stock,
          unit: d.unit,
          weight: d.weight,
          is_featured: d.is_featured,
          is_active: d.is_active,
          publish_status: d.is_active ? "published" : "draft",
          category_id:
            d.category_id ||
            (d.newCategory ? catMap.get(d.newCategory.toLowerCase()) : null) ||
            null,
          brand_id:
            d.brand_id ||
            (d.newBrand ? brandMap.get(d.newBrand.toLowerCase()) : null) ||
            null,
        };
      };

      for (let i = 0; i < validRows.length; i += CHUNK) {
        const chunk = validRows.slice(i, i + CHUNK);
        const saved = await insertChunk(chunk, toPayload, failed);

        const imageRows = [];
        const variantRows = [];
        saved.forEach(({ row, id }) => {
          row.data.images.forEach((url, k) =>
            imageRows.push({
              product_id: id,
              image_url: url,
              alt_text: row.data.name,
              sort_order: k + 1,
            }),
          );
          row.data.variants.forEach((v) =>
            variantRows.push({ product_id: id, ...v }),
          );
        });

        if (imageRows.length) {
          const { error } = await supabase
            .from("product_images")
            .insert(imageRows);
          if (error)
            notes.push(
              `Images failed for a batch (rows ${chunk[0].line}–${chunk[chunk.length - 1].line}): ${error.message}`,
            );
        }
        if (variantRows.length) {
          const { error } = await supabase
            .from("product_variants")
            .insert(variantRows);
          if (error)
            notes.push(
              `Variants failed for a batch (rows ${chunk[0].line}–${chunk[chunk.length - 1].line}): ${error.message}`,
            );
        }

        created += saved.length;
        setProgress(Math.min(validRows.length, i + chunk.length));
      }

      setResult({ created, failed, notes });
      if (created > 0)
        success(`${created} product${created === 1 ? "" : "s"} imported.`);
      if (failed.length > 0)
        toastError(`${failed.length} row(s) failed. See details below.`);
      setText("");
      setFileName("");
      await loadRefs();
    } catch (err) {
      setResult({
        created,
        failed,
        notes: [...notes, err.message || "Import stopped unexpectedly."],
      });
      toastError(err.message || "Import stopped unexpectedly.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-display text-ink">
            Bulk upload products
          </h1>
          <p className="text-sm text-muted mt-1">
            Add many products at once from a CSV file.
          </p>
        </div>
        <Link href="/admin/products" className="btn btn-ghost">
          <ArrowLeft size={15} /> Products
        </Link>
      </div>

      {refError && (
        <p className="mb-4 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-2">
          {refError}
        </p>
      )}

      <div className="card p-5 mb-6">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={downloadTemplate}
            className="btn btn-outline"
          >
            <Download size={16} /> Download template
          </button>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={!ready || importing}
            className="btn btn-primary disabled:opacity-60"
          >
            <Upload size={16} />{" "}
            {fileName ? "Choose another file" : "Upload CSV"}
          </button>
          {!ready && !refError && (
            <span className="text-xs text-muted flex items-center gap-1.5">
              <Loader2 size={13} className="animate-spin" /> Loading…
            </span>
          )}
          {fileName && <span className="text-sm text-muted">{fileName}</span>}
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={onFile}
            className="hidden"
          />
        </div>

        <label className="flex items-center gap-2 text-sm text-ink mt-4">
          <input
            type="checkbox"
            checked={createMissing}
            onChange={(e) => setCreateMissing(e.target.checked)}
          />
          Create categories and brands that don&apos;t exist yet
        </label>

        <details className="mt-4 text-xs text-muted">
          <summary className="cursor-pointer text-ink">Column guide</summary>
          <div className="mt-2 space-y-1 leading-relaxed">
            <p>Columns: {BULK_COLUMNS.join(", ")}</p>
            <p>
              Required: <b>name</b>, <b>price</b>. Everything else is optional.
            </p>
            <p>
              Booleans: yes/no, true/false or 1/0. Categories and brands are
              matched by name.
            </p>
            <p>
              Images: full URLs separated by <code>|</code>. First image is the
              main photo.
            </p>
            <p>
              Variants: <code>Group:Value:PriceAdjustment:Stock</code> separated
              by <code>|</code>, e.g. <code>Size:M:0:10|Size:L:20:5</code>.
              Product stock becomes the sum of variant stock.
            </p>
            <p>
              Save from Excel as <b>CSV UTF-8</b> so Bangla text stays intact.
            </p>
          </div>
        </details>
      </div>

      {parsed?.error && (
        <p className="mb-4 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-2">
          {parsed.error}
        </p>
      )}

      {rows.length > 0 && (
        <div className="card overflow-hidden mb-6">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-line">
            <p className="text-sm text-ink">
              {rows.length} row{rows.length === 1 ? "" : "s"} ·{" "}
              <span className="text-emerald-700">{validRows.length} ready</span>
              {invalidCount > 0 && (
                <span className="text-red-600">
                  {" "}
                  · {invalidCount} with errors (skipped)
                </span>
              )}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={reset}
                disabled={importing}
                className="btn btn-ghost btn-sm"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={runImport}
                disabled={importing || validRows.length === 0}
                className="btn btn-primary btn-sm disabled:opacity-60"
              >
                {importing ? (
                  <>
                    <Loader2 size={14} className="animate-spin" /> Importing{" "}
                    {progress}/{validRows.length}
                  </>
                ) : (
                  `Import ${validRows.length} product${validRows.length === 1 ? "" : "s"}`
                )}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Row</th>
                  <th className="px-4 py-2 font-medium">Name</th>
                  <th className="px-4 py-2 font-medium">Category</th>
                  <th className="px-4 py-2 font-medium">Price</th>
                  <th className="px-4 py-2 font-medium">Stock</th>
                  <th className="px-4 py-2 font-medium">Img</th>
                  <th className="px-4 py-2 font-medium">Var</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.slice(0, PREVIEW_LIMIT).map((r) => {
                  const warns = rowWarnings(r);
                  return (
                    <tr key={r.line} className="align-top">
                      <td className="px-4 py-2 text-muted">{r.line}</td>
                      <td className="px-4 py-2 text-ink">
                        {r.data.name || "—"}
                      </td>
                      <td className="px-4 py-2 text-muted">
                        {r.data.newCategory || (r.data.category_id ? "✓" : "—")}
                      </td>
                      <td className="px-4 py-2">৳{r.data.price}</td>
                      <td className="px-4 py-2">{r.data.stock}</td>
                      <td className="px-4 py-2">{r.data.images.length}</td>
                      <td className="px-4 py-2">{r.data.variants.length}</td>
                      <td className="px-4 py-2 text-xs">
                        {r.errors.length > 0 ? (
                          <span className="text-red-600">
                            {r.errors.join(" ")}
                          </span>
                        ) : warns.length > 0 ? (
                          <span className="text-amber-700">
                            {warns.join(" ")}
                          </span>
                        ) : (
                          <span className="text-emerald-700">OK</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rows.length > PREVIEW_LIMIT && (
            <p className="px-5 py-3 text-xs text-muted border-t border-line">
              Showing the first {PREVIEW_LIMIT} rows. All {rows.length} are
              validated and will be imported.
            </p>
          )}
        </div>
      )}

      {result && (
        <div className="card p-5 space-y-3">
          <p className="text-sm text-ink">
            <span className="font-semibold text-emerald-700">
              {result.created}
            </span>{" "}
            imported
            {result.failed.length > 0 && (
              <>
                ,{" "}
                <span className="font-semibold text-red-600">
                  {result.failed.length}
                </span>{" "}
                failed
              </>
            )}
            .
          </p>
          {result.failed.length > 0 && (
            <ul className="text-xs text-red-600 space-y-1">
              {result.failed.map((f) => (
                <li key={f.line}>
                  Row {f.line} ({f.name}): {f.error}
                </li>
              ))}
            </ul>
          )}
          {result.notes.length > 0 && (
            <ul className="text-xs text-amber-700 space-y-1">
              {result.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
          <div className="flex gap-2 pt-1">
            <Link href="/admin/products" className="btn btn-outline btn-sm">
              View products
            </Link>
            <button
              type="button"
              onClick={reset}
              className="btn btn-ghost btn-sm"
            >
              Import another file
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
