"use client";
import { useEffect, useRef } from "react";
import { HERO_BACKGROUND } from "@/lib/site";
import { HeroPhoto } from "./HeroPhoto";
import { makeScene } from "./scene";

const PHOTO = HERO_BACKGROUND === "photo";
const DRAWN = PHOTO || HERO_BACKGROUND === "scene";

/** The shoreline again behind the last call to action, mirrored: the photograph in the light theme, the drawn
 *  scene in the dark one, or the owner's own image when one is set. */
export function FinalScene() {
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!DRAWN || !cv.current) return;
    const s = makeScene(cv.current, {
      mirror: true,
      dark: PHOTO,
      geo: (w, h) => {
        const b = Math.min(230, h * 0.3);
        return { hz: (b * 1.55) / h, band: (b * 0.72) / h };
      },
      target: () => ({ fog: 0.5, lit: 0.62, lx: 0.68 }),
    });
    return () => s?.destroy();
  }, []);
  if (!DRAWN) return <div className="hero-image" style={{ backgroundImage: `url(${HERO_BACKGROUND})`, opacity: 0.5 }} aria-hidden="true" />;
  return (
    <>
      {PHOTO ? <HeroPhoto className="hero-photo mirrored" /> : null}
      <canvas className={`scene${PHOTO ? " night-only" : ""}`} ref={cv} aria-hidden="true" />
    </>
  );
}
