/**
 * Three-way merge of two edits of the same record.
 *
 * base   = the version both sides started from (last server-confirmed copy)
 * local  = this device's edit
 * remote = the server's current copy (another device's edit)
 *
 * Per top-level field: changed on one side only → take that side; changed on
 * both to the same value → fine; changed on both to different values → a real
 * conflict: the server's value is kept (it is already visible to everyone
 * else) and the field is reported so the user can re-apply their value.
 */
export interface MergeResult<T> {
  merged: T;
  conflicts: string[];
  /** True if the merged copy differs from the server and must be pushed. */
  needsPush: boolean;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function merge3<T extends Record<string, unknown>>(base: T | null, local: T, remote: T): MergeResult<T> {
  const merged = { ...remote } as Record<string, unknown>;
  const conflicts: string[] = [];
  const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);
  for (const k of keys) {
    const l = local[k];
    const r = remote[k];
    if (same(l, r)) continue;
    if (base === null) {
      // No common ancestor (both sides created the record): server wins.
      conflicts.push(k);
      continue;
    }
    const b = base[k];
    const localChanged = !same(l, b);
    const remoteChanged = !same(r, b);
    if (localChanged && !remoteChanged) merged[k] = l;
    else if (localChanged && remoteChanged) conflicts.push(k);
  }
  return { merged: merged as T, conflicts, needsPush: !same(merged, remote) };
}
