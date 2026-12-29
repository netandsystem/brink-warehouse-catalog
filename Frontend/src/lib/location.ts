export const locationOptions = {
  warehouse: ['1', '2', '3', '5'],
  aisle: ['A', 'B', 'C'],
  bin: Array.from({length: 50}, (_, i) => String(i + 1)),
  level: Array.from({length: 50}, (_, i) => String(i + 1))
};
export const fields = [['warehouse', 'Almacén'], ['aisle', 'Estante'], ['bin', 'Casilla'], ['level', 'Nivel']] as const;
export type LocationKey = keyof typeof locationOptions;
export type Location = Partial<Record<LocationKey, string | null>>;
export type LocationInput = Location & {sku: string; expectedVersion?: string | null; expectedDeletionId?: number; undoChangeId?: number};
export const hasLocation = (value?: Location | null): value is Location =>
  !!value && fields.some(([key]) => Boolean(value[key]));
export const formatLocation = (value?: Location | null) => hasLocation(value)
  ? `Almacén ${value.warehouse ?? '—'}, estante ${value.aisle ?? '—'}, casilla ${value.bin ?? '—'}, nivel ${value.level ?? '—'}` : 'Sin ubicación';

type LocationTarget = { sku: string; location?: Location | null; expectedVersion?: string | null };

export function buildLocationRows(
  products: LocationTarget[], values: Location, batch: boolean
): { rows: LocationInput[]; error?: never } | { rows?: never; error: string; invalidFields?: LocationKey[] } {
  const rows: LocationInput[] = [];
  for (const product of products) {
    const row: LocationInput = { sku: product.sku, expectedVersion: product.expectedVersion ?? null };
    for (const [key, label] of fields) {
      const selected = values[key]?.trim() || (batch ? product.location?.[key] : '') || '';
      const value = key === 'aisle' ? selected.toUpperCase() : selected;
      if (value && !locationOptions[key].includes(value)) {
        return { error: `Selecciona una opción válida para ${label.toLowerCase()} del SKU ${product.sku}.`, invalidFields: [key] };
      }
      row[key] = value;
    }
    const filled = fields.filter(([key]) => row[key]).length;
    if (filled !== 4 && (batch || filled !== 0)) {
      const invalidFields = fields.filter(([key]) => products.some(target =>
        !(values[key]?.trim() || (batch ? target.location?.[key]?.trim() : ''))
      )).map(([key]) => key);
      return { error: `Completa almacén, estante, casilla y nivel del SKU ${product.sku}.`, invalidFields };
    }
    if (filled === 0 && !hasLocation(product.location)) {
      return { error: 'El producto ya está sin ubicación.' };
    }
    rows.push(row);
  }
  if (batch && !fields.some(([key]) => values[key]?.trim())) {
    return { error: 'Completa al menos un campo.' };
  }
  return { rows };
}
