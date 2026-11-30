// sessions-live FR-05: the items the person placed first, in their order, then those not placed yet, in their incoming order.
export function orderedBy<T>(items: readonly T[], idOf: (item: T) => string, order: readonly string[]): T[] {
  const rank = (item: T) => {
    const i = order.indexOf(idOf(item));
    return i === -1 ? order.length : i;
  };
  // Array sort is stable: the items of one rank keep their incoming order.
  return [...items].sort((a, b) => rank(a) - rank(b));
}

// sessions-live FR-05: the whole list's ids once `id` takes the place `to` (clamped to the list), so that every project
// shown is placed from the first move on.
export function movedTo(ids: readonly string[], id: string, to: number): string[] {
  const rest = ids.filter((other) => other !== id);
  if (rest.length === ids.length) return [...ids];
  const at = Math.max(0, Math.min(to, rest.length));
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}
