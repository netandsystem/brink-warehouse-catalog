import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

const DATE_MASK_TEMPLATE = 'dd/mm/aaaa';

const displayDateFormatter = new Intl.DateTimeFormat('es-VE', {
  day: '2-digit',
  month: 'short',
  year: 'numeric'
});

export function toDateInputValue(date: Date) {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function parseIsoDate(value: string): Date | undefined {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return undefined;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function formatInputDate(iso: string) {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
}

function formatDisplayDate(iso: string) {
  const parsed = parseIsoDate(iso);
  return parsed ? displayDateFormatter.format(parsed) : '';
}

function maskDateInput(raw: string, prevValue: string): string {
  const isDeleting = raw.length < prevValue.length;
  const normalized = raw
    .replace(/[\s\-]+/g, '/')
    .replace(/[^\d/]/g, '');

  if (isDeleting) {
    return normalized.replace(/\/{2,}/g, '/').replace(/^\/+/, '').slice(0, 10);
  }

  if (normalized.endsWith('/')) {
    const parts = normalized.split('/');
    if (parts.length === 2 && parts[0].length === 1) {
      return `0${parts[0]}/`;
    }
    if (parts.length === 3 && parts[0].length === 2 && parts[1].length === 1) {
      return `${parts[0]}/0${parts[1]}/`;
    }
  }

  const digits = normalized.replace(/\D/g, '').slice(0, 8);
  if (digits.length === 0) return '';
  if (digits.length < 2) return digits;
  if (digits.length === 2) return `${digits}/`;
  if (digits.length < 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  if (digits.length === 4) return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

type DateValidationResult =
  | { status: 'empty' }
  | { status: 'incomplete'; error: string }
  | { status: 'invalid'; error: string }
  | { status: 'out_of_range'; error: string }
  | { status: 'valid'; iso: string };

function validateUserDate(
  raw: string,
  bounds?: { minIso?: string; maxIso?: string; allowFuture?: boolean }
): DateValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) return { status: 'empty' };

  const match = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return { status: 'incomplete', error: 'Usa formato dd/mm/aaaa' };

  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);

  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return { status: 'invalid', error: 'Fecha inválida · verifica el día y el mes' };
  }

  const candidate = new Date(year, month - 1, day);
  if (
    candidate.getFullYear() !== year ||
    candidate.getMonth() !== month - 1 ||
    candidate.getDate() !== day
  ) {
    return { status: 'invalid', error: 'Fecha inválida · verifica el día y el mes' };
  }

  const iso = toDateInputValue(candidate);
  if (!bounds?.allowFuture) {
    const todayIso = toDateInputValue(new Date());
    if (iso > todayIso) {
      return { status: 'out_of_range', error: 'No puede ser mayor que hoy' };
    }
  }
  if (bounds?.maxIso && iso > bounds.maxIso) {
    return { status: 'out_of_range', error: `No puede ser mayor que Hasta (${formatInputDate(bounds.maxIso)})` };
  }
  if (bounds?.minIso && iso < bounds.minIso) {
    return { status: 'out_of_range', error: `No puede ser menor que Desde (${formatInputDate(bounds.minIso)})` };
  }

  return { status: 'valid', iso };
}

export type DatePickerProps = {
  id: string;
  label: string;
  value: string;
  minIso?: string;
  maxIso?: string;
  allowFuture?: boolean;
  variant?: 'capsule-row' | 'field';
  placeholder?: string;
  portalContainer?: HTMLElement | null;
  onChange: (nextIso: string) => void;
};

export function DatePicker({
  id,
  label,
  value,
  minIso,
  maxIso,
  allowFuture = false,
  variant = 'field',
  placeholder = 'Elegir fecha',
  portalContainer,
  onChange
}: DatePickerProps) {
  const [text, setText] = useState(() => formatInputDate(value));
  const [open, setOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const selectedDate = parseIsoDate(value);
  const todayDate = new Date();
  todayDate.setHours(0, 0, 0, 0);
  const minDate = minIso ? parseIsoDate(minIso) : undefined;
  const rawMaxDate = maxIso ? parseIsoDate(maxIso) : undefined;
  const effectiveMaxDate = allowFuture
    ? rawMaxDate
    : rawMaxDate && rawMaxDate < todayDate
      ? rawMaxDate
      : todayDate;

  const [viewMonth, setViewMonth] = useState<Date>(() => selectedDate ?? minDate ?? effectiveMaxDate ?? todayDate);

  useEffect(() => {
    setText(formatInputDate(value));
    setErrorMessage('');
    const parsed = parseIsoDate(value);
    if (parsed) setViewMonth(parsed);
  }, [value]);

  const disabledMatcher = minDate && effectiveMaxDate
    ? [{ before: minDate }, { after: effectiveMaxDate }]
    : minDate
      ? { before: minDate }
      : effectiveMaxDate
        ? { after: effectiveMaxDate }
        : undefined;

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen) {
      setText(formatInputDate(value));
      setErrorMessage('');
      setViewMonth(selectedDate ?? minDate ?? effectiveMaxDate ?? todayDate);
    }
  }

  function handleTextChange(raw: string) {
    const clean = maskDateInput(raw, text);
    setText(clean);

    const check = validateUserDate(clean, { minIso, maxIso, allowFuture });
    if (check.status === 'empty') {
      setErrorMessage('');
      if (value) onChange('');
      return;
    }
    if (check.status === 'incomplete') {
      setErrorMessage('');
      return;
    }
    if (check.status === 'invalid' || check.status === 'out_of_range') {
      setErrorMessage(check.error);
      return;
    }
    setErrorMessage('');
    const parsedDate = parseIsoDate(check.iso);
    if (parsedDate) setViewMonth(parsedDate);
    if (check.iso !== value) onChange(check.iso);
  }

  function commitText(closeOnValid = false) {
    const check = validateUserDate(text, { minIso, maxIso, allowFuture });
    if (check.status === 'empty') {
      setErrorMessage('');
      if (value) onChange('');
      if (closeOnValid) setOpen(false);
      return;
    }
    if (check.status !== 'valid') {
      setErrorMessage(check.error);
      return;
    }
    setErrorMessage('');
    setText(formatInputDate(check.iso));
    if (check.iso !== value) onChange(check.iso);
    if (closeOnValid) setOpen(false);
  }

  function handleSelect(day: Date | undefined) {
    setErrorMessage('');
    onChange(day ? toDateInputValue(day) : '');
    setOpen(false);
  }

  const calendarIcon = (
    <span className="movements-date-cal-icon" aria-hidden="true">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="4" width="18" height="18" rx="2" />
        <path d="M16 2v4M8 2v4M3 10h18" />
      </svg>
    </span>
  );

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        {variant === 'capsule-row' ? (
          <button
            type="button"
            className={cn('movements-date-row-trigger', open && 'is-open')}
            aria-label={`Elegir fecha ${label.toLowerCase()}`}
          >
            <span className="movements-date-row-label">{label}</span>
            <span className={cn('movements-date-row-value', !value && 'is-placeholder')}>
              {value ? formatDisplayDate(value) : placeholder}
            </span>
            {calendarIcon}
          </button>
        ) : (
          <button
            type="button"
            id={id}
            className={cn('ui-date-field-trigger', open && 'is-open')}
            aria-label={`Elegir fecha ${label.toLowerCase()}`}
          >
            <span className={cn('ui-date-field-value', !value && 'is-placeholder')}>
              {value ? formatDisplayDate(value) : placeholder}
            </span>
            {calendarIcon}
          </button>
        )}
      </PopoverTrigger>

      <PopoverContent
        className="movements-cal-popover"
        align="start"
        sideOffset={8}
        container={portalContainer}
      >
        <div className="movements-cal-head">
          <span className="movements-cal-summary">Fecha {label.toLowerCase()}</span>
          {value && (
            <button
              type="button"
              className="movements-rail-clear"
              onClick={() => { onChange(''); setOpen(false); }}
            >
              Quitar
            </button>
          )}
        </div>

        <div className="movements-cal-input-box">
          <label className="movements-cal-input-label" htmlFor={`${id}-manual`}>
            Escribir fecha
          </label>
          <div className={cn('movements-cal-input-wrap', Boolean(errorMessage) && 'is-invalid')}>
            <svg className="movements-cal-input-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
            </svg>
            <div className="movements-cal-input-stage">
              <span className="movements-cal-mask" aria-hidden="true">
                <span className="movements-cal-mask-typed">{text}</span>
                <span className="movements-cal-mask-tail">{DATE_MASK_TEMPLATE.slice(text.length)}</span>
              </span>
              <input
                id={`${id}-manual`}
                type="text"
                inputMode="numeric"
                maxLength={10}
                className="movements-cal-text-input"
                aria-label={`Escribir fecha ${label.toLowerCase()} en formato día, mes y año`}
                aria-invalid={Boolean(errorMessage) || undefined}
                value={text}
                onChange={event => handleTextChange(event.target.value)}
                onBlur={() => commitText(false)}
                onKeyDown={event => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    commitText(true);
                  }
                }}
              />
            </div>
            {text && (
              <button
                type="button"
                className="movements-cal-input-clear"
                aria-label="Borrar texto de fecha"
                onClick={() => { setText(''); setErrorMessage(''); if (value) onChange(''); }}
              >
                ×
              </button>
            )}
          </div>
          {errorMessage && (
            <span className="movements-cal-input-error" role="alert">
              {errorMessage}
            </span>
          )}
        </div>

        <Calendar
          mode="single"
          selected={selectedDate}
          month={viewMonth}
          onMonthChange={setViewMonth}
          endMonth={allowFuture ? undefined : todayDate}
          disabled={disabledMatcher}
          onSelect={handleSelect}
        />

        <div className="movements-cal-foot">
          <button
            type="button"
            className="movements-cal-today"
            onClick={() => {
              const todayIso = toDateInputValue(new Date());
              const check = validateUserDate(formatInputDate(todayIso), { minIso, maxIso, allowFuture });
              if (check.status !== 'valid') {
                setText(formatInputDate(todayIso));
                setErrorMessage(check.status === 'empty' ? '' : check.error);
                return;
              }
              onChange(todayIso);
              setOpen(false);
            }}
          >
            Hoy
          </button>
          <Button
            type="button"
            className="sup-btn-secondary sup-btn-compact"
            onClick={() => setOpen(false)}
          >
            Cerrar
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
