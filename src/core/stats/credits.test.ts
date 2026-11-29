import { describe, expect, it } from "vitest";
import { creditedArtists, featuredFromTitle, knownArtists } from "./credits";
import type { Play } from "./parse";

const known = new Set(["Nekfeu", "Bigflo & Oli", "Orelsan", "S.Pri Noir"]);
const play = (title: string, artist: string, artists?: string[]): Play => ({
  endedAt: 0,
  msPlayed: 1,
  kind: "music",
  title,
  artist,
  album: null,
  uri: null,
  skipped: null,
  offlineTs: 0,
  ...(artists ? { artists } : {}),
});

describe("featurings", () => {
  it("lit les mentions du titre", () => {
    expect(featuredFromTitle("Lie (feat. Nekfeu)", known)).toEqual(["Nekfeu"]);
    expect(featuredFromTitle("Titre [ft. Inconnu]", known)).toEqual(["Inconnu"]);
    expect(featuredFromTitle("Ma Star (with Orelsan, S.Pri Noir)", known)).toEqual([
      "Orelsan",
      "S.Pri Noir",
    ]);
    expect(featuredFromTitle("Sans featuring", known)).toEqual([]);
  });

  it("ne coupe pas un groupe connu, ni ne crée de faux artistes", () => {
    expect(featuredFromTitle("X (feat. Bigflo & Oli)", known)).toEqual(["Bigflo & Oli"]);
    // « Inconnu & Autre » : aucun des deux n'est connu, rien de sûr.
    expect(featuredFromTitle("X (feat. Inconnu & Autre)", known)).toEqual([]);
    expect(featuredFromTitle("X (feat. Nekfeu & Inconnu)", known)).toEqual(["Nekfeu"]);
  });

  it("la liste complète des artistes prime sur le titre", () => {
    expect(creditedArtists(play("Elle pleut", "Nekfeu", ["Nekfeu", "Nemir"]), known)).toEqual([
      "Nekfeu",
      "Nemir",
    ]);
    expect(creditedArtists(play("Lie (feat. Nekfeu)", "NF"), known)).toEqual(["NF", "Nekfeu"]);
  });

  it("artistes principaux connus", () => {
    expect(knownArtists([play("a", "NF"), { ...play("b", "Podcast X"), kind: "podcast" }])).toEqual(
      new Set(["NF"]),
    );
  });
});
