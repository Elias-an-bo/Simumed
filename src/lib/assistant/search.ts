import { keywords, normalize } from "./brain";

/** Ordena produtos pelo número de palavras da busca presentes no nome (sem acento) ou pelo código. */
export function rankProducts<T extends { name: string; sku: string }>(items: T[], query: string, limit = 4): T[] {
  const q = normalize(query);
  const bySku = items.filter((i) => normalize(i.sku) === q);
  if (bySku.length) return bySku.slice(0, limit);
  const terms = keywords(query);
  if (!terms.length) return [];
  const scored = items
    .map((item) => {
      const name = ` ${normalize(item.name)}`;
      let hits = 0;
      let starts = 0;
      for (const term of terms) {
        if (name.includes(term)) hits++;
        if (name.includes(` ${term}`)) starts++;
      }
      return { item, hits, starts };
    })
    .filter((s) => s.hits > 0);
  if (!scored.length) return [];
  const best = Math.max(...scored.map((s) => s.hits));
  return scored
    .filter((s) => s.hits === best)
    .sort((a, b) => b.starts - a.starts)
    .slice(0, limit)
    .map((s) => s.item);
}
