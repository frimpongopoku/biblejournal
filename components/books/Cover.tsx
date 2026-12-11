import { assetUrl, type CatalogEntry } from "@/lib/books/types";

/** A book cover with a little depth: spine-side corners squarer than the fore-edge. */
export function Cover({ entry, className, style }: { entry: Pick<CatalogEntry, "slug" | "cover" | "title">; className?: string; style?: React.CSSProperties }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={assetUrl(entry.slug, entry.cover)} alt={`${entry.title} cover`} loading="lazy" decoding="async"
      className={`aspect-[9/16] object-cover ${className ?? ""}`}
      style={{ borderRadius: "3px 8px 8px 3px", background: "var(--bj-bg-soft)", boxShadow: "inset 0 1px 0 rgba(255,255,255,.08), 0 1px 2px rgba(0,0,0,.25), 0 18px 34px -14px rgba(0,0,0,.7)", ...style }} />
  );
}
