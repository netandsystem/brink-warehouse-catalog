import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildLocationRows } from '../src/lib/location.ts';

test('batch changes preserve each current location and carry its matching version', () => {
  const targets = [
    { sku: 'A01', location: { warehouse: '1', aisle: 'B', bin: '9', level: '4' }, expectedVersion: 'version-a' },
    { sku: 'B02', location: { warehouse: '2', aisle: 'C', bin: '11', level: '1' }, expectedVersion: 'version-b' }
  ];
  assert.deepEqual(buildLocationRows(targets, { aisle: ' a ' }, true), {
    rows: [
      { sku: 'A01', warehouse: '1', aisle: 'A', bin: '9', level: '4', expectedVersion: 'version-a' },
      { sku: 'B02', warehouse: '2', aisle: 'A', bin: '11', level: '1', expectedVersion: 'version-b' }
    ]
  });
});

test('an incomplete assignment to a product without a location rejects the whole batch', () => {
  const targets = [
    { sku: 'A01', location: { warehouse: '1', aisle: 'B', bin: '9', level: '4' } },
    { sku: 'B02', location: null }
  ];
  const result = buildLocationRows(targets, { aisle: 'A' }, true);
  assert.equal(result.rows, undefined);
  assert.match(result.error, /B02/);
});

test('a new location and clearing an existing location send different version preconditions', () => {
  const location = { warehouse: '1', aisle: 'B', bin: '9', level: '4' };
  const assigned = buildLocationRows([{ sku: 'A01', location: null }], location, false);
  assert.deepEqual(assigned.rows, [{ sku: 'A01', ...location, expectedVersion: null }]);
  const cleared = buildLocationRows([{ sku: 'A01', location, expectedVersion: 'old' }], {}, false);
  assert.deepEqual(cleared.rows, [{ sku: 'A01', warehouse: '', aisle: '', bin: '', level: '', expectedVersion: 'old' }]);
});
