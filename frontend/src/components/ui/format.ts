export function formatNumber(value: number | undefined): string {
  return value === undefined ? "0" : new Intl.NumberFormat("id-ID").format(value);
}

export function formatPi(value: string | undefined): string {
  if (!value) return "0.000000";
  const normalized = value.trim();
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return normalized;
  const [whole = "0", fraction = ""] = normalized.split(".");
  return `${whole}.${fraction.padEnd(6, "0").slice(0, 6)}`;
}
