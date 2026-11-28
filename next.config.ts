import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // PGlite (tests de bout en bout) charge des fichiers WebAssembly : ne pas l'empaqueter.
  serverExternalPackages: ["@electric-sql/pglite"],
  partialPrefetching: true,
  // Tests de bout en bout : le bouton des outils de dev (en bas à gauche) recouvre l'onglet
  // « Stats » de la barre du bas sur téléphone et intercepte les clics.
  devIndicators: process.env.E2E ? false : undefined,
  // Les stats sont désormais la page d'accueil : les anciens liens vers /stats y mènent.
  async redirects() {
    return [{ source: "/stats", destination: "/", permanent: true }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
