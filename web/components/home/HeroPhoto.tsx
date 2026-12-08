import { PHOTOS, TALL_MEDIA } from "@/lib/site";

/** One shoreline photograph as a plain picture element: the tall cut on portrait and narrow screens, the wide cut
 *  everywhere else, webp with a jpg fallback. No script; the theme decides in CSS which picture shows. */
export function HeroPhoto({ set, className = "", eager = false }: { set: keyof typeof PHOTOS; className?: string; eager?: boolean }) {
  const p = PHOTOS[set];
  return (
    <picture className={`hero-photo ${set} ${className}`.trim()} aria-hidden="true">
      <source media={TALL_MEDIA} type="image/webp" srcSet={p.tall.webp} width={p.tall.width} height={p.tall.height} />
      <source media={TALL_MEDIA} srcSet={p.tall.jpg} width={p.tall.width} height={p.tall.height} />
      <source type="image/webp" srcSet={p.wide.webp} width={p.wide.width} height={p.wide.height} />
      <img src={p.wide.jpg} width={p.wide.width} height={p.wide.height} alt="" decoding="async" fetchPriority={eager ? "high" : "low"} loading={eager ? "eager" : "lazy"} />
    </picture>
  );
}
