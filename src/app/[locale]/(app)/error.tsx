"use client";

import { PageError } from "@/components/shell/page-states";

/** `retry` asks the server for the page again. The raw error is never shown. */
export default function AppError({ retry }: { retry: () => void }) {
  return <PageError onRetry={retry} />;
}
