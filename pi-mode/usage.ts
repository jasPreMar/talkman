// How much of a model's limit is used, as the service that answers says it in a reply's headers. Services
// name their limits differently, so nothing here knows a service: a header whose name ends in "utilization"
// is a share used, and a header with "remaining" in its name, beside the same name with "limit" in its
// place, is what is left of a limit. Of several limits, the one nearest to being used up is the one told.

const share = (value: number): number => Math.min(1, Math.max(0, value));

/** The share used, from 0 (none) to 1 (all of it), or null when the headers say nothing of a limit. */
export function usedOf(headers: Record<string, string>): number | null {
  const said = new Map<string, number>();
  for (const [name, value] of Object.entries(headers)) {
    const number = Number(String(value).trim());
    if (String(value).trim() !== "" && Number.isFinite(number)) said.set(name.toLowerCase(), number);
  }
  const found: number[] = [];
  for (const [name, value] of said) {
    // Said outright: as a share of one, or in hundredths when it is over one.
    if (name.endsWith("utilization")) found.push(share(value > 1 ? value / 100 : value));
    if (!name.includes("remaining")) continue;
    const limit = said.get(name.replace("remaining", "limit"));
    if (limit !== undefined && limit > 0) found.push(share(1 - value / limit));
  }
  return found.length ? Math.round(Math.max(...found) * 1000) / 1000 : null;
}
