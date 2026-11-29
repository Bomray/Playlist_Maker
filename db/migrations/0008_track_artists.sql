-- Tous les artistes d'un morceau (principal compris), pour créditer les featurings comme
-- stats.fm. L'export Spotify ne donne que l'artiste principal : la liste vient de la
-- recherche Spotify (déjà faite pour les pochettes) et des relevés automatiques.
ALTER TABLE tracks ADD COLUMN IF NOT EXISTS artists text[];
