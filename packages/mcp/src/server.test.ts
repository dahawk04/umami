import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { UmamiClient } from '@umami/api-client';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { McpLogEvent } from './lib/logger';
import { createUmamiMcpServer } from './server';

const WEBSITE_ID = '6f2a7e0e-2b0f-4b3f-9f0a-1234567890ab';
const SESSION_ID = '0b3b6c2e-1f4a-4d0c-9a5e-abcdefabcdef';
const FUNNEL_ID = '1a2b3c4d-0000-4000-8000-000000000001';
const GOAL_ID = '1a2b3c4d-0000-4000-8000-000000000002';
const SEGMENT_ID = '1a2b3c4d-0000-4000-8000-000000000003';
const ANNOTATION_ID = '1a2b3c4d-0000-4000-8000-000000000004';

type Handler = (url: URL, init?: RequestInit) => { status?: number; body: unknown };

interface Call {
  url: URL;
  init?: RequestInit;
}

function createHarness(handler: Handler) {
  const calls: Call[] = [];
  const logs: McpLogEvent[] = [];
  const umami = new UmamiClient({
    baseUrl: 'https://example.com/api',
    token: 'secret-token',
    fetch: async (input, init) => {
      const url = new URL(input.toString());
      calls.push({ url, init });
      const { status = 200, body } = handler(url, init);

      return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  const server = createUmamiMcpServer({
    client: umami,
    logger: { info: event => logs.push(event), error: event => logs.push(event) },
  });
  const client = new Client({ name: 'test', version: '0.0.0' });

  return { server, client, calls, logs };
}

async function connect(harness: ReturnType<typeof createHarness>) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await harness.server.connect(serverTransport);
  await harness.client.connect(clientTransport);
}

describe('createUmamiMcpServer', () => {
  let harness: ReturnType<typeof createHarness>;

  const routes: Handler = (url, init) => {
    const path = url.pathname;
    const method = (init?.method ?? 'GET').toUpperCase();

    if (method !== 'GET') {
      const isGoal = path.startsWith(`/api/websites/${WEBSITE_ID}/goals`);
      const isFunnel = path.startsWith(`/api/websites/${WEBSITE_ID}/funnels`);
      const isSegment = path.startsWith(`/api/websites/${WEBSITE_ID}/segments`);
      const isAnnotation = path.startsWith(`/api/websites/${WEBSITE_ID}/annotations`);

      if (method === 'DELETE' && (isGoal || isFunnel || isSegment || isAnnotation)) {
        return { body: { ok: true } };
      }

      if (method === 'POST' && isAnnotation) {
        const sent = JSON.parse(String(init?.body ?? '{}'));

        return {
          body: {
            id: path.endsWith(ANNOTATION_ID) ? ANNOTATION_ID : 'new-annotation',
            websiteId: WEBSITE_ID,
            ...sent,
            date: '2026-11-28T00:00:00.000Z',
            createdAt: '2026-11-28T00:00:00.000Z',
          },
        };
      }

      if (method === 'POST' && isSegment) {
        const sent = JSON.parse(String(init?.body ?? '{}'));

        return {
          body: {
            id: path.endsWith(SEGMENT_ID) ? SEGMENT_ID : 'new-segment',
            websiteId: WEBSITE_ID,
            ...sent,
            createdAt: '2024-01-01T00:00:00.000Z',
          },
        };
      }

      if (method === 'POST' && (isGoal || isFunnel)) {
        const sent = JSON.parse(String(init?.body ?? '{}'));
        const id = path.endsWith(GOAL_ID)
          ? GOAL_ID
          : path.endsWith(FUNNEL_ID)
            ? FUNNEL_ID
            : 'new-id';

        return {
          body: {
            id,
            websiteId: WEBSITE_ID,
            type: isGoal ? 'goal' : 'funnel',
            ...sent,
            createdAt: '2024-01-01T00:00:00.000Z',
            updatedAt: '2024-01-02T00:00:00.000Z',
          },
        };
      }
    }

    if (path === '/api/websites') {
      return {
        body: {
          data: [
            { id: WEBSITE_ID, name: 'Umami', domain: 'umami.is', teamId: null, createdAt: null },
          ],
          count: 1,
          page: 1,
          pageSize: 20,
        },
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/stats`) {
      return {
        body: {
          pageviews: 100,
          visitors: 40,
          visits: 50,
          bounces: 10,
          totaltime: 5000,
          comparison: { pageviews: 80, visitors: 30, visits: 40, bounces: 8, totaltime: 4000 },
        },
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/pageviews`) {
      return {
        body: {
          pageviews: [{ x: '2024-01-01', y: 10 }],
          sessions: [{ x: '2024-01-01', y: 5 }],
        },
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/metrics`) {
      return {
        body: [
          { x: '/', y: 50 },
          { x: '/docs', y: 20 },
        ],
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/active`) {
      return { body: { visitors: 7 } };
    }

    if (path === `/api/websites/${WEBSITE_ID}/events`) {
      return {
        body: {
          data: [
            {
              id: 'e1',
              sessionId: SESSION_ID,
              createdAt: '2024-01-01T00:00:00.000Z',
              eventName: 'signup',
              eventType: 2,
              urlPath: '/signup',
            },
          ],
          count: 250,
          page: Number(url.searchParams.get('page') ?? 1),
          pageSize: Number(url.searchParams.get('pageSize') ?? 20),
        },
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/sessions`) {
      return {
        body: {
          data: [{ id: SESSION_ID, browser: 'chrome', firstAt: '2024-01-01T00:00:00.000Z' }],
          count: 1,
          page: 1,
          pageSize: 20,
        },
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/sessions/${SESSION_ID}`) {
      return {
        body: {
          id: SESSION_ID,
          browser: 'chrome',
          firstAt: '2024-01-01T00:00:00.000Z',
          lastAt: '2024-01-01T01:00:00.000Z',
          visits: 1,
          views: 3,
        },
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/sessions/${SESSION_ID}/activity`) {
      return {
        body: [
          { createdAt: '2024-01-01T00:00:00.000Z', urlPath: '/', eventType: 1 },
          { createdAt: '2024-01-01T00:01:00.000Z', eventName: 'signup', eventType: 2 },
        ],
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/sessions/${SESSION_ID}/properties`) {
      return { body: [{ dataKey: 'plan', stringValue: 'pro' }] };
    }

    if (path === `/api/websites/${WEBSITE_ID}/funnels/stats`) {
      return {
        body: [
          {
            type: 'path',
            value: '/',
            visitors: 10,
            previous: 0,
            dropped: 0,
            dropoff: 0,
            remaining: 1,
          },
          {
            type: 'event',
            value: 'signup',
            visitors: 2,
            previous: 10,
            dropped: 8,
            dropoff: 0.8,
            remaining: 0.2,
          },
        ],
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/revenue/stats`) {
      return {
        body: {
          sum: 100,
          count: 2,
          average: 50,
          unique_count: 2,
          arpu: 50,
          comparison: { sum: 80 },
        },
      };
    }
    if (path === `/api/websites/${WEBSITE_ID}/revenue/chart`) {
      return { body: { chart: [{ t: '2024-01-01', sum: 100 }] } };
    }
    if (path === `/api/websites/${WEBSITE_ID}/revenue/metrics`) {
      return { body: [{ name: url.searchParams.get('type'), value: 100 }] };
    }

    if (path === `/api/websites/${WEBSITE_ID}/daterange`) {
      return {
        body: { startDate: '2023-06-01T00:00:00.000Z', endDate: '2024-01-31T00:00:00.000Z' },
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/events/stats`) {
      return {
        body: {
          data: {
            events: 30,
            visitors: 12,
            visits: 15,
            uniqueEvents: 3,
            comparison: { events: 20, visitors: 8, visits: 9, uniqueEvents: 2 },
          },
        },
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/events/series`) {
      return {
        body: [
          { x: 'signup', t: '2024-01-01', y: 4 },
          { x: 'signup', t: '2024-01-02', y: 6 },
          { x: 'checkout', t: '2024-01-01', y: 1 },
        ],
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/sessions/stats`) {
      return {
        body: {
          pageviews: { value: 100 },
          visitors: { value: 40 },
          visits: { value: 50 },
          countries: { value: 7 },
          events: { value: 30 },
        },
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/event-data/properties`) {
      return {
        body: [
          { eventName: 'checkout', propertyName: 'plan', dataType: 1, total: 25 },
          { eventName: 'checkout', propertyName: 'amount', dataType: 2, total: 25 },
        ],
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/event-data/stats`) {
      return { body: { events: 25, properties: 2, records: 50 } };
    }

    if (path === `/api/websites/${WEBSITE_ID}/event-data/values`) {
      return {
        body: [
          { value: 'pro', total: 15 },
          { value: 'free', total: 10 },
        ],
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/funnels`) {
      return {
        body: {
          data: [
            {
              id: FUNNEL_ID,
              name: 'Checkout',
              description: '',
              parameters: {
                window: 30,
                steps: [
                  { type: 'path', value: '/cart' },
                  { type: 'event', value: 'purchase' },
                ],
              },
              createdAt: '2024-01-01T00:00:00.000Z',
            },
          ],
          count: 1,
          page: 1,
          pageSize: 20,
        },
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/funnels/${FUNNEL_ID}/stats`) {
      return {
        body: [
          {
            type: 'path',
            value: '/cart',
            visitors: 50,
            previous: 0,
            dropped: 0,
            dropoff: 0,
            remaining: 1,
          },
          {
            type: 'event',
            value: 'purchase',
            visitors: 5,
            previous: 50,
            dropped: 45,
            dropoff: 0.9,
            remaining: 0.1,
          },
        ],
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/goals`) {
      return {
        body: {
          data: [
            {
              id: GOAL_ID,
              name: 'Signups',
              description: '',
              parameters: { type: 'event', value: 'signup' },
              createdAt: null,
            },
          ],
          count: 1,
          page: 1,
          pageSize: 20,
        },
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/goals/${GOAL_ID}/stats`) {
      return { body: { num: 8, total: 40 } };
    }

    if (path === `/api/websites/${WEBSITE_ID}/segments`) {
      const type = url.searchParams.get('type');
      return {
        body: {
          data: [
            {
              id: `seg-${type}`,
              name: `My ${type}`,
              type,
              parameters: { filters: [] },
              createdAt: null,
            },
          ],
          count: 1,
        },
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/annotations`) {
      return {
        body: {
          data: [
            {
              id: 'a1',
              date: '2024-01-05T00:00:00.000Z',
              allDay: true,
              note: 'Launched v2',
              createdAt: null,
            },
          ],
          count: 1,
          page: 1,
          pageSize: 20,
        },
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/performance/stats`) {
      return {
        body: {
          lcp: { p50: 1200, p75: 2100, p95: 4000 },
          inp: { p50: 80, p75: 150, p95: 400 },
          cls: { p50: 0.01, p75: 0.05, p95: 0.2 },
          fcp: { p50: 900, p75: 1500, p95: 3000 },
          ttfb: { p50: 200, p75: 400, p95: 900 },
          count: 500,
        },
      };
    }

    if (path === `/api/websites/${WEBSITE_ID}/performance/chart`) {
      return { body: { chart: [{ t: '2024-01-01', p50: 1100, p75: 2000, p95: 3900 }] } };
    }

    if (path === `/api/websites/${WEBSITE_ID}/performance/metrics`) {
      return { body: [{ name: '/slow', p50: 3000, p75: 4500, p95: 8000, count: 40 }] };
    }

    if (path.startsWith('/api/websites/')) {
      return {
        status: 401,
        body: { error: { message: 'Unauthorized', code: 'unauthorized', status: 401 } },
      };
    }

    return {
      status: 404,
      body: { error: { message: 'Not found', code: 'not-found', status: 404 } },
    };
  };

  beforeEach(async () => {
    harness = createHarness(routes);
    await connect(harness);
  });

  afterEach(async () => {
    await harness.client.close();
    await harness.server.close();
  });

  test('registers the expected tools and marks only definition tools as writes', async () => {
    const { tools } = await harness.client.listTools();
    const names = tools.map(tool => tool.name).sort();
    const writes = new Set([
      'create_goal',
      'update_goal',
      'delete_goal',
      'create_funnel',
      'update_funnel',
      'delete_funnel',
      'create_segment',
      'update_segment',
      'create_cohort',
      'update_cohort',
      'delete_segment',
      'create_annotation',
      'update_annotation',
      'delete_annotation',
    ]);

    expect(names).toEqual(
      [
        'list_websites',
        'get_website_daterange',
        'get_website_stats',
        'get_website_traffic',
        'get_website_metrics',
        'get_realtime',
        'get_events',
        'get_event_stats',
        'get_event_series',
        'get_event_properties',
        'get_sessions',
        'get_session_stats',
        'get_session',
        'list_funnels',
        'run_funnel',
        'get_goals',
        'get_annotations',
        'list_segments',
        'get_performance',
        'run_journey',
        'run_retention',
        'run_attribution',
        'get_revenue',
        ...writes,
      ].sort(),
    );

    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint).toBe(!writes.has(tool.name));
      expect(tool.annotations?.destructiveHint).toBe(
        tool.name.startsWith('update_') || tool.name.startsWith('delete_'),
      );
      expect(tool.description?.length ?? 0).toBeGreaterThan(40);
    }
  });

  test('create_goal posts the goal definition and returns the saved goal', async () => {
    const result = await harness.client.callTool({
      name: 'create_goal',
      arguments: {
        websiteId: WEBSITE_ID,
        name: 'Signup completed',
        type: 'event',
        value: 'signup_completed',
      },
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      created: true,
      goal: {
        id: 'new-id',
        name: 'Signup completed',
        parameters: { type: 'event', value: 'signup_completed' },
      },
    });
    expect(harness.calls).toHaveLength(1);
    expect(harness.calls[0].init?.method).toBe('POST');
    expect(harness.calls[0].url.pathname).toBe(`/api/websites/${WEBSITE_ID}/goals`);
    expect(JSON.parse(String(harness.calls[0].init?.body))).toMatchObject({
      name: 'Signup completed',
      parameters: { type: 'event', value: 'signup_completed' },
    });
  });

  test('create_funnel sends steps with event-data filters and a default window', async () => {
    const steps = [
      { type: 'path', value: '/realtor' },
      {
        type: 'event',
        value: 'register_viewed',
        filters: [{ property: 'account_type', operator: 'eq', value: 'realtor' }],
      },
      {
        type: 'event',
        value: 'signup_completed',
        filters: [{ property: 'account_type', operator: 'eq', value: 'realtor' }],
      },
    ];
    const result = await harness.client.callTool({
      name: 'create_funnel',
      arguments: { websiteId: WEBSITE_ID, name: 'Realtor signup', steps },
    });

    expect(result.isError).toBeFalsy();
    expect(JSON.parse(String(harness.calls[0].init?.body))).toMatchObject({
      name: 'Realtor signup',
      parameters: { steps, window: 60 },
    });
    expect(harness.calls[0].url.pathname).toBe(`/api/websites/${WEBSITE_ID}/funnels`);
  });

  test('create_funnel rejects filters on page-path steps without calling the API', async () => {
    const result = await harness.client.callTool({
      name: 'create_funnel',
      arguments: {
        websiteId: WEBSITE_ID,
        name: 'Bad',
        steps: [
          { type: 'path', value: '/', filters: [{ property: 'x', operator: 'eq', value: 'y' }] },
          { type: 'event', value: 'signup_completed' },
        ],
      },
    });

    expect(result.isError).toBe(true);
    expect(harness.calls).toHaveLength(0);
  });

  test('update and delete hit the saved goal and funnel routes', async () => {
    const updated = await harness.client.callTool({
      name: 'update_funnel',
      arguments: {
        websiteId: WEBSITE_ID,
        funnelId: FUNNEL_ID,
        name: 'Checkout',
        steps: [
          { type: 'path', value: '/cart' },
          { type: 'event', value: 'purchase' },
        ],
        windowMinutes: 120,
      },
    });
    const deleted = await harness.client.callTool({
      name: 'delete_goal',
      arguments: { websiteId: WEBSITE_ID, goalId: GOAL_ID },
    });

    expect(updated.isError).toBeFalsy();
    expect(updated.structuredContent).toMatchObject({ updated: true, funnel: { id: FUNNEL_ID } });
    expect(deleted.structuredContent).toEqual({
      websiteId: WEBSITE_ID,
      deleted: true,
      goalId: GOAL_ID,
    });
    expect(harness.calls.map(call => [call.init?.method, call.url.pathname])).toEqual([
      ['POST', `/api/websites/${WEBSITE_ID}/funnels/${FUNNEL_ID}`],
      ['DELETE', `/api/websites/${WEBSITE_ID}/goals/${GOAL_ID}`],
    ]);
  });

  test('create_annotation posts a dated note and returns it', async () => {
    const result = await harness.client.callTool({
      name: 'create_annotation',
      arguments: { websiteId: WEBSITE_ID, date: '2026-11-28', note: 'Shipped realtor signup tracking' },
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      created: true,
      annotation: { id: 'new-annotation', note: 'Shipped realtor signup tracking', allDay: true },
    });
    expect(harness.calls[0].init?.method).toBe('POST');
    expect(harness.calls[0].url.pathname).toBe(`/api/websites/${WEBSITE_ID}/annotations`);
    expect(JSON.parse(String(harness.calls[0].init?.body))).toMatchObject({
      date: '2026-11-28',
      note: 'Shipped realtor signup tracking',
      allDay: true,
    });
  });

  test('create_annotation rejects a date it cannot read without calling the API', async () => {
    const result = await harness.client.callTool({
      name: 'create_annotation',
      arguments: { websiteId: WEBSITE_ID, date: 'last Tuesday', note: 'Launch' },
    });

    expect(result.isError).toBe(true);
    expect(harness.calls).toHaveLength(0);
  });

  test('update and delete hit the annotation routes', async () => {
    await harness.client.callTool({
      name: 'update_annotation',
      arguments: { websiteId: WEBSITE_ID, annotationId: ANNOTATION_ID, date: '2026-11-27', note: 'Launch' },
    });
    const deleted = await harness.client.callTool({
      name: 'delete_annotation',
      arguments: { websiteId: WEBSITE_ID, annotationId: ANNOTATION_ID },
    });

    expect(deleted.structuredContent).toEqual({
      websiteId: WEBSITE_ID,
      deleted: true,
      annotationId: ANNOTATION_ID,
    });
    expect(harness.calls.map(call => [call.init?.method, call.url.pathname])).toEqual([
      ['POST', `/api/websites/${WEBSITE_ID}/annotations/${ANNOTATION_ID}`],
      ['DELETE', `/api/websites/${WEBSITE_ID}/annotations/${ANNOTATION_ID}`],
    ]);
  });

  test('create_segment saves field and session property filters', async () => {
    const result = await harness.client.callTool({
      name: 'create_segment',
      arguments: {
        websiteId: WEBSITE_ID,
        name: 'iOS Pro',
        filters: [{ name: 'tag', operator: 'eq', value: 'ios' }],
        sessionPropertyFilters: [{ property: 'plan', operator: 'eq', value: 'pro' }],
      },
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      created: true,
      segment: { id: 'new-segment', name: 'iOS Pro', type: 'segment' },
    });
    expect(harness.calls[0].init?.method).toBe('POST');
    expect(harness.calls[0].url.pathname).toBe(`/api/websites/${WEBSITE_ID}/segments`);
    expect(JSON.parse(String(harness.calls[0].init?.body))).toMatchObject({
      type: 'segment',
      name: 'iOS Pro',
      parameters: {
        filters: [{ name: 'tag', operator: 'eq', value: 'ios' }],
        sessionPropertyFilters: [
          { propertyName: 'plan', dataType: 1, operator: 'eq', value: 'pro' },
        ],
      },
    });
  });

  test('create_segment rejects an empty segment without calling the API', async () => {
    const result = await harness.client.callTool({
      name: 'create_segment',
      arguments: { websiteId: WEBSITE_ID, name: 'Everyone' },
    });

    expect(result.isError).toBe(true);
    expect(harness.calls).toHaveLength(0);
  });

  test('create_cohort saves the action and date range', async () => {
    const result = await harness.client.callTool({
      name: 'create_cohort',
      arguments: {
        websiteId: WEBSITE_ID,
        name: 'Signed up in the last 30 days',
        action: { type: 'event', value: 'signup_completed' },
        dateRange: '30day',
      },
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ created: true, cohort: { type: 'cohort' } });
    expect(JSON.parse(String(harness.calls[0].init?.body))).toMatchObject({
      type: 'cohort',
      name: 'Signed up in the last 30 days',
      parameters: {
        action: { type: 'event', value: 'signup_completed' },
        dateRange: '30day',
        filters: [],
      },
    });
  });

  test('create_cohort rejects an unknown date range format', async () => {
    const result = await harness.client.callTool({
      name: 'create_cohort',
      arguments: {
        websiteId: WEBSITE_ID,
        name: 'Bad',
        action: { type: 'event', value: 'signup_completed' },
        dateRange: 'last month',
      },
    });

    expect(result.isError).toBe(true);
    expect(harness.calls).toHaveLength(0);
  });

  test('update and delete hit the saved segment routes', async () => {
    const updated = await harness.client.callTool({
      name: 'update_cohort',
      arguments: {
        websiteId: WEBSITE_ID,
        segmentId: SEGMENT_ID,
        name: 'Recent signups',
        action: { type: 'event', value: 'signup_completed' },
        dateRange: '7day',
      },
    });
    const deleted = await harness.client.callTool({
      name: 'delete_segment',
      arguments: { websiteId: WEBSITE_ID, segmentId: SEGMENT_ID },
    });

    expect(updated.structuredContent).toMatchObject({ updated: true, cohort: { id: SEGMENT_ID } });
    expect(deleted.structuredContent).toEqual({
      websiteId: WEBSITE_ID,
      deleted: true,
      segmentId: SEGMENT_ID,
    });
    expect(harness.calls.map(call => [call.init?.method, call.url.pathname])).toEqual([
      ['POST', `/api/websites/${WEBSITE_ID}/segments/${SEGMENT_ID}`],
      ['DELETE', `/api/websites/${WEBSITE_ID}/segments/${SEGMENT_ID}`],
    ]);
  });

  test('list_websites returns structured websites and pagination', async () => {
    const result = await harness.client.callTool({ name: 'list_websites', arguments: {} });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      websites: [{ id: WEBSITE_ID, name: 'Umami', domain: 'umami.is' }],
      page: 1,
      count: 1,
      hasMore: false,
    });
    expect(harness.calls[0].url.searchParams.get('includeTeams')).toBe('true');
    expect(
      (harness.calls[0].init?.headers as Record<string, string> | undefined)?.authorization,
    ).toBe('Bearer secret-token');
  });

  test('get_website_stats converts ISO dates to timestamps and summarizes both periods', async () => {
    const result = await harness.client.callTool({
      name: 'get_website_stats',
      arguments: {
        websiteId: WEBSITE_ID,
        startAt: '2024-01-01T00:00:00Z',
        endAt: '2024-01-08T00:00:00Z',
        filters: { browser: 'chrome' },
      },
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      current: { pageviews: 100, visitors: 40, visits: 50, bounceRate: 20 },
      previous: { pageviews: 80, visitors: 30 },
    });

    const url = harness.calls[0].url;

    expect(url.searchParams.get('startAt')).toBe(String(Date.parse('2024-01-01T00:00:00Z')));
    expect(url.searchParams.get('endAt')).toBe(String(Date.parse('2024-01-08T00:00:00Z')));
    expect(url.searchParams.get('browser')).toBe('chrome');
  });

  test('rejects invalid date ranges without calling the API', async () => {
    const result = await harness.client.callTool({
      name: 'get_website_stats',
      arguments: { websiteId: WEBSITE_ID, startAt: '2024-02-01', endAt: '2024-01-01' },
    });

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ error: { code: 'invalid_date_range' } });
    expect(harness.calls).toHaveLength(0);
  });

  test('pageview tools reject the event filter, event tools accept it', async () => {
    for (const name of [
      'get_website_stats',
      'get_website_traffic',
      'get_website_metrics',
      'get_performance',
    ]) {
      const result = await harness.client.callTool({
        name,
        arguments: {
          websiteId: WEBSITE_ID,
          startAt: '2024-01-01',
          type: 'path',
          filters: { event: 'signup' },
        },
      });

      expect(result.isError, name).toBe(true);
      expect(JSON.stringify(result.content), name).toContain('event');
    }

    expect(harness.calls).toHaveLength(0);

    const result = await harness.client.callTool({
      name: 'get_event_stats',
      arguments: { websiteId: WEBSITE_ID, startAt: '2024-01-01', filters: { event: 'signup' } },
    });

    expect(result.isError).toBeFalsy();
    expect(harness.calls[0].url.searchParams.get('event')).toBe('signup');
  });

  // The event ranking queries custom events, so it can still narrow by event name.
  test('get_website_metrics keeps the event filter for the event ranking', async () => {
    const result = await harness.client.callTool({
      name: 'get_website_metrics',
      arguments: {
        websiteId: WEBSITE_ID,
        startAt: '2024-01-01',
        type: 'event',
        filters: { event: 'c.checkout' },
      },
    });

    expect(result.isError).toBeFalsy();
    expect(harness.calls[0].url.pathname).toMatch(/\/metrics$/);
    expect(harness.calls[0].url.searchParams.get('event')).toBe('c.checkout');
  });

  test('get_website_traffic returns series with friendly keys', async () => {
    const result = await harness.client.callTool({
      name: 'get_website_traffic',
      arguments: { websiteId: WEBSITE_ID, startAt: '2024-01-01', unit: 'day' },
    });

    expect(result.structuredContent).toMatchObject({
      pageviews: [{ date: '2024-01-01', value: 10 }],
      visits: [{ date: '2024-01-01', value: 5 }],
    });
  });

  test('get_website_metrics enforces limits and maps rows', async () => {
    const result = await harness.client.callTool({
      name: 'get_website_metrics',
      arguments: { websiteId: WEBSITE_ID, startAt: '2024-01-01', type: 'path', limit: 500 },
    });

    expect(result.structuredContent).toMatchObject({
      type: 'path',
      measure: 'views',
      data: [
        { name: '/', value: 50 },
        { name: '/docs', value: 20 },
      ],
    });
    expect(harness.calls[0].url.searchParams.get('limit')).toBe('500');

    const tooMany = await harness.client.callTool({
      name: 'get_website_metrics',
      arguments: { websiteId: WEBSITE_ID, startAt: '2024-01-01', type: 'path', limit: 5000 },
    });

    expect(tooMany.isError).toBe(true);
  });

  test('get_realtime returns the active visitor count', async () => {
    const result = await harness.client.callTool({
      name: 'get_realtime',
      arguments: { websiteId: WEBSITE_ID },
    });

    expect(result.structuredContent).toMatchObject({ activeVisitors: 7 });
  });

  test('get_events paginates and clamps page size', async () => {
    const result = await harness.client.callTool({
      name: 'get_events',
      arguments: {
        websiteId: WEBSITE_ID,
        startAt: '2024-01-01',
        event: 'signup',
        page: 2,
        pageSize: 100,
      },
    });

    expect(result.structuredContent).toMatchObject({
      events: [{ name: 'signup', type: 'event', path: '/signup', sessionId: SESSION_ID }],
      page: 2,
      pageSize: 100,
      count: 250,
      hasMore: true,
    });
    expect(harness.calls[0].url.searchParams.get('event')).toBe('signup');
  });

  test('get_sessions and get_session return visitor details', async () => {
    const sessions = await harness.client.callTool({
      name: 'get_sessions',
      arguments: { websiteId: WEBSITE_ID, startAt: '2024-01-01' },
    });

    expect(sessions.structuredContent).toMatchObject({
      sessions: [{ id: SESSION_ID, browser: 'chrome' }],
    });

    const session = await harness.client.callTool({
      name: 'get_session',
      arguments: { websiteId: WEBSITE_ID, sessionId: SESSION_ID },
    });

    expect(session.structuredContent).toMatchObject({
      session: { id: SESSION_ID, views: 3 },
      properties: { plan: 'pro' },
      activity: [
        { type: 'pageview', path: '/' },
        { type: 'event', name: 'signup' },
      ],
    });
  });

  test('get_website_daterange returns the available data window', async () => {
    const result = await harness.client.callTool({
      name: 'get_website_daterange',
      arguments: { websiteId: WEBSITE_ID },
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      startAt: '2023-06-01T00:00:00.000Z',
      endAt: '2024-01-31T00:00:00.000Z',
      hasData: true,
    });
  });

  test('get_event_stats summarizes current and previous periods', async () => {
    const result = await harness.client.callTool({
      name: 'get_event_stats',
      arguments: {
        websiteId: WEBSITE_ID,
        startAt: '2024-01-01',
        endAt: '2024-01-08',
        compare: 'yoy',
      },
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      current: { events: 30, visitors: 12, visits: 15, uniqueEvents: 3 },
      previous: { events: 20, visitors: 8 },
      compare: 'yoy',
    });
    expect(harness.calls[0].url.searchParams.get('compare')).toBe('yoy');
  });

  test('get_event_series groups rows by event name', async () => {
    const result = await harness.client.callTool({
      name: 'get_event_series',
      arguments: { websiteId: WEBSITE_ID, startAt: '2024-01-01', unit: 'day', limit: 5 },
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      unit: 'day',
      events: [
        {
          name: 'signup',
          total: 10,
          series: [
            { date: '2024-01-01', value: 4 },
            { date: '2024-01-02', value: 6 },
          ],
        },
        { name: 'checkout', total: 1 },
      ],
    });
    expect(harness.calls[0].url.searchParams.get('limit')).toBe('5');
  });

  test('get_session_stats unwraps value objects', async () => {
    const result = await harness.client.callTool({
      name: 'get_session_stats',
      arguments: { websiteId: WEBSITE_ID, startAt: '2024-01-01', filters: { country: 'US' } },
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      visitors: 40,
      visits: 50,
      pageviews: 100,
      events: 30,
      countries: 7,
    });
    expect(harness.calls[0].url.searchParams.get('country')).toBe('US');
  });

  test('get_event_properties lists properties, then values for one property', async () => {
    const listed = await harness.client.callTool({
      name: 'get_event_properties',
      arguments: { websiteId: WEBSITE_ID, startAt: '2024-01-01', eventName: 'checkout' },
    });

    expect(listed.isError).toBeFalsy();
    expect(listed.structuredContent).toMatchObject({
      eventName: 'checkout',
      totals: { events: 25, properties: 2, records: 50 },
      properties: [
        { eventName: 'checkout', propertyName: 'plan', dataType: 'string', count: 25 },
        { eventName: 'checkout', propertyName: 'amount', dataType: 'number', count: 25 },
      ],
    });
    expect(harness.calls.map(call => call.url.pathname).sort()).toEqual([
      `/api/websites/${WEBSITE_ID}/event-data/properties`,
      `/api/websites/${WEBSITE_ID}/event-data/stats`,
    ]);
    expect(harness.calls[0].url.searchParams.get('event')).toBe('checkout');

    harness.calls.length = 0;

    const values = await harness.client.callTool({
      name: 'get_event_properties',
      arguments: {
        websiteId: WEBSITE_ID,
        startAt: '2024-01-01',
        propertyName: 'plan',
        eventName: 'checkout',
        dataType: 'string',
      },
    });

    expect(values.isError).toBeFalsy();
    expect(values.structuredContent).toMatchObject({
      propertyName: 'plan',
      values: [
        { value: 'pro', count: 15 },
        { value: 'free', count: 10 },
      ],
    });
    expect(harness.calls).toHaveLength(1);
    expect(harness.calls[0].url.pathname).toBe(`/api/websites/${WEBSITE_ID}/event-data/values`);
    expect(harness.calls[0].url.searchParams.get('propertyName')).toBe('plan');
    expect(harness.calls[0].url.searchParams.get('eventName')).toBe('checkout');
    expect(harness.calls[0].url.searchParams.get('dataType')).toBe('1');
  });

  test('list_funnels and run_funnel with a saved funnelId', async () => {
    const listed = await harness.client.callTool({
      name: 'list_funnels',
      arguments: { websiteId: WEBSITE_ID },
    });

    expect(listed.isError).toBeFalsy();
    expect(listed.structuredContent).toMatchObject({
      funnels: [
        {
          id: FUNNEL_ID,
          name: 'Checkout',
          windowMinutes: 30,
          steps: [
            { step: 1, type: 'path', value: '/cart' },
            { step: 2, type: 'event', value: 'purchase' },
          ],
        },
      ],
      count: 1,
    });

    harness.calls.length = 0;

    const ran = await harness.client.callTool({
      name: 'run_funnel',
      arguments: { websiteId: WEBSITE_ID, startAt: '2024-01-01', funnelId: FUNNEL_ID },
    });

    expect(ran.isError).toBeFalsy();
    expect(ran.structuredContent).toMatchObject({
      funnelId: FUNNEL_ID,
      steps: [
        { step: 1, value: '/cart', visitors: 50 },
        { step: 2, value: 'purchase', visitors: 5, dropoffRate: 0.9 },
      ],
    });
    expect(harness.calls[0].url.pathname).toBe(
      `/api/websites/${WEBSITE_ID}/funnels/${FUNNEL_ID}/stats`,
    );

    const both = await harness.client.callTool({
      name: 'run_funnel',
      arguments: {
        websiteId: WEBSITE_ID,
        startAt: '2024-01-01',
        funnelId: FUNNEL_ID,
        steps: [
          { type: 'path', value: '/' },
          { type: 'event', value: 'signup' },
        ],
      },
    });

    expect(both.isError).toBe(true);

    const neither = await harness.client.callTool({
      name: 'run_funnel',
      arguments: { websiteId: WEBSITE_ID, startAt: '2024-01-01' },
    });

    expect(neither.isError).toBe(true);
  });

  test('get_goals lists goals and computes results when a range is given', async () => {
    const listed = await harness.client.callTool({
      name: 'get_goals',
      arguments: { websiteId: WEBSITE_ID },
    });

    expect(listed.isError).toBeFalsy();
    expect(listed.structuredContent).toMatchObject({
      goals: [{ id: GOAL_ID, name: 'Signups', type: 'event', value: 'signup' }],
    });
    expect(
      (listed.structuredContent as { goals: Record<string, unknown>[] }).goals[0].results,
    ).toBeUndefined();
    expect(harness.calls).toHaveLength(1);

    harness.calls.length = 0;

    const withStats = await harness.client.callTool({
      name: 'get_goals',
      arguments: { websiteId: WEBSITE_ID, startAt: '2024-01-01', endAt: '2024-02-01' },
    });

    expect(withStats.isError).toBeFalsy();
    expect(withStats.structuredContent).toMatchObject({
      goals: [{ id: GOAL_ID, results: { conversions: 8, visitors: 40, conversionRate: 20 } }],
    });
    expect(harness.calls.map(call => call.url.pathname)).toEqual([
      `/api/websites/${WEBSITE_ID}/goals`,
      `/api/websites/${WEBSITE_ID}/goals/${GOAL_ID}/stats`,
    ]);
  });

  test('list_segments fetches segments and cohorts', async () => {
    const result = await harness.client.callTool({
      name: 'list_segments',
      arguments: { websiteId: WEBSITE_ID },
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      segments: [
        { id: 'seg-segment', type: 'segment' },
        { id: 'seg-cohort', type: 'cohort' },
      ],
    });
    expect(harness.calls.map(call => call.url.searchParams.get('type')).sort()).toEqual([
      'cohort',
      'segment',
    ]);
  });

  test('get_annotations passes the range and paginates', async () => {
    const result = await harness.client.callTool({
      name: 'get_annotations',
      arguments: {
        websiteId: WEBSITE_ID,
        startAt: '2024-01-01',
        endAt: '2024-02-01',
        search: 'v2',
      },
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      annotations: [
        { id: 'a1', date: '2024-01-05T00:00:00.000Z', note: 'Launched v2', allDay: true },
      ],
      count: 1,
      hasMore: false,
    });

    const url = harness.calls[0].url;

    expect(url.searchParams.get('startAt')).toBe(String(Date.parse('2024-01-01')));
    expect(url.searchParams.get('search')).toBe('v2');
  });

  test('get_performance returns vitals, and series + breakdown on request', async () => {
    const summary = await harness.client.callTool({
      name: 'get_performance',
      arguments: { websiteId: WEBSITE_ID, startAt: '2024-01-01' },
    });

    expect(summary.isError).toBeFalsy();
    expect(summary.structuredContent).toMatchObject({
      measurements: 500,
      vitals: { lcp: { p75: 2100 }, cls: { p75: 0.05 } },
    });
    expect(summary.structuredContent).not.toHaveProperty('series');
    expect(harness.calls).toHaveLength(1);

    harness.calls.length = 0;

    const detailed = await harness.client.callTool({
      name: 'get_performance',
      arguments: { websiteId: WEBSITE_ID, startAt: '2024-01-01', breakdown: 'path', limit: 10 },
    });

    expect(detailed.isError).toBeFalsy();
    expect(detailed.structuredContent).toMatchObject({
      series: { metric: 'lcp', points: [{ date: '2024-01-01', p75: 2000 }] },
      breakdown: {
        metric: 'lcp',
        type: 'path',
        rows: [{ name: '/slow', p75: 4500, measurements: 40 }],
      },
    });
    expect(harness.calls.map(call => call.url.pathname).sort()).toEqual([
      `/api/websites/${WEBSITE_ID}/performance/chart`,
      `/api/websites/${WEBSITE_ID}/performance/metrics`,
      `/api/websites/${WEBSITE_ID}/performance/stats`,
    ]);
  });

  test('run_funnel sends structured criteria with GET', async () => {
    const result = await harness.client.callTool({
      name: 'run_funnel',
      arguments: {
        websiteId: WEBSITE_ID,
        startAt: '2024-01-01',
        endAt: '2024-01-31',
        steps: [
          { type: 'path', value: '/' },
          { type: 'event', value: 'signup' },
        ],
      },
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      steps: [
        { step: 1, visitors: 10 },
        { step: 2, visitors: 2, dropped: 8 },
      ],
    });

    const { url, init } = harness.calls[0];
    expect(init?.method).toBe('GET');
    expect(init?.body).toBeUndefined();
    expect(url.pathname).toBe(`/api/websites/${WEBSITE_ID}/funnels/stats`);
    expect(JSON.parse(url.searchParams.get('steps') ?? 'null')).toHaveLength(2);
    expect(url.searchParams.get('window')).toBe('60');
    expect(Number(url.searchParams.get('startAt'))).toBeGreaterThan(0);
  });

  test('get_revenue composes feature APIs without changing its tool output', async () => {
    const result = await harness.client.callTool({
      name: 'get_revenue',
      arguments: {
        websiteId: WEBSITE_ID,
        startAt: '2024-01-01',
        endAt: '2024-01-31',
        currency: 'eur',
        filters: { browser: 'Chrome' },
      },
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      currency: 'EUR',
      total: { sum: 100, comparison: { sum: 80 } },
      chart: [{ sum: 100 }],
      byCountry: [{ name: 'country', value: 100 }],
      byRegion: [{ name: 'region' }],
      byReferrer: [{ name: 'referrer' }],
      byChannel: [{ name: 'channel' }],
    });
    expect(harness.calls).toHaveLength(6);
    for (const { url, init } of harness.calls) {
      expect(init?.method).toBe('GET');
      expect(url.pathname).toContain(`/websites/${WEBSITE_ID}/revenue/`);
      expect(url.searchParams.get('currency')).toBe('EUR');
      expect(url.searchParams.get('startAt')).toBe(String(Date.parse('2024-01-01')));
    }
  });

  test('maps unauthorized website access to a helpful error', async () => {
    const otherWebsite = '11111111-2222-4333-8444-555555555555';
    const result = await harness.client.callTool({
      name: 'get_realtime',
      arguments: { websiteId: otherWebsite },
    });

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({
      error: { code: 'access_denied', status: 401 },
    });
    expect((result.content[0] as { text: string }).text).toContain(otherWebsite);
    expect((result.content[0] as { text: string }).text).not.toContain('secret-token');
  });

  test('logs tool calls without leaking tokens', async () => {
    await harness.client.callTool({ name: 'list_websites', arguments: {} });

    expect(harness.logs).toHaveLength(1);
    expect(harness.logs[0]).toMatchObject({ event: 'tool_call', tool: 'list_websites', ok: true });
    expect(JSON.stringify(harness.logs)).not.toContain('secret-token');
  });
});
