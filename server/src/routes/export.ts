// ═══════════════════════════════════════════════════════════════
// FILE: server/src/routes/export.ts
// PURPOSE: POST /api/v1/reports/:reportId/export endpoint.
//          Reads the filtered rows through the report's fetchRows
//          (Supabase), generates Excel, streams the file.
// USED BY: index.ts (mounted at /api/v1/reports)
// EXPORTS: createExportRouter
// ═══════════════════════════════════════════════════════════════

import { Router } from 'express';
import { getReport } from '../config/reportRegistry';
import { getTemplate } from '../services/templateService';
import { generateTemplateExcel, generateFallbackExcel } from '../services/excelExporter';
import { logApiCall } from '../services/logger';
import { ExportRequestSchema } from './exportSchemas';
import { sendSupabaseFetchError } from './queryHelpers';

// WHY: Import report definitions so they self-register into reportRegistry.
// Same pattern as query.ts — ensures reports are available when this router loads.
import '../reports/grvLogSupabase';
import '../reports/customerReturnsSupabase';

const ROW_CAP = 100_000;

export function createExportRouter(): Router {
  const router = Router();

  router.post('/:reportId/export', async (req, res) => {
    const startTime = Date.now();
    const { reportId } = req.params;

    const report = getReport(reportId);
    if (!report) {
      res.status(404).json({ error: `Report not found: ${reportId}` });
      return;
    }

    let body;
    try {
      body = ExportRequestSchema.parse(req.body);
    } catch (err) {
      res.status(400).json({ error: 'Invalid request body', details: err });
      return;
    }

    // WHY: Rows come back already filtered (SQL). One extra row over the cap
    // signals truncation.
    let rows: Record<string, unknown>[];
    let truncated = false;
    try {
      const fetched = await report.fetchRows(body.filterGroup, { limit: ROW_CAP + 1 });
      truncated = fetched.length > ROW_CAP;
      rows = fetched.slice(0, ROW_CAP).map(report.transformRow);
    } catch (err) {
      sendSupabaseFetchError(res, err, reportId);
      return;
    }

    // --- Determine export columns (visibility + order from UI) ---
    // WHY: Only applies to fallback mode. Template mode ignores visibility
    // because the template has a fixed layout with baked-in headers.
    let exportColumns = report.columns;
    if (body.visibleColumnKeys && !report.exportConfig) {
      const validKeys = new Set(report.columns.map((c) => c.key));
      const filtered = body.visibleColumnKeys
        .filter((key) => validKeys.has(key))
        .map((key) => report.columns.find((c) => c.key === key)!)
        .filter(Boolean);
      // WHY: If all keys were invalid, fall back to all columns rather
      // than producing an empty export.
      if (filtered.length > 0) exportColumns = filtered;
    }

    // WHY: 'attachments' is an array-of-objects rendered by AttachmentsCell.
    // Serializing it to Excel would produce '[object Object]'. Always exclude it.
    exportColumns = exportColumns.filter((c) => c.key !== 'attachments');

    // --- Generate Excel ---
    let excelBuffer: Buffer;
    try {
      const template = report.exportConfig
        ? await getTemplate(report.exportConfig.templateRecordId)
        : null;

      if (template && report.exportConfig) {
        excelBuffer = await generateTemplateExcel(
          template, rows, report.columns, report.exportConfig, report.excelStyle,
        );
      } else {
        excelBuffer = await generateFallbackExcel(
          rows, exportColumns, report.name, report.excelStyle,
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error(`[export] Excel generation failed, falling back: ${message}`);
      // WHY: Fallback on template failure — never block the export entirely.
      // Pass excelStyle to fallback too so it stays print-ready.
      try {
        excelBuffer = await generateFallbackExcel(
          rows, exportColumns, report.name, report.excelStyle,
        );
      } catch (fallbackErr) {
        const fbMsg = fallbackErr instanceof Error ? fallbackErr.message : 'Unknown error';
        console.error(`[export] Fallback Excel also failed: ${fbMsg}`);
        res.status(500).json({ error: 'Failed to generate Excel file' });
        return;
      }
    }

    // WHY: Filename format matches spec: report name (spaces→hyphens) + today's date.
    // Strip non-ASCII chars because
    // HTTP Content-Disposition headers only allow ASCII (RFC 7230). Node throws
    // ERR_INVALID_CHAR on non-ASCII header values.
    const today = new Date().toISOString().slice(0, 10);
    const safeName = report.name.replace(/[^\x20-\x7E]/g, '').replace(/\s+/g, '-').replace(/-{2,}/g, '-');
    const filename = `${safeName}-${today}.xlsx`;

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    // WHY: Binary response can't include JSON metadata. Custom header
    // lets the frontend detect truncation and show a warning toast.
    if (truncated) {
      res.setHeader('X-Export-Truncated', 'true');
    }
    res.send(excelBuffer);

    logApiCall({
      level: 'info', event: 'export', reportId,
      durationMs: Date.now() - startTime, cacheHit: false,
      rowCount: rows.length, statusCode: 200,
      environment: 'production',
    });
  });

  return router;
}
