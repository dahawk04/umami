import { z } from 'zod';
import { isoTimestamp, parseDateRange, toIso } from '../lib/dates';
import { clamp, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, pageInfo } from '../lib/limits';
import { defineTool } from '../lib/tool';

interface AnnotationRow {
  id?: string;
  date?: string | null;
  allDay?: boolean;
  note?: string;
  createdAt?: string | null;
}

export const getAnnotations = defineTool({
  name: 'get_annotations',
  title: 'Get annotations',
  description:
    'Lists the dated notes a team has added to a website\'s timeline, such as "launched v2", "ran newsletter campaign" ' +
    'or "outage". Use these to explain spikes or dips you see in get_website_traffic. Optionally restrict to a date ' +
    'range or search the note text. Results are paginated. Requires a websiteId from list_websites.',
  inputSchema: z.object({
    websiteId: z.string().uuid().describe('Website ID from list_websites.'),
    startAt: isoTimestamp.optional().describe('Only annotations on or after this date.'),
    endAt: isoTimestamp
      .optional()
      .describe('Only annotations on or before this date. Defaults to now when startAt is set.'),
    search: z.string().optional().describe('Free-text search of the note.'),
    page: z.number().int().positive().optional().describe('Page number, starting at 1.'),
    pageSize: z
      .number()
      .int()
      .positive()
      .max(MAX_PAGE_SIZE)
      .optional()
      .describe(`Results per page (default ${DEFAULT_PAGE_SIZE}, max ${MAX_PAGE_SIZE}).`),
  }),
  async handler(input, { client }) {
    const range = input.startAt
      ? parseDateRange({ startAt: input.startAt, endAt: input.endAt })
      : null;
    const result = (await client.getWebsiteAnnotations({
      websiteId: input.websiteId,
      ...(range ? { startAt: range.startAt, endAt: range.endAt } : {}),
      search: input.search,
      page: input.page ?? 1,
      pageSize: clamp(input.pageSize, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE),
    })) as { data?: AnnotationRow[]; count?: number; page?: number; pageSize?: number };

    return {
      websiteId: input.websiteId,
      ...(range
        ? {
            range: {
              startAt: new Date(range.startAt).toISOString(),
              endAt: new Date(range.endAt).toISOString(),
            },
          }
        : {}),
      annotations: (result?.data ?? []).map(row => ({
        id: row.id,
        date: toIso(row.date),
        allDay: row.allDay ?? true,
        note: row.note ?? '',
        createdAt: toIso(row.createdAt),
      })),
      ...pageInfo(result ?? {}),
    };
  },
});

/*
 * Write tools for annotations. They call the same API routes as the dashboard, so the caller
 * must be allowed to update the website.
 */

const websiteId = z.string().uuid().describe('Website ID from list_websites.');
const annotationId = z.string().uuid().describe('Annotation ID from get_annotations.');
const annotationFields = {
  date: z
    .string()
    .regex(
      /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/,
      'Use a date such as "2026-11-28" or an ISO 8601 date-time.',
    )
    .describe('The day (e.g. "2026-11-28") or ISO 8601 date-time the note marks.'),
  note: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .describe('What happened, e.g. "Shipped realtor signup tracking". At most 500 characters.'),
  allDay: z
    .boolean()
    .optional()
    .describe('Mark the whole day (default) or, when false, the exact time in date.'),
};

function summarizeAnnotation(row: AnnotationRow | null | undefined) {
  return {
    id: row?.id ?? null,
    date: toIso(row?.date),
    allDay: row?.allDay ?? true,
    note: row?.note ?? '',
    createdAt: toIso(row?.createdAt),
  };
}

const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
const REPLACE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true };

export const createAnnotation = defineTool({
  name: 'create_annotation',
  title: 'Create an annotation',
  description:
    'Adds a dated note to a website\'s timeline, such as "shipped v2", "launched email campaign" or "outage", so ' +
    'later spikes and dips can be explained. Call get_annotations first so you do not add a duplicate. Changes the ' +
    'dashboard for everyone with access to the website. Requires a websiteId from list_websites.',
  inputSchema: z.object({ websiteId, ...annotationFields }),
  annotations: WRITE,
  async handler(input, { client }) {
    const row = (await client.createWebsiteAnnotation({
      websiteId: input.websiteId,
      date: input.date,
      note: input.note,
      allDay: input.allDay ?? true,
    })) as AnnotationRow;

    return { websiteId: input.websiteId, created: true, annotation: summarizeAnnotation(row) };
  },
});

export const updateAnnotation = defineTool({
  name: 'update_annotation',
  title: 'Update an annotation',
  description:
    'Replaces the date and note of an annotation. Find the annotationId with get_annotations. ' +
    'Requires a websiteId from list_websites.',
  inputSchema: z.object({ websiteId, annotationId, ...annotationFields }),
  annotations: REPLACE,
  async handler(input, { client }) {
    const row = (await client.updateWebsiteAnnotation({
      websiteId: input.websiteId,
      annotationId: input.annotationId,
      date: input.date,
      note: input.note,
      allDay: input.allDay ?? true,
    })) as AnnotationRow;

    return { websiteId: input.websiteId, updated: true, annotation: summarizeAnnotation(row) };
  },
});

export const deleteAnnotation = defineTool({
  name: 'delete_annotation',
  title: 'Delete an annotation',
  description:
    'Permanently deletes an annotation from a website\'s timeline. Confirm with the user before calling. ' +
    'Find the annotationId with get_annotations.',
  inputSchema: z.object({ websiteId, annotationId }),
  annotations: REPLACE,
  async handler(input, { client }) {
    await client.deleteWebsiteAnnotation({
      websiteId: input.websiteId,
      annotationId: input.annotationId,
    });

    return { websiteId: input.websiteId, deleted: true, annotationId: input.annotationId };
  },
});
