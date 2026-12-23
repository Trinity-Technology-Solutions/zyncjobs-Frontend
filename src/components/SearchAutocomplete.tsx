import { useEffect, useState } from 'react';
import AutocompleteCombobox, { type ComboboxOption } from './AutocompleteCombobox';
import { API_ENDPOINTS } from '../config/constants';
import { listingLocations } from '../utils/jobListingFilters';
import { suggestionRank } from '../utils/searchMatching';

let skillsCatalog: Promise<string[]> | undefined;

async function fetchOptions(path: string, signal?: AbortSignal): Promise<string[]> {
  const response = await fetch(API_ENDPOINTS.BASE_URL + path, { signal });
  if (!response.ok) throw new Error('Suggestions unavailable');
  const data = await response.json();
  const items = Array.isArray(data) ? data : data.cities ?? data.locations ?? data.skills ?? [];
  return items.map((item: string | { value?: string }) => typeof item === 'string' ? item : item?.value)
    .filter((name: unknown): name is string => typeof name === 'string' && Boolean(name.trim()));
}

const noOptions: ComboboxOption[] = [];
const popularLocations = ['Chennai', 'Bangalore', 'Hyderabad', 'Mumbai', 'Delhi', 'Pune', 'Remote']
  .map(value => ({ value, label: value }));

export default function SearchAutocomplete({ kind, value, onChange, onSubmit, placeholder, options = noOptions }: {
  kind: 'job' | 'location';
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  placeholder: string;
  options?: ComboboxOption[];
}) {
  const [active, setActive] = useState(false);
  const [result, setResult] = useState<{ query: string; options: ComboboxOption[] }>();
  const query = value.trim();

  useEffect(() => {
    if (!active || !query) return;
    const controller = new AbortController();
    const locationQuery = kind === 'location' ? listingLocations(query)[0] || query : query;
    const suffix = '?q=' + encodeURIComponent(locationQuery);
    const requests = kind === 'location'
      ? ['/locations/cities' + suffix, '/autocomplete/locations' + suffix, '/search/suggestions' + suffix + '&type=location']
      : ['/autocomplete/jobs' + suffix, '/search/suggestions' + suffix + '&type=company'];
    const timer = window.setTimeout(async () => {
      const sources = requests.map(path => fetchOptions(path, controller.signal));
      if (kind === 'job') {
        skillsCatalog ??= fetchOptions('/autocomplete/skills').catch(() => {
          skillsCatalog = undefined;
          return [];
        });
        sources.push(skillsCatalog);
      }
      const responses = await Promise.allSettled(sources);
      if (controller.signal.aborted) return;
      const matches = responses.flatMap(response => response.status === 'fulfilled' ? response.value : []);
      setResult({ query, options: matches.map(label => ({ label, value: label })) });
    }, 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [active, query, kind]);

  const searchQuery = kind === 'location' ? listingLocations(query)[0] || query : query;
  const suggestions = [
    ...(kind === 'location' ? popularLocations : []),
    ...options,
    ...(result?.query === query ? result.options : []),
  ];
  const ranked = suggestions.map(({ label }) => {
    const canonical = kind === 'location' && !label.includes(',') ? listingLocations(label)[0] || label : label;
    return { label: canonical, value: canonical, rank: suggestionRank(canonical, searchQuery) };
  }).filter(option => Number.isFinite(option.rank)).sort((a, b) => a.rank - b.rank);
  const visibleOptions = [...new Map(ranked.map(option => [option.value.toLowerCase(), option])).values()];

  return (
    <div onFocus={() => setActive(true)} onBlur={() => setActive(false)}>
      <AutocompleteCombobox
        ariaLabel={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        onSubmit={onSubmit}
        options={visibleOptions}
        filterOptions={false}
        freeText
        openOnFocus
        showDropdownToggle={false}
        maxOptions={8}
      />
    </div>
  );
}
