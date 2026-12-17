export const PID_COOKIE = "ms_pid";

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  const match = header.split(/;\s*/).find((c) => c.startsWith(`${name}=`));
  if (!match) return null;
  try {
    return decodeURIComponent(match.slice(name.length + 1));
  } catch {
    return null;
  }
}

export function participantIdFromCookieHeader(header: string | null): number | null {
  const raw = readCookie(header, PID_COOKIE);
  if (raw === null) return null;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : null;
}
