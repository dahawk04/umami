import { z } from 'zod';
import { toIso } from '../lib/dates';
import { McpToolError } from '../lib/errors';
import { defineTool } from '../lib/tool';

interface SegmentRow {
  id?: string;
  name?: string;
  type?: string;
  parameters?: unknown;
  createdAt?: string | null;
}

export const listSegments = defineTool({
  name: 'list_segments',
  title: 'List saved segments and cohorts',
  description:
    'Lists the saved segments (filter presets such as "mobile visitors from the US") and cohorts (groups of visitors who ' +
    'performed an action) defined for a website, with their IDs and definitions. Pass the ID as filters.segment or ' +
    'filters.cohort in other tools to scope results to that audience. Requires a websiteId from list_websites.',
  inputSchema: z.object({
    websiteId: z.string().uuid().describe('Website ID from list_websites.'),
    type: z
      .enum(['segment', 'cohort'])
      .optional()
      .describe('Which kind to list. Defaults to both.'),
    search: z.string().optional().describe('Filter by name.'),
  }),
  async handler(input, { client }) {
    const types = input.type ? [input.type] : (['segment', 'cohort'] as const);
    const results = await Promise.all(
      types.map(async type => {
        const result = (await client.getWebsiteSegments({
          websiteId: input.websiteId,
          type,
          search: input.search,
        })) as { data?: SegmentRow[] };

        return (result?.data ?? []).map(row => ({
          id: row.id,
          name: row.name,
          type: row.type ?? type,
          definition: row.parameters ?? null,
          createdAt: toIso(row.createdAt),
        }));
      }),
    );

    return {
      websiteId: input.websiteId,
      segments: results.flat(),
    };
  },
});

/*
 * Write tools for saved segments and cohorts. They call the same API routes as the dashboard,
 * so the caller must be allowed to update the website (delete needs delete rights).
 */

// The filter columns the API keeps when it applies a saved segment (see getRequestFilters).
const FILTER_COLUMNS = [
  'path',
  'referrer',
  'title',
  'query',
  'os',
  'browser',
  'device',
  'country',
  'region',
  'city',
  'tag',
  'hostname',
  'distinctId',
  'language',
  'event',
  'utmSource',
  'utmMedium',
  'utmCampaign',
  'utmContent',
  'utmTerm',
] as const;

const operator = z
  .enum(['eq', 'neq', 'c', 'dnc'])
  .describe('eq = equals, neq = not equals, c = contains, dnc = does not contain.');

const websiteId = z.string().uuid().describe('Website ID from list_websites.');
const segmentId = z.string().uuid().describe('Segment or cohort ID from list_segments.');
const name = z.string().trim().min(1).max(200).describe('Display name, e.g. "iOS visitors".');

const filters = z
  .array(
    z.object({
      name: z
        .enum(FILTER_COLUMNS)
        .describe('Visitor or pageview field, e.g. "tag", "device", "country" or "utmSource".'),
      operator,
      value: z.string().describe('Value to compare against, e.g. "ios".'),
    }),
  )
  .max(20);

const sessionPropertyFilters = z
  .array(
    z.object({
      property: z
        .string()
        .trim()
        .min(1)
        .describe('Session property set with identify(), e.g. "plan" or "account_type".'),
      operator,
      value: z.string().describe('Value to compare against, e.g. "pro".'),
    }),
  )
  .max(20);

const match = z
  .enum(['all', 'any'])
  .optional()
  .describe('Whether every filter must match (default) or any one is enough.');

const dateRange = z
  .string()
  .regex(
    /^([0-9]+(hour|day|week|month|year)|range:[0-9]+:[0-9]+)$/,
    'Use a relative range such as "30day" or "range:<startMs>:<endMs>".',
  )
  .describe(
    'When the cohort action must have happened: a relative range such as "7day", "30day" or "3month", ' +
      'or "range:<startMs>:<endMs>" for fixed dates.',
  );

const action = z
  .object({
    type: z.enum(['path', 'event']).describe('"path" for a page visit, "event" for a custom event.'),
    value: z
      .string()
      .trim()
      .min(1)
      .describe('The page path (e.g. "/pricing") or event name (e.g. "signup_completed").'),
  })
  .describe('What a visitor must have done to join the cohort.');

const segmentFields = {
  name,
  filters: filters.optional().describe('Field filters, e.g. tag eq "ios".'),
  sessionPropertyFilters: sessionPropertyFilters
    .optional()
    .describe('Filters on session properties set with identify(), e.g. plan eq "pro".'),
  match,
};

const cohortFields = {
  name,
  action,
  dateRange,
  filters: filters
    .optional()
    .describe('Optional field filters the action must also match, e.g. tag eq "ios".'),
  match,
};

type SegmentInput = {
  filters?: z.infer<typeof filters>;
  sessionPropertyFilters?: z.infer<typeof sessionPropertyFilters>;
  match?: 'all' | 'any';
};

type CohortInput = {
  action: z.infer<typeof action>;
  dateRange: string;
  filters?: z.infer<typeof filters>;
  match?: 'all' | 'any';
};

const STRING_DATA_TYPE = 1;

function segmentParameters(input: SegmentInput) {
  if (!input.filters?.length && !input.sessionPropertyFilters?.length) {
    throw new McpToolError(
      'invalid_input',
      'A segment needs at least one filter or session property filter.',
    );
  }

  return {
    filters: input.filters ?? [],
    ...(input.sessionPropertyFilters?.length
      ? {
          sessionPropertyFilters: input.sessionPropertyFilters.map(filter => ({
            propertyName: filter.property,
            dataType: STRING_DATA_TYPE,
            operator: filter.operator,
            value: filter.value,
          })),
        }
      : {}),
    ...(input.match && { match: input.match }),
  };
}

function cohortParameters(input: CohortInput) {
  return {
    action: input.action,
    dateRange: input.dateRange,
    filters: input.filters ?? [],
    ...(input.match && { match: input.match }),
  };
}

function summarizeSegment(row: SegmentRow | null | undefined, type: 'segment' | 'cohort') {
  return {
    id: row?.id ?? null,
    name: row?.name ?? null,
    type: row?.type ?? type,
    definition: row?.parameters ?? null,
    createdAt: toIso(row?.createdAt),
  };
}

const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
// Update replaces the saved definition; delete removes it.
const REPLACE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true };

export const createSegment = defineTool({
  name: 'create_segment',
  title: 'Create a saved segment',
  description:
    'Saves a segment for a website: a reusable audience filter such as tag eq "ios" (iOS app visitors) or ' +
    'session property plan eq "pro". Pass its ID as filters.segment in any report. Call list_segments first so ' +
    'you do not create a duplicate. Changes the dashboard for everyone with access to the website.',
  inputSchema: z.object({ websiteId, ...segmentFields }),
  annotations: WRITE,
  async handler(input, { client }) {
    const row = (await client.createWebsiteSegment({
      websiteId: input.websiteId,
      type: 'segment',
      name: input.name,
      parameters: segmentParameters(input),
    })) as SegmentRow;

    return { websiteId: input.websiteId, created: true, segment: summarizeSegment(row, 'segment') };
  },
});

export const updateSegment = defineTool({
  name: 'update_segment',
  title: 'Update a saved segment',
  description:
    'Replaces the name and filters of a saved segment. Find the segmentId with list_segments. ' +
    'Requires a websiteId from list_websites.',
  inputSchema: z.object({ websiteId, segmentId, ...segmentFields }),
  annotations: REPLACE,
  async handler(input, { client }) {
    const row = (await client.updateWebsiteSegment({
      websiteId: input.websiteId,
      segmentId: input.segmentId,
      type: 'segment',
      name: input.name,
      parameters: segmentParameters(input),
    })) as SegmentRow;

    return { websiteId: input.websiteId, updated: true, segment: summarizeSegment(row, 'segment') };
  },
});

export const createCohort = defineTool({
  name: 'create_cohort',
  title: 'Create a saved cohort',
  description:
    'Saves a cohort for a website: the visitors who did one action (a page visit or custom event, e.g. event ' +
    '"signup_completed") within a date range such as "30day". Pass its ID as filters.cohort in any report, e.g. to ' +
    'compare retention of recent signups. Call list_segments first so you do not create a duplicate.',
  inputSchema: z.object({ websiteId, ...cohortFields }),
  annotations: WRITE,
  async handler(input, { client }) {
    const row = (await client.createWebsiteSegment({
      websiteId: input.websiteId,
      type: 'cohort',
      name: input.name,
      parameters: cohortParameters(input),
    })) as SegmentRow;

    return { websiteId: input.websiteId, created: true, cohort: summarizeSegment(row, 'cohort') };
  },
});

export const updateCohort = defineTool({
  name: 'update_cohort',
  title: 'Update a saved cohort',
  description:
    'Replaces the name, action, date range and filters of a saved cohort. Find the cohort ID with ' +
    'list_segments. Requires a websiteId from list_websites.',
  inputSchema: z.object({ websiteId, segmentId, ...cohortFields }),
  annotations: REPLACE,
  async handler(input, { client }) {
    const row = (await client.updateWebsiteSegment({
      websiteId: input.websiteId,
      segmentId: input.segmentId,
      type: 'cohort',
      name: input.name,
      parameters: cohortParameters(input),
    })) as SegmentRow;

    return { websiteId: input.websiteId, updated: true, cohort: summarizeSegment(row, 'cohort') };
  },
});

export const deleteSegment = defineTool({
  name: 'delete_segment',
  title: 'Delete a saved segment or cohort',
  description:
    'Permanently deletes a saved segment or cohort. Visitor data is kept, only the saved definition is removed. ' +
    'Needs delete rights on the website. Confirm with the user before calling. Find the ID with list_segments.',
  inputSchema: z.object({ websiteId, segmentId }),
  annotations: REPLACE,
  async handler(input, { client }) {
    await client.deleteWebsiteSegment({
      websiteId: input.websiteId,
      segmentId: input.segmentId,
    });

    return { websiteId: input.websiteId, deleted: true, segmentId: input.segmentId };
  },
});
