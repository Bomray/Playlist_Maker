-- Import d'un export en tâche de fond : le navigateur envoie ses écoutes (déjà réduites aux
-- champs utiles, compressées) en quelques morceaux, puis peut être fermé ; le serveur les
-- enregistre par tranches. Les morceaux sont supprimés dès la fin de l'import.
CREATE TABLE IF NOT EXISTS import_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('receiving', 'processing', 'done', 'failed')),
  chunks int NOT NULL,
  total int NOT NULL,
  done int NOT NULL DEFAULT 0,
  inserted int NOT NULL DEFAULT 0,
  error text,
  -- Dernier signe de vie du serveur qui traite l'import : évite deux traitements en même
  -- temps, et permet de reprendre un import interrompu.
  heartbeat timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS import_jobs_user ON import_jobs (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS import_job_chunks (
  job_id uuid NOT NULL REFERENCES import_jobs (id) ON DELETE CASCADE,
  n int NOT NULL,
  -- Écoutes compressées (gzip), en base64.
  data text NOT NULL,
  -- Écoutes du morceau déjà enregistrées (reprise après interruption).
  offset_done int NOT NULL DEFAULT 0,
  PRIMARY KEY (job_id, n)
);
