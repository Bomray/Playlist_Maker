"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { type MouseEvent, Suspense } from "react";
import { cn } from "cn";
import { navigate } from "@/lib/client-nav";
import { isActive, NAV_ITEMS, type NavItem } from "./nav-items";

type Variant = "top" | "bottom";

const STYLES: Record<Variant, { nav: string; link: string; active: string; idle: string }> = {
  top: {
    nav: "hidden items-center gap-1 md:flex",
    link: "rounded-full px-4 py-2 text-sm font-medium",
    active: "bg-primary text-primary-foreground",
    idle: "text-muted-foreground hover:bg-accent hover:text-foreground",
  },
  bottom: {
    nav: "header-glass fixed inset-x-3 bottom-3 z-40 flex items-center gap-1 rounded-full p-1.5 md:hidden",
    link: "flex h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-xs font-medium",
    active: "bg-primary text-primary-foreground",
    idle: "text-muted-foreground",
  },
};

function NavList({ variant, active }: { variant: Variant; active: (i: NavItem) => boolean }) {
  const pathname = usePathname();
  const style = STYLES[variant];
  // Sur l'accueil, les vues de « / » s'ouvrent sans recharger la page (écoutes en mémoire).
  const onClick = (e: MouseEvent<HTMLAnchorElement>, item: NavItem) => {
    if (pathname !== "/" || (!item.href.startsWith("/?") && item.href !== "/")) return;
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(item.href);
  };
  return (
    <nav aria-label="Navigation principale" className={style.nav}>
      {NAV_ITEMS.map((item) => {
        const on = active(item);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={(e) => onClick(e, item)}
            aria-current={on ? "page" : undefined}
            className={cn(
              style.link,
              "transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
              on ? style.active : style.idle,
            )}
          >
            {variant === "bottom" && <Icon className="size-5" aria-hidden />}
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function ActiveNav({ variant }: { variant: Variant }) {
  const pathname = usePathname();
  const params = useSearchParams();
  return <NavList variant={variant} active={(i) => isActive(i, pathname, params)} />;
}

/** Lecture de l'URL derrière un Suspense : la barre s'affiche d'abord sans section active. */
function Nav({ variant }: { variant: Variant }) {
  return (
    <Suspense fallback={<NavList variant={variant} active={() => false} />}>
      <ActiveNav variant={variant} />
    </Suspense>
  );
}

/** Navigation de l'en-tête (écrans larges) : pastilles dans la barre du haut. */
export const MainNav = () => <Nav variant="top" />;

/** Navigation du bas (téléphone) : barre flottante, toujours à portée du pouce. */
export const BottomNav = () => <Nav variant="bottom" />;
