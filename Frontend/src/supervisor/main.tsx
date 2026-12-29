import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { fields, formatLocation, hasLocation, type Location, type LocationInput } from '@/lib/location';
import { LocationEditor, ProductTitle, type LocationRow } from './editor';
import { ExcelImport } from './ExcelImport';
import '@/styles/tailwind.css';
import '@/styles/supervisor.css';

const base = '/api/supervisor';
const icons = {
  batch: 'M3 6l2 2 4-5M12 6h9M3 15l2 2 4-5M12 15h9',
  excel: 'M14 2H5v20h14V7zM14 2v6h5M9 12l6 6m0-6-6 6',
  edit: 'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
  arrow: 'M9 6l6 6-6 6'
};
function Icon({name}: {name: keyof typeof icons}) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="ui-icon"><path d={icons[name]}/></svg>;
}
type HistoryRow = { id: number; sku: string; before?: Location; after?: Location; changedAtUtc?: string; changedBy?: string };
type Page = { rows: LocationRow[]; page: number; hasMore: boolean; locationsAvailable?: boolean };

function Supervisor() {
  const [session,setSession] = useState<string | null | undefined>();
  const [expired,setExpired] = useState(false);
  const [loginMessage,setLoginMessage] = useState('');
  const [logging,setLogging] = useState(false);
  const csrf = useRef('');
  const generation = useRef(0);
  const [query,setQuery] = useState('');
  const [missing,setMissing] = useState(false);
  const [page,setPage] = useState(1);
  const [pageData,setPageData] = useState<Page>();
  const [loading,setLoading] = useState(false);
  const [statusError,setStatusError] = useState('');
  const [revision,setRevision] = useState(0);
  const [history,setHistory] = useState<HistoryRow[]>([]);
  const [historyError,setHistoryError] = useState(false);
  const [batch,setBatch] = useState(false);
  const [selection,setSelection] = useState(new Map<string,LocationRow>());
  const [editing,setEditing] = useState<string>();
  const [dialogMode,setDialogMode] = useState<'batch'|'excel'>();
  const [notice,setNotice] = useState('');
  const [undo,setUndo] = useState<LocationInput[]>([]);
  const [saving,setSaving] = useState(false);
  const saveLock = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const visible = pageData?.locationsAvailable === false ? [] : pageData?.rows ?? [];
  const selectPage = useRef<HTMLInputElement>(null);
  const editorButton = useRef<HTMLButtonElement>(null);

  function reset(isExpired: boolean) {
    generation.current++;
    csrf.current = '';
    setSession(null);
    setExpired(isExpired);
    setSelection(new Map());
    setBatch(false);
    setEditing(undefined);
    setDialogMode(undefined);
    setNotice('');
    setUndo([]);
    setQuery('');
    setMissing(false);
    setPage(1);
    setPageData(undefined);
    setHistory([]);
    setStatusError('');
  }

  async function request(path: string, options: RequestInit = {}) {
    const headers = new Headers(options.headers);
    headers.set('Accept','application/json');
    if (options.body) headers.set('Content-Type','application/json');
    if (csrf.current) headers.set('X-CSRF-TOKEN',csrf.current);
    const response = await fetch(base + path, { ...options, headers, credentials: 'same-origin', cache: 'no-store' });
    if (!options.signal?.aborted && (response.status === 401 || response.status === 403) && !['/session','/login'].includes(path))
      reset(true);
    return response;
  }

  async function loadSession(signal?: AbortSignal) {
    try {
      const response = await request('/session', {signal});
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (signal?.aborted) return;
      csrf.current = data.csrfToken || '';
      setSession(data.cedula || null);
      setExpired(false);
    } catch {
      if (signal?.aborted) return;
      setSession(null);
      setExpired(false);
      setLoginMessage('No se pudo comprobar la sesión. Reintenta el acceso.');
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    void loadSession(controller.signal);
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    setLoading(true);
    setStatusError('');
    setEditing(undefined);
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({q:query.trim(),page:String(page)});
        if (missing) params.set('missing','true');
        const response = await request('/locations?' + params, {signal:controller.signal});
        if (!response.ok) throw new Error();
        const data: Page = await response.json();
        if (controller.signal.aborted) return;
        setPageData(data);
        setSelection(previous => {
          const next = new Map(previous);
          for (const row of data.rows) if (next.has(row.sku)) next.set(row.sku,row);
          return next;
        });
      } catch {
        if (!controller.signal.aborted) setStatusError('No se pudieron cargar los productos. Intenta de nuevo.');
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }, query ? 250 : 0);
    return () => { window.clearTimeout(timer);controller.abort(); };
  }, [session, query, page, missing, revision]);
  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    request('/locations/history',{signal:controller.signal}).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!controller.signal.aborted) {setHistory(data.rows ?? []);setHistoryError(false);}
    }).catch(() => {if (!controller.signal.aborted) setHistoryError(true);});
    return () => controller.abort();
  }, [session, revision]);
  useEffect(() => {
    const element = dialog.current;
    if (dialogMode && element && !element.open) element.showModal();
    else if (!dialogMode && element?.open) element.close();
  }, [dialogMode]);

  const allSelected = !!visible.length && visible.every(row => selection.has(row.sku));
  useEffect(() => {
    if (selectPage.current) selectPage.current.indeterminate = !allSelected && visible.some(row => selection.has(row.sku));
  });

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setLogging(true);
    setLoginMessage('');
    try {
      if (!csrf.current) await loadSession();
      const response = await request('/login', {method:'POST',body:JSON.stringify({
        cedula: String(form.get('cedula') ?? '').trim(), password: form.get('password')
      })});
      if (response.status === 429) {setLoginMessage('Demasiados intentos. Espera un minuto y vuelve a intentar.');return;}
      if (!response.ok) throw new Error();
      await loadSession();
    } catch {setLoginMessage('No se pudo iniciar sesión. Verifica la cédula y la contraseña.');}
    finally {setLogging(false);}
  }

  async function logout() {
    if (saveLock.current) return;
    try {
      const response = await request('/logout',{method:'POST'});
      if (response.status === 401 || response.status === 403) return;
      if (!response.ok) throw new Error();
      reset(false);
      await loadSession();
    } catch {setStatusError('No se pudo cerrar la sesión. Vuelve a intentar.');}
  }

  async function save(rows: LocationInput[], reversing = false, fromExcel = false) {
    if (saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    const current = generation.current;
    try {
      const response = await request('/locations/apply',{method:'POST',body:JSON.stringify({rows,fromExcel})});
      const result = await response.json().catch(() => ({}));
      if (current !== generation.current) return;
      if (response.status === 409) {
        if (reversing) {
          setUndo([]);
          setRevision(value => value + 1);
          return 'No se pudo deshacer. Al menos una ubicación cambió después del guardado.';
        }
        return 'Al menos una ubicación cambió. Cancela y vuelve a cargar para editarla.';
      }
      if (!response.ok) return result.error || 'No se pudieron guardar los cambios. Vuelve a intentar.';
      const count = result.successCount;
      if (count) setUndo(reversing ? [] : result.undoRows ?? []);
      setNotice(reversing ? 'Cambios deshechos.' : count === 1 ? 'Ubicación guardada.' : count ? `${count} ubicaciones guardadas.` : 'No hubo cambios.');
      setDialogMode(undefined);
      setEditing(undefined);
      setSelection(new Map());
      setBatch(false);
      setRevision(value => value + 1);
    } catch { return 'No se pudieron guardar los cambios. Vuelve a intentar.'; }
    finally {saveLock.current = false;setSaving(false);}
  }

  function pick(rows: LocationRow[], checked: boolean) {
    const next = new Map(selection);
    for (const row of rows) {
      if (checked) next.set(row.sku,row);
      else next.delete(row.sku);
    }
    if (next.size > 500) setStatusError('Puedes seleccionar hasta 500 productos por lote.');
    else {setSelection(next);setStatusError('');}
  }

  const listError = statusError || (pageData?.locationsAvailable === false ? 'Las ubicaciones no están disponibles. Vuelve a intentar.' : '');
  return <>
    <header className="topbar"><a className="brand" href="/">BRINK <span>Despacho</span></a><a className="back-to-catalog" href="/">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5m6-6-6 6 6 6"/></svg>Volver al catálogo</a></header>
    <main>
      {expired && <section className="panel narrow"><h1>Sesión vencida</h1><p>Vuelve a ingresar para administrar las ubicaciones.</p>
        <Button className="primary" onClick={() => void loadSession()}>Ingresar</Button></section>}
      {!expired && session === null && <section className="panel narrow">
        <h1>Acceso de supervisión</h1><p>Ingresa tu cédula y la contraseña compartida.</p>
        <form onSubmit={login}>
          <label htmlFor="cedula">Cédula</label><Input id="cedula" name="cedula" autoComplete="username" inputMode="numeric" required autoFocus />
          <label htmlFor="password">Contraseña</label><Input id="password" name="password" type="password" autoComplete="current-password" required />
          <Button className="primary" type="submit" disabled={logging}>Ingresar</Button>
        </form><p className="message" role="alert" aria-live="polite">{loginMessage}</p>
      </section>}
      {session && <section id="workspace">
        <div className="heading"><div><h1>Ubicaciones</h1><p>Depósito 01</p></div><div className="session"><span>Cédula {session}</span>
          <Button className="secondary" onClick={logout} disabled={saving}>Salir</Button></div></div>
        <div className="workspace-actions">
          <Button className="secondary" aria-pressed={batch} disabled={saving} onClick={() => {setBatch(!batch);setSelection(new Map());setEditing(undefined);}}>
            {!batch && <Icon name="batch" />}{batch ? 'Cancelar selección' : 'Edición masiva'}
          </Button>
          {!batch && <Button className="secondary excel-action" disabled={saving} onClick={() => setDialogMode('excel')}><Icon name="excel" />Importar Excel</Button>}
        </div>
        <div className="tools">
          <Input type="search" autoComplete="off" maxLength={80} aria-label="Buscar por SKU o descripción" placeholder="Buscar por SKU o descripción"
            value={query} disabled={saving} onChange={event => { setPage(1);setQuery(event.target.value); }} />
          <label className="check"><input type="checkbox" checked={missing} disabled={saving} onChange={event => {setPage(1);setMissing(event.target.checked);}} /> Solo sin ubicación</label>
        </div>
        <section className="panel product-list" aria-label="Productos">
          <div className="list-heading">
            <p className={'status' + (listError ? ' error' : '')} role="status">{listError || (loading ? 'Cargando productos…' :
              visible.length ? `${visible.length} ${visible.length === 1 ? 'producto' : 'productos'}` :
              pageData?.hasMore ? 'Sin coincidencias en esta página. Hay más páginas disponibles.' : 'No se encontraron productos.')}</p>
            {batch && !!visible.length && <label className="check"><input ref={selectPage} type="checkbox" checked={allSelected} onChange={event => pick(visible,event.target.checked)} /> Seleccionar visibles</label>}
          </div>
          <div id="productRows">{visible.map(row => {
            const picked = selection.has(row.sku);
            const action = batch ? (picked ? 'Seleccionado' : 'Seleccionar') : 'Editar';
            return <div className="product-row" key={row.sku}>
              <Button type="button" className="product-button" hidden={editing === row.sku} aria-pressed={batch ? picked : undefined}
                aria-label={`${action} SKU ${row.sku}, ${row.description || ''}. ${formatLocation(row)}`}
                disabled={saving} onClick={event => { if (batch) pick([row],!picked);else {editorButton.current = event.currentTarget;setEditing(row.sku);} }}>
                <ProductTitle row={row} />
                <span className={hasLocation(row) ? 'route' : 'route unassigned'}>{hasLocation(row) ? fields.map(([key,label],index) => <RouteStep key={key} label={label} value={row[key]} separator={index > 0} />) : 'Sin ubicación'}</span>
                <span className="row-action">{batch ? (picked ? '✓ Seleccionado' : 'Seleccionar') : <Icon name="edit" />}</span>
              </Button>
              {editing === row.sku && <LocationEditor products={[row]} saving={saving} save={save} cancel={() => {setEditing(undefined);requestAnimationFrame(() => editorButton.current?.focus());}} />}
            </div>;
          })}</div>
          <div className="pager"><span>{pageData && `Página ${pageData.page}`}</span><div>
            <Button className="secondary" disabled={loading || saving || page <= 1} onClick={() => setPage(page - 1)}>Anterior</Button>
            <Button className="secondary" disabled={loading || saving || !pageData?.hasMore} onClick={() => setPage(page + 1)}>Siguiente</Button>
          </div></div>
        </section>
        <details className="history"><summary>Historial de cambios</summary><div className="history-list">
          {historyError ? 'No se pudo cargar el historial.' : history.length ? history.map(row => <div className="history-row" key={row.id}>
            <strong>{row.sku}</strong><span> · {formatLocation(row.before)} → {formatLocation(row.after)}</span>
            <small>{row.changedBy || 'Cédula no disponible'} · {row.changedAtUtc ? new Date(row.changedAtUtc).toLocaleString('es-VE') : 'Fecha no disponible'}</small>
          </div>) : 'Todavía no hay cambios registrados.'}
        </div></details>
        {batch && <div className="selection-bar"><strong aria-live="polite">{selection.size === 1 ? '1 producto seleccionado' : `${selection.size} productos seleccionados`}</strong>
          <Button className="primary" disabled={!selection.size || saving} onClick={() => setDialogMode('batch')}>Asignar ubicación</Button></div>}
        {notice && <div className="notice" role="region" aria-label="Última operación"><span role="status">{notice}</span>
          {!!undo.length && <Button className="secondary" disabled={saving} onClick={async () => {
            setNotice('Deshaciendo…');
            const error = await save(undo,true);
            if (error) setNotice(error);
          }}>Deshacer</Button>}
          <Button className="secondary" aria-label="Cerrar aviso" disabled={saving} onClick={() => setNotice('')}>Cerrar</Button></div>}
      </section>}
      <dialog ref={dialog} aria-labelledby="dialogTitle" onCancel={event => {if (saving) event.preventDefault();}} onClose={() => setDialogMode(undefined)}>
        <div className="dialog-heading"><h2 id="dialogTitle">{dialogMode === 'excel' ? 'Importar Excel' : 'Asignar ubicación'}</h2>
          <Button className="secondary" aria-label="Cerrar ventana" disabled={saving} onClick={() => setDialogMode(undefined)}>Cerrar</Button></div>
        <div>{dialogMode === 'batch' && <LocationEditor products={[...selection.values()]} batch saving={saving} save={save} cancel={() => setDialogMode(undefined)} />}
          {dialogMode === 'excel' && <ExcelImport saving={saving} save={rows => save(rows, false, true)} preview={(rows,signal) => request('/locations/preview',{method:'POST',body:JSON.stringify({rows,fromExcel:true}),signal})} />}</div>
      </dialog>
    </main>
  </>;
}

function RouteStep({label,value,separator}: {label: string; value?: string | null; separator: boolean}) {
  return <>{separator && <Icon name="arrow" />}<span><small>{label}</small><strong>{value ?? '—'}</strong></span></>;
}

createRoot(document.getElementById('root')!).render(<Supervisor />);
