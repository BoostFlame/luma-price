"use client";

import { PageError } from "@/components/shell/page-states";

/**
 * Next.js's `retry` runs `router.refresh()` and `reset()` in one transition, so
 * the server is asked for the page again. The raw error is never shown.
 */
export default function AppError({ retry }: { retry: () => void }) {
  return <PageError onRetry={retry} />;
}
