// ═══════════════════════════════════════════════════════════════
// FILE: server/src/routes/filters.ts
// PURPOSE: Returns available filter values for report dropdowns.
//          The report's fetchFilters supplies them, cached for 1 hour.
// USED BY: index.ts (mounted at /api/v1/reports)
// EXPORTS: createFiltersRouter
// ═══════════════════════════════════════════════════════════════

import { Router } from 'express';
import type { CacheProvider } from '../services/cache';
import { getReport } from '../config/reportRegistry';
import { sendSupabaseFetchError } from './queryHelpers';
import type { FiltersResponse, FilterOption } from '@shared/types';

export function createFiltersRouter(cache: CacheProvider): Router {
  const router = Router();

  router.get('/:reportId/filters', async (req, res) => {
    const { reportId } = req.params;

    const report = getReport(reportId);
    if (!report) {
      res.status(404).json({ error: `Report not found: ${reportId}` });
      return;
    }

    const cacheKey = `filters:${reportId}:production`;
    let cached: FiltersResponse | null = null;
    try {
      cached = await cache.get<FiltersResponse>(cacheKey);
    } catch (err) {
      console.warn(`[filters] Cache read failed for ${cacheKey}, continuing as miss:`, err);
    }
    if (cached) {
      res.json(cached);
      return;
    }

    let filters: Record<string, FilterOption[]>;
    try {
      filters = await report.fetchFilters();
    } catch (err) {
      sendSupabaseFetchError(res, err, reportId);
      return;
    }

    const response: FiltersResponse = {
      meta: {
        reportId,
        generatedAt: new Date().toISOString(),
      },
      filters,
      columns: report.filterColumns,
    };

    // WHY: Cache filter options for 1 hour — they are reference/lookup data
    // (supplier names, product families) that change very rarely.
    // The /refresh endpoint can invalidate by prefix if needed.
    cache.set(cacheKey, response, 3600).catch((err) => {
      console.warn(`[filters] Cache write failed for ${cacheKey}:`, err);
    });

    res.json(response);
  });

  return router;
}
