import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { quantity, type Product } from './products';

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
  const [selectedOps, setSelectedOps] = useState<OperationCode[]>([]);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);

  const [data, setData] = useState<MovementsResponse>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const invalidRange = Boolean(dateFrom && dateTo && dateFrom > dateTo);

  useEffect(() => {
    setPage(1);
  }, [sku]);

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
    quantity: initialProduct?.quantity ?? 0
  };
  const showStockBadge = data?.product !== undefined || initialProduct !== undefined;
  const isOut = productSummary.quantity <= 0;

  const hasFilters = Boolean(dateFrom || dateTo || selectedOps.length > 0);
  const rows = invalidRange ? [] : (data?.movements ?? []);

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
        <div className="movements-top">
          <Button type="button" className="movements-back-btn" onClick={onBack}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5m6-6-6 6 6 6" />
            </svg>
            Volver al catálogo
          </Button>
          <span className="movements-deposit-tag">Depósito 01</span>
        </div>

        <section className="movements-product-card" aria-label="Producto consultado">
          <div className="movements-product-copy">
            <div className="movements-product-eyebrow">
              <span className="movements-product-sku">{productSummary.sku}</span>
              {productSummary.brand && <span className="modal-brand movements-brand">{productSummary.brand}</span>}
            </div>
            <h1 className="movements-product-title">{productSummary.description || productSummary.sku}</h1>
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
          <div className="movements-date-bar">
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

          <div className="movements-ops-bar" role="group" aria-label="Filtrar por operación">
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
                  className={cn('movements-op-chip', `is-${op.tone}`, active && 'is-active')}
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
        </section>

        {invalidRange ? (
          <div className="empty-state" role="alert">
            <span>La fecha "Desde" no puede ser mayor que la fecha "Hasta".</span>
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
                ? 'No se encontraron movimientos con los filtros aplicados.'
                : 'Este producto no tiene movimientos registrados en el depósito 01.'}
            </span>
            {hasFilters && (
              <Button type="button" className="catalog-retry" onClick={clearFilters}>
                Mostrar todos
              </Button>
            )}
          </div>
        ) : (
          <>
            <div className="movements-meta-bar" aria-live="polite">
              <span>
                {loading
                  ? 'Actualizando movimientos…'
                  : `${rows.length} ${rows.length === 1 ? 'movimiento' : 'movimientos'} · Pág. ${data?.page ?? page}`}
              </span>
            </div>

            {/* Desktop table */}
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
                          <span className={cn('mov-op-badge', `is-${tone}`)} title={meta?.label ?? row.operation}>
                            {row.operation}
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

            {/* Mobile cards */}
            <div className={cn('movements-cards', loading && 'is-loading')}>
              {rows.map((row, index) => {
                const meta = operationMeta[row.operation];
                const tone = meta?.tone ?? 'neutral';
                return (
                  <article className="mov-card" key={`${row.operation}-${row.document}-${index}`}>
                    <div className="mov-card-head">
                      <div className="mov-card-op-group">
                        <span className={cn('mov-op-badge', `is-${tone}`)}>{row.operation}</span>
                        <span className="mov-card-op-label">{meta?.label ?? row.operation}</span>
                        <span className="mov-card-doc">{row.document || '—'}</span>
                      </div>
                      <span className={cn('mov-card-qty', row.quantity > 0 ? 'is-pos' : row.quantity < 0 ? 'is-neg' : '')}>
                        {formatSignedQuantity(row.quantity)}
                      </span>
                    </div>

                    <div className="mov-card-product">
                      <span className="mov-card-sku">{row.sku}</span>
                      <span className="mov-card-desc">{row.description}</span>
                    </div>

                    <div className="mov-card-client">
                      <small>Cliente / Tercero</small>
                      <span>{row.customerName || '—'}</span>
                    </div>

                    <div className="mov-card-foot">
                      <span>Fecha: <strong>{formatIssuedDate(row.issuedAt)}</strong></span>
                      <span>Vendedor: <strong>{row.seller || '—'}</strong></span>
                    </div>
                  </article>
                );
              })}
            </div>

            {(page > 1 || data?.hasMore) && (
              <nav className="pagination" aria-label="Páginas de movimientos">
                <span className="pagination-info">
                  Página {data?.page ?? page}{data?.hasMore && ' · Más movimientos disponibles'}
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
    </main>
  );
}
