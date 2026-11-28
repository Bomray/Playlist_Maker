-- Classement entre utilisateurs : chacun choisit d'y apparaître (désactivé par défaut), avec
-- la photo de son profil Spotify.
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS public_profile boolean NOT NULL DEFAULT false;
