-- Blocages imposés par une API (429 avec un long Retry-After, ex. quota journalier de Spotify
-- en Development Mode) : on attend la date indiquée au lieu d'insister à chaque requête.
CREATE TABLE IF NOT EXISTS api_blocks (
  name text PRIMARY KEY,
  until timestamptz NOT NULL
);

-- Les artistes cherchés sans succès pendant le blocage des routes de catalogue sont recherchés
-- une fois de plus, par la recherche Spotify (plus fiable pour les noms exacts).
UPDATE artists SET checked_at = NULL WHERE image_url IS NULL;
