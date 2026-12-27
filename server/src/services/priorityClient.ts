// ═══════════════════════════════════════════════════════════════
// FILE: server/src/services/priorityClient.ts
// PURPOSE: High-level Priority ERP oData client. Builds URLs,
//          parses responses, and provides queryPriority (list queries).
// USED BY: routes/attachments.ts (the only route that reads Priority)
// EXPORTS: queryPriority, ODataParams, PriorityResponse
// ═══════════════════════════════════════════════════════════════

import { getPriorityConfig } from '../config/priority';
import { fetchWithRetry, extractErrorMessage } from './priorityHttp';

export interface ODataParams {
  $select?: string;
  $filter?: string;
  $expand?: string;
  $top?: number;
  $skip?: number;
  $orderby?: string;
}

export interface PriorityResponse {
  value: Record<string, unknown>[];
}

function buildUrl(entity: string, params: ODataParams): string {
  const config = getPriorityConfig();
  const url = new URL(`${config.baseUrl}${entity}`);

  if (params.$select) url.searchParams.set('$select', params.$select);
  if (params.$filter) url.searchParams.set('$filter', params.$filter);
  if (params.$top !== undefined) url.searchParams.set('$top', String(params.$top));
  if (params.$skip !== undefined) url.searchParams.set('$skip', String(params.$skip));
  if (params.$orderby) url.searchParams.set('$orderby', params.$orderby);

  let urlStr = url.toString();
  // WHY: $expand uses nested OData syntax like SUBFORM($select=TEXT).
  // URL.searchParams.set() form-encodes parentheses and $ to %28/%24/%3D/%29.
  // Priority's OData parser needs these unencoded. Append manually since
  // ( ) $ = are valid query-string characters per RFC 3986.
  if (params.$expand) {
    const separator = urlStr.includes('?') ? '&' : '?';
    urlStr += `${separator}$expand=${params.$expand}`;
  }

  return urlStr;
}

export async function queryPriority(
  entity: string,
  params: ODataParams = {},
): Promise<PriorityResponse> {
  const url = buildUrl(entity, params);
  const response = await fetchWithRetry(url);

  // WHY: 404 on a query means no results, not an error
  if (response.status === 404) {
    return { value: [] };
  }

  if (response.status < 200 || response.status >= 300) {
    const errMsg = extractErrorMessage(response.body);
    throw new Error(`Priority query failed: ${response.status} — ${errMsg}`);
  }

  let data: { value?: Record<string, unknown>[] };
  try {
    data = JSON.parse(response.body) as { value?: Record<string, unknown>[] };
  } catch {
    throw new Error(`Priority returned invalid JSON (${response.body.length} bytes): ${response.body.slice(0, 200)}`);
  }
  return { value: data.value ?? [] };
}
