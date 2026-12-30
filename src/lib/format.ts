export function formatIDR(value: number): string {
  const rounded = Math.round(value);
  const abs = Math.abs(rounded).toLocaleString("id-ID");
  return rounded < 0 ? `-Rp${abs}` : `Rp${abs}`;
}

export function formatIDRNumber(value: number): string {
  return Math.abs(Math.round(value)).toLocaleString("id-ID");
}

export function formatShortDate(value: string): string {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(date);
}

export function formatCount(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
