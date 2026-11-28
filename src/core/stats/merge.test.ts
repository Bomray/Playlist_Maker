import { describe, expect, it } from "vitest";
import { isExtendedFileName, mergeExports } from "./merge";
import type { Play } from "./parse";

const play = (iso: string, uri: string | null): Play => ({
  endedAt: Date.parse(iso),
  msPlayed: 200_000,
  kind: "music",
  title: "Lie",
  artist: "NF",
  album: null,
  uri,
  skipped: null,
  offlineTs: 0,
});

describe("fusion des deux exports Spotify", () => {
  it("reconnaît les fichiers de l'historique étendu", () => {
    expect(isExtendedFileName("x/Streaming_History_Audio_2024-2025_3.json")).toBe(true);
    expect(isExtendedFileName("MyData/StreamingHistory_music_0.json")).toBe(false);
  });

  it("l'historique étendu fait foi ; les données du compte ne comptent qu'au-delà", () => {
    const extended = [
      play("2025-01-01T10:00:12Z", "spotify:track:a"),
      play("2025-06-01T10:00:40Z", "spotify:track:a"),
    ];
    const account = [
      play("2025-03-01T10:00:00Z", null), // doublon probable : ignoré
      play("2025-06-01T10:00:00Z", null), // même minute que la dernière écoute étendue : ignoré
      play("2025-07-01T10:00:00Z", null), // plus récent que l'export étendu : gardé
    ];
    expect(mergeExports(extended, account).map((p) => new Date(p.endedAt).toISOString())).toEqual([
      "2025-01-01T10:00:12.000Z",
      "2025-06-01T10:00:40.000Z",
      "2025-07-01T10:00:00.000Z",
    ]);
  });

  it("sans historique étendu, les données du compte suffisent", () => {
    expect(mergeExports([], [play("2025-07-01T10:00:00Z", null)])).toHaveLength(1);
  });
});
