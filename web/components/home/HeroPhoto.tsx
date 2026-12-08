import { HERO_PHOTO as P } from "@/lib/site";

/** The shoreline photograph as a plain picture element: the tall cut on portrait and narrow screens, the wide cut
 *  everywhere else, webp with a jpg fallback. No script; the theme decides in CSS whether it shows. */
export function HeroPhoto({ className, eager = false }: { className: string; eager?: boolean }) {
  return (
    <picture className={className} aria-hidden="true">
      <source media={P.tallMedia} type="image/webp" srcSet={P.tall.webp} width={P.tall.width} height={P.tall.height} />
      <source media={P.tallMedia} srcSet={P.tall.jpg} width={P.tall.width} height={P.tall.height} />
      <source type="image/webp" srcSet={P.wide.webp} width={P.wide.width} height={P.wide.height} />
      <img src={P.wide.jpg} width={P.wide.width} height={P.wide.height} alt="" decoding="async" fetchPriority={eager ? "high" : "low"} loading={eager ? "eager" : "lazy"} />
    </picture>
  );
}
