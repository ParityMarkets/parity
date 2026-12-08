import { HERO_BACKGROUND } from "@/lib/site";
import { HeroPhoto } from "./HeroPhoto";

/** The shore in late afternoon light behind the last call to action (under a navy wash in the dark theme), or the
 *  owner's own image when one is set. */
export function FinalScene() {
  if (HERO_BACKGROUND !== "photo") return <div className="hero-image" style={{ backgroundImage: `url(${HERO_BACKGROUND})`, opacity: 0.5 }} aria-hidden="true" />;
  return <HeroPhoto set="closing" />;
}
