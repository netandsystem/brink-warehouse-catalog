import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { closeIcon, quantity, type Product } from './products';

export const movementOperations = [
  { code: 'FAC', label: 'Factura', tone: 'out' },
  { code: 'DEV', label: 'Dev. venta', tone: 'in' },
  { code: 'COM', label: 'Compra', tone: 'in' },
  { code: 'DEC', label: 'Dev. compra', tone: 'out' },
  { code: 'CAR', label: 'Cargo', tone: 'in' },
  { code: 'DES', label: 'Descargo', tone: 'out' },
  { code: 'AJU', label: 'Ajuste', tone: 'neutral' }
] as const;

type OperationCode = (typeof movementOperations)[number]['code'];

const operationMeta = Object.fromEntries(movementOperations.map(item => [item.code, item])) as Record<
  string,
  (typeof movementOperations)[number]
>;

type MovementProductSummary = {
  sku: string;
  description: string;
  brand?: string | null;
  quantity: number;
  imageUrl?: string | null;
};

type MovementRow = {
  sku: string;
  description: string;
  operation: string;
  document: string;
  issuedAt: string;
  customerName?: string | null;
  seller?: string | null;
  quantity: number;
};

type MovementsResponse = {
  sku: string;
  product?: MovementProductSummary | null;
  movements: MovementRow[];
  page: number;
  hasMore: boolean;
};

const datePresets = [
  { label: 'Hoy', days: 0 },
  { label: '7d', days: 7 },
  { label: '30d', days: 30 },
  { label: '90d', days: 90 }
] as const;

function toDateInputValue(date: Date) {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function parseIsoDate(value: string): Date | undefined {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return undefined;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function formatInputDate(iso: string) {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
}

function maskDateInput(raw: string, prevValue: string): string {
  const isDeleting = raw.length < prevValue.length;
  const normalized = raw
    .replace(/[\s\-]+/g, '/')
    .replace(/[^\d/]/g, '');

  // When deleting, just clean stray duplicate/leading slashes without re-inserting slashes
  if (isDeleting) {
    return normalized.replace(/\/{2,}/g, '/').replace(/^\/+/, '').slice(0, 10);
  }

  // Handle explicit separator after 1-digit day or month (e.g. "5/" -> "05/", "05/3/" -> "05/03/")
  if (normalized.endsWith('/')) {
    const parts = normalized.split('/');
    if (parts.length === 2 && parts[0].length === 1) {
      return `0${parts[0]}/`;
    }
    if (parts.length === 3 && parts[0].length === 2 && parts[1].length === 1) {
      return `${parts[0]}/0${parts[1]}/`;
    }
  }

  // Otherwise extract up to 8 digits and auto-format as dd/mm/aaaa
  const digits = normalized.replace(/\D/g, '').slice(0, 8);
  if (digits.length === 0) return '';
  if (digits.length < 2) return digits;
  if (digits.length === 2) return `${digits}/`;
  if (digits.length < 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  if (digits.length === 4) return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

const DATE_MASK_TEMPLATE = 'dd/mm/aaaa';

type DateValidationResult =
  | { status: 'empty' }
  | { status: 'incomplete'; error: string }
  | { status: 'invalid'; error: string }
  | { status: 'out_of_range'; error: string }
  | { status: 'valid'; iso: string };

function validateUserDate(
  raw: string,
  bounds?: { minIso?: string; maxIso?: string }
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
  const todayIso = toDateInputValue(new Date());
  if (iso > todayIso) {
    return { status: 'out_of_range', error: 'No puede ser mayor que hoy' };
  }
  if (bounds?.maxIso && iso > bounds.maxIso) {
    return { status: 'out_of_range', error: `No puede ser mayor que Hasta (${formatInputDate(bounds.maxIso)})` };
  }
  if (bounds?.minIso && iso < bounds.minIso) {
    return { status: 'out_of_range', error: `No puede ser menor que Desde (${formatInputDate(bounds.minIso)})` };
  }

  return { status: 'valid', iso };
}

const displayDateFormatter = new Intl.DateTimeFormat('es-VE', {
  day: '2-digit',
  month: 'short',
  year: 'numeric'
});

function formatDisplayDate(iso: string) {
  const parsed = parseIsoDate(iso);
  return parsed ? displayDateFormatter.format(parsed) : '';
}

function DateInputRow({
  id,
  label,
  value,
  minIso,
  maxIso,
  onChange
}: {
  id: string;
  label: string;
  value: string;
  minIso?: string;
  maxIso?: string;
  onChange: (nextIso: string) => void;
}) {
  const [text, setText] = useState(() => formatInputDate(value));
  const [open, setOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const selectedDate = parseIsoDate(value);
  const todayDate = new Date();
  todayDate.setHours(0, 0, 0, 0);
  const minDate = minIso ? parseIsoDate(minIso) : undefined;
  const rawMaxDate = maxIso ? parseIsoDate(maxIso) : undefined;
  const effectiveMaxDate = rawMaxDate && rawMaxDate < todayDate ? rawMaxDate : todayDate;
  const [viewMonth, setViewMonth] = useState<Date>(() => selectedDate ?? minDate ?? effectiveMaxDate);

  useEffect(() => {
    setText(formatInputDate(value));
    setErrorMessage('');
    const parsed = parseIsoDate(value);
    if (parsed) setViewMonth(parsed);
  }, [value]);

  const disabledMatcher = minDate
    ? [{ before: minDate }, { after: effectiveMaxDate }]
    : { after: effectiveMaxDate };

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen) {
      setText(formatInputDate(value));
      setErrorMessage('');
      setViewMonth(selectedDate ?? minDate ?? effectiveMaxDate);
    }
  }

  function handleTextChange(raw: string) {
    const clean = maskDateInput(raw, text);
    setText(clean);

    const check = validateUserDate(clean, { minIso, maxIso });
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
    const check = validateUserDate(text, { minIso, maxIso });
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

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn('movements-date-row-trigger', open && 'is-open')}
          aria-label={`Elegir fecha ${label.toLowerCase()}`}
        >
          <span className="movements-date-row-label">{label}</span>
          <span className={cn('movements-date-row-value', !value && 'is-placeholder')}>
            {value ? formatDisplayDate(value) : 'Elegir fecha'}
          </span>
          <span className="movements-date-cal-icon" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="4" width="18" height="18" rx="2" />
              <path d="M16 2v4M8 2v4M3 10h18" />
            </svg>
          </span>
        </button>
      </PopoverTrigger>

      <PopoverContent className="movements-cal-popover" align="start" sideOffset={8}>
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
          <label className="movements-cal-input-label" htmlFor={id}>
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
                id={id}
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
          endMonth={todayDate}
          disabled={disabledMatcher}
          onSelect={handleSelect}
        />

        <div className="movements-cal-foot">
          <button
            type="button"
            className="movements-cal-today"
            onClick={() => {
              const todayIso = toDateInputValue(new Date());
              const check = validateUserDate(formatInputDate(todayIso), { minIso, maxIso });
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

function getPresetRange(daysBack: number) {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - daysBack);
  return { from: toDateInputValue(start), to: toDateInputValue(end) };
}

function formatIssuedDate(value: string) {
  if (!value) return '—';
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleDateString('es-VE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatShortDate(value: string) {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}` : value;
}

function formatSignedQuantity(value: number) {
  const formatted = quantity.format(Math.abs(value));
  if (value > 0) return `+${formatted}`;
  if (value < 0) return `−${formatted}`;
  return formatted;
}

function isDesktopViewport() {
  return typeof window !== 'undefined' && window.matchMedia('(min-width: 960px)').matches;
}

export function MovementsScreen({
  sku,
  initialProduct,
  onBack
}: {
  sku: string;
  initialProduct?: Product;
  onBack: () => void;
}) {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedOps, setSelectedOps] = useState<OperationCode[]>([]);
  const [filtersOpen, setFiltersOpen] = useState<boolean>(isDesktopViewport);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);

  const [data, setData] = useState<MovementsResponse>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [failedImageUrl, setFailedImageUrl] = useState<string>();
  const [zoomOpen, setZoomOpen] = useState(false);
  const zoomDialog = useRef<HTMLDialogElement>(null);

  const invalidRange = Boolean(dateFrom && dateTo && dateFrom > dateTo);

  useEffect(() => {
    setPage(1);
    setFailedImageUrl(undefined);
    setZoomOpen(false);
  }, [sku]);

  useEffect(() => {
    const el = zoomDialog.current;
    if (!el) return;
    if (zoomOpen && !el.open) el.showModal();
    else if (!zoomOpen && el.open) el.close();
  }, [zoomOpen]);

  useEffect(() => {
    if (invalidRange) {
      setLoading(false);
      setError('');
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError('');

    const params = new URLSearchParams({ page: String(page) });
    if (dateFrom) params.set('from', dateFrom);
    if (dateTo) params.set('to', dateTo);
    if (selectedOps.length > 0) params.set('op', selectedOps.join(','));

    fetch(`/api/catalog/${encodeURIComponent(sku)}/movements?${params}`, {
      signal: controller.signal,
      cache: 'no-store',
      headers: { Accept: 'application/json' }
    })
      .then(async response => {
        if (!response.ok) {
          const payload = await response.json().catch(() => ({}));
          throw new Error(payload.error || 'No se pudieron consultar los movimientos de inventario.');
        }
        return (await response.json()) as MovementsResponse;
      })
      .then(payload => {
        if (controller.signal.aborted) return;
        setData(payload);
      })
      .catch(err => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'No se pudieron consultar los movimientos de inventario.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [sku, dateFrom, dateTo, selectedOps, page, revision, invalidRange]);

  const productSummary: MovementProductSummary = data?.product ?? {
    sku: initialProduct?.sku ?? sku,
    description: initialProduct?.description ?? sku,
    brand: initialProduct?.brand ?? null,
    quantity: initialProduct?.quantity ?? 0,
    imageUrl: initialProduct?.imageUrl ?? null
  };
  const imageUrl = productSummary.imageUrl ?? initialProduct?.imageUrl ?? null;
  const hasPhoto = Boolean(imageUrl && failedImageUrl !== imageUrl);
  const showStockBadge = data?.product !== undefined || initialProduct !== undefined;
  const isOut = productSummary.quantity <= 0;

  const hasDateFilter = Boolean(dateFrom || dateTo);
  const hasOpsFilter = selectedOps.length > 0;
  const hasFilters = hasDateFilter || hasOpsFilter;
  const activeFilterGroups = (hasDateFilter ? 1 : 0) + (hasOpsFilter ? 1 : 0);
  const rows = invalidRange ? [] : (data?.movements ?? []);
  const currentPage = data?.page ?? page;

  const pageTotals = useMemo(() => {
    let entries = 0;
    let exits = 0;
    for (const row of rows) {
      if (row.quantity > 0) entries += row.quantity;
      else if (row.quantity < 0) exits += Math.abs(row.quantity);
    }
    return { entries, exits, net: entries - exits };
  }, [rows]);

  const dateRangeLabel = dateFrom && dateTo
    ? `${formatShortDate(dateFrom)} – ${formatShortDate(dateTo)}`
    : dateFrom
      ? `Desde ${formatShortDate(dateFrom)}`
      : dateTo
        ? `Hasta ${formatShortDate(dateTo)}`
        : '';

  function toggleOperation(code: OperationCode) {
    setPage(1);
    setSelectedOps(current =>
      current.includes(code) ? current.filter(item => item !== code) : [...current, code]
    );
  }

  function applyRangeDays(daysBack: number) {
    const range = getPresetRange(daysBack);
    setDateFrom(range.from);
    setDateTo(range.to);
    setPage(1);
  }

  function clearDates() {
    setDateFrom('');
    setDateTo('');
    setPage(1);
  }

  function clearFilters() {
    setDateFrom('');
    setDateTo('');
    setSelectedOps([]);
    setPage(1);
  }

  function goToPage(nextPage: number) {
    setPage(nextPage);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <main className="catalog-content movements-main">
      <div className="catalog-inner movements-inner">
        {/* Quiet, borderless product context bar */}
        <section className="movements-context-bar" aria-label="Producto consultado">
          <div className="movements-context-left">
            <Button type="button" className="movements-back-btn" onClick={onBack} aria-label="Volver al catálogo">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M19 12H5m6-6-6 6 6 6" />
              </svg>
              <span className="movements-back-label">Volver</span>
            </Button>

            <div className="movements-product-identity">
              {hasPhoto ? (
                <button
                  type="button"
                  className="movements-product-thumb"
                  aria-label={`Ampliar foto de ${productSummary.sku}`}
                  title="Ampliar foto"
                  onClick={() => setZoomOpen(true)}
                >
                  <img
                    src={imageUrl!}
                    alt={productSummary.description || productSummary.sku}
                    onError={() => setFailedImageUrl(imageUrl!)}
                  />
                </button>
              ) : (
                <span className="movements-product-thumb is-empty" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                    <rect x="3" y="5" width="18" height="14" rx="2" />
                    <circle cx="9" cy="10" r="1.5" />
                    <path d="m21 15-5-5-6 6" />
                  </svg>
                </span>
              )}
              <div className="movements-product-copy">
                <div className="movements-product-eyebrow">
                  <span className="movements-product-sku">{productSummary.sku}</span>
                  {productSummary.brand && (
                    <>
                      <span className="movements-eyebrow-sep" aria-hidden="true">·</span>
                      <span className="movements-brand-text">{productSummary.brand}</span>
                    </>
                  )}
                </div>
                <h1 className="movements-product-title">{productSummary.description || productSummary.sku}</h1>
              </div>
            </div>
          </div>

          <div className="movements-context-right">
            {rows.length > 0 && (
              <div className="movements-context-totals" aria-live="polite">
                <span className="movements-figure is-pos" title="Entradas en esta página">
                  <strong>+{quantity.format(pageTotals.entries)}</strong>
                </span>
                <span className="movements-figure is-neg" title="Salidas en esta página">
                  <strong>−{quantity.format(pageTotals.exits)}</strong>
                </span>
                <span
                  className={cn(
                    'movements-figure',
                    pageTotals.net > 0 ? 'is-pos' : pageTotals.net < 0 ? 'is-neg' : ''
                  )}
                  title="Neto en esta página"
                >
                  <small>Neto</small>
                  <strong>{formatSignedQuantity(pageTotals.net)}</strong>
                </span>
              </div>
            )}

            {showStockBadge && (
              <div className={cn('movements-product-stock', isOut && 'is-out')}>
                <span className="movements-stock-qty">
                  {quantity.format(productSummary.quantity)} <small>UND</small>
                </span>
                <span className={cn('stock-badge', isOut ? 'is-out' : 'is-available')}>
                  {isOut ? 'Agotado' : 'Stock'}
                </span>
              </div>
            )}
          </div>
        </section>

        {/* B1-BC Layout: Open Left Filter Rail (no vertical divider) + Elevated Paper Ledger */}
        <div className={cn('movements-workspace', !filtersOpen && 'is-collapsed')}>
          <div className="movements-rail-shell" aria-hidden={!filtersOpen}>
            <aside
              id="movementsFilterRail"
              className="movements-rail"
              aria-label="Filtros de movimientos"
              inert={!filtersOpen || undefined}
            >
              <button
                type="button"
                className="movements-rail-toggle is-open"
                aria-expanded={filtersOpen}
                aria-controls="movementsFilterRail"
                onClick={() => setFiltersOpen(false)}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <path d="M9 4v16M15 10l-2 2 2 2" />
                </svg>
                <span>Ocultar filtros</span>
              </button>

              {/* Group 1: Compact unified date capsule + segmented presets */}
              <div className="movements-rail-group">
                <div className="movements-rail-head">
                  <span className="movements-rail-title">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="3" y="4" width="18" height="18" rx="2" />
                      <path d="M16 2v4M8 2v4M3 10h18" />
                    </svg>
                    <span>Rango de fechas</span>
                  </span>
                  {hasDateFilter && (
                    <button type="button" className="movements-rail-clear" onClick={clearDates}>
                      Quitar
                    </button>
                  )}
                </div>

                <div className="movements-date-capsule">
                  <DateInputRow
                    id="movDateFrom"
                    label="Desde"
                    value={dateFrom}
                    maxIso={dateTo || undefined}
                    onChange={next => { setDateFrom(next); setPage(1); }}
                  />
                  <DateInputRow
                    id="movDateTo"
                    label="Hasta"
                    value={dateTo}
                    minIso={dateFrom || undefined}
                    onChange={next => { setDateTo(next); setPage(1); }}
                  />
                </div>

                <div className="movements-preset-seg" role="group" aria-label="Rangos rápidos de fecha">
                  {datePresets.map(preset => {
                    const range = getPresetRange(preset.days);
                    const active = dateFrom === range.from && dateTo === range.to;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        className={cn('movements-preset-seg-btn', active && 'is-active')}
                        aria-pressed={active}
                        onClick={() => applyRangeDays(preset.days)}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Group 2: Open borderless operations checklist */}
              <div className="movements-rail-group">
                <div className="movements-rail-head">
                  <span className="movements-rail-title">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M3 6h18M7 12h10M10 18h4" />
                    </svg>
                    <span>Operaciones</span>
                  </span>
                  {hasOpsFilter ? (
                    <button
                      type="button"
                      className="movements-rail-clear"
                      onClick={() => { setSelectedOps([]); setPage(1); }}
                    >
                      Limpiar ({selectedOps.length})
                    </button>
                  ) : (
                    <span className="movements-rail-meta">Todas</span>
                  )}
                </div>

                <div className="movements-rail-ops" role="group" aria-label="Operaciones disponibles">
                  {movementOperations.map(op => {
                    const selected = selectedOps.includes(op.code);
                    return (
                      <button
                        key={op.code}
                        type="button"
                        className={cn('movements-rail-op-row', selected && 'is-selected')}
                        aria-pressed={selected}
                        onClick={() => toggleOperation(op.code)}
                      >
                        <span className={cn('movements-op-check', selected && 'is-checked')} aria-hidden="true">
                          {selected && (
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M20 6 9 17l-5-5" />
                            </svg>
                          )}
                        </span>
                        <span className={cn('mov-op-badge', `is-${op.tone}`)}>{op.code}</span>
                        <span className="movements-rail-op-label">{op.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </aside>
          </div>

          <div className="movements-main-col">
            {!filtersOpen && (
              <div className="movements-collapsed-toolbar">
                <button
                  type="button"
                  className={cn('movements-rail-toggle', hasFilters && 'is-filtered')}
                  aria-expanded={false}
                  aria-controls="movementsFilterRail"
                  onClick={() => setFiltersOpen(true)}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 6h18M7 12h10M10 18h4" />
                  </svg>
                  <span>Filtros</span>
                  {activeFilterGroups > 0 && (
                    <span className="movements-rail-toggle-count">{activeFilterGroups}</span>
                  )}
                </button>

                {hasFilters && (
                  <div className="movements-collapsed-chips" aria-label="Filtros aplicados">
                    {selectedOps.map(code => {
                      const meta = operationMeta[code];
                      return (
                        <button
                          key={code}
                          type="button"
                          className="movements-active-chip"
                          onClick={() => toggleOperation(code)}
                          aria-label={`Quitar filtro ${meta?.label ?? code}`}
                        >
                          <span className="movements-active-chip-code">{code}</span>
                          <span className="movements-active-chip-label">{meta?.label ?? code}</span>
                          <span className="movements-active-chip-x" aria-hidden="true">×</span>
                        </button>
                      );
                    })}
                    {hasDateFilter && (
                      <button
                        type="button"
                        className="movements-active-chip"
                        onClick={clearDates}
                        aria-label="Quitar filtro de fecha"
                      >
                        <span className="movements-active-chip-label">{dateRangeLabel}</span>
                        <span className="movements-active-chip-x" aria-hidden="true">×</span>
                      </button>
                    )}
                    <button type="button" className="movements-clear-all" onClick={clearFilters}>
                      Limpiar todo
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Elevated Primary Paper Ledger */}
            <section className="movements-ledger-card" aria-label="Movimientos de inventario">
            {invalidRange ? (
              <div className="movements-state-box" role="alert">
                <span>La fecha &ldquo;Desde&rdquo; no puede ser mayor que &ldquo;Hasta&rdquo;.</span>
                <Button type="button" className="catalog-retry" onClick={clearDates}>
                  Corregir fechas
                </Button>
              </div>
            ) : error ? (
              <div className="movements-state-box" role="alert">
                <span>{error}</span>
                <Button type="button" className="catalog-retry" onClick={() => setRevision(v => v + 1)}>
                  Reintentar
                </Button>
              </div>
            ) : loading && !data ? (
              <div className="movements-state-box" role="status">
                <span>Consultando movimientos de inventario…</span>
              </div>
            ) : rows.length === 0 ? (
              <div className="movements-state-box" role="status">
                <span>
                  {hasFilters
                    ? 'No hay movimientos para los filtros seleccionados.'
                    : 'Este producto no registra movimientos en el depósito 01.'}
                </span>
                {hasFilters && (
                  <Button type="button" className="catalog-retry" onClick={clearFilters}>
                    Ver todos los movimientos
                  </Button>
                )}
              </div>
            ) : (
              <>
                {/* Desktop ledger table */}
                <div className={cn('movements-table-wrap', loading && 'is-loading')}>
                  <table className="movements-table" aria-label={`Movimientos de inventario de ${productSummary.sku}`}>
                    <thead>
                      <tr>
                        <th scope="col" className="mov-col-date">Fecha emis.</th>
                        <th scope="col" className="mov-col-op">Operación</th>
                        <th scope="col" className="mov-col-doc">Documento</th>
                        <th scope="col" className="mov-col-client">Cliente / Tercero</th>
                        <th scope="col" className="mov-col-seller">Vendedor</th>
                        <th scope="col" className="mov-col-sku">Código</th>
                        <th scope="col" className="mov-col-desc">Descripción</th>
                        <th scope="col" className="mov-col-qty">Cantidad</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row, index) => {
                        const meta = operationMeta[row.operation];
                        const tone = meta?.tone ?? 'neutral';
                        return (
                          <tr key={`${row.operation}-${row.document}-${index}`}>
                            <td className="mov-cell-date">{formatIssuedDate(row.issuedAt)}</td>
                            <td className="mov-cell-op">
                              <span className="mov-op-cell-inner">
                                <span className={cn('mov-op-badge', `is-${tone}`)}>{row.operation}</span>
                                <span className="mov-op-label">{meta?.label ?? row.operation}</span>
                              </span>
                            </td>
                            <td className="mov-cell-mono">{row.document || '—'}</td>
                            <td className="mov-cell-client">{row.customerName || '—'}</td>
                            <td className="mov-cell-mono">{row.seller || '—'}</td>
                            <td className="mov-cell-sku">{row.sku}</td>
                            <td className="mov-cell-desc" title={row.description}>{row.description}</td>
                            <td className={cn('mov-cell-qty', row.quantity > 0 ? 'is-pos' : row.quantity < 0 ? 'is-neg' : '')}>
                              {formatSignedQuantity(row.quantity)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile unified scannable list */}
                <div className={cn('movements-mobile-list', loading && 'is-loading')}>
                  {rows.map((row, index) => {
                    const meta = operationMeta[row.operation];
                    return (
                      <article className="mov-list-row" key={`${row.operation}-${row.document}-${index}`}>
                        <div className="mov-list-main">
                          <div className="mov-list-top">
                            <span className={cn('mov-op-badge', `is-${meta?.tone ?? 'neutral'}`)}>{row.operation}</span>
                            <span className="mov-card-op-label">{meta?.label ?? row.operation}</span>
                            <span className="mov-list-date">{formatIssuedDate(row.issuedAt)}</span>
                          </div>
                          <div className="mov-list-client">
                            {row.customerName || 'Sin cliente / referencia'}
                          </div>
                          <div className="mov-list-meta">
                            <span>Doc {row.document || '—'}</span>
                            {row.seller && <span>· Vend. {row.seller}</span>}
                          </div>
                          <div className="mov-list-product">
                            <span className="mov-card-sku">{row.sku}</span>
                            <span className="mov-card-desc">{row.description}</span>
                          </div>
                        </div>

                        <div className={cn('mov-list-qty', row.quantity > 0 ? 'is-pos' : row.quantity < 0 ? 'is-neg' : '')}>
                          {formatSignedQuantity(row.quantity)}
                        </div>
                      </article>
                    );
                  })}
                </div>

                {/* Pagination footer attached to ledger card */}
                <nav className="movements-pagination" aria-label="Páginas de movimientos">
                  <span className="pagination-info">
                    {loading
                      ? 'Actualizando…'
                      : `Página ${currentPage} · ${rows.length} ${rows.length === 1 ? 'registro' : 'registros'}${data?.hasMore ? ' · Más disponibles' : ''}`}
                  </span>
                  <div className="pagination-btns">
                    <Button
                      type="button"
                      className="movements-page-btn"
                      disabled={loading || page <= 1}
                      onClick={() => goToPage(Math.max(1, page - 1))}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m15 18-6-6 6-6" />
                      </svg>
                      <span>Anterior</span>
                    </Button>
                    <Button
                      type="button"
                      className="movements-page-btn"
                      disabled={loading || !data?.hasMore}
                      onClick={() => goToPage(page + 1)}
                    >
                      <span>Siguiente</span>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m9 18 6-6-6-6" />
                      </svg>
                    </Button>
                  </div>
                </nav>
              </>
            )}
          </section>
          </div>
        </div>
      </div>

      <dialog
        className="fullscreen-image"
        ref={zoomDialog}
        aria-label="Imagen del producto"
        onClose={() => setZoomOpen(false)}
      >
        <Button className="modal-close" type="button" aria-label="Cerrar imagen" onClick={() => setZoomOpen(false)}>
          {closeIcon}
        </Button>
        {hasPhoto && (
          <img
            src={imageUrl!}
            alt={productSummary.description || productSummary.sku}
            onClick={() => setZoomOpen(false)}
          />
        )}
      </dialog>
    </main>
  );
}
