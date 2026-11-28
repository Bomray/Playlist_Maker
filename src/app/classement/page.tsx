import type { Metadata } from "next";
import { Suspense } from "react";
import { PageIntro } from "@/components/layout/page-intro";
import { LeaderboardApp } from "@/components/social/leaderboard-app";
import { readSpotifySession } from "@/providers/spotify/session";

export const metadata: Metadata = { title: "Classement" };

export default function LeaderboardPage() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 pt-8 sm:px-6 sm:pt-12">
      <PageIntro title="Classement">
        Qui a écouté le plus de musique ? Entre les inscrits qui ont choisi d&apos;y apparaître, sur
        la période de ton choix.
      </PageIntro>
      {/* Lecture du cookie de session au moment de la requête : derrière un Suspense. */}
      <Suspense fallback={<p className="text-sm text-muted-foreground">Chargement…</p>}>
        <SessionGate />
      </Suspense>
    </main>
  );
}

async function SessionGate() {
  const session = await readSpotifySession();
  if (!session) {
    return (
      <div className="glass flex flex-col items-start gap-3 rounded-2xl p-5 text-sm">
        <p>Connecte-toi à Spotify pour voir le classement et y apparaître.</p>
        {/* Lien simple (pas <Link>) : la connexion passe par une redirection serveur. */}
        <a
          href="/api/auth/spotify/login"
          className="inline-flex h-10 items-center rounded-full bg-primary px-5 font-medium text-primary-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          Se connecter à Spotify
        </a>
      </div>
    );
  }
  return <LeaderboardApp />;
}
