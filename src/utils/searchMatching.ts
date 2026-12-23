import { filterKey, listingLocations } from './jobListingFilters';

export function matchesSearchKeyword(value: unknown, query: string): boolean {
  const pattern = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return !pattern || new RegExp(`(?:^|[^\\p{L}\\p{N}])${pattern}(?=$|[^\\p{L}\\p{N}])`, 'iu').test(String(value ?? ''));
}

export function matchesSearchLocation(value: unknown, query: string): boolean {
  const places = listingLocations(query);
  const labels = listingLocations(value).map(filterKey);
  return places.length === 0
    ? matchesSearchKeyword(value, query)
    : places.every(place => labels.includes(filterKey(place)) || matchesSearchKeyword(value, place));
}

export function suggestionRank(label: string, query: string): number {
  const text = label.toLowerCase();
  const term = query.trim().toLowerCase();
  if (text === term) return 0;
  if (text.startsWith(term)) return 1;
  if (text.includes(term)) return 2;
  // Recover adjacent-letter typos such as "recat".
  if (term.length >= 4 && [...term.slice(1)].some((_, i) =>
    text.startsWith(term.slice(0, i) + term[i + 1] + term[i] + term.slice(i + 2)))) return 3;
  return Infinity;
}
