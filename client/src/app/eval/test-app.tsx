/* Providers and a fake API for the tests of the eval pages; not imported by the app. */
import React from "react";
import { vi } from "vitest";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { RepoProvider } from "@/lib/repo-context";
import agentMetrics from "../../../messages/en/agentMetrics.json";
import common from "../../../messages/en/common.json";
import evalMessages from "../../../messages/en/eval.json";
import evalCase from "../../../messages/en/evalCase.json";
import evalRuns from "../../../messages/en/evalRuns.json";
import shell from "../../../messages/en/shell.json";

type Answer = { status?: number; body: unknown; /** The answer comes after this. */ wait?: Promise<void> };

/** Routes by "METHOD /path"; anything else answers with an empty list. */
export function fakeApi() {
  const api = {
    routes: {} as Record<string, (url: URL) => Answer>,
    /** "METHOD /path?query body" of every request. */
    calls: [] as string[],
  };
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const method = init?.method ?? "GET";
    api.calls.push(`${method} ${url.pathname}${url.search}${init?.body ? ` ${String(init.body)}` : ""}`);
    const { status = 200, body, wait } = api.routes[`${method} ${url.pathname}`]?.(url) ?? { body: [] };
    await wait;
    return new Response(JSON.stringify(body), { status });
  });
  return api;
}

export function renderPage(ui: React.ReactElement): { client: QueryClient } {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider
        locale="en"
        messages={{ agentMetrics, common, eval: evalMessages, evalCase, evalRuns, shell }}
      >
        <RepoProvider>{ui}</RepoProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { client };
}
