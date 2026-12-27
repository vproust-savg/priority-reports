// ═══════════════════════════════════════════════════════════════
// FILE: server/src/config/reportRegistry.ts
// PURPOSE: Code-defined report configs. Each report specifies its
//          Supabase view, columns, row fetch, filter options, and row
//          transformer. Adding a report = one file + register here.
// USED BY: routes/reports.ts, routes/filters.ts
// EXPORTS: ReportConfig, ExportConfig, ExcelStyle, RefreshOutcome, reportRegistry, getReport
// ═══════════════════════════════════════════════════════════════

import type { ColumnDefinition, ColumnFilterMeta, FilterGroup, FilterOption } from '@shared/types';
import type { RefreshDateRange } from '@shared/utils/refreshDateRange';

export interface ExportConfig {
  // WHY: Airtable record ID of the template row in the API Reports table.
  // Report ID there is a number formula (since 2026-10), so the record ID is
  // the only stable key. Shared by every page that exports with this template.
  templateRecordId: string;
  // WHY: Maps template column letters to data field keys.
  // The column letter (A, B, C...) is the Excel column in the template.
  // The value is the field key from transformRow output.
  mapping: Record<string, string>;
  // WHY: First data row in the template. Rows above this are headers.
  // Rows below the empty data region are footer (pushed down as data grows).
  dataStartRow: number;
  // WHY: Some templates have multiple sheets. Default: 0 (first sheet).
  sheetIndex?: number;
  // WHY: Renames the filled sheet's tab. The GRV Log template's tab says 2025
  // and the template in Airtable is not ours to edit. Omitted: keep the tab name.
  sheetName?: string;
  // WHY: Widths, by column letter, for form columns no field fills (GRV Log's
  // hand-written Driver Name). excelStyle widths only reach mapped columns.
  unmappedColumnWidths?: Record<string, number>;
  // WHY: Writes each mapped column's report label over the form's own header,
  // for a report whose columns differ from the paper form's but which keeps the
  // form's title, instructions and sign-off (grv-log-supabase).
  relabelHeaders?: boolean;
  // WHY: Form lines to print with other wording, template text to new text. The
  // template in Airtable is not ours to edit. A line must match in full, so a
  // template that already has the new wording is left alone.
  formText?: Record<string, string>;
}

export interface ExcelStyle {
  // WHY: Per-report column widths for print-ready Excel exports.
  // Keys are column keys from transformRow output. Values are Excel character-width units.
  columnWidths: Record<string, number>;
  // WHY: Per-report font size in points.
  // Default: 10 if omitted.
  fontSize?: number;
}

// WHY: Outcome of a report's refreshSource hook, merged into the /refresh JSON
// so the widget can tell the user whether the upstream sync finished.
export type RefreshOutcome = { status: 'done' | 'partial' | 'error' | 'timeout' | 'busy' };

export interface ReportConfig {
  id: string;
  name: string;
  entity: string;
  columns: ColumnDefinition[];
  // WHY: Column filter metadata tells the frontend what operators/inputs
  // each column supports and whether filtering happens server-side or client-side.
  filterColumns: ColumnFilterMeta[];
  transformRow: (raw: Record<string, unknown>) => Record<string, unknown>;
  // WHY: Optional Excel export configuration. When present, the export
  // endpoint uses the Airtable template with this column mapping.
  // When absent, export falls back to a basic Excel with headers + data.
  exportConfig?: ExportConfig;
  fetchFilters: () => Promise<Record<string, FilterOption[]>>;
  // WHY: When true, query.ts returns every fetched row and the frontend
  // handles pagination client-side.
  clientSidePagination?: boolean;
  // WHY: Per-report Excel styling for print-ready exports. Column widths and font size
  // are applied by excelExporter.ts. When absent, fallback uses auto-width and default font.
  excelStyle?: ExcelStyle;
  // WHY: Returns already-filtered raw rows; transformRow then runs on each.
  // `limit` is the cap + 1 so the route can detect truncation.
  fetchRows: (
    filterGroup: FilterGroup,
    options: { limit: number; signal?: AbortSignal },
  ) => Promise<Record<string, unknown>[]>;
  // WHY: Lets a report sync the validated date range on Refresh after the
  // cache clear. A sync failure becomes status 'error' in the response.
  refreshSource?: (range: RefreshDateRange, signal?: AbortSignal) => Promise<RefreshOutcome>;
  // WHY: Per-request notices (e.g. a history-floor warning) appended to the
  // query response's `warnings`. Not applied to Excel exports: an xlsx has no
  // warnings channel.
  queryWarnings?: (filterGroup: FilterGroup) => string[];
}

export const reportRegistry = new Map<string, ReportConfig>();

export function getReport(id: string): ReportConfig | undefined {
  return reportRegistry.get(id);
}
