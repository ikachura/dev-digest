/** Where to go once agent `deletedId` is gone: the agent after it in the list,
 *  else the one before it; null when it was the only one. */
export function neighbourAfterDelete(ids: readonly string[], deletedId: string): string | null {
  const i = ids.indexOf(deletedId);
  if (i === -1) return ids[0] ?? null;
  return ids[i + 1] ?? ids[i - 1] ?? null;
}
