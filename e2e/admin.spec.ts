import { expect, test } from "@playwright/test";
import { signIn } from "./fixtures/conversion";

test("sans connexion : back-office fermé, route introuvable", async ({ page }) => {
  await page.goto("/admin");
  await expect(page.getByText("Accès réservé.")).toBeVisible();
  expect((await page.request.get("/api/admin/stats")).status()).toBe(404);
});

test("administrateur : chiffres, activité par heure, utilisateurs, base", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Vue d'ensemble" })).toBeVisible();
  await expect(page.getByText("utilisateurs", { exact: true })).toBeVisible();
  await expect(page.getByText("Pochettes trouvées", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Utilisateurs" })).toBeVisible();
  // « Testeur » peut aussi figurer dans les imports récents (autres tests) : la première cellule
  // suffit, le tableau des utilisateurs vient avant.
  await expect(page.getByRole("cell", { name: "Testeur" }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Base de données" })).toBeVisible();
});
