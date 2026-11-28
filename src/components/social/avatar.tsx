// Photo de profil Spotify, ou initiales sur un dégradé propre au nom.
import { gradientFor } from "@/components/brand/gradient";
import { cn } from "cn";

export function Avatar({
  name,
  url,
  className,
}: {
  name: string;
  url: string | null;
  className?: string;
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return (
    <span
      aria-hidden
      className={cn(
        "relative grid size-12 shrink-0 place-items-center overflow-hidden rounded-full font-heading font-bold text-white",
        className,
      )}
      style={{ background: gradientFor(name) }}
    >
      {initials || "?"}
      {url && (
        // Photo du CDN de Spotify, déjà petite : pas d'optimiseur d'images.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="absolute inset-0 size-full object-cover"
        />
      )}
    </span>
  );
}
