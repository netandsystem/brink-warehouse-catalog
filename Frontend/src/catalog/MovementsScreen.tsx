import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DatePicker, toDateInputValue } from '@/components/ui/date-picker';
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

function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 960px)').matches : true
  );

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 960px)');
    const onChange = (event: MediaQueryListEvent) => setIsDesktop(event.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isDesktop;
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
  const isDesktop = useIsDesktop();
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedOps, setSelectedOps] = useState<OperationCode[]>([]);
  const [desktopFiltersOpen, setDesktopFiltersOpen] = useState(true);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [mobileSheetEl, setMobileSheetEl] = useState<HTMLDivElement | null>(null);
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
    if (!mobileSheetOpen || isDesktop) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileSheetOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileSheetOpen, isDesktop]);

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

  function renderFilterGroups(portalContainer?: HTMLElement | null) {
    return (
      <>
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
            <DatePicker
              id="movDateFrom"
              label="Desde"
              variant="capsule-row"
              value={dateFrom}
              maxIso={dateTo || undefined}
              portalContainer={portalContainer}
              onChange={next => { setDateFrom(next); setPage(1); }}
            />
            <DatePicker
              id="movDateTo"
              label="Hasta"
              variant="capsule-row"
              value={dateTo}
              minIso={dateFrom || undefined}
              portalContainer={portalContainer}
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
      </>
    );
  }

  function renderActiveChips() {
    if (!hasFilters) return null;
    return (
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
    );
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

        {/* B1-BC Layout: Desktop open left rail + Elevated Paper Ledger; Mobile uses bottom sheet + floating button */}
        <div className={cn('movements-workspace', (!isDesktop || !desktopFiltersOpen) && 'is-collapsed')}>
          {isDesktop && (
            <div className="movements-rail-shell" aria-hidden={!desktopFiltersOpen}>
              <aside
                id="movementsFilterRail"
                className="movements-rail"
                aria-label="Filtros de movimientos"
                inert={!desktopFiltersOpen || undefined}
              >
                <button
                  type="button"
                  className="movements-rail-toggle is-open"
                  aria-expanded={desktopFiltersOpen}
                  aria-controls="movementsFilterRail"
                  onClick={() => setDesktopFiltersOpen(false)}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="4" width="18" height="16" rx="2" />
                    <path d="M9 4v16M15 10l-2 2 2 2" />
                  </svg>
                  <span>Ocultar filtros</span>
                </button>

                {renderFilterGroups()}
              </aside>
            </div>
          )}

          <div className="movements-main-col">
            {isDesktop && !desktopFiltersOpen && (
              <div className="movements-collapsed-toolbar">
                <button
                  type="button"
                  className={cn('movements-rail-toggle', hasFilters && 'is-filtered')}
                  aria-expanded={false}
                  aria-controls="movementsFilterRail"
                  onClick={() => setDesktopFiltersOpen(true)}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 6h18M7 12h10M10 18h4" />
                  </svg>
                  <span>Filtros</span>
                  {activeFilterGroups > 0 && (
                    <span className="movements-rail-toggle-count">{activeFilterGroups}</span>
                  )}
                </button>

                {renderActiveChips()}
              </div>
            )}

            {!isDesktop && hasFilters && (
              <div className="movements-mobile-active-strip">
                {renderActiveChips()}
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

      {/* Mobile Floating Filter Pill + Bottom Sheet */}
      {!isDesktop && (
        <>
          <button
            type="button"
            className={cn('movements-mobile-fab', hasFilters && 'is-filtered')}
            aria-expanded={mobileSheetOpen}
            aria-controls="movementsMobileSheet"
            onClick={() => setMobileSheetOpen(true)}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 6h18M7 12h10M10 18h4" />
            </svg>
            <span>Filtros</span>
            {activeFilterGroups > 0 && (
              <span className="movements-mobile-fab-count">{activeFilterGroups}</span>
            )}
          </button>

          <button
            type="button"
            tabIndex={-1}
            className={cn('movements-sheet-backdrop', mobileSheetOpen && 'is-open')}
            aria-label="Cerrar filtros"
            aria-hidden={!mobileSheetOpen}
            onClick={() => setMobileSheetOpen(false)}
          />

          <div
            id="movementsMobileSheet"
            ref={setMobileSheetEl}
            className={cn('movements-mobile-sheet', mobileSheetOpen && 'is-open')}
            role="dialog"
            aria-modal={mobileSheetOpen}
            aria-label="Filtros de movimientos"
            aria-hidden={!mobileSheetOpen}
            inert={!mobileSheetOpen || undefined}
          >
            <div className="movements-sheet-handle" aria-hidden="true" />
            <div className="movements-sheet-head">
              <span className="movements-sheet-title">Filtros</span>
              <div className="movements-sheet-head-actions">
                {hasFilters && (
                  <button type="button" className="movements-rail-clear" onClick={clearFilters}>
                    Limpiar todo
                  </button>
                )}
                <button
                  type="button"
                  className="movements-sheet-close"
                  aria-label="Cerrar filtros"
                  onClick={() => setMobileSheetOpen(false)}
                >
                  {closeIcon}
                </button>
              </div>
            </div>

            <div className="movements-sheet-body">
              {renderFilterGroups(mobileSheetEl)}
            </div>

            <div className="movements-sheet-foot">
              <Button
                type="button"
                className="movements-sheet-apply"
                onClick={() => setMobileSheetOpen(false)}
              >
                {loading
                  ? 'Actualizando…'
                  : `Ver ${rows.length} ${rows.length === 1 ? 'movimiento' : 'movimientos'}`}
              </Button>
            </div>
          </div>
        </>
      )}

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
