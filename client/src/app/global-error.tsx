/* Last-resort error boundary — replaces the ROOT LAYOUT when the layout itself
   throws (e.g. loading i18n messages fails). It renders its own <html>/<body>
   OUTSIDE every provider: no NextIntlClientProvider, no QueryClient, no theme.
   So the copy here is a deliberate static English fallback (next-intl cannot be
   used), and the UI uses plain elements + inline styles with hard fallbacks for
   the design tokens, instead of @devdigest/ui primitives. */
"use client";

import "./globals.css";

const styles = {
  main: {
    minHeight: "100vh",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    padding: 24,
    textAlign: "center",
    background: "var(--bg-primary, #0a0a0a)",
    color: "var(--text-primary, #ededed)",
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
  title: { fontSize: 18, fontWeight: 700, margin: 0 },
  body: { fontSize: 14, maxWidth: 420, lineHeight: 1.5, margin: 0, opacity: 0.8 },
  digest: { fontSize: 12, fontFamily: "monospace", margin: 0, opacity: 0.6 },
  button: {
    marginTop: 12,
    padding: "7px 13px",
    fontSize: 13,
    fontWeight: 500,
    borderRadius: 6,
    border: "1px solid var(--border, #2a2a2a)",
    background: "var(--bg-elevated, #1c1c1c)",
    color: "inherit",
    cursor: "pointer",
  },
} satisfies Record<string, React.CSSProperties>;

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en" data-theme="dark">
      <body>
        <main role="alert" style={styles.main}>
          <h1 style={styles.title}>DevDigest hit an unexpected error</h1>
          <p style={styles.body}>
            The app could not render. Try again — if it keeps happening, reload the page or
            check that the API is running.
          </p>
          {error.digest && <p style={styles.digest}>Error reference: {error.digest}</p>}
          <button type="button" style={styles.button} onClick={() => reset()}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
