/** Remove calendar decoration while preserving distances that only appear in the title. */
export function workoutTitle(title: string | null | undefined): string {
  if (!title) return 'Planirano trčanje';
  const clean = title.replace(/^🏃(?:‍[♂♀]️?)?\s*/u, '').trim();
  const suffix = /\s*•\s*(\d+(?:[.,]\d+)?)\s*km$/i.exec(clean);
  if (!suffix) return clean || title;
  const name = clean.slice(0, suffix.index).trim();
  const prefix = /^(\d+(?:[.,]\d+)?)\s*km\b/i.exec(name);
  return prefix && prefix[1].replace(',', '.') === suffix[1].replace(',', '.') ? name : clean;
}
