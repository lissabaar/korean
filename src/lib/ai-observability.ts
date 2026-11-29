import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { PostHog } from "posthog-node";

const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
const host = process.env.NEXT_PUBLIC_POSTHOG_HOST;

/** Shared server client for the provider wrappers. */
export const aiObservabilityPosthog =
  token && host
    ? new PostHog(token, {
        host,
        privacyMode: false,
        flushAt: 1,
        flushInterval: 0,
        requestTimeout: 2000,
        fetchRetryCount: 0,
      })
    : undefined;

if (!aiObservabilityPosthog && process.env.NODE_ENV !== "production") {
  const missingVariable = token ? "NEXT_PUBLIC_POSTHOG_HOST" : "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN";
  console.warn(
    `${missingVariable} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missingVariable} is configured`,
  );
}

interface AiObservabilityContext {
  distinctId: string;
  traceId: string;
  operation: string;
}

const context = new AsyncLocalStorage<AiObservabilityContext>();
const processSessionId = `app-process-${randomUUID()}`;

/** Properties supported by PostHog's Anthropic and Gemini wrappers. */
export function aiObservabilityCallOptions() {
  const current = context.getStore();
  if (!aiObservabilityPosthog || !current) return {};
  return {
    posthogDistinctId: current.distinctId,
    posthogTraceId: current.traceId,
    posthogProperties: {
      $ai_session_id: processSessionId,
      ai_operation: current.operation,
    },
  };
}

/**
 * Keep every model call started by one HTTP request in the same trace. The app
 * has no multi-turn conversation entity, so one running app process is its AI
 * session. Flushing is bounded and never changes the route's outcome.
 */
export async function withAiObservabilityContext<T>(
  distinctId: string,
  operation: string,
  work: () => Promise<T>,
): Promise<T> {
  return context.run(
    { distinctId, traceId: randomUUID(), operation },
    async () => {
      try {
        return await work();
      } finally {
        await aiObservabilityPosthog?.flush().catch(() => {});
      }
    },
  );
}
