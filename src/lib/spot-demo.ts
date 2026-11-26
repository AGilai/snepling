function comparable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(comparable);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, comparable(v)]));
  return value;
}

export function isUneditedDemoSpot(spot: object, demo: object | undefined): boolean {
  if (!demo) return false;
  return JSON.stringify(comparable(spot)) === JSON.stringify(comparable(demo));
}