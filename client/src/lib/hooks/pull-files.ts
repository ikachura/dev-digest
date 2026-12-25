/* hooks/pull-files.ts — keeps what the open PR page knows about the changed files up
   to date (SPEC-03 AC-8, AC-32): the stored files follow the stored head commit, and
   the file groups follow the stored files. */
"use client";

import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { pullKeys, type usePullDetail } from "./core";
import { smartDiffKeys } from "./smart-diff";

/**
 * Keeps the PR's stored files at its stored head commit. The PR list, which the
 * open page polls, stores a new head but no files; only GET /pulls/:id stores the
 * files. So a head that the page has not read the detail for is read once: also
 * when GitHub answers with a still newer head, or when the read fails.
 * `filesPending` is true from the very render that brings such a head.
 */
export function useFilesOfStoredHead(
  prId: string | null,
  storedHead: string | null,
  { data: pr, isFetching, refetch }: ReturnType<typeof usePullDetail>,
): { filesPending: boolean } {
  const qc = useQueryClient();
  // A read left from an earlier visit may have started before this head was stored.
  const [leftover] = useState(
    () => prId != null && qc.isFetching({ queryKey: pullKeys.detail(prId), exact: true }) > 0,
  );
  const [read, setRead] = useState<{ prId: string; head: string } | null>(null);
  const known = prId != null && storedHead != null && (read?.prId !== prId || read.head !== storedHead);
  // On opening: the page has just started a read itself, or the cached detail has this head.
  const covered =
    known && read?.prId !== prId && (isFetching ? !leftover : pr?.head_sha === storedHead);
  if (covered) setRead({ prId, head: storedHead });
  const due = known && !covered && pr != null;

  useEffect(() => {
    // One after the other: the server replaces the stored files in every read.
    if (!due || isFetching || prId == null || storedHead == null) return;
    void refetch({ cancelRefetch: false });
    setRead({ prId, head: storedHead });
  }, [due, isFetching, prId, storedHead, refetch]);

  return { filesPending: isFetching || due };
}

/**
 * The file groups of Files changed are made on the server from the stored files, so
 * every read of the PR detail makes them old. Returns false until they are asked for
 * again: a target of the page address must not be judged against the old ones.
 */
export function useGroupsFollowFiles(prId: string | null, detailUpdatedAt: number): boolean {
  const qc = useQueryClient();
  const [followed, setFollowed] = useState(detailUpdatedAt);
  useEffect(() => {
    if (prId == null || followed === detailUpdatedAt) return;
    let active = true;
    const filter = { queryKey: smartDiffKeys.detail(prId), exact: true };
    void (async () => {
      // A request that is on its way may have read the old files. Not on the first
      // load: the tab, and its request, came after it.
      if (followed !== 0) await qc.cancelQueries(filter);
      void qc.invalidateQueries(filter);
      if (active) setFollowed(detailUpdatedAt);
    })();
    return () => {
      active = false;
    };
  }, [qc, prId, followed, detailUpdatedAt]);
  return followed === detailUpdatedAt;
}
