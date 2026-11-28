import { expect, test } from "@playwright/test";
import { signIn } from "./fixtures/conversion";

test("sans connexion : invitation à se connecter", async ({ page }) => {
  await page.goto("/classement");
  await expect(page.getByRole("heading", { name: "Classement", level: 1 })).toBeVisible();
  await expect(
    page.getByRole("main").getByRole("link", { name: "Se connecter à Spotify" }),
  ).toBeVisible();
});

test("connecté : apparaître dans le classement, puis s'en retirer", async ({ page }, testInfo) => {
  // Une seule exécution : desktop et mobile partagent l'utilisateur de test.
  test.skip(testInfo.project.name !== "desktop", "écrit en base : une seule fois");
  await signIn(page);
  await page.request.post("/api/social/visibility", { data: { visible: false } });

  await page.goto("/classement");
  const toggle = page.getByRole("switch", { name: "Apparaître dans le classement" });
  await expect(toggle).not.toBeChecked();
  await expect(page.getByText("personne ne voit tes stats")).toBeVisible();

  // Clic plutôt que check() : la case n'est cochée qu'après la réponse du serveur.
  await toggle.click();
  const board = page.getByRole("region", { name: /Classement/ });
  await expect(board.getByText("toi", { exact: true })).toBeVisible();
  await expect(board).toContainText("depuis le début");
  // Période et tri.
  await page.getByRole("button", { name: "Aujourd'hui" }).click();
  await expect(board).toContainText("aujourd'hui");
  await board.getByRole("button", { name: "Écoutes" }).click();
  await expect(board).toContainText(/écoute/);

  await page.getByRole("switch", { name: "Apparaître dans le classement" }).click();
  await expect(page.getByText("personne ne voit tes stats")).toBeVisible();
});
