// How values read on a page. Everything here returns plain text; esc() is
// what makes text safe to put into an HTML string.

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Text, safe inside HTML and inside a quoted attribute. */
export function esc(text) {
  if (text === null || text === undefined) return "";
  return String(text).replace(/[&<>"']/g, (c) => ENTITIES[c]);
}

/** 44000000 -> "44.0M". Nothing, or zero, is a dash. */
export function amount(n) {
  if (typeof n !== "number" || !Number.isFinite(n) || n === 0) return "-";
  const size = Math.abs(n);
  if (size >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (size >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (size >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

/** 9660 -> "2h 41m". */
export function duration(seconds) {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return "-";
  const whole = Math.round(seconds);
  if (whole < 60) return `${whole}s`;
  const minutes = Math.round(whole / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

const two = (n) => String(n).padStart(2, "0");
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// The user's time zone (contract 12, status.zone): {abbr, offset, name}.
// Before a PC says, this device's own.
let zone = null;

/** The zone every time is said in, from the PC's status; null for this
 *  device's own. */
export function setZone(z) {
  const ok = z && typeof z === "object" && typeof z.offset === "number" && Number.isFinite(z.offset);
  zone = ok ? { abbr: typeof z.abbr === "string" ? z.abbr : "", offset: z.offset,
    name: typeof z.name === "string" && z.name ? z.name : null } : null;
}

/** "UTC-8", "UTC+5:30" from minutes. */
function offsetWords(minutes) {
  if (!minutes) return "UTC";
  const a = Math.abs(minutes);
  return `UTC${minutes < 0 ? "-" : "+"}${Math.floor(a / 60)}${a % 60 ? `:${two(a % 60)}` : ""}`;
}

/** The wall clock in the user's zone at a moment: {y, m, d, wd, h, mi, s, abbr}. */
function wall(ms) {
  if (zone && zone.name) {
    try {
      const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
        timeZone: zone.name, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
        weekday: "short", hour: "numeric", minute: "numeric", second: "numeric",
      }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
      return { y: +parts.year, m: +parts.month, d: +parts.day, wd: parts.weekday,
        h: +parts.hour % 24, mi: +parts.minute, s: +parts.second, abbr: zone.abbr };
    } catch { /* an unknown name: by its offset */ }
  }
  if (zone) {
    const t = new Date(ms + zone.offset * 60000);
    return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), wd: DAYS[t.getUTCDay()],
      h: t.getUTCHours(), mi: t.getUTCMinutes(), s: t.getUTCSeconds(), abbr: zone.abbr || offsetWords(zone.offset) };
  }
  const t = new Date(ms);
  return { y: t.getFullYear(), m: t.getMonth() + 1, d: t.getDate(), wd: DAYS[t.getDay()],
    h: t.getHours(), mi: t.getMinutes(), s: t.getSeconds(), abbr: offsetWords(-t.getTimezoneOffset()) };
}

const sameDate = (a, b) => a.y === b.y && a.m === b.m && a.d === b.d;

/** A moment in UTC and in the user's zone: "14:00 UTC (6:00 PST)", each half
 *  with its day in front when it is not today on its own clock
 *  ("Sat 01:00 UTC (Fri 17:00 PST)"). With the zone UTC itself, just
 *  "14:00 UTC". `seconds` adds them. */
export function clockTime(unixSeconds, now, seconds = false) {
  if (typeof unixSeconds !== "number" || !Number.isFinite(unixSeconds)) return "";
  const then = new Date(unixSeconds * 1000);
  const today = new Date(now * 1000);
  const sec = (s) => (seconds ? `:${two(s)}` : "");
  const utcDay = then.getUTCFullYear() === today.getUTCFullYear() && then.getUTCMonth() === today.getUTCMonth()
    && then.getUTCDate() === today.getUTCDate();
  const first = `${utcDay ? "" : `${DAYS[then.getUTCDay()]} `}${two(then.getUTCHours())}:${two(then.getUTCMinutes())}`
    + `${sec(then.getUTCSeconds())} UTC`;
  const mine = wall(then.getTime());
  if (mine.abbr === "UTC") return first;
  const here = sameDate(mine, wall(today.getTime())) ? "" : `${mine.wd} `;
  return `${first} (${here}${mine.h}:${two(mine.mi)}${sec(mine.s)} ${mine.abbr})`;
}

/** A reading of the PC's clock ("09:44:35", in the user's zone) as the latest
 *  such moment not after `now` (a minute's slack), in Unix seconds; null for
 *  anything else. */
export function readingAt(text, now) {
  const m = /^(\d\d):(\d\d)(?::(\d\d))?$/.exec(String(text || ""));
  if (!m) return null;
  const here = wall(now * 1000);
  const offset = zone ? zone.offset : -new Date(now * 1000).getTimezoneOffset();
  // Midnight of today in the zone, as UTC: now less the wall clock's time of day.
  const sinceMidnight = here.h * 3600 + here.mi * 60 + here.s;
  let at = now - sinceMidnight + (+m[1]) * 3600 + (+m[2]) * 60 + (m[3] ? +m[3] : 0);
  if (at > now + 60) at -= 86400;
  return Number.isFinite(offset) ? Math.round(at) : null;
}

/** "HH:MM:SS" on the user's clock at a moment - what the PC's clock read. */
export function wallClock(unixSeconds) {
  if (typeof unixSeconds !== "number" || !Number.isFinite(unixSeconds)) return null;
  const w = wall(unixSeconds * 1000);
  return `${two(w.h)}:${two(w.mi)}:${two(w.s)}`;
}

/** A reading of the PC's clock in UTC and the user's zone; the text as it is
 *  when it is no reading. */
export function clockReading(text, now, seconds = false) {
  const at = readingAt(text, now);
  return at === null ? String(text || "") : clockTime(at, now, seconds);
}

/** 358 -> "5h58m", 61 -> "1h01m", 45 -> "45m": minutes left, as the panel says them. */
export function minutesLeft(minutes) {
  if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes < 0) return "";
  const whole = Math.floor(minutes);
  return whole < 60 ? `${whole}m` : `${Math.floor(whole / 60)}h${two(whole % 60)}m`;
}

/** How long ago, as a reader says it: "just now", "2 min ago", "1h 05m ago", "3 d ago". */
export function ago(seconds) {
  if (typeof seconds !== "number" || !Number.isFinite(seconds)) return "";
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ${two(minutes % 60)}m ago`;
  return `${Math.floor(minutes / 1440)} d ago`;
}
