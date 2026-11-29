import { expect, test } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { signIn } from "./fixtures/conversion";

// Sur un serveur qui démarre, le worker est compilé à sa première utilisation (plusieurs
// secondes, davantage quand les tests tournent en parallèle) : marge large pour tout le fichier.
test.describe.configure({ timeout: 90_000 });

// Export inventé : 3 écoutes de « Titre A » et 1 de « Titre B » en 2024, 1 en 2025,
// 1 lecture passée (< 30 s) et 1 épisode de podcast.
function entry(ts: string, ms: number, title: string | null, episode: string | null = null) {
  return {
    ts,
    ms_played: ms,
    ip_addr: "203.0.113.7",
    master_metadata_track_name: title,
    master_metadata_album_artist_name: title ? "Artiste test" : null,
    master_metadata_album_album_name: title ? "Album test" : null,
    spotify_track_uri: title ? `spotify:track:${title.replace(/\W/g, "")}` : null,
    episode_name: episode,
    episode_show_name: episode ? "Podcast test" : null,
    skipped: false,
  };
}

const history = [
  entry("2024-03-10T20:00:00Z", 3_600_000, "Titre A"),
  entry("2024-03-11T20:00:00Z", 3_600_000, "Titre A"),
  entry("2024-03-12T20:00:00Z", 3_600_000, "Titre A"),
  entry("2024-04-01T08:00:00Z", 3_600_000, "Titre B"),
  entry("2024-04-01T08:10:00Z", 5_000, "Titre B"),
  entry("2025-01-05T12:00:00Z", 3_600_000, "Titre B"),
  entry("2025-01-06T12:00:00Z", 1_800_000, null, "Épisode 1"),
];

function exportZip(): Buffer {
  const zip = zipSync({
    "Spotify Extended Streaming History/Streaming_History_Audio_2024-2025_0.json": strToU8(
      JSON.stringify(history),
    ),
    "Spotify Extended Streaming History/ReadMeFirst_ExtendedStreamingHistory.pdf": strToU8("%PDF"),
  });
  return Buffer.from(zip);
}

test("export .zip → chiffres clés, tops et filtre par année", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel(/Dépose ton export Spotify/).setInputFiles({
    name: "my_spotify_data.zip",
    mimeType: "application/zip",
    buffer: exportZip(),
  });

  // 5 h d'écoute de musique (5 × 1 h + 5 s), 5 écoutes (la lecture de 5 s ne compte pas).
  const tiles = page.getByRole("region", { name: "Chiffres clés" });
  // Délai long : sur un serveur qui démarre, le worker est compilé à sa première utilisation.
  await expect(tiles).toContainText("300minutes d'écoute", { timeout: 60_000 });
  await expect(tiles).toContainText("5écoutes");
  await expect(tiles).toContainText("Podcasts");
  await expect(page.getByRole("list").filter({ hasText: "Titre A" }).first()).toContainText(
    "3 écoutes",
  );

  await page.getByRole("button", { name: "2025" }).click();
  await expect(tiles).toContainText("1écoutes");
  await expect(page.getByRole("button", { name: "2025" })).toHaveAttribute("aria-pressed", "true");
  await expect(tiles).toContainText("Temps d'écoute en 2025");
  await expect(page.getByRole("region", { name: "Tes n°1 de la période" })).toContainText(
    "Titre B",
  );
});

test("minutes par défaut, bascule en heures mémorisée", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel(/Dépose ton export Spotify/).setInputFiles({
    name: "my_spotify_data.zip",
    mimeType: "application/zip",
    buffer: exportZip(),
  });
  const tiles = page.getByRole("region", { name: "Chiffres clés" });
  await expect(tiles).toContainText("300minutes d'écoute", { timeout: 60_000 });

  await tiles.getByRole("button", { name: "Heures" }).click();
  await expect(tiles).toContainText("5heures d'écoute");
  // La préférence s'applique partout, y compris dans les tops.
  await page.getByRole("button", { name: "Temps", exact: true }).click();
  await expect(page.getByRole("region", { name: "Tops" })).toContainText("3 h");
  expect(await page.evaluate(() => localStorage.getItem("wavl-duration-unit"))).toBe("hours");
});

test("évolution : courbe puis calendrier jour par jour", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel(/Dépose ton export Spotify/).setInputFiles({
    name: "my_spotify_data.zip",
    mimeType: "application/zip",
    buffer: exportZip(),
  });
  const evolution = page.getByRole("region", { name: "Évolution" });
  await expect(evolution.getByRole("img", { name: /Courbe du temps d'écoute/ })).toBeVisible({
    timeout: 60_000,
  });
  await evolution.getByRole("button", { name: "Calendrier" }).click();
  await expect(evolution).toContainText(/5 jours d'écoute sur/);
});

test("fichier sans historique : message clair", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel(/Dépose ton export Spotify/).setInputFiles({
    name: "autre.zip",
    mimeType: "application/zip",
    buffer: Buffer.from(zipSync({ "Userdata.json": strToU8("{}") })),
  });
  // Filtre : Next.js ajoute sa propre zone role="alert" (annonce des changements de page).
  await expect(page.getByRole("alert").filter({ hasText: "Lecture impossible" })).toContainText(
    "Aucun historique d'écoute trouvé",
    { timeout: 60_000 },
  );
});

// Les deux parcours connectés partagent l'utilisateur de test : l'un après l'autre.
test.describe.serial("connecté", () => {
  test("enregistrer l'export, le retrouver, puis le supprimer", async ({ page }, testInfo) => {
    // Une seule exécution : desktop et mobile partagent l'utilisateur de test et son historique.
    test.skip(
      testInfo.project.name !== "desktop",
      "parcours avec écriture en base : une seule fois",
    );
    await signIn(page);
    // Point de départ propre (le serveur de test peut être réutilisé d'une exécution à l'autre).
    await page.request.delete("/api/stats/history");

    await page.goto("/");
    await expect(page.getByText("Aucun historique enregistré dans ton compte")).toBeVisible({
      timeout: 60_000,
    });

    await page.getByLabel(/Dépose ton export Spotify/).setInputFiles({
      name: "my_spotify_data.zip",
      mimeType: "application/zip",
      buffer: exportZip(),
    });
    const tiles = page.getByRole("region", { name: "Chiffres clés" });
    await expect(tiles).toContainText("5écoutes", { timeout: 60_000 });

    await page.getByRole("button", { name: "Enregistrer dans mon compte" }).click();
    await expect(page.getByText(/7 nouvelles/)).toBeVisible();

    // Rechargement : l'historique vient maintenant du compte, sans redéposer le fichier.
    await page.reload();
    await expect(page.getByText("7 écoutes enregistrées")).toBeVisible({ timeout: 60_000 });
    // Deuxième rechargement : historique repris du navigateur (le serveur confirme « inchangé »).
    await page.reload();
    await expect(page.getByText("7 écoutes enregistrées")).toBeVisible({ timeout: 60_000 });
    await expect(tiles).toContainText("5écoutes");
    // Détail de l'historique : tout vient de l'export.
    await expect(
      page.getByText(/7 écoutes venant de ton export Spotify, du 10 mars 2024/),
    ).toBeVisible();
    await expect(tiles).toContainText("5écoutes");

    await page.getByRole("button", { name: "Supprimer mes données d'écoute" }).click();
    await page.getByRole("button", { name: "Oui, tout supprimer" }).click();
    await expect(page.getByText("7 écoutes supprimées de ton compte.")).toBeVisible();
  });

  test("pochettes et photos dans la mosaïque et les tops", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "écrit en base : une seule fois");
    await signIn(page);
    await page.request.delete("/api/stats/history");
    // Images simulées : la vraie route lit le cache rempli par la tâche horaire.
    const cover = (color: string) =>
      `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${color}"/></svg>`)}`;
    await page.route("**/api/stats/images", (route) =>
      route.fulfill({
        json: {
          tracks: { "spotify:track:TitreA": cover("red") },
          artists: { "Artiste test": cover("blue") },
          albums: {},
        },
      }),
    );
    await page.goto("/");
    await page.getByLabel(/Dépose ton export Spotify/).setInputFiles({
      name: "my_spotify_data.zip",
      mimeType: "application/zip",
      buffer: exportZip(),
    });
    const mosaic = page.getByRole("region", { name: "Tes n°1 de la période" });
    await expect(mosaic.locator("img")).toHaveCount(2, { timeout: 60_000 });
    await expect(mosaic.locator(`img[src="${cover("blue")}"]`)).toBeVisible();
    await expect(page.getByRole("region", { name: "Tops" }).locator("img").first()).toHaveAttribute(
      "src",
      cover("red"),
    );
  });
});

test("pages de détail : artiste, puis titre, puis retour", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel(/Dépose ton export Spotify/).setInputFiles({
    name: "my_spotify_data.zip",
    mimeType: "application/zip",
    buffer: exportZip(),
  });
  const mosaic = page.getByRole("region", { name: "Tes n°1 de la période" });
  await mosaic.getByRole("link", { name: "Artiste n°1 : Artiste test" }).click({ timeout: 60_000 });
  await expect(page).toHaveURL(/\?artiste=Artiste\+test/);
  const header = page.getByRole("region", { name: "Chiffres clés" });
  await expect(header.getByRole("heading", { name: "Artiste test" })).toBeVisible();
  await expect(header).toContainText("n°1 de tes artistes");
  await expect(header).toContainText("5écoutes");

  await page
    .getByRole("region", { name: "Ses titres et albums" })
    .getByRole("link", { name: "Titre A" })
    .click();
  await expect(page).toHaveURL(/titre=Titre\+A/);
  await expect(header.getByRole("heading", { name: "Titre A" })).toBeVisible();
  await expect(header).toContainText("3écoutes");

  // La période s'applique aussi aux pages de détail.
  await page.getByRole("button", { name: "2025" }).click();
  await expect(page.getByText("Aucune écoute en 2025")).toBeVisible();

  await page.getByRole("button", { name: "Toutes mes stats" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("region", { name: "Tes n°1 de la période" })).toBeVisible();
});

test("tous les tops : onglets, recherche, tri", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel(/Dépose ton export Spotify/).setInputFiles({
    name: "my_spotify_data.zip",
    mimeType: "application/zip",
    buffer: exportZip(),
  });
  await page.getByRole("link", { name: "Tous les tops" }).click({ timeout: 60_000 });
  await expect(page).toHaveURL(/\?tops=titres/);
  const tops = page.getByRole("region", { name: /Tous les tops/ });
  await expect(tops).toContainText("2 titres");
  await expect(tops.getByRole("listitem").first()).toContainText("Titre A");

  await tops.getByRole("searchbox").fill("titre b");
  await expect(tops).toContainText("1 titre trouvé");
  await expect(tops.getByRole("listitem")).toHaveCount(1);
  await expect(tops.getByRole("listitem").first()).toContainText("Titre B");

  await tops.getByRole("tab", { name: "Artistes" }).click();
  await expect(page).toHaveURL(/\?tops=artistes/);
  await tops.getByRole("searchbox").fill("");
  await expect(tops.getByRole("listitem").first()).toContainText("Artiste test");
  await expect(tops.getByRole("listitem").first()).toContainText("5 écoutes");
});

test("historique : année → mois → jour, écoutes du plus récent au plus ancien", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel(/Dépose ton export Spotify/).setInputFiles({
    name: "my_spotify_data.zip",
    mimeType: "application/zip",
    buffer: exportZip(),
  });
  await expect(page.getByRole("region", { name: "Chiffres clés" })).toBeVisible({
    timeout: 60_000,
  });
  await page
    .getByRole("navigation", { name: "Navigation principale" })
    .getByRole("link", { name: /Historique/ })
    .click();
  await expect(page).toHaveURL(/\?historique/);
  const history = page.getByRole("region", { name: /Historique/ });
  // Le plus récent est ouvert : janvier 2025, dimanche 5 janvier (l'épisode du 6 est un podcast).
  await expect(history).toContainText("2025");
  await expect(history).toContainText("Janvier");
  await expect(history.getByRole("listitem").first()).toContainText("Podcast");
  // Ouvrir 2024 → mars → le 12 : une écoute de Titre A.
  await history.getByText("2024", { exact: true }).click();
  await history.getByText("Mars", { exact: true }).click();
  await history.getByText(/Mardi 12 mars/).click();
  await expect(history.getByRole("link", { name: "Titre A" })).toBeVisible();
});

test("revenir de Convertir garde les stats chargées", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel(/Dépose ton export Spotify/).setInputFiles({
    name: "my_spotify_data.zip",
    mimeType: "application/zip",
    buffer: exportZip(),
  });
  const tiles = page.getByRole("region", { name: "Chiffres clés" });
  await expect(tiles).toContainText("5écoutes", { timeout: 60_000 });
  const nav = page.getByRole("navigation", { name: "Navigation principale" });
  await nav.getByRole("link", { name: /Convertir/ }).click();
  await expect(page).toHaveURL(/\/convertir/);
  await nav.getByRole("link", { name: /Stats/ }).click();
  // Sans rien redéposer : le worker et ses écoutes sont restés en mémoire.
  await expect(tiles).toContainText("5écoutes");
  await nav.getByRole("link", { name: /Tops/ }).click();
  await expect(page.getByRole("region", { name: /Tous les tops/ })).toContainText("2 titres");
});
