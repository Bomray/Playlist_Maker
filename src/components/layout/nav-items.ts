import {
  ArrowLeftRight,
  ChartNoAxesColumn,
  History,
  type LucideIcon,
  Medal,
  Trophy,
} from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Vue de la page d'accueil, repérée par un paramètre d'URL (`?tops=…`, `?historique`). */
  view?: "tops" | "historique";
};

/** Sections de l'appli. Tops et historique sont des vues de « / » (écoutes déjà chargées). */
export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "Stats", icon: ChartNoAxesColumn },
  { href: "/?tops=titres", label: "Tops", icon: Trophy, view: "tops" },
  { href: "/?historique", label: "Historique", icon: History, view: "historique" },
  { href: "/classement", label: "Classement", icon: Medal },
  { href: "/convertir", label: "Convertir", icon: ArrowLeftRight },
];

/**
 * Section active. « Stats » couvre l'accueil et ses pages de détail, mais pas les vues tops et
 * historique ; une autre section est active sur sa page et ses sous-pages.
 */
export function isActive(item: NavItem, pathname: string, params: URLSearchParams): boolean {
  if (item.view) return pathname === "/" && params.has(item.view);
  if (item.href === "/")
    return pathname === "/" && !params.has("tops") && !params.has("historique");
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
