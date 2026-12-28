import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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

function toDateInputValue(date: Date) {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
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
  const [datesOpenMobile, setDatesOpenMobile] = useState(false);
  const [selectedOps, setSelectedOps] = useState<OperationCode[]>([]);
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
  const hasFilters = Boolean(hasDateFilter || selectedOps.length > 0);
  const rows = invalidRange ? [] : (data?.movements ?? []);

  const pageTotals = useMemo(() => {
    let entries = 0;
    let exits = 0;
    for (const row of rows) {
      if (row.quantity > 0) entries += row.quantity;
      else if (row.quantity < 0) exits += Math.abs(row.quantity);
    }
    return { entries, exits, net: entries - exits };
  }, [rows]);

  const dateToggleLabel = dateFrom && dateTo
    ? `${formatShortDate(dateFrom)} – ${formatShortDate(dateTo)}`
    : dateFrom
      ? `Desde ${formatShortDate(dateFrom)}`
      : dateTo
        ? `Hasta ${formatShortDate(dateTo)}`
        : 'Fecha';

  function toggleOperation(code: OperationCode) {
    setPage(1);
    setSelectedOps(current =>
      current.includes(code) ? current.filter(item => item !== code) : [...current, code]
    );
  }

  function applyRangeDays(daysBack: number) {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - daysBack);
    setDateFrom(toDateInputValue(start));
    setDateTo(toDateInputValue(end));
    setPage(1);
  }

  function clearFilters() {
    setDateFrom('');
    setDateTo('');
    setSelectedOps([]);
    setPage(1);
  }

  return (
    <main className="catalog-content movements-main">
      <div className="catalog-inner movements-inner">
        <section className="movements-context-bar" aria-label="Producto consultado">
          <div className="movements-context-left">
            <Button type="button" className="movements-back-btn" onClick={onBack} aria-label="Volver al catálogo">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M19 12H5m6-6-6 6 6 6" />
              </svg>
              <span>Catálogo</span>
            </Button>

            <div className="movements-product-identity">
              {hasPhoto ? (
                <button
                  type="button"
                  className="movements-product-thumb"
                  aria-label={`Ampliar foto de ${productSummary.sku}`}
                  onClick={() => setZoomOpen(true)}
                >
                  <img
                    src={imageUrl!}
                    alt={productSummary.description || productSummary.sku}
                    onError={() => setFailedImageUrl(imageUrl!)}
                  />
                </button>
              ) : (
                <span className="movements-product-thumb is-empty" aria-hidden="true">Sin foto</span>
              )}
              <div className="movements-product-copy">
                <div className="movements-product-eyebrow">
                  <span className="movements-product-sku">{productSummary.sku}</span>
                  {productSummary.brand && <span className="movements-brand-text">{productSummary.brand}</span>}
                </div>
                <h1 className="movements-product-title">{productSummary.description || productSummary.sku}</h1>
              </div>
            </div>
          </div>

          {showStockBadge && (
            <div className={cn('movements-product-stock', isOut && 'is-out')}>
              <span className="stock-amount">
                <span>{quantity.format(productSummary.quantity)}</span>
                <span className="stock-unit">UND</span>
              </span>
              <span className={cn('stock-badge', isOut ? 'is-out' : 'is-available')}>
                {isOut ? 'Agotado' : 'Stock'}
              </span>
            </div>
          )}
        </section>

        <section className="movements-filters" aria-label="Filtros de movimientos">
          <div className="movements-ops-row">
            <div className="movements-ops-strip" role="group" aria-label="Filtrar por operación">
              <button
                type="button"
                className={cn('movements-op-chip', selectedOps.length === 0 && 'is-active')}
                aria-pressed={selectedOps.length === 0}
                onClick={() => { setSelectedOps([]); setPage(1); }}
              >
                Todas
              </button>
              {movementOperations.map(op => {
                const active = selectedOps.includes(op.code);
                return (
                  <button
                    key={op.code}
                    type="button"
                    className={cn('movements-op-chip', active && 'is-active')}
                    aria-pressed={active}
                    title={op.label}
                    onClick={() => toggleOperation(op.code)}
                  >
                    <span className="movements-op-code">{op.code}</span>
                    <span className="movements-op-name">{op.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className={cn('movements-date-toggle', (datesOpenMobile || hasDateFilter) && 'is-active')}
              aria-expanded={datesOpenMobile}
              aria-controls="movementsDatePanel"
              onClick={() => setDatesOpenMobile(open => !open)}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="18" rx="2" />
                <path d="M16 2v4M8 2v4M3 10h18" />
              </svg>
              <span>{dateToggleLabel}</span>
            </button>
          </div>

          <div id="movementsDatePanel" className={cn('movements-date-bar', datesOpenMobile && 'is-open')}>
            <div className="movements-date-inputs">
              <div className="sup-field">
                <label htmlFor="movDateFrom">Desde</label>
                <Input
                  id="movDateFrom"
                  className="sup-input"
                  type="date"
                  max={dateTo || undefined}
                  value={dateFrom}
                  onChange={event => { setDateFrom(event.target.value); setPage(1); }}
                />
              </div>
              <div className="sup-field">
                <label htmlFor="movDateTo">Hasta</label>
                <Input
                  id="movDateTo"
                  className="sup-input"
                  type="date"
                  min={dateFrom || undefined}
                  value={dateTo}
                  onChange={event => { setDateTo(event.target.value); setPage(1); }}
                />
              </div>
            </div>
            <div className="movements-quick-dates">
              <Button type="button" className="sup-btn-secondary sup-btn-compact" onClick={() => applyRangeDays(0)}>
                Hoy
              </Button>
              <Button type="button" className="sup-btn-secondary sup-btn-compact" onClick={() => applyRangeDays(7)}>
                7 días
              </Button>
              <Button type="button" className="sup-btn-secondary sup-btn-compact" onClick={() => applyRangeDays(30)}>
                30 días
              </Button>
              {hasFilters && (
                <Button type="button" className="sup-btn-ghost sup-btn-compact" onClick={clearFilters}>
                  Limpiar
                </Button>
              )}
            </div>
          </div>
        </section>

        {invalidRange ? (
          <div className="empty-state" role="alert">
            <span>La fecha "Desde" no puede ser mayor que "Hasta".</span>
          </div>
        ) : error ? (
          <div className="empty-state" role="alert">
            <span>{error}</span>
            <Button type="button" className="catalog-retry" onClick={() => setRevision(v => v + 1)}>
              Reintentar
            </Button>
          </div>
        ) : loading && !data ? (
          <div className="empty-state" role="status">
            <span>Consultando movimientos de inventario…</span>
          </div>
        ) : rows.length === 0 ? (
          <div className="empty-state" role="status">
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
            <div className="movements-ledger-bar" aria-live="polite">
              <span className="movements-ledger-count">
                {loading
                  ? 'Actualizando…'
                  : `${rows.length} ${rows.length === 1 ? 'movimiento' : 'movimientos'} en pág. ${data?.page ?? page}`}
              </span>
              <div className="movements-ledger-figures">
                <span className="movements-figure is-pos">
                  <small>Entradas</small>
                  <strong>+{quantity.format(pageTotals.entries)}</strong>
                </span>
                <span className="movements-figure is-neg">
                  <small>Salidas</small>
                  <strong>−{quantity.format(pageTotals.exits)}</strong>
                </span>
                <span className={cn('movements-figure', pageTotals.net > 0 ? 'is-pos' : pageTotals.net < 0 ? 'is-neg' : '')}>
                  <small>Neto</small>
                  <strong>{formatSignedQuantity(pageTotals.net)}</strong>
                </span>
              </div>
            </div>

            {/* Desktop ledger table */}
            <div className={cn('movements-table-wrap', loading && 'is-loading')}>
              <table className="movements-table" aria-label={`Movimientos de inventario de ${productSummary.sku}`}>
                <thead>
                  <tr>
                    <th scope="col" className="mov-col-sku">Código</th>
                    <th scope="col" className="mov-col-desc">Descripción</th>
                    <th scope="col" className="mov-col-op">Operación</th>
                    <th scope="col" className="mov-col-doc">Documento</th>
                    <th scope="col" className="mov-col-date">Fecha emis.</th>
                    <th scope="col" className="mov-col-client">Cliente / Tercero</th>
                    <th scope="col" className="mov-col-seller">Vendedor</th>
                    <th scope="col" className="mov-col-qty">Cantidad</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => {
                    const meta = operationMeta[row.operation];
                    const tone = meta?.tone ?? 'neutral';
                    return (
                      <tr key={`${row.operation}-${row.document}-${index}`}>
                        <td className="mov-cell-sku">{row.sku}</td>
                        <td className="mov-cell-desc">{row.description}</td>
                        <td className="mov-cell-op">
                          <span className="mov-op-cell-inner">
                            <span className={cn('mov-op-badge', `is-${tone}`)}>{row.operation}</span>
                            <span className="mov-op-label">{meta?.label ?? row.operation}</span>
                          </span>
                        </td>
                        <td className="mov-cell-mono">{row.document || '—'}</td>
                        <td className="mov-cell-date">{formatIssuedDate(row.issuedAt)}</td>
                        <td className="mov-cell-client">{row.customerName || '—'}</td>
                        <td className="mov-cell-mono">{row.seller || '—'}</td>
                        <td className={cn('mov-cell-qty', row.quantity > 0 ? 'is-pos' : row.quantity < 0 ? 'is-neg' : '')}>
                          {formatSignedQuantity(row.quantity)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile scannable cards */}
            <div className={cn('movements-cards', loading && 'is-loading')}>
              {rows.map((row, index) => {
                const meta = operationMeta[row.operation];
                const tone = row.quantity > 0 ? 'in' : row.quantity < 0 ? 'out' : (meta?.tone ?? 'neutral');
                return (
                  <article className={cn('mov-card', `is-tone-${tone}`)} key={`${row.operation}-${row.document}-${index}`}>
                    <div className="mov-card-head">
                      <div className="mov-card-op-group">
                        <span className={cn('mov-op-badge', `is-${meta?.tone ?? 'neutral'}`)}>{row.operation}</span>
                        <span className="mov-card-op-label">{meta?.label ?? row.operation}</span>
                        <span className="mov-card-doc">{row.document || '—'}</span>
                      </div>
                      <span className={cn('mov-card-qty', row.quantity > 0 ? 'is-pos' : row.quantity < 0 ? 'is-neg' : '')}>
                        {formatSignedQuantity(row.quantity)}
                      </span>
                    </div>

                    <div className="mov-card-client-line">
                      {row.customerName || 'Sin cliente / referencia'}
                    </div>

                    <div className="mov-card-product-line">
                      <span className="mov-card-sku">{row.sku}</span>
                      <span className="mov-card-desc">{row.description}</span>
                    </div>

                    <div className="mov-card-foot">
                      <span>{formatIssuedDate(row.issuedAt)}</span>
                      <span>{row.seller ? `Vendedor ${row.seller}` : 'Sin vendedor'}</span>
                    </div>
                  </article>
                );
              })}
            </div>

            {(page > 1 || data?.hasMore) && (
              <nav className="pagination" aria-label="Páginas de movimientos">
                <span className="pagination-info">
                  Página {data?.page ?? page}{data?.hasMore && ' · Más resultados'}
                </span>
                <div className="pagination-btns">
                  <Button
                    type="button"
                    disabled={loading || page <= 1}
                    onClick={() => { setPage(p => Math.max(1, p - 1)); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                      <path d="m15 18-6-6 6-6" />
                    </svg>
                    Anterior
                  </Button>
                  <Button
                    type="button"
                    disabled={loading || !data?.hasMore}
                    onClick={() => { setPage(p => p + 1); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                  >
                    Siguiente
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                      <path d="m9 18 6-6-6-6" />
                    </svg>
                  </Button>
                </div>
              </nav>
            )}
          </>
        )}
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
