// One workspace-wide receipt per file set. Never store a private preview, the
// uploaded zip, or source text here. An undone receipt invalidates old reviews.
export const notionMigration = `
  CREATE TABLE IF NOT EXISTS notion_imports (
    fingerprint TEXT PRIMARY KEY,
    id TEXT UNIQUE NOT NULL,
    owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    items JSONB NOT NULL,
    baseline TEXT NOT NULL,
    undone BOOLEAN NOT NULL DEFAULT false
  );
`;
