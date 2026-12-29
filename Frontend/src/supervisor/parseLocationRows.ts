import type { LocationInput } from '@/lib/location';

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
