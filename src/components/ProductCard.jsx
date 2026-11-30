"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ShoppingBag, Check, MessageSquare } from "lucide-react";
import { useCart } from "@/hooks/useCart";
import { trackAddToCart } from "@/components/Analytics";
import { productPixelPayload } from "@/lib/pixel";
import { useToast } from "@/components/Toast";
import { useSiteSettings } from "@/components/SiteSettingsContext";
import ProductEnquiryModal from "@/components/ProductEnquiryModal";

export default function ProductCard({ product }) {
  const { addItem } = useCart();
  const { success } = useToast();
  const siteSettings = useSiteSettings();
  const [added, setAdded] = useState(false);
  const [enquiryOpen, setEnquiryOpen] = useState(false);

  const image = product.product_images?.[0]?.image_url;
  const outOfStock = Number(product.stock) <= 0;
  const showEnquiry = outOfStock && siteSettings?.enquiry_enabled !== false;
  const rating = Number(product.avg_rating || 0);
  const reviewCount = Number(product.review_count || 0);
  const price = Number(product.price) || 0;
  const regularPrice = Number(product.regular_price) || 0;
  const discount =
    regularPrice > price
      ? Math.round(((regularPrice - price) / regularPrice) * 100)
      : 0;

  // Check if product is a best seller (you can adjust this logic)
  const isBestSeller = product.is_best_seller || product.total_sold > 100;

  function handleAdd(e) {
    e.preventDefault();
    e.stopPropagation();
    if (outOfStock) return;
    addItem(product, 1);
    success(`${product.name} added to cart`);
    trackAddToCart(productPixelPayload(product, { quantity: 1 }));
    setAdded(true);
    setTimeout(() => setAdded(false), 1500);
  }

  return (
    <div className="relative h-full">
      <Link
        href={`/product/${product.slug}`}
        className="group relative flex h-full flex-col bg-surface border border-line rounded-2xl overflow-hidden hover:shadow-lg hover:-translate-y-1 transition-all duration-300"
      >
        {/* Image */}
        <div className="relative aspect-square w-full shrink-0 bg-primary/5 overflow-hidden">
          <Image
            src={image || "https://placehold.co/400x400?text=No+Image"}
            alt={product.name}
            fill
            sizes="(min-width: 1280px) 20vw, (min-width: 640px) 33vw, 50vw"
            loading="lazy"
            className="object-cover group-hover:scale-105 transition-transform duration-500"
          />

          {/* Discount badge - left side */}
          {discount > 0 && !outOfStock && (
            <span className="absolute top-3 left-3 bg-surface border border-accent text-ink text-xs font-semibold px-2 py-1 rounded-full z-10">
              -{discount}%
            </span>
          )}

          {/* Best Seller badge - right side */}
          {isBestSeller && !outOfStock && (
            <span className="absolute top-3 right-3 bg-surface border border-line text-ink text-[10px] font-semibold px-2.5 py-1 rounded-full z-10 shadow-md">
              Best Seller
            </span>
          )}

          {/* Out of stock overlay */}
          {outOfStock && (
            <div className="absolute inset-0 bg-ink/40 flex items-center justify-center z-20">
              <span className="bg-surface/90 text-ink text-xs font-semibold px-3 py-1.5 rounded-full">
                Out of stock
              </span>
            </div>
          )}

          {/* Quick add */}
          {!outOfStock && (
            <button
              onClick={handleAdd}
              aria-label="Add to cart"
              className="absolute bottom-3 right-3 w-10 h-10 rounded-full bg-surface/95 text-ink border border-line shadow-lg flex items-center justify-center hover:border-accent transition-colors opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 sm:opacity-100 sm:translate-y-0 z-30"
            >
              {added ? <Check size={17} /> : <ShoppingBag size={17} />}
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-3.5 sm:p-4 flex-1 flex flex-col">
          {(product.brands?.name || product.categories?.name) && (
            <p className="text-[10px] uppercase tracking-[0.12em] text-muted mb-1 truncate">
              {product.brands?.name || product.categories.name}
            </p>
          )}
          <h3 className="text-sm font-medium text-ink truncate">
            {product.name}
          </h3>

          <div className="mt-1.5 flex items-end justify-between gap-2">
            <div>
              <div className="flex items-baseline gap-1.5 flex-wrap">
                {discount > 0 && (
                  <p className="text-xs text-muted line-through">
                    ৳{regularPrice.toFixed(2)}
                  </p>
                )}
                <p className="text-base font-semibold text-accent">
                  ৳{price.toFixed(2)}
                </p>
              </div>
              {product.unit && (
                <p className="text-[11px] text-muted">{product.unit}</p>
              )}
            </div>
            {reviewCount > 0 && (
              <p className="text-xs text-muted flex items-center gap-1 shrink-0">
                <span className="text-accent">★</span>
                {rating.toFixed(1)} ({reviewCount})
              </p>
            )}
          </div>

          {/* Mobile add to cart: outline button (gold border, dark text) */}
          {!outOfStock && (
            <button
              onClick={handleAdd}
              disabled={added}
              className="mt-3 w-full btn bg-transparent border-2 border-accent text-ink text-xs font-semibold px-3 py-2.5 rounded-xl active:border-ink disabled:opacity-100 sm:hidden"
            >
              {added ? (
                <>
                  <Check size={14} /> Added to cart
                </>
              ) : (
                <>
                  <ShoppingBag size={14} /> Add to Cart
                </>
              )}
            </button>
          )}

          {showEnquiry && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setEnquiryOpen(true);
              }}
              className="mt-3 w-full btn bg-transparent border border-line text-ink text-xs font-semibold px-3 py-2.5 rounded-xl active:border-ink"
            >
              <MessageSquare size={14} /> Request enquiry
            </button>
          )}
        </div>
      </Link>
      <ProductEnquiryModal
        open={enquiryOpen}
        onClose={() => setEnquiryOpen(false)}
        product={product}
      />
    </div>
  );
}
