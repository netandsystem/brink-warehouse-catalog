export const locationOptions = {
  warehouse: ['1', '2', '3'],
  aisle: ['A', 'B', 'C'],
  bin: Array.from({length: 50}, (_, i) => String(i + 1)),
  level: Array.from({length: 50}, (_, i) => String(i + 1))
};
export const fields = [['warehouse', 'Almacén'], ['aisle', 'Pasillo'], ['bin', 'Casilla'], ['level', 'Nivel']] as const;
export type LocationKey = keyof typeof locationOptions;
export type Location = Partial<Record<LocationKey, string | null>>;
export type LocationInput = Location & {sku: string; expectedVersion?: string | null; expectedDeletionId?: number; undoChangeId?: number};
export const formatLocation = (value?: Location | null) => value?.aisle
  ? `Almacén ${value.warehouse ?? '—'}, pasillo ${value.aisle}, casilla ${value.bin}, nivel ${value.level}` : 'Sin ubicación';
