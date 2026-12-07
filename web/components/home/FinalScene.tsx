"use client";
import { useEffect, useRef } from "react";
import { HERO_BACKGROUND } from "@/lib/site";
import { makeScene } from "./scene";

export function FinalScene() {
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (HERO_BACKGROUND !== "scene" || !cv.current) return;
    const s = makeScene(cv.current, {
      mirror: true,
      geo: (w, h) => {
        const b = Math.min(230, h * 0.3);
        return { hz: (b * 1.55) / h, band: (b * 0.72) / h };
      },
      target: () => ({ fog: 0.5, lit: 0.62, lx: 0.68 }),
    });
    return () => s?.destroy();
  }, []);
  if (HERO_BACKGROUND !== "scene") return <div className="hero-image" style={{ backgroundImage: `url(${HERO_BACKGROUND})`, opacity: 0.5 }} aria-hidden="true" />;
  return <canvas className="scene" ref={cv} aria-hidden="true" />;
}
