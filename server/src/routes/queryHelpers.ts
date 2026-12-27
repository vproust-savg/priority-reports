// ═══════════════════════════════════════════════════════════════
// FILE: server/src/routes/queryHelpers.ts
// PURPOSE: Helper functions shared by the report routes.
// USED BY: routes/query.ts, queryRefresh.ts, export.ts, filters.ts
// EXPORTS: createClientDisconnectAbort,
//          sendSupabaseFetchError, shapeFetchedRows
// ═══════════════════════════════════════════════════════════════

import type { Response } from 'express';
import type { FilterGroup } from '@shared/types';
import type { ReportConfig } from '../config/reportRegistry';
import { SupabaseNotConfiguredError } from '../services/supabaseDb';

// WHY: Stop work mid-run when the client is gone (unmount, reload). res 'close'
// with an unfinished response = client disconnected (normal completion has
// writableEnded).
export function createClientDisconnectAbort(res: Response): AbortController {
  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) abortController.abort();
  });
  return abortController;
}

const FETCH_ROWS_CAP_WARNING = 'Showing the first 5,000 rows; narrow the filter';

// WHY: One mapping for fetchRows/fetchFilters failures across query, export and
// filters. Unset env var = 503; any runtime error = 502. The message is logged and returned; the connection
// string never appears in either (SupabaseNotConfiguredError names only the
// variable).
export function sendSupabaseFetchError(res: Response, err: unknown, reportId: string): void {
  if (err instanceof SupabaseNotConfiguredError) {
    res.status(503).json({ error: 'Supabase is not configured for this report' });
    return;
  }
  const message = err instanceof Error ? err.message : 'Unknown error';
  console.error(`[supabase] Fetch failed for ${reportId}: ${message}`);
  res.status(502).json({ error: `Failed to fetch from Supabase: ${message}` });
}

// WHY: Post-fetch shaping, kept out of query.ts (line
// budget). Over-cap rows are dropped with a generic warning (not tied to any
// one filter field), then transformRow and queryWarnings run.
export function shapeFetchedRows(
  report: ReportConfig,
  fetched: Record<string, unknown>[],
  filterGroup: FilterGroup,
  cap: number,
): { rows: Record<string, unknown>[]; warnings: string[] } {
  const warnings: string[] = [];
  let raw = fetched;
  if (raw.length > cap) {
    raw = raw.slice(0, cap);
    warnings.push(FETCH_ROWS_CAP_WARNING);
  }
  const rows = raw.map(report.transformRow);
  warnings.push(...(report.queryWarnings?.(filterGroup) ?? []));
  return { rows, warnings };
}
