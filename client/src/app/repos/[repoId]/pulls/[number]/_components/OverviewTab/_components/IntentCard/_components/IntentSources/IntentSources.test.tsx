/* IntentSources — collapsed "Sources (N)" disclosure; expanded rows are sorted
   used → truncated → not found → not fetched → error, each with its status and
   kind label, the ref (an auth-walled external URL stays visible), the char
   count only when > 0, and the resolver note. Nothing renders without sources. */
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { IntentSource } from "@devdigest/shared";
import brief from "../../../../../../../../../../../../messages/en/brief.json";
import { IntentSources } from "./IntentSources";

afterEach(cleanup);

const renderSources = (sources: IntentSource[]) =>
  render(
    <NextIntlClientProvider locale="en" messages={{ brief }}>
      <IntentSources sources={sources} />
    </NextIntlClientProvider>,
  );

const SOURCES: IntentSource[] = [
  { kind: "external_doc", ref: "https://docs.example.com/plan", status: "error", chars: 0, note: "fetch failed" },
  {
    kind: "external_doc",
    ref: "https://wiki.corp.example/spec",
    status: "not_fetched",
    chars: 0,
    note: "auth required (HTTP 403)",
  },
  { kind: "issue", ref: "#99", status: "not_found", chars: 0 },
  { kind: "repo_doc", ref: "specs/big.md", status: "truncated", chars: 12000, via: "clone" },
  { kind: "title", ref: "PR title", status: "used", chars: 1 },
];

describe("IntentSources", () => {
  it("expands to the sources sorted by status, with labels, refs, chars and notes", () => {
    renderSources(SOURCES);

    const toggle = screen.getByRole("button", { name: "Sources (5)" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.queryByText("#99")).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const list = screen.getByRole("list");
    expect(toggle).toHaveAttribute("aria-controls", list.id);

    const rows = within(list).getAllByRole("listitem");
    expect(rows.map((r) => within(r).getByText(/^(Used|Truncated|Not found|Not fetched|Error)$/).textContent)).toEqual([
      "Used",
      "Truncated",
      "Not found",
      "Not fetched",
      "Error",
    ]);

    const [used, truncated, notFound, notFetched, error] = rows as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
    expect(within(used).getByText("Title")).toBeInTheDocument();
    expect(within(used).getByText("1 char")).toBeInTheDocument();

    expect(within(truncated).getByText("Repo doc")).toBeInTheDocument();
    expect(within(truncated).getByText("specs/big.md")).toBeInTheDocument();
    expect(within(truncated).getByText("12,000 chars")).toBeInTheDocument();

    expect(within(notFound).getByText("Issue")).toBeInTheDocument();
    expect(within(notFound).getByText("#99")).toBeInTheDocument();
    // chars = 0 is not rendered (no "0 chars", no stray "0").
    expect(within(notFound).queryByText(/chars?$/)).not.toBeInTheDocument();
    expect(within(notFound).queryByText("0")).not.toBeInTheDocument();

    expect(within(notFetched).getByText("External doc")).toBeInTheDocument();
    expect(within(notFetched).getByText("https://wiki.corp.example/spec")).toBeInTheDocument();
    expect(within(notFetched).getByText("auth required (HTTP 403)")).toBeInTheDocument();

    expect(within(error).getByText("https://docs.example.com/plan")).toBeInTheDocument();
    expect(within(error).getByText("fetch failed")).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("renders nothing when there are no sources", () => {
    renderSources([]);
    expect(screen.queryByRole("button", { name: /Sources/ })).not.toBeInTheDocument();
  });
});
