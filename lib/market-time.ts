/** NSE session times in IST: pre-open 9:00–9:15, normal 9:15–15:30, Mon–Fri. Holidays are not modelled. */
export const OPEN_MIN = 9 * 60 + 15;
export const CLOSE_MIN = 15 * 60 + 30;
export const PREOPEN_MIN = 9 * 60;

export function istParts(d = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      hour12: false,
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  const hour = Number(p.hour) % 24;
  return {
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday),
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour,
    minute: Number(p.minute),
    second: Number(p.second),
    mins: hour * 60 + Number(p.minute),
  };
}

export function marketState(d = new Date()) {
  const t = istParts(d);
  const weekend = t.weekday === 0 || t.weekday === 6;
  let phase = "Closed";
  if (!weekend && t.mins >= PREOPEN_MIN && t.mins < OPEN_MIN) phase = "Pre-open";
  else if (!weekend && t.mins >= OPEN_MIN && t.mins < CLOSE_MIN) phase = "Open";
  const open = phase === "Open";
  let elapsedFrac = 1;
  if (!weekend && t.mins < OPEN_MIN) elapsedFrac = 1; // before open: compare with the last full day
  else if (open) elapsedFrac = Math.min(1, Math.max(0.03, (t.mins - OPEN_MIN) / (CLOSE_MIN - OPEN_MIN)));
  return { open, phase, elapsedFrac };
}
