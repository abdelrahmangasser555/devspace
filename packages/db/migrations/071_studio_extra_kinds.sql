-- Widen studio artefact kinds for documents, diagrams, data, images, and audio.
-- Range 070-079 is reserved for studio.

ALTER TABLE studio_artifacts DROP CONSTRAINT IF EXISTS studio_artifacts_kind_check;
ALTER TABLE studio_artifacts ADD CONSTRAINT studio_artifacts_kind_check
  CHECK (kind IN ('video', 'presentations', 'finance', 'documents', 'diagrams', 'data', 'images', 'audio'));
