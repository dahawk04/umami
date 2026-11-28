import { z } from 'zod';
import { toIso } from '../lib/dates';
import { McpToolError } from '../lib/errors';
import { defineTool } from '../lib/tool';

/**
 * Write tools for saved goals and funnels. They call the same API routes as the
 * dashboard, so the API key's user must be allowed to update the website.
 */

const websiteId = z.string().uuid().describe('Website ID from list_websites.');
const name = z.string().trim().min(1).max(200).describe('Display name, e.g. "Signup completed".');
const description = z
  .string()
  .max(500)
  .optional()
  .describe('Optional note shown in the dashboard.');

const target = {
  type: z
    .enum(['path', 'event'])
    .describe('"path" for a page path, "event" for a custom event name.'),
  value: z
    .string()
    .trim()
    .min(1)
    .describe(
      'The page path (e.g. "/pricing") or event name (e.g. "signup_completed"). * is a wildcard.',
    ),
};

const stepFilter = z.object({
  property: z
    .string()
    .trim()
    .min(1)
    .describe('Event data property sent with the event, e.g. "account_type".'),
  operator: z
    .enum(['eq', 'neq', 'c', 'dnc'])
    .describe('eq = equals, neq = not equals, c = contains, dnc = does not contain.'),
  value: z.string().describe('Value to compare against, e.g. "realtor".'),
});

const funnelSteps = z
  .array(
    z.object({
      ...target,
      filters: z
        .array(stepFilter)
        .max(10)
        .optional()
        .describe('Only count this step when the event data matches. Event steps only.'),
    }),
  )
  .min(2)
  .max(8)
  .describe('Ordered funnel steps, 2 to 8.');

const windowMinutes = z
  .number()
  .int()
  .positive()
  .max(60 * 24 * 30)
  .describe('Maximum minutes allowed between the first step and each later step.');

interface SavedReport {
  id?: string;
  name?: string;
  description?: string | null;
  type?: string;
  parameters?: unknown;
  createdAt?: string | null;
  updatedAt?: string | null;
}

function summarize(row: SavedReport | null | undefined) {
  return {
    id: row?.id ?? null,
    name: row?.name ?? null,
    description: row?.description || null,
    parameters: row?.parameters ?? null,
    createdAt: toIso(row?.createdAt),
    updatedAt: toIso(row?.updatedAt),
  };
}

function checkStepFilters(steps: z.infer<typeof funnelSteps>) {
  const bad = steps.findIndex(step => step.type === 'path' && step.filters?.length);
  if (bad >= 0) {
    throw new McpToolError(
      'invalid_input',
      `Step ${bad + 1} is a page path; filters only apply to event steps.`,
    );
  }
}

const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
// Update replaces the saved definition; delete removes it.
const REPLACE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true };

export const createGoal = defineTool({
  name: 'create_goal',
  title: 'Create a saved goal',
  description:
    'Saves a goal for a website: a page path or custom event that counts as a conversion, e.g. event ' +
    '"signup_completed". Call get_goals first so you do not create a duplicate. Changes the dashboard for ' +
    'everyone with access to the website. Requires a websiteId from list_websites.',
  inputSchema: z.object({ websiteId, name, description, ...target }),
  annotations: WRITE,
  async handler(input, { client }) {
    const row = (await client.createWebsiteGoal({
      websiteId: input.websiteId,
      name: input.name,
      description: input.description,
      parameters: { type: input.type, value: input.value },
    })) as SavedReport;

    return { websiteId: input.websiteId, created: true, goal: summarize(row) };
  },
});

export const updateGoal = defineTool({
  name: 'update_goal',
  title: 'Update a saved goal',
  description:
    'Replaces the name, description and target of a saved goal. Find the goalId with get_goals. ' +
    'Requires a websiteId from list_websites.',
  inputSchema: z.object({
    websiteId,
    goalId: z.string().uuid().describe('Goal ID from get_goals.'),
    name,
    description,
    ...target,
  }),
  annotations: REPLACE,
  async handler(input, { client }) {
    const row = (await client.updateWebsiteGoal({
      websiteId: input.websiteId,
      goalId: input.goalId,
      name: input.name,
      description: input.description,
      parameters: { type: input.type, value: input.value },
    })) as SavedReport;

    return { websiteId: input.websiteId, updated: true, goal: summarize(row) };
  },
});

export const deleteGoal = defineTool({
  name: 'delete_goal',
  title: 'Delete a saved goal',
  description:
    'Permanently deletes a saved goal. The underlying events are kept, only the saved definition is removed. ' +
    'Confirm with the user before calling. Find the goalId with get_goals.',
  inputSchema: z.object({
    websiteId,
    goalId: z.string().uuid().describe('Goal ID from get_goals.'),
  }),
  annotations: REPLACE,
  async handler(input, { client }) {
    await client.deleteWebsiteGoal({ websiteId: input.websiteId, goalId: input.goalId });

    return { websiteId: input.websiteId, deleted: true, goalId: input.goalId };
  },
});

export const createFunnel = defineTool({
  name: 'create_funnel',
  title: 'Create a saved funnel',
  description:
    'Saves a funnel for a website: 2 to 8 ordered steps (page paths or custom events) and a time window. ' +
    'Event steps can be filtered by event data, e.g. property "account_type" eq "realtor". Try the steps with ' +
    'run_funnel first, and call list_funnels so you do not create a duplicate. Requires a websiteId from list_websites.',
  inputSchema: z.object({
    websiteId,
    name,
    description,
    steps: funnelSteps,
    windowMinutes: windowMinutes.optional().describe('Minutes allowed between steps (default 60).'),
  }),
  annotations: WRITE,
  async handler(input, { client }) {
    checkStepFilters(input.steps);
    const row = (await client.createWebsiteFunnel({
      websiteId: input.websiteId,
      name: input.name,
      description: input.description,
      parameters: { steps: input.steps, window: input.windowMinutes ?? 60 },
    })) as SavedReport;

    return { websiteId: input.websiteId, created: true, funnel: summarize(row) };
  },
});

export const updateFunnel = defineTool({
  name: 'update_funnel',
  title: 'Update a saved funnel',
  description:
    'Replaces the name, description, steps and window of a saved funnel. Find the funnelId with list_funnels. ' +
    'Requires a websiteId from list_websites.',
  inputSchema: z.object({
    websiteId,
    funnelId: z.string().uuid().describe('Funnel ID from list_funnels.'),
    name,
    description,
    steps: funnelSteps,
    windowMinutes,
  }),
  annotations: REPLACE,
  async handler(input, { client }) {
    checkStepFilters(input.steps);
    const row = (await client.updateWebsiteFunnel({
      websiteId: input.websiteId,
      funnelId: input.funnelId,
      name: input.name,
      description: input.description,
      parameters: { steps: input.steps, window: input.windowMinutes },
    })) as SavedReport;

    return { websiteId: input.websiteId, updated: true, funnel: summarize(row) };
  },
});

export const deleteFunnel = defineTool({
  name: 'delete_funnel',
  title: 'Delete a saved funnel',
  description:
    'Permanently deletes a saved funnel. The underlying events are kept, only the saved definition is removed. ' +
    'Confirm with the user before calling. Find the funnelId with list_funnels.',
  inputSchema: z.object({
    websiteId,
    funnelId: z.string().uuid().describe('Funnel ID from list_funnels.'),
  }),
  annotations: REPLACE,
  async handler(input, { client }) {
    await client.deleteWebsiteFunnel({ websiteId: input.websiteId, funnelId: input.funnelId });

    return { websiteId: input.websiteId, deleted: true, funnelId: input.funnelId };
  },
});
