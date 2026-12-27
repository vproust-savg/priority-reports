// ═══════════════════════════════════════════════════════════════
// FILE: server/src/services/customerReturnsLineItems.ts
// PURPOSE: Display text of a return line's quantity and unit.
// USED BY: reports/customerReturnsSupabase.ts
// EXPORTS: formatQuantityUnit
// ═══════════════════════════════════════════════════════════════

// WHY: Quantity and unit collapse into one display string ("1 cs"). TQUANT
// can be 0 (a real value, not "missing"), so only null/undefined/'' blanks it.
export function formatQuantityUnit(quant: unknown, unit: unknown): string | null {
  if (quant === null || quant === undefined || quant === '') return null;
  const suffix = typeof unit === 'string' && unit.length > 0 ? ` ${unit}` : '';
  return `${quant}${suffix}`;
}
