// ═══════════════════════════════════════════════════════════════
// FILE: server/tests/customerReturnsLineItems.test.ts
// PURPOSE: Unit tests for the display text of a return line's quantity.
// ═══════════════════════════════════════════════════════════════

import { describe, it, expect } from 'vitest';
import { formatQuantityUnit } from '../src/services/customerReturnsLineItems';

describe('formatQuantityUnit', () => {
  it('combines quantity and unit', () => {
    expect(formatQuantityUnit(1, 'cs')).toBe('1 cs');
  });

  it('keeps zero (a real quantity, not missing)', () => {
    expect(formatQuantityUnit(0, 'ea')).toBe('0 ea');
  });

  it('returns just the number when unit is absent', () => {
    expect(formatQuantityUnit(5, null)).toBe('5');
    expect(formatQuantityUnit(5, '')).toBe('5');
  });

  it('returns null when quantity is missing', () => {
    expect(formatQuantityUnit(null, 'cs')).toBeNull();
    expect(formatQuantityUnit(undefined, 'cs')).toBeNull();
    expect(formatQuantityUnit('', 'cs')).toBeNull();
  });
});
