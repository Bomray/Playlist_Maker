-- Index pour les requêtes devenues courantes (optimisations du 29/11/2026).

-- Écoutes d'un morceau : jointures depuis `tracks` (titres à analyser par temps d'écoute,
-- titres d'un utilisateur, featurings complétés). La clé primaire commence par user_id puis
-- ended_at, inutilisable pour retrouver les écoutes d'un morceau.
CREATE INDEX IF NOT EXISTS plays_track ON plays (track_id);

-- Morceaux restant à analyser (featurings) : la tâche horaire et le remplissage après import
-- les cherchent à chaque lot.
CREATE INDEX IF NOT EXISTS tracks_to_analyze ON tracks (id) WHERE artists IS NULL AND kind = 'music';

-- Relevés automatiques récents (back-office : par heure, sur 24 h).
CREATE INDEX IF NOT EXISTS plays_api_ended ON plays (ended_at) WHERE source = 'api';
