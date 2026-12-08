/* CreateAgentModal — nothing is created until "Create agent"; required fields
   gate the button; after creating the modal closes with a toast (no redirect). */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import agents from "../../../../../messages/en/agents.json";
import { ToastProvider } from "../../../../lib/toast";
import { CreateAgentModal } from "./CreateAgentModal";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup() {
  const posts: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/providers/openai/models"))
        return new Response(JSON.stringify([{ id: "gpt-4.1" }, { id: "gpt-4o-mini" }]), { status: 200 });
      if (url.endsWith("/providers/openrouter/models"))
        return new Response(
          JSON.stringify([{ id: "deepseek/deepseek-v4-flash", pricing: { promptPerM: 0.14, completionPerM: 0.28 } }]),
          { status: 200 },
        );
      if (url.includes("/providers/")) return new Response(JSON.stringify([]), { status: 200 });
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      posts.push(body);
      return new Response(JSON.stringify({ id: "ag9", ...body }), { status: 201 });
    }),
  );
  const onClose = vi.fn();
  const onCreated = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={{ agents }}>
        <ToastProvider>
          <CreateAgentModal onClose={onClose} onCreated={onCreated} />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { posts, onClose, onCreated };
}

const createBtn = () => screen.getByRole("button", { name: "Create agent" });

describe("CreateAgentModal", () => {
  it("needs a name before creating and says so; nothing is posted", () => {
    const { posts } = setup();
    expect(createBtn()).toBeDisabled();
    expect(screen.getByText("Fill in: Name")).toBeInTheDocument();
    expect(posts).toEqual([]);
  });

  it("loads models for the provider; switching the provider clears the model", async () => {
    setup();
    // openai list loaded → the default model is one of its options
    fireEvent.click(await screen.findByText("gpt-4.1"));
    expect(await screen.findByText("gpt-4o-mini")).toBeInTheDocument();
    fireEvent.click(screen.getByText("gpt-4o-mini"));

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "openrouter" } });
    expect(screen.getByText("Fill in: Name, Model")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Search models…"));
    fireEvent.click(await screen.findByText(/deepseek\/deepseek-v4-flash — \$0\.140/));
    expect(screen.getByText("Fill in: Name")).toBeInTheDocument();
  });

  it("creates with the typed fields, closes, toasts and does not navigate", async () => {
    const { posts, onClose, onCreated } = setup();
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "  API Contract Reviewer " } });
    fireEvent.change(screen.getByRole("textbox", { name: "Description" }), { target: { value: "Breaking changes" } });
    fireEvent.click(createBtn());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(posts.find((p) => p !== undefined)).toMatchObject({
      name: "API Contract Reviewer",
      description: "Breaking changes",
      provider: "openai",
      model: "gpt-4.1",
    });
    expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: "ag9" }));
    expect(await screen.findByText("Agent “API Contract Reviewer” created")).toBeInTheDocument();
  });
});
