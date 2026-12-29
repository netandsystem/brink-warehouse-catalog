import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLocationRows } from '../src/supervisor/parseLocationRows.ts';

test('normaliza encabezados y permite cambiar el orden y omitir columnas de ubicación', () => {
  for (const [warehouseHeader, aisleHeader] of [
    [' aL maCéN ', ' eS tAnTe '], [' ALMACEN\u00a0', ' pA SiLLo '], ['ALMACE\u0301N', 'Pasillo']
  ]) {
    assert.deepEqual(parseLocationRows([
      [' Ni vel ', ' s K u ', '', warehouseHeader, aisleHeader],
      [' 4 ', ' \u00a0A01  ', '', ' 5 ', ' b '],
      [' 2 ', ' B0 2 ']
    ], true), [
      { sku: 'A01', warehouse: '5', aisle: 'B', bin: '', level: '4' },
      { sku: 'B0 2', warehouse: '', aisle: '', bin: '', level: '2' }
    ]);
  }
});

test('detecta encabezados al pegar y conserva el orden de la plantilla para filas sin encabezado', () => {
  const expected = [{ sku: '001', warehouse: '1', aisle: '', bin: '', level: '' }];
  assert.deepEqual(parseLocationRows([['Almacén', 'SKU'], ['1', '001']], false), expected);
  assert.deepEqual(parseLocationRows([['001', '1']], false), expected);
});

test('requiere SKU y al menos un encabezado de ubicación', () => {
  for (const header of [['SKU'], ['Almacén']]) {
    assert.throws(() => parseLocationRows([header], true), {
      message: 'Incluye la columna SKU y al menos una columna de ubicación.'
    });
  }
});

test('explica los encabezados desconocidos y duplicados, incluidos Estante y Pasillo juntos', () => {
  assert.throws(() => parseLocationRows([['SKU', 'Sector']], true), {
    message: 'Encabezado desconocido: Sector.'
  });
  for (const [header, name] of [
    [['SKU', 'Almacén', ' sKu '], 'sKu'],
    [['SKU', 'Estante', 'Pasillo'], 'Pasillo']
  ]) {
    assert.throws(() => parseLocationRows([header], true), {
      message: `El encabezado ${name} está repetido.`
    });
  }
});

test('indica el número de fila para datos sin encabezado o sin SKU', () => {
  const header = ['SKU', 'Almacén', ''];
  assert.throws(() => parseLocationRows([header, [], ['A01', '1', '4']], true), {
    message: 'Fila 3: hay datos en una columna sin encabezado.'
  });
  assert.throws(() => parseLocationRows([header, [], ['', '1']], true), {
    message: 'Fila 3: indica un SKU válido y utiliza las columnas admitidas.'
  });
});

test('explica cuando la hoja contiene encabezados pero no filas de datos', () => {
  assert.throws(() => parseLocationRows([['SKU', 'Almacén'], ['', ' ']], true), {
    message: 'No se encontraron productos. Agrega al menos una fila de datos debajo de los encabezados.'
  });
});

test('acepta 10000 filas de datos y rechaza 10001 con el límite en el mensaje', () => {
  const rows = Array.from({ length: 10000 }, (_, index) => [`P${index + 1}`, '1']);
  const header = ['SKU', 'Almacén'];
  assert.equal(parseLocationRows([header, ...rows, [' ', '']], true).length, 10000);
  assert.throws(() => parseLocationRows([header, ...rows, ['P10001', '1']], true), {
    message: 'El archivo contiene 10001 filas de datos. El máximo es 10000 por importación.'
  });
});

