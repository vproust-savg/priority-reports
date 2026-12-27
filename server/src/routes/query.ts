// ═══════════════════════════════════════════════════════════════
// FILE: server/src/routes/query.ts
// PURPOSE: POST /api/v1/reports/:reportId/query endpoint.
//          The report's fetchRows reads filtered rows from Supabase;
//          pagination is in memory. (/:reportId/refresh: queryRefresh.ts.)
// USED BY: index.ts (mounted at /api/v1/reports)
// EXPORTS: createQueryRouter, FETCH_ROWS_CAP
// ═══════════════════════════════════════════════════════════════

import { Router } from 'express';
import { getReport } from '../config/reportRegistry';
import { logApiCall } from '../services/logger';
import { QueryRequestSchema } from './querySchemas';
import { createClientDisconnectAbort, sendSupabaseFetchError, shapeFetchedRows } from './queryHelpers';
import type { ApiResponse } from '@shared/types';

// WHY: Import report definitions so they self-register into reportRegistry
import '../reports/grvLogSupabase';
import '../reports/customerReturnsSupabase';

// WHY: Reports load their whole filtered set in one go and
// paginate in memory; this bounds that set. The route asks for CAP + 1 rows so
// it can tell "exactly 5,000" from "truncated".
export const FETCH_ROWS_CAP = 5000;

export function createQueryRouter(): Router {
  const router = Router();

  router.post('/:reportId/query', async (req, res) => {
    const startTime = Date.now();
    const { reportId } = req.params;

    const report = getReport(reportId);
    if (!report) {
      res.status(404).json({ error: `Report not found: ${reportId}` });
      return;
    }

    let body;
    try {
      body = QueryRequestSchema.parse(req.body);
    } catch (err) {
      res.status(400).json({ error: 'Invalid request body', details: err });
      return;
    }

    const abortController = createClientDisconnectAbort(res);

    // WHY: Rows come back already filtered by the database; pagination is in memory
    // over the capped set.
    let fetched: Record<string, unknown>[];
    try {
      fetched = await report.fetchRows(body.filterGroup, {
        limit: FETCH_ROWS_CAP + 1, signal: abortController.signal,
      });
    } catch (err) {
      sendSupabaseFetchError(res, err, reportId);
      return;
    }
    if (abortController.signal.aborted) {
      res.end();
      return;
    }
    const { rows: fetchedRows, warnings: fetchWarnings } =
      shapeFetchedRows(report, fetched, body.filterGroup, FETCH_ROWS_CAP);

    // WHY: clientSidePagination reports (GRV log)
    // get every capped row and the widget sorts/paginates locally; others
    // are sliced server-side.
    const start = (body.page - 1) * body.pageSize;
    const pageRows = report.clientSidePagination
      ? fetchedRows
      : fetchedRows.slice(start, start + body.pageSize);
    const fetchResponse: ApiResponse = {
      meta: {
        reportId, reportName: report.name, generatedAt: new Date().toISOString(),
        cache: 'miss', executionTimeMs: Date.now() - startTime,
        source: 'supabase', priorityEnv: 'production',
      },
      data: pageRows,
      pagination: {
        page: body.page, pageSize: body.pageSize, totalCount: fetchedRows.length,
        totalPages: Math.ceil(fetchedRows.length / body.pageSize),
      },
      columns: report.columns,
      warnings: fetchWarnings.length > 0 ? fetchWarnings : undefined,
    };
    // WHY: No cache — Supabase is the live source and is cheap to re-query.
    logApiCall({
      level: 'info', event: 'query_fetch', reportId,
      durationMs: Date.now() - startTime, cacheHit: false,
      rowCount: fetchedRows.length, statusCode: 200,
      environment: 'production',
    });
    res.json(fetchResponse);
  });

  return router;
}
