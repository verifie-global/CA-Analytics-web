export type KnowledgeEntry = { title: string; text: string };

export const knowledgeLimits = {
  entries: 200,
  characters: 2_000_000,
  title: 160,
  batchCharacters: 30_000,
} as const;

// Count the same trimmed UTF-16 strings sent when the draft is saved.
export function entryCharacters(entry: KnowledgeEntry) {
  return entry.title.trim().length + entry.text.trim().length;
}

export function knowledgeCharacters(entries: KnowledgeEntry[]) {
  return entries.reduce((sum, entry) => sum + entryCharacters(entry), 0);
}

export function knowledgeLimitLabels(formatNumber: (value: number) => string) {
  return {
    maxEntries: formatNumber(knowledgeLimits.entries),
    maxCharacters: formatNumber(knowledgeLimits.characters),
    batchCharacters: formatNumber(knowledgeLimits.batchCharacters),
  };
}
