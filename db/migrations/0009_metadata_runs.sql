-- Remplissage des métadonnées (featurings, pochettes) d'un utilisateur après son import :
-- un seul passage à la fois par utilisateur (signe de vie), comme les imports.
CREATE TABLE IF NOT EXISTS metadata_runs (
  user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  heartbeat timestamptz
);

-- Date à laquelle la liste des artistes d'un morceau a été connue : la page ne redemande que
-- les morceaux complétés depuis sa dernière mise à jour.
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS artists_at timestamptz;
UPDATE tracks SET artists_at = now() WHERE artists IS NOT NULL AND artists_at IS NULL;
