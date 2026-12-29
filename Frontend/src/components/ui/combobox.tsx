import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export type ComboboxOption = {
  value: string;
  label: string;
};

type ComboboxProps = {
  id?: string;
  label: string;
  value: string;
  options: readonly string[] | readonly ComboboxOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  invalid?: boolean;
  allowClear?: boolean;
  inputMode?: 'text' | 'numeric';
  autoFocus?: boolean;
  portalContainer?: HTMLElement | null;
  onChange: (value: string) => void;
};

export function Combobox({
  id,
  label,
  value,
  options,
  placeholder = 'Seleccionar…',
  searchPlaceholder = 'Buscar…',
  emptyText = 'Sin resultados',
  disabled = false,
  invalid = false,
  allowClear = true,
  inputMode = 'text',
  autoFocus = false,
  portalContainer,
  onChange
}: ComboboxProps) {
  const generatedId = useId();
  const triggerId = id ?? generatedId;
  const listId = `${triggerId}-listbox`;
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const normalized = useMemo<ComboboxOption[]>(
    () => options.map(opt => (typeof opt === 'string' ? { value: opt, label: opt } : opt)),
    [options]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toUpperCase();
    if (!q) return normalized;
    return normalized.filter(opt => opt.label.toUpperCase().includes(q) || opt.value.toUpperCase().includes(q));
  }, [normalized, search]);

  const selectedOption = normalized.find(opt => opt.value === value);

  useEffect(() => {
    if (!open) {
      setSearch('');
      setActiveIndex(0);
      return;
    }
    const idx = filtered.findIndex(opt => opt.value === value);
    setActiveIndex(idx >= 0 ? idx : 0);
    const frame = requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (activeIndex >= filtered.length) setActiveIndex(Math.max(0, filtered.length - 1));
  }, [filtered.length, activeIndex]);

  function selectOption(next: string) {
    onChange(next);
    setOpen(false);
  }

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!filtered.length) return;
      const next = (activeIndex + 1) % filtered.length;
      setActiveIndex(next);
      document.getElementById(`${listId}-opt-${next}`)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!filtered.length) return;
      const next = (activeIndex - 1 + filtered.length) % filtered.length;
      setActiveIndex(next);
      document.getElementById(`${listId}-opt-${next}`)?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (filtered[activeIndex]) selectOption(filtered[activeIndex].value);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  }

  return (
    <Popover open={open} onOpenChange={next => { if (!disabled) setOpen(next); }}>
      <PopoverTrigger asChild>
        <Button
          id={triggerId}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={label}
          aria-invalid={invalid || undefined}
          disabled={disabled}
          autoFocus={autoFocus}
          className={cn('ui-combobox-trigger', !selectedOption && 'is-placeholder')}
        >
          <span className="truncate">{selectedOption ? selectedOption.label : placeholder}</span>
          <svg className="ui-combobox-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m7 15 5 5 5-5" />
            <path d="m7 9 5-5 5 5" />
          </svg>
        </Button>
      </PopoverTrigger>
      <PopoverContent container={portalContainer} className="ui-combobox-content" align="start" sideOffset={4}>
        <div className="ui-combobox-search-wrap">
          <svg className="ui-combobox-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <Input
            ref={searchInputRef}
            className="ui-combobox-search"
            value={search}
            inputMode={inputMode}
            placeholder={searchPlaceholder}
            aria-label={`Filtrar ${label.toLowerCase()}`}
            aria-autocomplete="list"
            aria-controls={listId}
            aria-activedescendant={filtered[activeIndex] ? `${listId}-opt-${activeIndex}` : undefined}
            onChange={event => { setSearch(event.target.value); setActiveIndex(0); }}
            onKeyDown={handleSearchKeyDown}
          />
          {allowClear && value && (
            <button
              type="button"
              className="ui-combobox-clear"
              aria-label={`Limpiar ${label.toLowerCase()}`}
              onClick={() => selectOption('')}
            >
              Limpiar
            </button>
          )}
        </div>
        <div id={listId} role="listbox" aria-label={label} className="ui-combobox-list">
          {filtered.length ? filtered.map((opt, index) => {
            const isSelected = opt.value === value;
            const isActive = index === activeIndex;
            return (
              <button
                key={opt.value}
                id={`${listId}-opt-${index}`}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={cn('ui-combobox-item', isActive && 'is-active', isSelected && 'is-selected')}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectOption(opt.value)}
              >
                <span>{opt.label}</span>
                {isSelected && (
                  <svg className="ui-combobox-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </button>
            );
          }) : <div className="ui-combobox-empty">{emptyText}</div>}
        </div>
      </PopoverContent>
    </Popover>
  );
}
