-- Écoutes comptées deux fois : un export « données du compte » (StreamingHistory_music_*.json,
-- à la minute, sans URI) importé en plus de l'historique étendu (avec URI). On garde celles de
-- l'historique étendu : même utilisateur, même titre, même artiste, à 2 minutes près.
DELETE FROM plays a USING tracks ta
WHERE a.track_id = ta.id AND ta.uri IS NULL AND ta.kind = 'music'
  AND EXISTS (
    SELECT 1 FROM plays b JOIN tracks tb ON tb.id = b.track_id
    WHERE b.user_id = a.user_id AND tb.uri IS NOT NULL
      AND tb.artist = ta.artist AND tb.title = ta.title
      AND b.ended_at BETWEEN a.ended_at - interval '2 minutes' AND a.ended_at + interval '2 minutes'
  );
