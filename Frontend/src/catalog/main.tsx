import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { LocationInput } from '@/lib/location';
import { Header } from './Header';
import { Banners } from './Banners';
import { InstallSheet } from './InstallSheet';
import { SessionExpiryNotice } from './SessionExpiryNotice';
import { MovementsScreen } from './MovementsScreen';
import { useInstall } from './useInstall';
import { useCatalog } from './useCatalog';
import { useSupervisor } from './useSupervisor';
import {
  ConfirmCancelBatchDialog,
  ExcelImportDialog,
  HistoryDialog,
  LocationEditDialog,
  LoginDialog,
  type HistoryFilters,
  type HistoryRow,
  type SaveOutcome
} from './SupervisorDialogs';
import {
  closeIcon,
  editIcon,
  Packages,
  ProductList,
  ProductLocation,
  ProductPhoto,
  Stock,
  type Product
} from './products';
import '@/styles/tailwind.css';
import '@/styles/catalog-shell.css';
import '@/styles/catalog.css';

function readMovementsSkuFromUrl() {
  try {
    return new URLSearchParams(window.location.search).get('movimientos')?.trim() || null;
  } catch {
    return null;
  }
}

function Catalog() {
  const data = useCatalog();
  const install = useInstall();
  const search = useRef<HTMLInputElement>(null);
  const detail = useRef<HTMLDialogElement>(null);
  const image = useRef<HTMLDialogElement>(null);
  const selectVisibleRef = useRef<HTMLInputElement>(null);
  const saveLock = useRef(false);

  const [selected, setSelected] = useState<Product>();
  const [zoomed, setZoomed] = useState<Product>();
  const [closing, setClosing] = useState(false);
  const [movementsSku, setMovementsSku] = useState<string | null>(readMovementsSkuFromUrl);
  const [movementsProduct, setMovementsProduct] = useState<Product | undefined>();
  const returnFromMovementsRef = useRef<{ product: Product; scrollY: number } | null>(null);

  // Supervisor UI state
  const [loginOpen, setLoginOpen] = useState(false);
  const [loginReauth, setLoginReauth] = useState(false);
  const [reauthCounter, setReauthCounter] = useState(0);
  const [expiredNotice, setExpiredNotice] = useState(false);

  const [onlyMissing, setOnlyMissing] = useState(false);
  const [batchMode, setBatchMode] = useState(false);
  const [confirmCancelBatch, setConfirmCancelBatch] = useState(false);
  const [selection, setSelection] = useState(() => new Map<string, Product>());
  const [editTargets, setEditTargets] = useState<Product[]>([]);
  const [editIsBatch, setEditIsBatch] = useState(false);
  const [excelOpen, setExcelOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyFilters, setHistoryFilters] = useState<HistoryFilters>({ sku: '', dateFrom: '', dateTo: '', page: 1 });
  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([]);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [historyValidationError, setHistoryValidationError] = useState('');

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [importSuccess, setImportSuccess] = useState(false);
  const [undoRows, setUndoRows] = useState<LocationInput[]>([]);
  const [toolbarError, setToolbarError] = useState('');

  const hasDraftRef = useRef(false);
  hasDraftRef.current = editTargets.length > 0 || excelOpen || (batchMode && selection.size > 0);

  const clearSupervisorWorkspace = useCallback(() => {
    setOnlyMissing(false);
    setBatchMode(false);
    setConfirmCancelBatch(false);
    setSelection(new Map());
    setEditTargets([]);
    setEditIsBatch(false);
    setExcelOpen(false);
    setHistoryOpen(false);
    setUndoRows([]);
    setToolbarError('');
  }, []);

  const supervisor = useSupervisor({
    onPassiveExpiration: () => {
      setHistoryOpen(false);
      setConfirmCancelBatch(false);
      if (!hasDraftRef.current) clearSupervisorWorkspace();
      setExpiredNotice(true);
    }
  });

  const product = data.result?.products.find(item => item.sku === selected?.sku) ?? selected;
  const available = data.result?.locationsAvailable !== false;

  const visibleProducts = useMemo(() => {
    const items = data.result?.products ?? [];
    if (supervisor.session && onlyMissing) {
      return items.filter(item => !item.location);
    }
    return items;
  }, [data.result?.products, supervisor.session, onlyMissing]);

  const selectedSkus = useMemo(() => new Set(selection.keys()), [selection]);
  const allVisibleSelected = !!visibleProducts.length && visibleProducts.every(item => selection.has(item.sku));

  useEffect(() => {
    if (selectVisibleRef.current) {
      selectVisibleRef.current.indeterminate = !allVisibleSelected && visibleProducts.some(item => selection.has(item.sku));
    }
  }, [allVisibleSelected, visibleProducts, selection]);

  // Keep selected products synced with latest server versions when catalog refreshes
  useEffect(() => {
    const latest = data.result?.products;
    if (!latest?.length) return;
    setSelection(previous => {
      if (!previous.size) return previous;
      let changed = false;
      const next = new Map(previous);
      for (const item of latest) {
        if (next.has(item.sku)) {
          next.set(item.sku, item);
          changed = true;
        }
      }
      return changed ? next : previous;
    });
  }, [data.result?.products]);

  useEffect(() => {
    if (selected && detail.current && !detail.current.open) {
      detail.current.showModal();
      detail.current.scrollTop = 0;
    }
  }, [selected]);

  useEffect(() => {
    if (zoomed && image.current && !image.current.open) image.current.showModal();
  }, [zoomed]);

  useEffect(() => {
    if (!closing) return;
    const id = window.setTimeout(() => detail.current?.close(), 300);
    return () => clearTimeout(id);
  }, [closing]);

  const restoreCatalogFromMovements = useCallback(() => {
    const saved = returnFromMovementsRef.current;
    returnFromMovementsRef.current = null;
    setMovementsSku(null);
    setMovementsProduct(undefined);
    if (saved) {
      requestAnimationFrame(() => {
        window.scrollTo({ top: saved.scrollY, behavior: 'instant' });
        setSelected(saved.product);
      });
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const next = readMovementsSkuFromUrl();
      if (!next) {
        restoreCatalogFromMovements();
      } else {
        setMovementsSku(next);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [restoreCatalogFromMovements]);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const anyModalOpen =
        !!movementsSku ||
        detail.current?.open ||
        image.current?.open ||
        loginOpen ||
        confirmCancelBatch ||
        editTargets.length > 0 ||
        excelOpen ||
        historyOpen;
      if (event.key === '/' && !anyModalOpen && document.activeElement !== search.current) {
        event.preventDefault();
        search.current?.focus();
      }
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [movementsSku, loginOpen, confirmCancelBatch, editTargets.length, excelOpen, historyOpen]);

  function closeDetail() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) detail.current?.close();
    else setClosing(true);
  }

  function backdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.currentTarget !== event.target) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (
      event.clientX < bounds.left ||
      event.clientX > bounds.right ||
      event.clientY < bounds.top ||
      event.clientY > bounds.bottom
    ) {
      closeDetail();
    }
  }

  function handleSessionExpiredDuringOperation(preserveOpenForm: boolean) {
    supervisor.markExpired();
    setHistoryOpen(false);
    setConfirmCancelBatch(false);
    if (!hasDraftRef.current) clearSupervisorWorkspace();
    setExpiredNotice(true);
    if (preserveOpenForm && hasDraftRef.current) {
      setLoginReauth(true);
      setLoginOpen(true);
    }
  }

  async function handleLoginSubmit(cedula: string, password: string, rememberDevice: boolean) {
    const result = await supervisor.login(cedula, password, rememberDevice);
    if (result.ok) {
      const wasReauth = loginReauth;
      setLoginOpen(false);
      setLoginReauth(false);
      setExpiredNotice(false);
      if (wasReauth && result.session?.cedula === supervisor.lastCedula) {
        setReauthCounter(value => value + 1);
      } else if (wasReauth) {
        clearSupervisorWorkspace();
        setImportSuccess(false);
        setNotice('Iniciaste sesión con otra cédula. Los cambios pendientes no se guardaron.');
      }
    }
    return result;
  }

  function openSupervisorLogin() {
    setLoginReauth(hasDraftRef.current);
    setLoginOpen(true);
  }

  function handleCloseLogin() {
    setLoginOpen(false);
    setLoginReauth(false);
    if (hasDraftRef.current && !supervisor.session) setExpiredNotice(true);
  }

  async function handleLogout() {
    if (saveLock.current) return;
    supervisor.stopActivity();
    const ok = await supervisor.logout();
    if (ok) {
      clearSupervisorWorkspace();
      setExpiredNotice(false);
      setImportSuccess(false);
      setNotice('Sesión de supervisor cerrada.');
    } else {
      setToolbarError('No se pudo cerrar la sesión. Vuelve a intentar.');
    }
  }

  async function applyLocations(rows: LocationInput[], reversing = false, fromExcel = false): Promise<SaveOutcome> {
    if (saveLock.current) return { status: 'error', error: 'Ya hay una operación en curso.' };
    saveLock.current = true;
    setImportSuccess(false);
    setSaving(true);
    try {
      const { response, expired } = await supervisor.request('/locations/apply', {
        method: 'POST',
        body: JSON.stringify({ rows, fromExcel })
      });
      if (expired) {
        handleSessionExpiredDuringOperation(!reversing);
        return { status: 'expired' };
      }
      const payload = await response.json().catch(() => ({}));
      if (response.status === 409) {
        if (reversing) {
          setUndoRows([]);
          data.refresh();
          return {
            status: 'conflict',
            sku: payload.sku,
            error: 'No se pudo deshacer. Al menos una ubicación cambió después del guardado.'
          };
        }
        return {
          status: 'conflict',
          sku: payload.sku,
          error: payload.error || 'La ubicación cambió desde que se cargó.'
        };
      }
      if (!response.ok) {
        return { status: 'error', error: payload.error || 'No se pudieron guardar los cambios. Vuelve a intentar.' };
      }
      const count = Number(payload.successCount ?? 0);
      const nextUndo: LocationInput[] = reversing ? [] : (payload.undoRows ?? []);
      if (count) setUndoRows(nextUndo);
      setImportSuccess(fromExcel && count > 0);
      setNotice(
        reversing
          ? 'Cambios deshechos.'
          : count === 1
            ? 'Ubicación guardada.'
            : count
              ? `${count} ubicaciones guardadas.`
              : 'No hubo cambios.'
      );
      setEditTargets([]);
      setEditIsBatch(false);
      setExcelOpen(false);
      setSelection(new Map());
      setBatchMode(false);
      setToolbarError('');
      data.refresh();
      return { status: 'ok', count, undoRows: nextUndo };
    } catch {
      return { status: 'error', error: 'No se pudieron guardar los cambios. Vuelve a intentar.' };
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  async function fetchLatestLocations(skus: string[]): Promise<Map<string, Product['location'] | null>> {
    const map = new Map<string, Product['location'] | null>();
    if (!skus.length) return map;
    try {
      const { response, expired } = await supervisor.request('/locations/preview', {
        method: 'POST',
        body: JSON.stringify({ rows: skus.map(sku => ({ sku })) })
      });
      if (expired) {
        handleSessionExpiredDuringOperation(true);
        return map;
      }
      if (!response.ok) return map;
      const payload = await response.json();
      const requestedSkus = new Map(skus.map(sku => [sku.toUpperCase(), sku]));
      for (const row of payload.rows ?? []) {
        const requested = requestedSkus.get(row.sku.toUpperCase());
        if (!requested || row.error || (row.before && !row.expectedVersion)) continue;
        map.set(
          requested,
          row.before
            ? { ...row.before, version: row.expectedVersion ?? null }
            : null
        );
      }
      data.refresh();
    } catch {
      // Ignore; conflict banner still informs user.
    }
    return map;
  }

  async function previewExcel(rows: LocationInput[], signal: AbortSignal) {
    const result = await supervisor.request('/locations/preview', {
      method: 'POST',
      body: JSON.stringify({ rows, fromExcel: true }),
      signal
    });
    if (result.expired) {
      handleSessionExpiredDuringOperation(true);
    }
    return result;
  }

  useEffect(() => {
    if (!historyOpen || !supervisor.session) return;
    if (historyFilters.dateFrom && historyFilters.dateTo && historyFilters.dateFrom > historyFilters.dateTo) {
      setHistoryValidationError('La fecha "Desde" no puede ser mayor que "Hasta".');
      setHistoryRows([]);
      setHistoryHasMore(false);
      setHistoryLoading(false);
      return;
    }
    setHistoryValidationError('');

    const controller = new AbortController();
    setHistoryLoading(true);
    setHistoryError(false);

    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ page: String(historyFilters.page) });
        const sku = historyFilters.sku.trim();
        if (sku) params.set('sku', sku);
        if (historyFilters.dateFrom) {
          const [y, m, d] = historyFilters.dateFrom.split('-').map(Number);
          params.set('from', new Date(y, m - 1, d, 0, 0, 0, 0).toISOString());
        }
        if (historyFilters.dateTo) {
          const [y, m, d] = historyFilters.dateTo.split('-').map(Number);
          params.set('to', new Date(y, m - 1, d + 1, 0, 0, 0, 0).toISOString());
        }

        const { response, expired } = await supervisor.request('/locations/history?' + params, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (expired) {
          setHistoryOpen(false);
          handleSessionExpiredDuringOperation(false);
          return;
        }
        if (!response.ok) throw new Error();
        const payload = await response.json();
        if (controller.signal.aborted) return;
        setHistoryRows(payload.rows ?? []);
        setHistoryHasMore(Boolean(payload.hasMore));
      } catch {
        if (!controller.signal.aborted) setHistoryError(true);
      } finally {
        if (!controller.signal.aborted) setHistoryLoading(false);
      }
    }, historyFilters.sku.trim() ? 250 : 0);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [historyOpen, supervisor.session, historyFilters]);

  function openHistory() {
    setHistoryFilters({ sku: '', dateFrom: '', dateTo: '', page: 1 });
    setHistoryOpen(true);
  }

  function togglePick(items: Product[], forceChecked?: boolean) {
    supervisor.recordActivity();
    const next = new Map(selection);
    for (const item of items) {
      const shouldAdd = forceChecked ?? !next.has(item.sku);
      if (shouldAdd) next.set(item.sku, item);
      else next.delete(item.sku);
    }
    if (next.size > 500) {
      setToolbarError('Puedes seleccionar hasta 500 productos por lote.');
    } else {
      setSelection(next);
      setToolbarError('');
    }
  }

  function requestCancelBatch() {
    if (selection.size > 0) {
      setConfirmCancelBatch(true);
      return;
    }
    setBatchMode(false);
    setSelection(new Map());
    setToolbarError('');
  }

  function confirmExitBatch() {
    setConfirmCancelBatch(false);
    setBatchMode(false);
    setSelection(new Map());
    setToolbarError('');
  }

  function openSingleEdit(target: Product) {
    supervisor.recordActivity();
    if (detail.current?.open) detail.current.close();
    setEditIsBatch(false);
    setEditTargets([target]);
  }

  function openMovements(target: Product) {
    returnFromMovementsRef.current = { product: target, scrollY: window.scrollY };
    if (detail.current?.open) detail.current.close();
    setMovementsProduct(target);
    setMovementsSku(target.sku);
    const url = new URL(window.location.href);
    url.searchParams.set('movimientos', target.sku);
    window.history.pushState({ movementsSku: target.sku }, '', url.pathname + url.search);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function closeMovements() {
    const url = new URL(window.location.href);
    url.searchParams.delete('movimientos');
    window.history.pushState({}, '', url.pathname + url.search);
    restoreCatalogFromMovements();
  }

  const interval = data.interval % 60 === 0 ? `${data.interval / 60}m` : `${data.interval}s`;
  const total = visibleProducts.length;
  const hasResult = data.result !== undefined;

  return (
    <>
      <div className="app-root">
        <section className="catalog-screen">
          <div className="sticky-shell">
            <Header
              offline={data.offline}
              loading={data.loading}
              label={data.offline ? 'Offline' : `En vivo · ${interval}`}
              refresh={() => { if (!data.loading) data.refresh(); }}
              canInstall={install.canInstall}
              install={install.install}
              session={supervisor.session}
              supervisorAvailable={supervisor.available}
              busy={saving}
              onOpenLogin={openSupervisorLogin}
              onLogout={() => void handleLogout()}
            />

            {!movementsSku && (
              <div className="search-bar-wrap">
                <div className="search-inner">
                  <div className="search-input-box">
                    <span className="search-icon" aria-hidden="true">
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="11" cy="11" r="8" />
                        <path d="m21 21-4.3-4.3" />
                      </svg>
                    </span>
                    <Input
                      ref={search}
                      id="searchInput"
                      className="search-input"
                      type="search"
                      maxLength={80}
                      aria-label="Buscar por código o descripción"
                      placeholder="Buscar por código o descripción..."
                      value={data.query}
                      onChange={event => data.search(event.target.value)}
                    />
                    <Button
                      className={'search-clear' + (data.query.trim() ? ' visible' : '')}
                      type="button"
                      aria-label="Limpiar búsqueda"
                      onClick={() => { data.search(''); search.current?.focus(); }}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                        <path d="M18 6 6 18M6 6l12 12" />
                      </svg>
                    </Button>
                    <span className="kbd-hint" aria-hidden="true">/</span>
                  </div>
                  <span className="results-count" aria-live="polite">
                    {hasResult && `${total} ${total === 1 ? 'ítem' : 'ítems'} · Pág. ${data.result?.page}`}
                  </span>
                </div>
              </div>
            )}
          </div>

          {movementsSku ? (
            <MovementsScreen
              sku={movementsSku}
              initialProduct={data.result?.products.find(item => item.sku === movementsSku) ?? movementsProduct}
              onBack={closeMovements}
            />
          ) : (
          <>
          <Banners
            locationsAvailable={available}
            refreshError={data.refreshError}
            imagesAvailable={data.result?.imagesAvailable}
          />

          {expiredNotice && !supervisor.session && (
            <div className="banner-stack">
              <div className="sup-expired-banner banner-inner" role="status">
                <span>
                  <strong>Tu sesión de supervisor venció.</strong>{' '}
                  {hasDraftRef.current ? 'Tu borrador sigue disponible en esta pestaña.' : 'Puedes seguir consultando el catálogo.'}
                </span>
                <div className="sup-expired-actions">
                  <button
                    type="button"
                    className="sup-expired-relogin"
                    onClick={openSupervisorLogin}
                  >
                    {hasDraftRef.current ? 'Ingresar y recuperar borrador' : 'Acceso supervisor'}
                  </button>
                  <button
                    type="button"
                    className="sup-expired-dismiss"
                    aria-label="Cerrar aviso"
                    onClick={() => setExpiredNotice(false)}
                  >
                    ✕
                  </button>
                </div>
              </div>
            </div>
          )}

          <main className="catalog-content">
            <div className="catalog-inner">
              {supervisor.session && (
                <div className="sup-toolbar" role="region" aria-label="Herramientas de supervisor"
                  onClickCapture={supervisor.recordActivity} onChangeCapture={supervisor.recordActivity}>
                  <div className="sup-toolbar-actions">
                    <Button
                      type="button"
                      className={'sup-tool-btn' + (batchMode ? ' is-active' : '')}
                      aria-pressed={batchMode}
                      disabled={saving || !available}
                      onClick={() => {
                        if (batchMode) {
                          requestCancelBatch();
                        } else {
                          setBatchMode(true);
                          setSelection(new Map());
                          setToolbarError('');
                        }
                      }}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M3 6l2 2 4-5M12 6h9M3 15l2 2 4-5M12 15h9" />
                      </svg>
                      {batchMode ? 'Cancelar selección' : 'Edición masiva'}
                    </Button>
                    {!batchMode && (
                      <>
                        <Button
                          type="button"
                          className="sup-tool-btn is-excel"
                          disabled={saving || !available}
                          onClick={() => setExcelOpen(true)}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M14 2H5v20h14V7zM14 2v6h5M9 12l6 6m0-6-6 6" />
                          </svg>
                          Importar Excel
                        </Button>
                        <Button
                          type="button"
                          className="sup-tool-btn"
                          disabled={saving}
                          onClick={() => void openHistory()}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <circle cx="12" cy="12" r="9" />
                            <polyline points="12 7 12 12 15 15" />
                          </svg>
                          Historial
                        </Button>
                      </>
                    )}
                  </div>

                  <div className="sup-toolbar-filters">
                    {batchMode && !!visibleProducts.length && (
                      <label className="sup-check-label">
                        <input
                          ref={selectVisibleRef}
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={event => togglePick(visibleProducts, event.target.checked)}
                        />
                        Seleccionar visibles
                      </label>
                    )}
                    <label className="sup-check-label">
                      <input
                        type="checkbox"
                        checked={onlyMissing}
                        disabled={saving}
                        onChange={event => setOnlyMissing(event.target.checked)}
                      />
                      Solo sin ubicación
                    </label>
                  </div>

                  {toolbarError && <p className="sup-toolbar-error" role="alert">{toolbarError}</p>}
                </div>
              )}

              <div id="catalogContainer">
                {data.result && total ? (
                  <ProductList
                    products={visibleProducts}
                    query={data.displayQuery}
                    available={available}
                    loading={data.loadingList}
                    open={setSelected}
                    zoom={setZoomed}
                    batchMode={!!supervisor.session && batchMode}
                    selectedSkus={selectedSkus}
                    onToggleSelect={item => togglePick([item])}
                    onEditLocation={supervisor.session && available ? openSingleEdit : undefined}
                  />
                ) : (
                  <div className="empty-state">
                    <span>
                      {data.error
                        ? 'No se pudieron consultar las existencias. Comprueba la conexión a la red interna.'
                        : data.loading
                          ? 'Consultando existencias del depósito 01…'
                          : onlyMissing && data.result?.hasMore
                            ? 'Sin productos sin ubicación en esta página. Hay más páginas disponibles.'
                            : 'No se encontraron productos.'}
                    </span>
                    {data.error && (
                      <Button className="catalog-retry" type="button" onClick={data.retry}>
                        Reintentar
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {data.result && (data.result.page > 1 || data.result.hasMore) && (
                <nav className="pagination" aria-label="Páginas de productos">
                  <span className="pagination-info">
                    Página {data.result.page}{data.result.hasMore && ' · Más resultados disponibles'}
                  </span>
                  <div className="pagination-btns">
                    <Button
                      type="button"
                      disabled={data.loading || data.result.page === 1}
                      onClick={() => data.goTo(data.page - 1)}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                        <path d="m15 18-6-6 6-6" />
                      </svg>
                      Anterior
                    </Button>
                    <Button
                      type="button"
                      disabled={data.loading || !data.result.hasMore}
                      onClick={() => data.goTo(data.page + 1)}
                    >
                      Siguiente
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                        <path d="m9 18 6-6-6-6" />
                      </svg>
                    </Button>
                  </div>
                </nav>
              )}
            </div>
          </main>
          </>
          )}
        </section>
      </div>

      {/* Product Detail Dialog */}
      <dialog
        className={'modal-card' + (closing ? ' is-closing' : '')}
        id="detailModal"
        ref={detail}
        aria-labelledby="modalSku modalDesc"
        onAnimationEnd={event => {
          if (event.target === event.currentTarget && event.animationName === 'product-detail-exit') {
            detail.current?.close();
          }
        }}
        onClick={backdrop}
        onCancel={event => { event.preventDefault(); closeDetail(); }}
        onClose={() => { setClosing(false); setSelected(undefined); }}
      >
        {product && (
          <>
            <div className="modal-head">
              <Button className="modal-close" type="button" onClick={closeDetail} aria-label="Cerrar" autoFocus>
                {closeIcon}
              </Button>
            </div>
            <ProductLocation location={product.location} available={available} />
            {supervisor.session && available && (
              <Button
                type="button"
                className="modal-edit-location-btn"
                onClick={() => openSingleEdit(product)}
              >
                {editIcon}
                <span>Editar ubicación</span>
              </Button>
            )}
            <ProductPhoto key={product.sku} product={product} detail onZoom={() => setZoomed(product)} />
            <div className="modal-body">
              <div className="modal-info">
                <div className="modal-copy">
                  <div className="modal-sku" id="modalSku">{product.sku}</div>
                  <div className="modal-desc" id="modalDesc">{product.description || product.sku}</div>
                  {product.brand && <div className="modal-brand">{product.brand}</div>}
                  {product.description2 && <div className="modal-description-secondary">{product.description2}</div>}
                  <Packages product={product} />
                </div>
                <Stock product={product} detail />
              </div>
              <Button
                type="button"
                className="modal-movements-btn"
                onClick={() => openMovements(product)}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 12h18M3 6h18M3 18h12" />
                </svg>
                <span>Ver movimientos</span>
              </Button>
            </div>
          </>
        )}
      </dialog>

      {/* Fullscreen Image Dialog */}
      <dialog className="fullscreen-image" ref={image} aria-label="Imagen del producto" onClose={() => setZoomed(undefined)}>
        <Button className="modal-close" type="button" aria-label="Cerrar imagen" onClick={() => image.current?.close()}>
          {closeIcon}
        </Button>
        {zoomed && <img src={zoomed.imageUrl} alt={zoomed.description} onClick={() => image.current?.close()} />}
      </dialog>

      <div className="pointer-events-none fixed inset-x-3 bottom-[max(14px,env(safe-area-inset-bottom))] z-[35] flex flex-col-reverse items-center gap-3">
        {/* Batch selection floating bar */}
        {!movementsSku && supervisor.session && batchMode && (
          <div className="sup-floating-bar" role="region" aria-label="Selección masiva" onClickCapture={supervisor.recordActivity}>
            <strong aria-live="polite">
              {selection.size === 1 ? '1 producto seleccionado' : `${selection.size} productos seleccionados`}
            </strong>
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              <Button
                type="button"
                className="sup-bar-cancel"
                disabled={saving}
                onClick={requestCancelBatch}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                className="sup-btn-primary"
                disabled={!selection.size || saving}
                onClick={() => {
                  setEditIsBatch(true);
                  setEditTargets([...selection.values()]);
                }}
              >
                Asignar ubicación
              </Button>
            </div>
          </div>
        )}

        {/* Save notice + Undo toast */}
        {notice && (
          <div className={`sup-toast ${importSuccess ? 'is-import-success' : ''}`} role="region" aria-label="Última operación">
            {importSuccess && <svg className="sup-toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m8 12 2.5 2.5L16 9" /></svg>}
            <span role="status">{notice}</span>
            <div className="sup-toast-actions">
              {!!undoRows.length && supervisor.session && (
                <Button
                  type="button"
                  className="sup-btn-secondary"
                  disabled={saving}
                  onClick={async () => {
                    setImportSuccess(false);
                    setNotice('Deshaciendo…');
                    const outcome = await applyLocations(undoRows, true);
                    if (outcome.status === 'conflict' || outcome.status === 'error') {
                      setNotice(outcome.error);
                    }
                  }}
                >
                  Deshacer
                </Button>
              )}
              <Button type="button" className="sup-btn-ghost" aria-label="Cerrar aviso" disabled={saving} onClick={() => setNotice('')}>
                ✕
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Supervisor Dialogs */}
      <LocationEditDialog
        suspended={!supervisor.session || loginOpen}
        onActivity={supervisor.recordActivity}
        products={editTargets}
        batch={editIsBatch}
        saving={saving}
        reauthCounter={reauthCounter}
        onSave={rows => applyLocations(rows, false)}
        onFetchLatest={fetchLatestLocations}
        onClose={() => { setEditTargets([]); setEditIsBatch(false); }}
      />

      <ExcelImportDialog
        suspended={!supervisor.session || loginOpen}
        onActivity={supervisor.recordActivity}
        open={excelOpen}
        saving={saving}
        reauthCounter={reauthCounter}
        onPreview={previewExcel}
        onSave={rows => applyLocations(rows, false, true)}
        onClose={() => setExcelOpen(false)}
      />

      <HistoryDialog
        onActivity={supervisor.recordActivity}
        open={historyOpen && Boolean(supervisor.session)}
        loading={historyLoading}
        error={historyError}
        validationError={historyValidationError}
        rows={historyRows}
        page={historyFilters.page}
        hasMore={historyHasMore}
        filters={historyFilters}
        onChangeFilters={setHistoryFilters}
        onClose={() => setHistoryOpen(false)}
      />

      <ConfirmCancelBatchDialog
        open={confirmCancelBatch}
        count={selection.size}
        onConfirm={confirmExitBatch}
        onClose={() => setConfirmCancelBatch(false)}
      />

      {/* LoginDialog mounted LAST so showModal() renders on top of any open editor dialog */}
      <LoginDialog
        open={loginOpen}
        isReauth={loginReauth}
        defaultCedula={supervisor.lastCedula}
        onSubmit={handleLoginSubmit}
        onClose={handleCloseLogin}
      />

      <SessionExpiryNotice
        warning={supervisor.warning}
        deadline={supervisor.warningDeadline}
        busy={supervisor.activityStatus.busy}
        error={supervisor.activityStatus.error}
        onContinue={supervisor.continueSession}
      />
      <InstallSheet {...install} />
    </>
  );
}

createRoot(document.getElementById('root')!).render(<Catalog />);
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
