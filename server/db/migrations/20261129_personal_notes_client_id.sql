-- Add idempotent client identifiers for notes created while Android is offline.
-- Existing notes are preserved; existing rows keep a NULL client_id.
ALTER TABLE public.personal_notes
  ADD COLUMN IF NOT EXISTS client_id VARCHAR(100);

CREATE UNIQUE INDEX IF NOT EXISTS personal_notes_client_id_uidx
  ON public.personal_notes (user_id, client_id)
  WHERE client_id IS NOT NULL;
