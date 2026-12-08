/* Root route error boundary — catches render/runtime errors in any page below the
   root layout (which keeps its providers, so next-intl works here). Errors thrown
   by the root layout itself go to global-error.tsx instead.
   Deliberately NOT wrapped in <AppShell>: if the shell is what threw, re-rendering
   it here would throw again and escalate to global-error. */
"use client";

import { RouteError } from "./_components/RouteError";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <RouteError error={error} reset={reset} />;
}
