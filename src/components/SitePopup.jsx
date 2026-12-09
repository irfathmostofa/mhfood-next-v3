"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";

const STORAGE_KEY = "site_popup_seen";
const EXCLUDED = /^\/(checkout|track|review|admin)/;

function inSchedule(popup) {
  const now = Date.now();
  if (popup.starts_at && now < new Date(popup.starts_at).getTime())
    return false;
  if (popup.ends_at && now > new Date(popup.ends_at).getTime()) return false;
  return true;
}

function alreadySeen(popup) {
  const version = popup.updated_at;
  try {
    if (popup.frequency === "every_visit") return false;
    const store = popup.frequency === "session" ? sessionStorage : localStorage;
    const saved = JSON.parse(store.getItem(STORAGE_KEY) || "null");
    if (!saved || saved.v !== version) return false;
    if (popup.frequency === "daily") {
      return Date.now() - saved.t < 24 * 60 * 60 * 1000;
    }
    return true; // "session" or "once"
  } catch {
    return false;
  }
}

function markSeen(popup) {
  try {
    const store = popup.frequency === "session" ? sessionStorage : localStorage;
    store.setItem(
      STORAGE_KEY,
      JSON.stringify({ v: popup.updated_at, t: Date.now() }),
    );
  } catch {
    // ignore storage errors (private mode etc.)
  }
}

export default function SitePopup({ popup }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const shownRef = useRef(false);

  const hasContent = popup && (popup.title || popup.message || popup.image_url);
  const pathOk =
    popup?.show_on === "all"
      ? !EXCLUDED.test(pathname || "")
      : pathname === "/";

  useEffect(() => {
    if (!popup?.is_enabled || !hasContent || !pathOk) return;
    if (shownRef.current || !inSchedule(popup) || alreadySeen(popup)) return;

    const timer = setTimeout(
      () => {
        shownRef.current = true;
        markSeen(popup);
        setOpen(true);
      },
      Math.max(0, Number(popup.delay_seconds) || 0) * 1000,
    );
    return () => clearTimeout(timer);
  }, [popup, hasContent, pathOk]);

  // Close on Escape + lock page scroll while open
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!open || !popup) return null;

  const link = (popup.button_link || "").trim();
  const label = (popup.button_label || "").trim() || "Shop now";
  const external = /^https?:\/\//i.test(link);

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={popup.title || "Announcement"}
    >
      <div
        className="absolute inset-0 bg-black/50"
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />
      <div className="relative w-full max-w-md bg-surface border border-line rounded-2xl shadow-2xl overflow-hidden max-h-[90dvh] overflow-y-auto">
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close"
          className="absolute top-2.5 right-2.5 z-10 w-8 h-8 flex items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/75"
        >
          <X size={16} />
        </button>

        {popup.image_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={popup.image_url}
            alt={popup.title || ""}
            className="block w-full h-auto max-w-[600px] mx-auto object-contain"
          />
        )}

        {(popup.title || popup.message || link) && (
          <div className="p-5 sm:p-6 text-center">
            {popup.title && (
              <h2 className="font-display text-xl sm:text-2xl text-ink">
                {popup.title}
              </h2>
            )}
            {popup.message && (
              <p className="text-sm text-muted mt-2 leading-relaxed whitespace-pre-line">
                {popup.message}
              </p>
            )}
            {link &&
              (external ? (
                <a
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setOpen(false)}
                  className="btn btn-accent mt-5 w-full"
                >
                  {label}
                </a>
              ) : (
                <Link
                  href={link}
                  onClick={() => setOpen(false)}
                  className="btn btn-accent mt-5 w-full"
                >
                  {label}
                </Link>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}
