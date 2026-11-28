// Navigation sans rechargement entre les vues de « / » (stats, détail, tops, historique) :
// `history.pushState` ne repasse pas par le serveur, et Next.js met à jour useSearchParams.
export function navigate(href: string): void {
  window.history.pushState(null, "", href);
  window.scrollTo({ top: 0 });
}
