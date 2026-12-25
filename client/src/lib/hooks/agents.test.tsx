/* Skill saves and Refresh vs the documents of an agent — real QueryClient and hooks,
   `fetch` answered by hand so the order of the replies is under control. */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { DocumentAttachments } from "@devdigest/shared";
import { useDeleteAgent, useSetAgentSkills } from "./agents";
import {
  contextKeys,
  useContextDocument,
  useDocumentAttachments,
  useProjectContext,
  useRefreshContext,
  useSetDocuments,
} from "./project-context";
import { useUpdateSkill } from "./skills";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const AGENT = { kind: "agent", id: "ag1" } as const;

const reply = (attached: string[], inherited: string[]): DocumentAttachments => {
  const doc = (path: string) => ({ path, type: "specs", size: 1, status: "ok" as const, tokens: 1, suspicious: false });
  return {
    repo_id: "r1",
    attached: attached.map(doc),
    inherited: inherited.map((p) => ({ ...doc(p), via_skill: { id: "s1", name: "s1" } })),
    total_tokens: attached.length + inherited.length,
    token_limit: 20000,
    over_limit: [],
  };
};

function setup() {
  const calls: { name: string; answer: (body: unknown, status?: number) => void }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (url: string, init?: RequestInit) =>
        new Promise<Response>((resolve) =>
          calls.push({
            name: `${init?.method ?? "GET"} ${url.replace(/^https?:\/\/[^/]+/, "")}`,
            answer: (body, status = 200) => resolve(new Response(JSON.stringify(body), { status })),
          }),
        ),
    ),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  /** The n-th request (0-based) whose name starts with `name`, once it was sent. */
  const request = (name: string, n = 0) =>
    waitFor(() => {
      const found = calls.filter((c) => c.name.startsWith(name))[n];
      if (!found) throw new Error(`no request ${name} #${n}`);
      return found;
    });
  return { qc, wrapper, calls, request };
}

const GET_DOCS = "GET /agents/ag1/documents";
const POST_SKILLS = "POST /agents/ag1/skills";
const PUT_DOCS = "PUT /agents/ag1/documents";

describe("documents after a skill change or a refresh", () => {
  it.each(["before", "after"])(
    "refetches inherited documents when the racing first read is answered %s the skill save",
    async (when) => {
      const { wrapper, request } = setup();
      const { result } = renderHook(
        () => ({ save: useSetAgentSkills("ag1"), docs: useDocumentAttachments(AGENT, "r1") }),
        { wrapper },
      );
      act(() => result.current.save.mutate(["s2", "s1"]));
      const post = await request(POST_SKILLS);
      const stale = await request(GET_DOCS);
      if (when === "before") {
        stale.answer(reply([], ["specs/old.md"]));
        await waitFor(() => expect(result.current.docs.data?.inherited[0]?.path).toBe("specs/old.md"));
      }
      post.answer([]);
      const fresh = await request(GET_DOCS, 1);
      stale.answer(reply([], ["specs/old.md"]));
      fresh.answer(reply([], ["specs/new.md"]));
      await waitFor(() => expect(result.current.docs.data?.inherited[0]?.path).toBe("specs/new.md"));
    },
  );

  it("keeps an optimistic list while it is being saved and refetches after the save", async () => {
    const { wrapper, request, calls } = setup();
    const { result } = renderHook(
      () => ({
        skills: useSetAgentSkills("ag1"),
        docs: useDocumentAttachments(AGENT, "r1"),
        set: useSetDocuments(AGENT, "r1"),
      }),
      { wrapper },
    );
    (await request(GET_DOCS)).answer(reply([], ["specs/old.md"]));
    await waitFor(() => expect(result.current.docs.data).toBeDefined());

    act(() => result.current.set.mutate(["docs/a.md"]));
    const put = await request(PUT_DOCS);
    act(() => result.current.skills.mutate(["s2"]));
    (await request(POST_SKILLS)).answer([]);
    await waitFor(() => expect(result.current.skills.isSuccess).toBe(true));
    expect(calls.filter((c) => c.name.startsWith(GET_DOCS))).toHaveLength(1);
    expect(result.current.docs.data?.attached.map((d) => d.path)).toEqual(["docs/a.md"]);

    put.answer(reply(["docs/a.md"], ["specs/old.md"])); // computed before the skill save
    (await request(GET_DOCS, 1)).answer(reply(["docs/a.md"], ["specs/new.md"]));
    await waitFor(() => expect(result.current.docs.data?.inherited[0]?.path).toBe("specs/new.md"));
    expect(result.current.docs.data?.attached.map((d) => d.path)).toEqual(["docs/a.md"]);
  });

  it("covers every repo of that agent only; a skill edit covers every agent", async () => {
    const { qc, wrapper, request } = setup();
    const other = { kind: "agent", id: "ag2" } as const;
    const skill = { kind: "skill", id: "s1" } as const;
    const keys = {
      r1: contextKeys.attachments(AGENT, "r1"),
      r2: contextKeys.attachments(AGENT, "r2"),
      other: contextKeys.attachments(other, "r1"),
      skill: contextKeys.attachments(skill, "r1"),
    };
    Object.values(keys).forEach((k) => qc.setQueryData(k, reply([], [])));
    const stale = () =>
      Object.entries(keys).flatMap(([name, k]) => (qc.getQueryState(k)?.isInvalidated ? [name] : []));

    const { result } = renderHook(() => ({ save: useSetAgentSkills("ag1"), edit: useUpdateSkill() }), { wrapper });
    act(() => result.current.save.mutate(["s1"]));
    (await request(POST_SKILLS)).answer([]);
    await waitFor(() => expect(stale()).toEqual(["r1", "r2"]));

    act(() => result.current.edit.mutate({ id: "s1", patch: { enabled: false } }));
    (await request("PUT /skills/s1")).answer({ id: "s1" });
    await waitFor(() => expect(stale()).toEqual(["r1", "r2", "other"]));
  });

  it("refetches the opened document (\"Used by N agents\") after a skill save and an agent delete", async () => {
    const { wrapper, request } = setup();
    const { result } = renderHook(
      () => ({ save: useSetAgentSkills("ag1"), del: useDeleteAgent(), doc: useContextDocument("r1", "specs/a.md") }),
      { wrapper },
    );
    const GET_DOC = "GET /repos/r1/context/document";
    (await request(GET_DOC)).answer({ used_by_agents: 1 });
    act(() => result.current.save.mutate(["s1"]));
    (await request(POST_SKILLS)).answer([]);
    (await request(GET_DOC, 1)).answer({ used_by_agents: 2 });
    await waitFor(() => expect(result.current.doc.data?.used_by_agents).toBe(2));

    act(() => result.current.del.mutate("ag1"));
    (await request("DELETE /agents/ag1")).answer({ ok: true });
    (await request(GET_DOC, 2)).answer({ used_by_agents: 1 });
    await waitFor(() => expect(result.current.doc.data?.used_by_agents).toBe(1));
  });

  it.each([
    ["a Refresh", "POST /repos/r1/context/refresh", { repo_id: "r1", documents: [] }],
    ["a save of documents", PUT_DOCS, reply(["specs/a.md"], [])],
  ])("drops the first load of a document that was on its way when %s ended", async (_name, change, answer) => {
    const { wrapper, request } = setup();
    const { result } = renderHook(
      () => ({
        refresh: useRefreshContext("r1"),
        set: useSetDocuments(AGENT, "r1"),
        doc: useContextDocument("r1", "specs/a.md"),
      }),
      { wrapper },
    );
    const GET_DOC = "GET /repos/r1/context/document";
    const stale = await request(GET_DOC);
    act(() => (change === PUT_DOCS ? result.current.set.mutate(["specs/a.md"]) : result.current.refresh.refresh()));
    (await request(change)).answer(answer);
    const fresh = await request(GET_DOC, 1);
    stale.answer({ content: "old" });
    fresh.answer({ content: "new" });
    await waitFor(() => expect(result.current.doc.data?.content).toBe("new"));
  });

  it("finds a clone that was made while the page was open, and reads the attachments again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { wrapper, request, calls } = setup();
      const { result } = renderHook(
        () => ({ list: useProjectContext("r1"), docs: useDocumentAttachments(AGENT, "r1") }),
        { wrapper },
      );
      const lists = () => calls.filter((c) => c.name === "GET /repos/r1/context").length;
      (await request("GET /repos/r1/context")).answer({ has_clone: false, documents: [] });
      (await request(GET_DOCS)).answer(reply([], []));
      await waitFor(() => expect(result.current.list.data?.has_clone).toBe(false));
      await act(() => vi.advanceTimersByTimeAsync(5_000));
      (await request("GET /repos/r1/context", 1)).answer({ error: { code: "x", message: "down" } }, 500);
      await waitFor(() => expect(result.current.list.isError).toBe(true));
      await act(() => vi.advanceTimersByTimeAsync(30_000));
      expect(lists()).toBe(2); // asks less often after an error
      await act(() => vi.advanceTimersByTimeAsync(31_000));
      (await request("GET /repos/r1/context", 2)).answer({ has_clone: true, documents: [] });
      (await request(GET_DOCS, 1)).answer(reply(["specs/a.md"], []));
      await waitFor(() => expect(result.current.docs.data?.attached).toHaveLength(1));
      await act(() => vi.advanceTimersByTimeAsync(20_000));
      expect(lists()).toBe(3); // no more polling
    } finally {
      vi.useRealTimers();
    }
  });

  it("a Refresh that ends during a document save does not bring the old list back", async () => {
    const { wrapper, request, calls } = setup();
    const { result } = renderHook(
      () => ({
        refresh: useRefreshContext("r1"),
        docs: useDocumentAttachments(AGENT, "r1"),
        set: useSetDocuments(AGENT, "r1"),
      }),
      { wrapper },
    );
    (await request(GET_DOCS)).answer(reply([], []));
    await waitFor(() => expect(result.current.docs.data).toBeDefined());

    act(() => result.current.set.mutate(["docs/a.md"]));
    const put = await request(PUT_DOCS);
    act(() => result.current.refresh.refresh());
    (await request("POST /repos/r1/context/refresh")).answer({ repo_id: "r1", documents: [] });
    await waitFor(() => expect(result.current.refresh.isRefreshing).toBe(false));
    expect(calls.filter((c) => c.name.startsWith(GET_DOCS))).toHaveLength(1);
    expect(result.current.docs.data?.attached.map((d) => d.path)).toEqual(["docs/a.md"]);

    put.answer(reply(["docs/a.md"], []));
    (await request(GET_DOCS, 1)).answer(reply(["docs/a.md"], ["specs/new.md"]));
    await waitFor(() => expect(result.current.docs.data?.inherited).toHaveLength(1));
  });
});
