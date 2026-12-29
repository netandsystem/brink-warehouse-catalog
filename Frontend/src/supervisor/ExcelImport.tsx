import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { fields, type Location, type LocationInput } from '@/lib/location';
import { readLocationWorkbook } from './workbook';
import type { Save } from './editor';

export function parseLocationRows(entries: string[][], requireHeader: boolean): LocationInput[] {
  const rows = entries.map((cells, index) => ({ cells: cells.map(cell => cell.trim()), number: index + 1 })).filter(row => row.cells.some(Boolean));
  const aliases: Record<string, string> = { sku: 'sku', almacen: 'warehouse', estante: 'aisle', pasillo: 'aisle', casilla: 'bin', nivel: 'level' };
  const headerCells = rows[0]?.cells ?? [];
  const normalized = headerCells.map(cell => cell.normalize('NFD').replace(/[\p{M}\s]/gu, '').toLowerCase());
  const hasHeader = requireHeader || normalized.includes('sku');
  const columns = new Map<string, number>();
  if (hasHeader) {
    for (const [index, name] of normalized.entries()) {
      if (!name) continue;
      const key = aliases[name];
      if (!key) throw new Error(`Encabezado desconocido: ${headerCells[index]}.`);
      if (columns.has(key)) throw new Error(`El encabezado ${headerCells[index]} está repetido.`);
      columns.set(key, index);
    }
    if (!columns.has('sku') || columns.size < 2)
      throw new Error('Incluye la columna SKU y al menos una columna de ubicación.');
    rows.shift();
  }
  const cell = (cells: string[], key: string, fallback: number) =>
    cells[hasHeader ? (columns.get(key) ?? -1) : fallback] ?? '';
  if (!rows.length) throw new Error('No se encontraron productos. Agrega al menos una fila de datos debajo de los encabezados.');
  if (rows.length > 10000) throw new Error(`El archivo contiene ${rows.length} filas de datos. El máximo es 10000 por importación.`);
  return rows.map(({ cells, number }) => {
    const sku = cell(cells, 'sku', 0);
    const values = {
      warehouse: cell(cells, 'warehouse', 1),
      aisle: cell(cells, 'aisle', 2).toUpperCase(),
      bin: cell(cells, 'bin', 3),
      level: cell(cells, 'level', 4)
    };
    if (hasHeader && cells.some((value, index) => value && !normalized[index]))
      throw new Error(`Fila ${number}: hay datos en una columna sin encabezado.`);
    if (!sku || sku.length > 80 || (!hasHeader && cells.length > 5))
      throw new Error(`Fila ${number}: indica un SKU válido y utiliza las columnas admitidas.`);
    return {sku,...values};
  });
}

type PreviewRow = { sku: string; after?: Location | null; expectedVersion?: string; changed: boolean; error?: string; errorCode?: string };
export function ExcelImport({preview, save, saving}: {
  preview: (rows: LocationInput[], signal: AbortSignal) => Promise<Response>; save: Save; saving: boolean;
}) {
  const [rows,setRows] = useState<LocationInput[]>([]);
  const [feedback,setFeedback] = useState('');
  const [errors,setErrors] = useState<string[]>([]);
  const [unknownSkus,setUnknownSkus] = useState<string[]>([]);
  const request = useRef<AbortController>(null);
  const file = useRef<HTMLInputElement>(null);
  const paste = useRef<HTMLTextAreaElement>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function prepare(read: () => Promise<string[][]> | string[][], requireHeader: boolean) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setRows([]);
    setErrors([]);
    setUnknownSkus([]);
    setFeedback('Validando filas…');
    try {
      const entries = await read();
      if (controller.signal.aborted) return;
      const response = await preview(parseLocationRows(entries, requireHeader), controller.signal);
      if (!response.ok) throw new Error('No se pudieron validar los SKU. Vuelve a intentar.');
      const {rows: result}: {rows: PreviewRow[]} = await response.json();
      if (controller.signal.aborted) return;
      const missing = result.filter(row => row.errorCode === 'unknown_sku');
      const invalid = result.filter(row => row.error && row.errorCode !== 'unknown_sku');
      setUnknownSkus([...new Map(missing.map(row => [row.sku.toUpperCase(), row.sku])).values()]);
      if (invalid.length) {
        setErrors(invalid.map(row => `SKU ${row.sku} — ${row.error}`));
        setFeedback('Corrige las filas indicadas y vuelve a cargarlas.');
        return;
      }
      const changes = result.filter(row => !row.error && row.changed).map(row => ({sku:row.sku,...row.after,expectedVersion:row.expectedVersion ?? null}));
      setRows(changes);
      setFeedback(changes.length ? `${changes.length} ${changes.length === 1 ? 'ubicación se actualizará' : 'ubicaciones se actualizarán'}.` : missing.length === result.length ? 'Ningún SKU del archivo se encuentra en el catálogo.' : 'El archivo no contiene cambios.');
    } catch (error) {
      if (!controller.signal.aborted) setFeedback(error instanceof Error ? error.message : 'No se pudo leer la hoja.');
    }
  }

  return <>
    <p>Usa la primera hoja de un archivo .xlsx con SKU y al menos una columna de ubicación. Puedes ordenar las columnas como prefieras.</p>
    <table className="excel-example"><thead><tr><th>SKU</th>{fields.map(([key,label]) => <th key={key}>{label}</th>)}</tr></thead>
      <tbody><tr><td>10021</td><td>1</td><td>A</td><td>4</td><td>2</td></tr><tr><td>10032</td><td>2</td><td>B</td><td>12</td><td>1</td></tr></tbody></table>
    <p>Almacén: 1, 2, 3 o 5; estante: A, B o C; casilla y nivel: 1 a 50. Admite hasta 10000 SKU sin repetir. Completa al menos un campo de ubicación por SKU. Los campos vacíos conservan su valor actual.</p>
    <a className="template-link" href="/supervisor/Plantilla-ubicaciones.xlsx" download>Descargar plantilla Excel</a>
    <label>Archivo de Excel<input id="excelFile" ref={file} type="file" accept=".xlsx" disabled={saving} onChange={event => {
      if (paste.current) paste.current.value = '';
      const selected = event.target.files?.[0];
      void prepare(() => readLocationWorkbook(selected),true);
    }} /></label>
    <details><summary>O pegar filas desde Excel</summary><label htmlFor="excelPaste">Filas de Excel</label><textarea id="excelPaste" ref={paste} rows={4}
      spellCheck={false} placeholder="Pega las filas aquí" disabled={saving} onChange={event => {
        if (file.current) file.current.value = '';
        const entries = event.target.value.split(/\r?\n/).map(line => line.split('\t'));
        void prepare(() => entries,false);
      }} /></details>
    <p role="status">{feedback}</p>
    {!!unknownSkus.length && <div className="excel-warning" role="status">
      <strong>{unknownSkus.length === 1 ? '1 SKU no encontrado' : `${unknownSkus.length} SKU no encontrados`}</strong>
      <p>Se omitirán al importar. Revisa los códigos en Saint.</p>
      <ul aria-label="SKU no encontrados">{unknownSkus.map(sku => <li key={sku}>{sku}</li>)}</ul>
    </div>}
    {!!errors.length && <ul className="excel-errors">{errors.map((error,index) => <li key={index}>{error}</li>)}</ul>}
    <Button className="primary" disabled={saving || !rows.length} onClick={async () => {setFeedback('Guardando…');setFeedback(await save(rows) ?? '');}}>Importar</Button>
  </>;
}
