// ═══════════════════════════════════════════════════════════════
// FILE: server/tests/legacyReportRoute.test.ts
// PURPOSE: The legacy GET /:reportId data route is retired (env-toggle
//          spec §7): explicit 404 JSON (the production SPA catch-all
//          would otherwise serve index.html), /list still works, and the
//          retired reports answer 404 without reaching Priority.
// USED BY: Vitest
// ═══════════════════════════════════════════════════════════════

import { afterEach, describe, it, expect, vi } from 'vitest';
import { createTestClient } from './helpers/createTestClient';
import { app } from '../src/index';
import { fetchWithRetry } from '../src/services/priorityHttp';

const cache = vi.hoisted(() => ({
  get: vi.fn(), set: vi.fn(), invalidate: vi.fn(), invalidateByPrefix: vi.fn(), isConnected: vi.fn(),
}));
vi.mock('../src/services/cache', () => ({ createCacheProvider: () => cache }));
vi.mock('../src/services/priorityHttp', () => ({
  fetchWithRetry: vi.fn(), extractErrorMessage: vi.fn(),
}));

describe('legacy GET /:reportId retirement', () => {
  it('returns 404 JSON for the retired data route', async () => {
    const client = await createTestClient(app);
    const res = await client.get('/api/v1/reports/grv-log-supabase');
    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/retired/i);
  });

  it('keeps GET /list working', async () => {
    const client = await createTestClient(app);
    const res = await client.get('/api/v1/reports/list');
    expect(res.status).toBe(200);
    const ids = res.body.reports.map((report: { id: string }) => report.id);
    expect(ids).toEqual(['grv-log-supabase', 'customer-returns-supabase']);
  });

  it.each(['grv-log-supabase', 'customer-returns-supabase'])(
    'dispatches %s to query validation', async (id) => {
      const client = await createTestClient(app);
      const res = await client.post(`/api/v1/reports/${id}/query`).send({ filterGroup: null });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Invalid request body');
    },
  );
});

// WHY: grv-log and customer-returns read Priority directly for anyone who had the
// address (retired 2026-12-27). No route may reach Priority through them again.
describe.each(['bbd', 'grv-log', 'customer-returns'])('retired report %s', (id) => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it.each([
    ['get', 'extended'],
    ['get', 'filters'],
    ['get', 'subform/example-lot'],
    ['post', 'query'],
    ['post', 'export'],
    ['post', 'refresh'],
    ['post', 'extend'],
  ] as const)('returns a JSON 404 for %s %s', async (method, path) => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const client = await createTestClient(app);
    const response = await client[method](`/api/v1/reports/${id}/${path}`);
    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: `Report not found: ${id}` });
    expect(cache.invalidateByPrefix).not.toHaveBeenCalled();
    expect(fetchWithRetry).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});
