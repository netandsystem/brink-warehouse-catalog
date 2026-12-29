import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Combobox } from '@/components/ui/combobox';
import { DatePicker, toDateInputValue } from '@/components/ui/date-picker';
import { fields, formatLocation, locationOptions, type Location, type LocationInput } from '@/lib/location';
import { parseLocationRows } from '@/supervisor/ExcelImport';
import { readLocationWorkbook } from '@/supervisor/workbook';
import { closeIcon, type Product } from './products';

export type SaveOutcome =
  | { status: 'ok'; count: number; undoRows: LocationInput[] }
  | { status: 'expired' }
  | { status: 'conflict'; sku?: string; error: string }
  | { status: 'error'; error: string };

export type HistoryRow = {
  id: number;
  sku: string;
  before?: Location | null;
  after?: Location | null;
  changedAtUtc?: string;
  changedBy?: string;
};

function backdropClose(event: MouseEvent<HTMLDialogElement>, onClose: () => void) {
  if (event.currentTarget !== event.target) return;
  const bounds = event.currentTarget.getBoundingClientRect();
  if (
    event.clientX < bounds.left ||
    event.clientX > bounds.right ||
    event.clientY < bounds.top ||
    event.clientY > bounds.bottom
  ) {
    onClose();
  }
}

export function LoginDialog({
  open,
  isReauth,
  defaultCedula,
  onSubmit,
  onClose
}: {
  open: boolean;
  isReauth: boolean;
  defaultCedula: string;
  onSubmit: (cedula: string, password: string, rememberDevice: boolean) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cedulaInput = useRef<HTMLInputElement>(null);
  const [cedula, setCedula] = useState('');
  const [password, setPassword] = useState('');
  const [rememberDevice, setRememberDevice] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      setCedula(defaultCedula);
      setPassword('');
      setRememberDevice(false);
      setError('');
      el.showModal();
      requestAnimationFrame(() => cedulaInput.current?.focus());
    } else if (!open && el.open) {
      el.close();
    }
  }, [open, defaultCedula]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError('');
    const result = await onSubmit(cedula, password, rememberDevice);
    setSubmitting(false);
    if (!result.ok) {
      setError(result.error || 'No se pudo iniciar sesión.');
    }
  }

  return (
    <dialog
      ref={dialog}
      className="sup-dialog sup-dialog-sm"
      aria-labelledby="supLoginTitle"
      onClick={event => { if (!submitting) backdropClose(event, onClose); }}
      onCancel={event => {
        event.preventDefault();
        if (!submitting) onClose();
      }}
    >
      <div className="sup-dialog-head">
        <h2 id="supLoginTitle">{isReauth ? 'Reautenticar supervisor' : 'Acceso de supervisor'}</h2>
        <Button type="button" className="modal-close" aria-label="Cerrar" disabled={submitting} onClick={onClose}>
          {closeIcon}
        </Button>
      </div>

      <form className="sup-dialog-body" onSubmit={handleSubmit}>
        {isReauth ? (
          <div className="sup-alert is-warning" role="status">
            <strong>Tu sesión venció.</strong> Inicia sesión nuevamente para guardar tus cambios. Los valores que escribiste se conservan intactos.
          </div>
        ) : (
          <p className="sup-dialog-intro">
            Ingresa tu cédula y la contraseña compartida para habilitar la edición de ubicaciones.
          </p>
        )}

        <div className="sup-field">
          <label htmlFor="supCedula">Cédula</label>
          <Input
            ref={cedulaInput}
            id="supCedula"
            name="cedula"
            className="sup-input"
            autoComplete="username"
            inputMode="numeric"
            required
            disabled={submitting}
            value={cedula}
            onChange={event => setCedula(event.target.value)}
          />
        </div>

        <div className="sup-field">
          <label htmlFor="supPassword">Contraseña</label>
          <Input
            id="supPassword"
            name="password"
            type="password"
            className="sup-input"
            autoComplete="current-password"
            required
            disabled={submitting}
            value={password}
            onChange={event => setPassword(event.target.value)}
          />
        </div>

        <div className="sup-remember-box">
          <label className="sup-remember-label" htmlFor="supRememberDevice">
            <input
              id="supRememberDevice"
              name="rememberDevice"
              type="checkbox"
              checked={rememberDevice}
              disabled={submitting}
              onChange={event => setRememberDevice(event.target.checked)}
            />
            <span className="sup-remember-copy">
              <span className="sup-remember-title">Mantener mi sesión en este equipo</span>
              <span className="sup-remember-hint">
                Úsalo solo en equipos de uso personal. La sesión puede permanecer abierta hasta 30 días.
              </span>
            </span>
          </label>
        </div>

        {error && <p className="sup-form-error" role="alert">{error}</p>}

        <div className="sup-dialog-actions">
          <Button type="button" className="sup-btn-secondary" disabled={submitting} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" className="sup-btn-primary" disabled={submitting}>
            {submitting ? 'Ingresando…' : 'Ingresar'}
          </Button>
        </div>
      </form>
    </dialog>
  );
}

export function LocationEditDialog({
  products,
  batch,
  saving,
  reauthCounter,
  onSave,
  onFetchLatest,
  onClose
}: {
  products: Product[];
  batch: boolean;
  saving: boolean;
  reauthCounter: number;
  onSave: (rows: LocationInput[]) => Promise<SaveOutcome>;
  onFetchLatest: (skus: string[]) => Promise<Map<string, Product['location'] | null>>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [dialogEl, setDialogEl] = useState<HTMLDialogElement | null>(null);
  const [values, setValues] = useState<Location>({});
  const [initialValues, setInitialValues] = useState<Location>({});
  const [versions, setVersions] = useState<Record<string, string | null>>({});
  const [feedback, setFeedback] = useState('');
  const [noChangesTip, setNoChangesTip] = useState(false);
  const noChangesTimer = useRef<number | undefined>(undefined);
  const [conflictInfo, setConflictInfo] = useState<{
    message: string;
    latest: Map<string, Product['location'] | null>;
  } | null>(null);
  const pendingRetryAfterReauth = useRef(false);

  const open = products.length > 0;
  const targetKey = products.map(p => p.sku).join('|');

  useEffect(() => {
    const el = dialog.current;
    setDialogEl(el);
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const initial: Location = batch ? {} : {
      warehouse: products[0]?.location?.warehouse ?? '',
      aisle: products[0]?.location?.aisle ?? '',
      bin: products[0]?.location?.bin ?? '',
      level: products[0]?.location?.level ?? ''
    };
    setValues(initial);
    setInitialValues(initial);
    const nextVersions: Record<string, string | null> = {};
    for (const p of products) nextVersions[p.sku] = p.location?.version ?? null;
    setVersions(nextVersions);
    setFeedback('');
    setNoChangesTip(false);
    window.clearTimeout(noChangesTimer.current);
    setConflictInfo(null);
    pendingRetryAfterReauth.current = false;
  }, [targetKey, batch]);

  useEffect(() => () => window.clearTimeout(noChangesTimer.current), []);

  const hasChanges = batch
    ? fields.some(([key]) => Boolean(values[key]?.trim()))
    : fields.some(([key]) => {
        const curr = values[key]?.trim() ?? '';
        const orig = initialValues[key]?.trim() ?? '';
        return (key === 'aisle' ? curr.toUpperCase() : curr) !== (key === 'aisle' ? orig.toUpperCase() : orig);
      });

  function buildRows(overrideVersions?: Record<string, string | null>): { rows?: LocationInput[]; error?: string } {
    const activeVersions = overrideVersions ?? versions;
    const rows: LocationInput[] = [];
    for (const product of products) {
      const row: LocationInput = { sku: product.sku, expectedVersion: activeVersions[product.sku] ?? null };
      for (const [key, label] of fields) {
        const selected = values[key]?.trim() || (batch ? product.location?.[key] : '') || '';
        const value = key === 'aisle' ? selected.toUpperCase() : selected;
        if (value && !locationOptions[key].includes(value)) {
          return { error: `Selecciona una opción válida para ${label.toLowerCase()} del SKU ${product.sku}.` };
        }
        row[key] = value;
      }
      const filled = fields.filter(([key]) => row[key]).length;
      if (filled !== 4 && (batch || filled !== 0)) {
        return { error: `Completa almacén, estante, casilla y nivel del SKU ${product.sku}.` };
      }
      if (filled === 0 && !product.location?.aisle) {
        return { error: 'El producto ya está sin ubicación.' };
      }
      rows.push(row);
    }
    if (batch && !fields.some(([key]) => values[key]?.trim())) {
      return { error: 'Completa al menos un campo.' };
    }
    return { rows };
  }

  async function attemptSave(overrideVersions?: Record<string, string | null>) {
    if (saving) return;
    const built = buildRows(overrideVersions);
    if (built.error || !built.rows) {
      setFeedback(built.error ?? 'Revisa los valores ingresados.');
      return;
    }
    setFeedback('Guardando…');
    setConflictInfo(null);
    const outcome = await onSave(built.rows);
    if (outcome.status === 'expired') {
      pendingRetryAfterReauth.current = true;
      setFeedback('');
      return;
    }
    if (outcome.status === 'conflict') {
      setFeedback('');
      const latest = await onFetchLatest(products.map(p => p.sku));
      const conflictSku = outcome.sku ?? products[0]?.sku;
      const serverLoc = conflictSku ? latest.get(conflictSku) : undefined;
      const detail = products.length === 1 && conflictSku
        ? `La ubicación de ${conflictSku} cambió mientras editabas. Valor vigente en servidor: ${formatLocation(serverLoc)}.`
        : `${outcome.error} Revisa los valores vigentes antes de guardar.`;
      setConflictInfo({ message: detail, latest });
      return;
    }
    if (outcome.status === 'error') {
      setFeedback(outcome.error);
      return;
    }
    setFeedback('');
  }

  // If the supervisor reauthenticated while a save was pending, retry automatically with the original expectedVersion
  // so the server validates whether the location changed while expired.
  useEffect(() => {
    if (reauthCounter > 0 && open && pendingRetryAfterReauth.current) {
      pendingRetryAfterReauth.current = false;
      void attemptSave();
    }
  }, [reauthCounter]);

  function handleLoadServerValues() {
    if (!conflictInfo) return;
    const nextVersions: Record<string, string | null> = {};
    for (const p of products) {
      nextVersions[p.sku] = conflictInfo.latest.get(p.sku)?.version ?? null;
    }
    setVersions(nextVersions);
    if (!batch && products[0]) {
      const latest = conflictInfo.latest.get(products[0].sku);
      const synced: Location = {
        warehouse: latest?.warehouse ?? '',
        aisle: latest?.aisle ?? '',
        bin: latest?.bin ?? '',
        level: latest?.level ?? ''
      };
      setValues(synced);
      setInitialValues(synced);
    }
    setConflictInfo(null);
    setFeedback('Ubicación vigente cargada. Puedes editar y guardar.');
  }

  function handleConfirmOverwrite() {
    if (!conflictInfo) return;
    const nextVersions: Record<string, string | null> = {};
    for (const p of products) {
      nextVersions[p.sku] = conflictInfo.latest.get(p.sku)?.version ?? null;
    }
    setVersions(nextVersions);
    void attemptSave(nextVersions);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!hasChanges) {
      setNoChangesTip(true);
      window.clearTimeout(noChangesTimer.current);
      noChangesTimer.current = window.setTimeout(() => setNoChangesTip(false), 2400);
      return;
    }
    setNoChangesTip(false);
    await attemptSave();
  }

  return (
    <dialog
      ref={dialog}
      className="sup-dialog"
      aria-labelledby="supEditTitle"
      onClick={event => { if (!saving) backdropClose(event, onClose); }}
      onCancel={event => {
        event.preventDefault();
        if (!saving) onClose();
      }}
    >
      <div className="sup-dialog-head">
        <div className="min-w-0">
          <h2 id="supEditTitle">
            {batch ? `Asignar ubicación (${products.length} productos)` : `Ubicación · ${products[0]?.sku ?? ''}`}
          </h2>
          {!batch && products[0]?.description && (
            <p className="sup-dialog-sub">{products[0].description}</p>
          )}
        </div>
        <Button type="button" className="modal-close" aria-label="Cerrar" disabled={saving} onClick={onClose}>
          {closeIcon}
        </Button>
      </div>

      <form className="sup-dialog-body" onSubmit={handleSubmit}>
        {conflictInfo && (
          <div className="sup-alert is-warning" role="alert">
            <strong>La ubicación cambió en el servidor</strong>
            <p>{conflictInfo.message}</p>
            <div className="sup-alert-actions">
              <Button type="button" className="sup-btn-secondary" disabled={saving} onClick={handleLoadServerValues}>
                Cargar ubicación vigente
              </Button>
              <Button type="button" className="sup-btn-primary" disabled={saving} onClick={handleConfirmOverwrite}>
                Guardar mis valores
              </Button>
            </div>
          </div>
        )}

        {batch && (
          <p className="sup-dialog-hint">
            Deja en blanco los campos que quieras conservar. Si un producto no tiene ubicación, completa los cuatro campos.
          </p>
        )}

        <div className="sup-location-grid">
          {fields.map(([key, label], index) => (
            <div className="sup-field" key={key}>
              <label htmlFor={`loc-${key}`}>{label}</label>
              <Combobox
                id={`loc-${key}`}
                label={label}
                value={values[key] ?? ''}
                options={locationOptions[key]}
                placeholder="Seleccionar…"
                searchPlaceholder={`Buscar ${label.toLowerCase()}…`}
                inputMode={key === 'aisle' ? 'text' : 'numeric'}
                disabled={saving}
                autoFocus={index === 0}
                portalContainer={dialogEl}
                onChange={next => {
                  setValues(current => ({ ...current, [key]: next }));
                  setNoChangesTip(false);
                }}
              />
            </div>
          ))}
        </div>

        {feedback && <p className="sup-form-status" role="status">{feedback}</p>}

        <div className="sup-dialog-actions is-split">
          {!batch ? (
            <button
              type="button"
              className="sup-clear-link"
              disabled={saving}
              onClick={() => {
                setValues({ warehouse: '', aisle: '', bin: '', level: '' });
                setNoChangesTip(false);
              }}
            >
              Quitar ubicación
            </button>
          ) : <span />}
          <div className="sup-dialog-actions-right">
            <Button type="button" className="sup-btn-secondary" disabled={saving} onClick={onClose}>
              Cancelar
            </Button>
            <div className="sup-save-wrap">
              {noChangesTip && !hasChanges && (
                <div className="sup-save-bubble" role="status" aria-live="polite">
                  No se han hecho cambios
                </div>
              )}
              <Button
                type="submit"
                className={'sup-btn-primary' + (!hasChanges && !saving ? ' is-unchanged' : '')}
                disabled={saving}
                aria-disabled={saving || !hasChanges}
              >
                {saving ? 'Guardando…' : batch ? `Guardar en ${products.length}` : 'Guardar'}
              </Button>
            </div>
          </div>
        </div>
      </form>
    </dialog>
  );
}

type PreviewRow = { sku: string; after?: Location | null; expectedVersion?: string; changed: boolean; error?: string };

export function ExcelImportDialog({
  open,
  saving,
  reauthCounter,
  onPreview,
  onSave,
  onClose
}: {
  open: boolean;
  saving: boolean;
  reauthCounter: number;
  onPreview: (rows: LocationInput[], signal: AbortSignal) => Promise<{ response: Response; expired: boolean }>;
  onSave: (rows: LocationInput[]) => Promise<SaveOutcome>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pasteRef = useRef<HTMLTextAreaElement>(null);
  const [rows, setRows] = useState<LocationInput[]>([]);
  const [feedback, setFeedback] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const pendingAction = useRef<'save' | null>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      setRows([]);
      setFeedback('');
      setErrors([]);
      pendingAction.current = null;
      if (fileRef.current) fileRef.current.value = '';
      if (pasteRef.current) pasteRef.current.value = '';
      el.showModal();
    } else if (!open && el.open) {
      requestRef.current?.abort();
      el.close();
    }
  }, [open]);

  useEffect(() => () => requestRef.current?.abort(), []);

  async function prepare(read: () => Promise<string[][]> | string[][], requireHeader: boolean) {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setRows([]);
    setErrors([]);
    setFeedback('Validando filas…');
    try {
      const entries = await read();
      if (controller.signal.aborted) return;
      const parsed = parseLocationRows(entries, requireHeader);
      const { response, expired } = await onPreview(parsed, controller.signal);
      if (controller.signal.aborted) return;
      if (expired) {
        setFeedback('Inicia sesión para validar las filas cargadas.');
        return;
      }
      if (!response.ok) throw new Error('No se pudieron validar los SKU. Vuelve a intentar.');
      const { rows: result }: { rows: PreviewRow[] } = await response.json();
      if (controller.signal.aborted) return;
      const invalid = result.filter(row => row.error);
      if (invalid.length) {
        setErrors(invalid.map(row => `SKU ${row.sku} — ${row.error}`));
        setFeedback('Corrige las filas indicadas y vuelve a cargarlas.');
        return;
      }
      const changes = result
        .filter(row => row.changed)
        .map(row => ({ sku: row.sku, ...row.after, expectedVersion: row.expectedVersion ?? null }));
      setRows(changes);
      setFeedback(
        changes.length
          ? `${changes.length} ${changes.length === 1 ? 'ubicación se actualizará' : 'ubicaciones se actualizarán'}.`
          : 'El archivo no contiene cambios.'
      );
    } catch (error) {
      if (!controller.signal.aborted) {
        setFeedback(error instanceof Error ? error.message : 'No se pudo leer la hoja.');
      }
    }
  }

  async function executeImport() {
    if (!rows.length || saving) return;
    setFeedback('Guardando…');
    const outcome = await onSave(rows);
    if (outcome.status === 'expired') {
      pendingAction.current = 'save';
      setFeedback('');
      return;
    }
    if (outcome.status === 'conflict') {
      setFeedback('Al menos una ubicación cambió en el servidor. Vuelve a cargar el archivo para actualizar las versiones.');
      return;
    }
    if (outcome.status === 'error') {
      setFeedback(outcome.error);
    }
  }

  useEffect(() => {
    if (reauthCounter > 0 && open && pendingAction.current === 'save') {
      pendingAction.current = null;
      void executeImport();
    }
  }, [reauthCounter]);

  return (
    <dialog
      ref={dialog}
      className="sup-dialog sup-dialog-lg"
      aria-labelledby="supExcelTitle"
      onClick={event => { if (!saving) backdropClose(event, onClose); }}
      onCancel={event => {
        event.preventDefault();
        if (!saving) onClose();
      }}
    >
      <div className="sup-dialog-head">
        <h2 id="supExcelTitle">Importar Excel</h2>
        <Button type="button" className="modal-close" aria-label="Cerrar" disabled={saving} onClick={onClose}>
          {closeIcon}
        </Button>
      </div>

      <div className="sup-dialog-body">
        <p className="sup-dialog-intro">
          Usa la primera hoja de un archivo <code>.xlsx</code> con una fila por producto y estos encabezados:
        </p>
        <table className="sup-excel-example">
          <thead>
            <tr>
              <th>SKU</th>
              {fields.map(([key, label]) => <th key={key}>{label}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr><td>10021</td><td>1</td><td>A</td><td>4</td><td>2</td></tr>
            <tr><td>10032</td><td>2</td><td>B</td><td>12</td><td>1</td></tr>
          </tbody>
        </table>
        <p className="sup-dialog-hint">
          Almacén: 1 a 3; estante: A, B o C; casilla y nivel: 1 a 50. Hasta 500 SKU sin repetir. Para quitar una ubicación, deja los cuatro campos en blanco.
        </p>
        <a className="sup-template-link" href="/supervisor/Plantilla-ubicaciones.xlsx" download>
          Descargar plantilla Excel
        </a>

        <div className="sup-field">
          <label htmlFor="supExcelFile">Archivo de Excel</label>
          <input
            id="supExcelFile"
            ref={fileRef}
            className="sup-input"
            type="file"
            accept=".xlsx"
            disabled={saving}
            onChange={event => {
              if (pasteRef.current) pasteRef.current.value = '';
              const selected = event.target.files?.[0];
              if (selected) void prepare(() => readLocationWorkbook(selected), true);
            }}
          />
        </div>

        <details className="sup-details">
          <summary>O pegar filas desde Excel</summary>
          <div className="sup-field">
            <label htmlFor="supExcelPaste">Filas separadas por tabulación</label>
            <textarea
              id="supExcelPaste"
              ref={pasteRef}
              className="sup-textarea"
              rows={4}
              spellCheck={false}
              placeholder="Pega las cinco columnas aquí"
              disabled={saving}
              onChange={event => {
                if (fileRef.current) fileRef.current.value = '';
                const entries = event.target.value.split(/\r?\n/).map(line => line.split('\t'));
                if (event.target.value.trim()) void prepare(() => entries, false);
                else { setRows([]); setErrors([]); setFeedback(''); }
              }}
            />
          </div>
        </details>

        {feedback && <p className="sup-form-status" role="status">{feedback}</p>}
        {!!errors.length && (
          <ul className="sup-excel-errors">
            {errors.map((err, index) => <li key={index}>{err}</li>)}
          </ul>
        )}

        <div className="sup-dialog-actions">
          <Button type="button" className="sup-btn-secondary" disabled={saving} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" className="sup-btn-primary" disabled={saving || !rows.length} onClick={() => void executeImport()}>
            {saving ? 'Importando…' : 'Importar'}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

export type HistoryFilters = {
  sku: string;
  dateFrom: string;
  dateTo: string;
  page: number;
};

function HistoryLocationCells({ loc }: { loc?: Location | null }) {
  if (!loc?.aisle) {
    return <span className="sup-history-diff-empty">Sin ubicación</span>;
  }
  return (
    <span className="sup-history-loc-grid">
      {fields.map(([key, label]) => (
        <span className="sup-history-loc-cell" key={key}>
          <small>{label}</small>
          <strong>{loc[key] ?? '—'}</strong>
        </span>
      ))}
    </span>
  );
}

export function HistoryDialog({
  open,
  loading,
  error,
  validationError,
  rows,
  page,
  hasMore,
  filters,
  onChangeFilters,
  onClose
}: {
  open: boolean;
  loading: boolean;
  error: boolean;
  validationError: string;
  rows: HistoryRow[];
  page: number;
  hasMore: boolean;
  filters: HistoryFilters;
  onChangeFilters: (next: HistoryFilters) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [dialogEl, setDialogEl] = useState<HTMLDialogElement | null>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    setDialogEl(el);
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  const hasActiveFilters = Boolean(filters.sku.trim() || filters.dateFrom || filters.dateTo);

  function setToday() {
    const today = toDateInputValue(new Date());
    onChangeFilters({ ...filters, dateFrom: today, dateTo: today, page: 1 });
  }

  return (
    <dialog
      ref={dialog}
      className="sup-dialog sup-dialog-history"
      aria-labelledby="supHistoryTitle"
      onClick={event => backdropClose(event, onClose)}
      onCancel={event => { event.preventDefault(); onClose(); }}
    >
      <div className="sup-dialog-head">
        <h2 id="supHistoryTitle">Historial de cambios</h2>
        <Button type="button" className="modal-close" aria-label="Cerrar" onClick={onClose}>
          {closeIcon}
        </Button>
      </div>
      <div className="sup-dialog-body">
        <div className="sup-history-filters" role="search" aria-label="Filtrar historial de cambios">
          <div className="sup-field sup-history-sku-field">
            <label htmlFor="historySkuFilter">Código de producto (prefijo)</label>
            <Input
              id="historySkuFilter"
              className="sup-input"
              type="search"
              maxLength={80}
              placeholder="Ej. 10021…"
              value={filters.sku}
              onChange={event => onChangeFilters({ ...filters, sku: event.target.value, page: 1 })}
            />
          </div>
          <div className="sup-history-date-row">
            <div className="sup-field">
              <label htmlFor="historyDateFrom">Desde</label>
              <DatePicker
                id="historyDateFrom"
                label="Desde"
                variant="field"
                value={filters.dateFrom}
                maxIso={filters.dateTo || undefined}
                portalContainer={dialogEl}
                onChange={next => onChangeFilters({ ...filters, dateFrom: next, page: 1 })}
              />
            </div>
            <div className="sup-field">
              <label htmlFor="historyDateTo">Hasta</label>
              <DatePicker
                id="historyDateTo"
                label="Hasta"
                variant="field"
                value={filters.dateTo}
                minIso={filters.dateFrom || undefined}
                portalContainer={dialogEl}
                onChange={next => onChangeFilters({ ...filters, dateTo: next, page: 1 })}
              />
            </div>
          </div>
          <div className="sup-history-filter-actions">
            <Button type="button" className="sup-btn-secondary sup-btn-compact" onClick={setToday}>
              Hoy
            </Button>
            {hasActiveFilters && (
              <Button
                type="button"
                className="sup-btn-ghost sup-btn-compact"
                onClick={() => onChangeFilters({ sku: '', dateFrom: '', dateTo: '', page: 1 })}
              >
                Limpiar filtros
              </Button>
            )}
          </div>
        </div>

        {validationError ? (
          <p className="sup-form-error" role="alert">{validationError}</p>
        ) : loading ? (
          <p className="sup-dialog-intro" role="status">Cargando historial…</p>
        ) : error ? (
          <p className="sup-form-error" role="alert">No se pudo cargar el historial de cambios.</p>
        ) : rows.length ? (
          <>
            <div className="sup-history-table-wrap">
              <table className="sup-history-table" aria-label="Historial de cambios de ubicaciones">
                <thead>
                  <tr>
                    <th scope="col">Código</th>
                    <th scope="col">Ubicación anterior</th>
                    <th scope="col">Ubicación nueva</th>
                    <th scope="col">Cédula</th>
                    <th scope="col">Fecha</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(row => (
                    <tr key={row.id}>
                      <td><strong className="sup-history-sku">{row.sku}</strong></td>
                      <td className={row.before?.aisle ? undefined : 'sup-history-muted'}>
                        {formatLocation(row.before)}
                      </td>
                      <td className={row.after?.aisle ? 'sup-history-after' : 'sup-history-muted'}>
                        {formatLocation(row.after)}
                      </td>
                      <td className="sup-history-mono">{row.changedBy || '—'}</td>
                      <td className="sup-history-date">
                        {row.changedAtUtc ? new Date(row.changedAtUtc).toLocaleString('es-VE') : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="sup-history-list">
              {rows.map(row => (
                <article className="sup-history-card" key={row.id}>
                  <div className="sup-history-card-head">
                    <strong className="sup-history-sku">{row.sku}</strong>
                    <span className="sup-history-card-time">
                      {row.changedAtUtc
                        ? new Date(row.changedAtUtc).toLocaleString('es-VE', {
                            day: '2-digit',
                            month: '2-digit',
                            year: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit'
                          })
                        : 'Sin fecha'}
                    </span>
                  </div>
                  <div className="sup-history-diff">
                    <div className="sup-history-diff-row is-before">
                      <span className="sup-history-diff-tag">Antes</span>
                      <HistoryLocationCells loc={row.before} />
                    </div>
                    <div className="sup-history-diff-row is-after">
                      <span className="sup-history-diff-tag">Después</span>
                      <HistoryLocationCells loc={row.after} />
                    </div>
                  </div>
                  <div className="sup-history-card-foot">
                    <span>Cédula {row.changedBy || 'no disponible'}</span>
                  </div>
                </article>
              ))}
            </div>
          </>
        ) : (
          <p className="sup-dialog-intro">
            {hasActiveFilters ? 'No hay cambios que coincidan con los filtros aplicados.' : 'Todavía no hay cambios registrados.'}
          </p>
        )}

        {(page > 1 || hasMore) && !validationError && (
          <div className="sup-history-pager">
            <span className="sup-history-page-info">Página {page}</span>
            <div className="sup-dialog-actions-right">
              <Button
                type="button"
                className="sup-btn-secondary sup-btn-compact"
                disabled={loading || page <= 1}
                onClick={() => onChangeFilters({ ...filters, page: page - 1 })}
              >
                Anterior
              </Button>
              <Button
                type="button"
                className="sup-btn-secondary sup-btn-compact"
                disabled={loading || !hasMore}
                onClick={() => onChangeFilters({ ...filters, page: page + 1 })}
              >
                Siguiente
              </Button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}

export function ConfirmCancelBatchDialog({
  open,
  count,
  onConfirm,
  onClose
}: {
  open: boolean;
  count: number;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="sup-dialog sup-dialog-sm"
      aria-labelledby="supCancelBatchTitle"
      onClick={event => backdropClose(event, onClose)}
      onCancel={event => { event.preventDefault(); onClose(); }}
    >
      <div className="sup-dialog-head">
        <h2 id="supCancelBatchTitle">¿Descartar la selección?</h2>
        <Button type="button" className="modal-close" aria-label="Cerrar" onClick={onClose}>
          {closeIcon}
        </Button>
      </div>
      <div className="sup-dialog-body">
        <p className="sup-dialog-intro">
          Se desmarcarán{' '}
          <strong>{count === 1 ? '1 producto seleccionado' : `${count} productos seleccionados`}</strong>{' '}
          y saldrás del modo de edición masiva.
        </p>
        <div className="sup-dialog-actions">
          <Button type="button" className="sup-btn-secondary" autoFocus onClick={onClose}>
            Seguir seleccionando
          </Button>
          <Button type="button" className="sup-btn-primary" onClick={onConfirm}>
            Descartar selección
          </Button>
        </div>
      </div>
    </dialog>
  );
}
