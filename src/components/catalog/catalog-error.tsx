"use client";

import { catchError, type ErrorInfo } from "next/error";

import { PageError } from "@/components/shell/page-states";

// The home page isn't inside (app), so that error page doesn't cover it. A
// redirect to sign in passes through, and the raw error is never shown.
function CatalogFailed(_props: object, { retry }: ErrorInfo) {
  return <PageError onRetry={retry} />;
}

export const CatalogErrorBoundary = catchError(CatalogFailed);
