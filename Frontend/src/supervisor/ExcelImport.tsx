import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { fields, locationOptions, type Location, type LocationInput } from '@/lib/location';
import { readLocationWorkbook } from './workbook';
import type { Save } from './editor';

export function parseLocationRows(entries: string[][], requireHeader: boolean): LocationInput[] {
  const rows = entries.map((cells, index) => ({ cells: cells.map(cell => cell.trim()), number: index + 1 })).filter(row => row.cells.some(Boolean));
  const headerCells = rows[0]?.cells;
  const header = headerCells?.length === 5
    ? headerCells.map(cell => cell.normalize('NFD').replace(/[\p{M}\s]/gu, '').toLowerCase()).join('|')
    : undefined;
  if (header === 'sku|almacen|estante|casilla|nivel' || header === 'sku|almacen|pasillo|casilla|nivel') rows.shift();
  else if (requireHeader) throw new Error('Usa los encabezados SKU, Almacén, Estante, Casilla y Nivel en ese orden.');
  if (!rows.length || rows.length > 500) throw new Error('Incluye entre 1 y 500 filas con SKU.');
  const seen = new Set<string>();
  return rows.map(({ cells, number }) => {
    const [sku, warehouse, rawAisle, bin, level] = cells;
    const values = {warehouse, aisle: rawAisle?.toUpperCase(), bin, level};
    const filled = Object.values(values).filter(Boolean).length;
    if (!sku || sku.length > 80 || cells.length !== 5 || (filled !== 0 && filled !== 4))
      throw new Error(`Fila ${number}: indica un SKU y completa los cuatro campos de ubicación o déjalos todos vacíos.`);
    for (const [key,label] of fields) {
      if (values[key] && !locationOptions[key].includes(values[key]))
        throw new Error(`Fila ${number}: ${label.toLowerCase()} no está entre las opciones permitidas.`);
    }
    if (seen.has(sku.toUpperCase())) throw new Error(`Fila ${number}: el SKU ${sku} está repetido.`);
    seen.add(sku.toUpperCase());
    return {sku,...values};
  });
}

type PreviewRow = { sku: string; after?: Location | null; expectedVersion?: string; changed: boolean; error?: string };
export function ExcelImport({preview, save, saving}: {
  preview: (rows: LocationInput[], signal: AbortSignal) => Promise<Response>; save: Save; saving: boolean;
}) {
  const [rows,setRows] = useState<LocationInput[]>([]);
  const [feedback,setFeedback] = useState('');
  const [errors,setErrors] = useState<string[]>([]);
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
    setFeedback('Validando filas…');
    try {
      const entries = await read();
      if (controller.signal.aborted) return;
      const response = await preview(parseLocationRows(entries, requireHeader), controller.signal);
      if (!response.ok) throw new Error('No se pudieron validar los SKU. Vuelve a intentar.');
      const {rows: result}: {rows: PreviewRow[]} = await response.json();
      if (controller.signal.aborted) return;
      const invalid = result.filter(row => row.error);
      if (invalid.length) {
        setErrors(invalid.map(row => `SKU ${row.sku} — ${row.error}`));
        setFeedback('Corrige las filas indicadas y vuelve a cargarlas.');
        return;
      }
      const changes = result.filter(row => row.changed).map(row => ({sku:row.sku,...row.after,expectedVersion:row.expectedVersion ?? null}));
      setRows(changes);
      setFeedback(changes.length ? `${changes.length} ${changes.length === 1 ? 'ubicación se actualizará' : 'ubicaciones se actualizarán'}.` : 'El archivo no contiene cambios.');
    } catch (error) {
      if (!controller.signal.aborted) setFeedback(error instanceof Error ? error.message : 'No se pudo leer la hoja.');
    }
  }

  return <>
    <p>Usa la primera hoja de un archivo .xlsx con una fila por producto y estos encabezados.</p>
    <table className="excel-example"><thead><tr><th>SKU</th>{fields.map(([key,label]) => <th key={key}>{label}</th>)}</tr></thead>
      <tbody><tr><td>10021</td><td>1</td><td>A</td><td>4</td><td>2</td></tr><tr><td>10032</td><td>2</td><td>B</td><td>12</td><td>1</td></tr></tbody></table>
    <p>Almacén: 1 a 3; estante: A, B o C; casilla y nivel: 1 a 50. Admite hasta 500 SKU sin repetir. Para quitar una ubicación, deja en blanco almacén, estante, casilla y nivel.</p>
    <a className="template-link" href="/supervisor/Plantilla-ubicaciones.xlsx" download>Descargar plantilla Excel</a>
    <label>Archivo de Excel<input id="excelFile" ref={file} type="file" accept=".xlsx" disabled={saving} onChange={event => {
      if (paste.current) paste.current.value = '';
      const selected = event.target.files?.[0];
      void prepare(() => readLocationWorkbook(selected),true);
    }} /></label>
    <details><summary>O pegar filas desde Excel</summary><label htmlFor="excelPaste">Filas de Excel</label><textarea id="excelPaste" ref={paste} rows={4}
      spellCheck={false} placeholder="Pega las cinco columnas aquí" disabled={saving} onChange={event => {
        if (file.current) file.current.value = '';
        const entries = event.target.value.split(/\r?\n/).map(line => line.split('\t'));
        void prepare(() => entries,false);
      }} /></details>
    <p role="status">{feedback}</p>
    {!!errors.length && <ul className="excel-errors">{errors.map((error,index) => <li key={index}>{error}</li>)}</ul>}
    <Button className="primary" disabled={saving || !rows.length} onClick={async () => {setFeedback('Guardando…');setFeedback(await save(rows) ?? '');}}>Importar</Button>
  </>;
}
