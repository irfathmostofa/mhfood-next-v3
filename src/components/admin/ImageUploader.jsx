"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Upload,
  Loader2,
  X,
  Image as ImageIcon,
  Library,
  ChevronLeft,
  ChevronRight,
  Check,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import Modal from "./Modal";

const BUCKET = "store-images";
const DEFAULT_MAX_WIDTH = 1600;
const QUALITY = 0.82;
const LIBRARY_PAGE_SIZE = 5;

// Draw the source image onto a canvas at a reduced size and re-encode it
// to WebP. This typically shrinks an upload by 70–90% with no visible
// quality loss for on-screen images.
function compressImage(file, maxWidth) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      try {
        const scale = Math.min(1, maxWidth / img.width);
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error("Could not encode image."));
              return;
            }
            resolve({ blob, width, height, mime: "image/webp", ext: "webp" });
          },
          "image/webp",
          QUALITY,
        );
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("The selected file is not a valid image."));
    };
    img.src = objectUrl;
  });
}

const IMAGE_EXT = /\.(png|jpe?g|webp|gif)$/i;

export default function ImageUploader({
  value,
  onChange,
  folder = "images",
  maxWidth = DEFAULT_MAX_WIDTH,
  label = "Image",
  aspect = "auto",
  hint,
  className,
}) {
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [libraryOpen, setLibraryOpen] = useState(false);

  async function handleFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please choose an image file.");
      return;
    }

    setUploading(true);
    setError("");

    try {
      const { blob, ext } = await compressImage(file, maxWidth);
      const path = `${folder}/${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 8)}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from(BUCKET)
        .upload(path, blob, {
          contentType: "image/webp",
          cacheControl: "3600",
          upsert: false,
        });

      if (uploadError) throw new Error(uploadError.message);

      const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
      onChange(data.publicUrl);
    } catch (err) {
      setError(err.message || "Upload failed. Please try again.");
    } finally {
      setUploading(false);
    }
  }

  function removeImage() {
    onChange("");
  }

  const previewClass =
    aspect === "wide"
      ? "aspect-[21/9]"
      : aspect === "square"
        ? "aspect-square"
        : "aspect-[4/3]";

  return (
    <div>
      <label className="label">{label}</label>

      {value ? (
        <div className="relative overflow-hidden rounded-xl border border-line bg-primary/5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={value}
            alt="Preview"
            className={`w-full ${className} object-cover ${previewClass}`}
          />
          <button
            type="button"
            onClick={removeImage}
            aria-label="Remove image"
            className="absolute top-2 right-2 w-8 h-8 flex items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 transition-colors"
          >
            <X size={15} />
          </button>
          <div className="absolute bottom-2 left-2 flex gap-2">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={uploading}
              className="btn btn-outline btn-sm bg-surface/90 disabled:opacity-60"
            >
              <Upload size={13} /> Replace
            </button>
            <button
              type="button"
              onClick={() => setLibraryOpen(true)}
              disabled={uploading}
              className="btn btn-outline btn-sm bg-surface/90 disabled:opacity-60"
            >
              <Library size={13} /> Library
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className={`w-full ${className} ${previewClass} rounded-xl border-2 border-dashed border-line text-muted hover:border-accent hover:text-accent transition-colors flex flex-col items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed`}
          >
            {uploading ? (
              <>
                <Loader2 size={20} className="animate-spin" />
                <span className="text-xs">Optimizing &amp; uploading...</span>
              </>
            ) : (
              <>
                <Upload size={20} />
                <span className="text-xs font-medium">Upload new</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => setLibraryOpen(true)}
            disabled={uploading}
            className={`w-full ${className} ${previewClass} rounded-xl border-2 border-dashed border-line text-muted hover:border-accent hover:text-accent transition-colors flex flex-col items-center justify-center gap-2 disabled:opacity-60`}
          >
            <Library size={20} />
            <span className="text-xs font-medium">Choose from library</span>
          </button>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={handleFile}
        className="hidden"
      />

      <ImageLibraryModal
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        defaultFolder={folder}
        selectedUrl={value}
        onSelect={(url) => {
          onChange(url);
          setLibraryOpen(false);
        }}
      />

      {error && <p className="text-xs text-red-600 mt-1.5">{error}</p>}
      {hint && !error && <p className="text-xs text-muted mt-1.5">{hint}</p>}
      {!hint && !error && (
        <p className="text-xs text-muted mt-1.5">
          Auto-compressed and optimized before upload — stored in Supabase
          Storage.
        </p>
      )}
    </div>
  );
}

// ---------- Library picker ----------

function ImageLibraryModal({ open, onClose, defaultFolder, selectedUrl, onSelect }) {
  const [folders, setFolders] = useState([]);
  const [folder, setFolder] = useState(defaultFolder);
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);

  // Reset to the field's folder each time the picker opens.
  useEffect(() => {
    if (!open) return;
    setFolder(defaultFolder);
    setPage(1);
    loadFolders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || !folder) return;
    setPage(1);
    loadFiles(folder);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, folder]);

  async function loadFolders() {
    const { data, error: listError } = await supabase.storage
      .from(BUCKET)
      .list("", { limit: 200, sortBy: { column: "name", order: "asc" } });
    if (listError) {
      setError(listError.message);
      return;
    }
    // Folders come back without an id; loose root files are skipped.
    const names = (data || [])
      .filter((item) => !item.id)
      .map((item) => item.name);
    setFolders(
      names.includes(defaultFolder) || !defaultFolder
        ? names
        : [defaultFolder, ...names],
    );
  }

  async function loadFiles(path) {
    setLoading(true);
    setError("");
    const { data, error: listError } = await supabase.storage
      .from(BUCKET)
      .list(path, {
        limit: 1000,
        sortBy: { column: "created_at", order: "desc" },
      });
    if (listError) {
      setError(listError.message);
      setFiles([]);
    } else {
      setFiles(
        (data || []).filter((f) => f.id && IMAGE_EXT.test(f.name)),
      );
    }
    setLoading(false);
  }

  const pageCount = Math.max(1, Math.ceil(files.length / LIBRARY_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);

  const pageItems = useMemo(() => {
    const start = (currentPage - 1) * LIBRARY_PAGE_SIZE;
    return files.slice(start, start + LIBRARY_PAGE_SIZE).map((f) => {
      const path = `${folder}/${f.name}`;
      const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
      return { name: f.name, url: data.publicUrl };
    });
  }, [files, currentPage, folder]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Image library"
      subtitle="Pick an image already uploaded to the store."
      size="md"
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <select
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
            className="input input-sm w-auto"
            aria-label="Folder"
          >
            {folders.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <p className="text-xs text-muted">
            {files.length} image{files.length === 1 ? "" : "s"}
          </p>
        </div>

        {error && (
          <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        {loading ? (
          <p className="text-sm text-muted py-10 text-center">
            <Loader2 size={16} className="inline animate-spin mr-2" />
            Loading images…
          </p>
        ) : files.length === 0 ? (
          <p className="text-sm text-muted py-10 text-center">
            No images in this folder yet.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {pageItems.map((img) => {
              const isSelected = img.url === selectedUrl;
              return (
                <li key={img.url}>
                  <button
                    type="button"
                    onClick={() => onSelect(img.url)}
                    className="w-full flex items-center gap-3 py-2.5 text-left hover:bg-primary/5 rounded-lg px-2"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={img.url}
                      alt={img.name}
                      loading="lazy"
                      className="w-14 h-14 rounded-lg object-cover bg-primary/5 shrink-0"
                    />
                    <span className="min-w-0 flex-1 text-sm text-ink truncate">
                      {img.name}
                    </span>
                    {isSelected && (
                      <Check size={16} className="text-accent shrink-0" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {files.length > LIBRARY_PAGE_SIZE && (
          <div className="flex items-center justify-between pt-2 border-t border-line">
            <button
              type="button"
              onClick={() => setPage(Math.max(1, currentPage - 1))}
              disabled={currentPage <= 1}
              className="btn btn-ghost btn-sm disabled:opacity-40"
            >
              <ChevronLeft size={14} /> Prev
            </button>
            <span className="text-xs text-muted">
              Page {currentPage} of {pageCount}
            </span>
            <button
              type="button"
              onClick={() => setPage(Math.min(pageCount, currentPage + 1))}
              disabled={currentPage >= pageCount}
              className="btn btn-ghost btn-sm disabled:opacity-40"
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
