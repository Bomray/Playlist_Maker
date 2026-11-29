import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminDashboard } from "@/components/admin/admin-dashboard";
import { PageIntro } from "@/components/layout/page-intro";
import { adminAccess } from "@/lib/admin";
import { readSpotifySession } from "@/providers/spotify/session";

export const metadata: Metadata = { title: "Back-office", robots: { index: false } };

export default function AdminPage() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 pt-8 sm:px-6 sm:pt-12">
      <PageIntro title="Back-office">
        Ce qui se passe dans l&apos;appli : utilisateurs, écoutes, images, tâches de fond et base.
      </PageIntro>
      {/* Session et base lues au moment de la requête : derrière un Suspense. */}
      <Suspense fallback={<p className="text-sm text-muted-foreground">Chargement…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}

async function Gate() {
  const session = await readSpotifySession();
  const access = await adminAccess(session?.userId ?? null);
  if (access.status === "allowed") return <AdminDashboard />;
  return (
    <div className="glass flex flex-col gap-2 rounded-2xl p-5 text-sm">
      <p className="font-medium">Accès réservé.</p>
      {access.status === "denied" ? (
        <p className="text-muted-foreground">
          Ton identifiant Spotify est <code className="font-mono">{access.spotifyUserId}</code>.
          Pour ouvrir le back-office à ce compte, ajoute-le à la variable{" "}
          <code className="font-mono">ADMIN_SPOTIFY_IDS</code> sur Vercel, puis redéploie.
        </p>
      ) : (
        <p className="text-muted-foreground">Connecte-toi avec le compte administrateur.</p>
      )}
    </div>
  );
}
