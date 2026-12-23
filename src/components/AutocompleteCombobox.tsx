import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
  KeyboardEvent,
  ChangeEvent,
  FocusEvent,
} from 'react';
import { ChevronDown, Loader2, Plus, Check } from 'lucide-react';
import { API_ENDPOINTS } from '../config/constants';

export interface ComboboxOption {
  value: string;
  label: string;
  disabled?: boolean;
}

type ComboboxOptionWithMeta = ComboboxOption & { isRecent?: boolean };

type DataSourceKey = 'locations' | 'cities' | 'jobTitles';

const DATA_SOURCE_URLS: Record<DataSourceKey, string> = {
  locations: `${API_ENDPOINTS.BASE_URL}/autocomplete/locations`,
  cities: `${API_ENDPOINTS.BASE_URL}/locations`,
  jobTitles: `${API_ENDPOINTS.BASE_URL}/autocomplete/jobs`,
};

const backendOptionsCache = new Map<string, ComboboxOption[]>();

export interface AutocompleteComboboxProps {
  label?: string;
  name?: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  selectedLabel?: string;
  freeText?: boolean;
  onSubmit?: () => void;
  ariaLabel?: string;
  onBlur?: () => void;
  options: ComboboxOption[];
  allowCustom?: boolean;
  customLabel?: string;
  disabled?: boolean;
  required?: boolean;
  error?: string;
  helperText?: string;
  className?: string;
  autoFocus?: boolean;
  maxOptions?: number;
  debounceMs?: number;
  loadMore?: () => Promise<ComboboxOption[]>;
  hasMore?: boolean;
  dataSource?: DataSourceKey;
  id?: string;
  showDropdownToggle?: boolean;
  openOnFocus?: boolean;
  preserveValueOnSearch?: boolean;
  dropdownClassName?: string;
  emptyMessage?: string;
  filterOptions?: boolean;
  renderOption?: (option: ComboboxOption, isSelected: boolean) => React.ReactNode;
}

export const AutocompleteCombobox: React.FC<AutocompleteComboboxProps> = ({
  label,
  name,
  placeholder = 'Search or select...',
  value,
  onChange,
  selectedLabel,
  freeText = false,
  onSubmit,
  ariaLabel,
  onBlur,
  options: allOptions = [],
  allowCustom = false,
  customLabel = 'Create new',
  disabled = false,
  required = false,
  error,
  helperText,
  className = '',
  autoFocus = false,
  maxOptions = 10,
  debounceMs = 150,
  loadMore,
  hasMore = false,
  dataSource,
  id,
  showDropdownToggle = true,
  openOnFocus = false,
  preserveValueOnSearch = false,
  dropdownClassName = '',
  emptyMessage,
  filterOptions = true,
  renderOption,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [chevronOpened, setChevronOpened] = useState(false);
  const [backendOptions, setBackendOptions] = useState<ComboboxOption[]>([]);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLLIElement | null)[]>([]);
  const debounceRef = useRef<NodeJS.Timeout>();
  const mountedRef = useRef(true);
  const isComposingRef = useRef(false);
  const justSelectedRef = useRef(false);

  const generatedId = useMemo(() => `combobox-${Math.random().toString(36).slice(2, 9)}`, []);
  const comboboxId = id || generatedId;
  const listboxId = `${comboboxId}-listbox`;
  const inputId = `${comboboxId}-input`;

  const effectiveMaxOptions = dataSource ? (freeText ? maxOptions : Math.max(maxOptions, 500)) : maxOptions;

  useEffect(() => {
    if (!dataSource) return;
    const url = DATA_SOURCE_URLS[dataSource];
    const cached = backendOptionsCache.get(url);
    if (cached) {
      setBackendOptions(cached);
      return;
    }
    let cancelled = false;
    fetch(url)
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (cancelled || !data) return;
        const raw = Array.isArray(data)
          ? data
          : data.locations || data.job_titles || data.jobTitles || data.data || [];
        const opts: ComboboxOption[] = [];
        const seen = new Set<string>();
        for (const item of raw) {
          const label = typeof item === 'object' && item !== null
            ? (item.name || item.city || item.label || item.title || '')
            : String(item ?? '');
          const clean = label.trim();
          if (!clean || seen.has(clean.toLowerCase())) continue;
          seen.add(clean.toLowerCase());
          opts.push({ value: clean, label: clean });
        }
        opts.sort((a, b) => a.label.localeCompare(b.label));
        if (opts.length === 0) return;
        backendOptionsCache.set(url, opts);
        if (!cancelled) setBackendOptions(opts);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [dataSource]);

  const mergedOptions = useMemo<ComboboxOptionWithMeta[]>(() => {
    if (!dataSource || backendOptions.length === 0) return allOptions;
    const seen = new Set<string>();
    const merged: ComboboxOptionWithMeta[] = [];
    for (const opt of [...allOptions, ...backendOptions]) {
      const key = opt.value.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(opt);
    }
    return merged;
  }, [allOptions, backendOptions, dataSource]);

  const filteredOptions = useMemo<ComboboxOptionWithMeta[]>(() => {
    const activeQuery = freeText ? value : preserveValueOnSearch && !isSearching ? '' : searchQuery;
    const opts = mergedOptions
      .filter(opt => !opt.disabled)
      .filter(opt =>
        !filterOptions || !activeQuery ||
        opt.label.toLowerCase().includes(activeQuery.toLowerCase()) ||
        opt.value.toLowerCase().includes(activeQuery.toLowerCase())
      );
    return opts.slice(0, effectiveMaxOptions);
  }, [searchQuery, isSearching, preserveValueOnSearch, mergedOptions, effectiveMaxOptions, freeText, value, filterOptions]);

  const showDropdown = freeText || (preserveValueOnSearch ? isSearching && searchQuery.length > 0 : searchQuery.length > 0)
    ? (filteredOptions.length > 0 || allowCustom || isLoading || Boolean(emptyMessage))
    : (chevronOpened && filteredOptions.length > 0);

  const selectOption = useCallback((option: ComboboxOptionWithMeta) => {
    justSelectedRef.current = true;
    onChange(option.value);
    setSearchQuery('');
    setIsSearching(false);
    setHighlightedIndex(-1);
    setIsOpen(false);
    setChevronOpened(false);
    inputRef.current?.focus();
    setTimeout(() => { justSelectedRef.current = false; }, 120);
  }, [onChange]);

  const handleCustomCreate = useCallback(() => {
    if (allowCustom && searchQuery.trim() && !filteredOptions.some(o => o.value.toLowerCase() === searchQuery.trim().toLowerCase())) {
      const newOpt = { value: searchQuery.trim(), label: searchQuery.trim() };
      selectOption(newOpt);
    }
  }, [allowCustom, searchQuery, filteredOptions, selectOption]);

  const openDropdown = useCallback(() => {
    if (!disabled) {
      setIsOpen(true);
      const selectedIdx = value ? filteredOptions.findIndex(o => o.value === value && !o.disabled) : -1;
      setHighlightedIndex(selectedIdx);
    }
  }, [disabled, value, filteredOptions]);

  const closeDropdown = useCallback(() => {
    setIsOpen(false);
    setChevronOpened(false);
    setHighlightedIndex(-1);
    setSearchQuery('');
    setIsSearching(false);
  }, []);

  const handleKeyDown = useCallback((e: KeyboardEvent<HTMLInputElement>) => {
    const options = filteredOptions;
    const maxIndex = options.length - 1;

    switch (e.key) {
      case 'ArrowDown': {
        e.preventDefault();
        if (!isOpen) {
          openDropdown();
        } else if (maxIndex >= 0) {
          setHighlightedIndex(prev => (prev < maxIndex ? prev + 1 : 0));
        }
        break;
      }
      case 'ArrowUp': {
        e.preventDefault();
        if (isOpen && maxIndex >= 0) {
          setHighlightedIndex(prev => (prev <= 0 ? maxIndex : prev - 1));
        }
        break;
      }
      case 'Enter': {
        if (isOpen && highlightedIndex >= 0 && options[highlightedIndex]) {
          e.preventDefault();
          selectOption(options[highlightedIndex]);
        } else if (freeText) {
          closeDropdown();
          if (onSubmit) {
            e.preventDefault();
            onSubmit();
          }
        } else if (isOpen && allowCustom && searchQuery.trim()) {
          e.preventDefault();
          handleCustomCreate();
        } else if (!isOpen) {
          openDropdown();
        }
        break;
      }
      case 'Backspace':
      case 'Delete': {
        if (freeText) break;
        if (preserveValueOnSearch) {
          if (!isSearching) {
            e.preventDefault();
            setIsSearching(true);
            setSearchQuery('');
            setChevronOpened(true);
            openDropdown();
          }
        } else if (value && !searchQuery) {
          e.preventDefault();
          onChange('');
        }
        break;
      }
      case 'Escape': {
        e.preventDefault();
        closeDropdown();
        inputRef.current?.blur();
        break;
      }
      case 'Tab': {
        if (freeText) {
          closeDropdown();
          break;
        }
        if (isOpen && highlightedIndex >= 0 && options[highlightedIndex]) {
          e.preventDefault();
          selectOption(options[highlightedIndex]);
        }
        closeDropdown();
        break;
      }
      case 'Home': {
        if (isOpen && maxIndex >= 0) {
          e.preventDefault();
          setHighlightedIndex(0);
        }
        break;
      }
      case 'End': {
        if (isOpen && maxIndex >= 0) {
          e.preventDefault();
          setHighlightedIndex(maxIndex);
        }
        break;
      }
      default:
        break;
    }
  }, [isOpen, filteredOptions, highlightedIndex, openDropdown, closeDropdown, selectOption, allowCustom, searchQuery, handleCustomCreate, preserveValueOnSearch, isSearching, value, onChange, freeText, onSubmit]);

  const handleInputChange = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (freeText) {
      onChange(val);
      setHighlightedIndex(-1);
    } else if (preserveValueOnSearch) {
      setIsSearching(true);
    } else if (value) {
      onChange('');
    }
    setSearchQuery(val);
    if (!isOpen) {
      setChevronOpened(true);
      openDropdown();
    }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      // debounced search if needed
    }, debounceMs);
  }, [isOpen, openDropdown, debounceMs, value, onChange, preserveValueOnSearch, freeText]);

  const handleInputBlur = useCallback((e: FocusEvent<HTMLInputElement>) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setTimeout(() => {
      if (!dropdownRef.current?.contains(e.relatedTarget as Node)) {
        closeDropdown();
        onBlur?.();
      }
    }, 100);
  }, [closeDropdown, onBlur]);

  const handleOptionClick = useCallback((option: ComboboxOptionWithMeta) => {
    selectOption(option);
  }, [selectOption]);

  const handleLoadMore = useCallback(async () => {
    if (!loadMore || isLoading) return;
    setIsLoading(true);
    try {
      await loadMore();
    } finally {
      setIsLoading(false);
    }
  }, [loadMore, isLoading]);

  useEffect(() => {
    mountedRef.current = true;
    // Clear any stale recent searches from localStorage
    try { localStorage.removeItem('combobox_recent'); } catch { /* Ignore unavailable storage. */ }
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (isOpen && highlightedIndex >= 0) {
      const el = optionRefs.current[highlightedIndex];
      el?.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIndex, isOpen]);

  useEffect(() => {
    const handleClickOutside = (event: globalThis.MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node) &&
          inputRef.current && !inputRef.current.contains(event.target as Node)) {
        closeDropdown();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [closeDropdown]);

  const renderOptions = () => {
    if (isLoading) {
      return (
        <li className="px-3 py-3 text-center text-gray-500 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading...
        </li>
      );
    }

    if (filteredOptions.length === 0) {
      if (allowCustom && searchQuery.trim()) {
        return (
          <li
            role="option"
            id={`${listboxId}-custom`}
            className="px-3 py-3 flex items-center gap-2 text-blue-600 hover:bg-blue-50 cursor-pointer"
            onClick={handleCustomCreate}
            onMouseDown={e => e.preventDefault()}
          >
            <Plus className="w-4 h-4" />
            <span>{customLabel}: "{searchQuery}"</span>
          </li>
        );
      }
      return (
        <li className="px-3 py-3 text-center text-gray-500">
          {emptyMessage || 'No matching options'}
        </li>
      );
    }

    return filteredOptions.map((opt, idx) => (
      <li
        key={opt.value}
        ref={el => { optionRefs.current[idx] = el; }}
        role="option"
        id={`${listboxId}-option-${idx}`}
        aria-selected={idx === highlightedIndex}
        aria-disabled={opt.disabled}
        className={`
          px-3 py-2.5 cursor-pointer transition-colors duration-100 flex items-center justify-between gap-2
          ${opt.disabled ? 'text-gray-400 cursor-not-allowed' : ''}
          ${idx === highlightedIndex
            ? 'bg-blue-50 text-blue-700 outline-none'
            : value === opt.value
              ? 'bg-blue-50/50 text-blue-700'
              : 'text-gray-700 hover:bg-gray-50'}
        `}
        onClick={() => !opt.disabled && handleOptionClick(opt)}
        onMouseDown={e => e.preventDefault()}
        onMouseEnter={() => !opt.disabled && setHighlightedIndex(idx)}
      >
        {renderOption ? renderOption(opt, value === opt.value) : <span className="truncate">{opt.label}</span>}
        {value === opt.value && !opt.disabled && (
          <Check className="w-4 h-4 text-blue-600 flex-shrink-0" />
        )}
      </li>
    ));
  };

  return (
    <div className="w-full">
      {label && (
        <label htmlFor={inputId} className="block text-sm font-medium text-gray-700 mb-1.5">
          {label.replace(/\s*\*\s*$/, '')} {required && <span className="text-red-500">*</span>}
        </label>
      )}
      <div className="relative">
        <div
          className={[
            'relative flex items-center rounded-lg border transition-all duration-150',
            'hover:border-gray-400 focus-within:ring-2 focus-within:ring-blue-500/20',
            'min-h-[46px]',
            disabled ? 'opacity-50 cursor-not-allowed' : '',
            error ? 'border-red-300 bg-red-50' : isOpen ? 'border-blue-300 bg-white' : 'border-gray-300 bg-white',
            className,
          ].filter(Boolean).join(' ')}
        >
          <input
            ref={inputRef}
            id={inputId}
            name={name}
            type="text"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            role="combobox"
            aria-label={ariaLabel}
            aria-autocomplete="list"
            aria-haspopup="listbox"
            aria-expanded={isOpen && showDropdown}
            aria-controls={listboxId}
            aria-activedescendant={highlightedIndex >= 0 ? `${listboxId}-option-${highlightedIndex}` : undefined}
            aria-required={required}
            aria-invalid={!!error}
            aria-describedby={error ? `${inputId}-error` : helperText ? `${inputId}-helper` : undefined}
            placeholder={placeholder}
            value={preserveValueOnSearch
              ? (isSearching ? searchQuery : (value ? selectedLabel ?? value : searchQuery))
              : (value ? selectedLabel ?? value : searchQuery)}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            onClick={() => {
              if (openOnFocus && !disabled && !isOpen) {
                setChevronOpened(true);
                openDropdown();
              }
            }}
            onFocus={() => {
              if (justSelectedRef.current) return;
              if (!isComposingRef.current) {
                if (openOnFocus) {
                  setChevronOpened(true);
                  openDropdown();
                } else if (searchQuery.length > 0) {
                  openDropdown();
                }
              }
            }}
            onBlur={handleInputBlur}
            onCompositionStart={() => { isComposingRef.current = true; }}
            onCompositionEnd={(e) => {
              isComposingRef.current = false;
              handleInputChange(e as unknown as ChangeEvent<HTMLInputElement>);
            }}
            disabled={disabled}
            required={required}
            className={`flex-1 min-w-0 w-full px-4 py-3 bg-transparent border-none outline-none text-gray-900 placeholder:text-gray-400 disabled:cursor-not-allowed ${showDropdownToggle || isLoading ? 'pr-10' : ''}`}
            autoFocus={autoFocus}
          />
          {showDropdownToggle && (
            <button
              type="button"
              tabIndex={-1}
              onClick={() => {
                if (isOpen) { closeDropdown(); }
                else { setChevronOpened(true); openDropdown(); }
              }}
              onMouseDown={e => e.preventDefault()}
              disabled={disabled}
              aria-label={isOpen ? 'Close dropdown' : 'Open dropdown'}
              className="absolute right-3 p-1 text-gray-400 hover:text-gray-600 transition-colors"
            >
              <ChevronDown className={`w-5 h-5 transition-transform duration-150 ${isOpen ? 'rotate-180' : ''}`} />
            </button>
          )}
          {isLoading && (
            <Loader2 className="absolute right-10 w-5 h-5 animate-spin text-blue-500" />
          )}
        </div>

        {isOpen && showDropdown && (
          <div
            ref={dropdownRef}
            role="listbox"
            id={listboxId}
            aria-label={label || 'Options'}
            className={`
              absolute z-[9999] mt-1 ${dropdownClassName || 'w-full'} max-h-60 overflow-auto
              bg-white border border-gray-200 rounded-lg shadow-lg
              animate-dropdown-in
            `}
          >
            <ul ref={listRef} className="py-1">
              {renderOptions()}
            </ul>
            {hasMore && !isLoading && (
              <div className="border-t border-gray-100 px-3 py-2">
                <button
                  type="button"
                  onClick={handleLoadMore}
                  className="w-full text-sm text-blue-600 hover:text-blue-700 font-medium"
                >
                  Load more options
                </button>
              </div>
            )}
          </div>
        )}

        {error && (
          <p id={`${inputId}-error`} className="mt-1.5 text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
        {helperText && !error && (
          <p id={`${inputId}-helper`} className="mt-1.5 text-sm text-gray-500">
            {helperText}
          </p>
        )}
      </div>
    </div>
  );
};

export default AutocompleteCombobox;
