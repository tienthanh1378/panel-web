// Home: where the PC is, and the run as the panel's Home has it - the dial
// and the bar of the cycle's progress, the count tiles, a card per character,
// the latest happenings.
import { esc, amount, duration, minutesLeft, clockTime, clockReading, setZone, wallClock } from "../format.js";
// contract 10: live.r4 (the R4 sweeps) and live.rally.off_at
// contract 11: live.rally.ap and use_ap (the Action Points gauge)
import { pcLine } from "../store.js";
import { EMPTY, dataOf, top } from "./parts.js";
import { control } from "../fields.js";
import { draftOf, drafted } from "../edits.js";

const WORD = { now: "Now", trouble: "Trouble", done: "Done", pending: "To come" };
const RESOURCES = [["food", "Food"], ["wood", "Wood"], ["stone", "Stone"], ["gold", "Gold"]];
// What the panel's Home shows before "Show all".
const EVENTS_SHOWN = 4;
// A running time longer than this means the PC's clock is not this device's.
const RUNNING_LONGEST = 6 * 3600;

const number = (value) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const word = (value, fallback) => (/^[a-z]+$/.test(String(value)) ? String(value) : fallback);
const hhmm = (clock) => String(clock || "").slice(0, 5);
const list = (value) => (Array.isArray(value) ? value : []);

/** The day's two counts (contract 9: `live.today`), or null for a PC that does
 *  not send them. A count whose day is older than yesterday - UTC, and zones
 *  differ, so a day's slack - is 0, not an old number. */
function dayCounts(today, now) {
  if (!today || typeof today !== "object") return null;
  const yesterday = new Date((now - 86400) * 1000).toISOString().slice(0, 10);
  const fresh = typeof today.day === "string" && today.day >= yesterday;
  return { returned: fresh ? number(today.r4_returned) : 0, lodes: fresh ? number(today.lodes_built) : 0 };
}

/** "HH:MM:SS" on the PC's clock -> seconds into its day, or null. */
function clockSeconds(clock) {
  const m = /^(\d\d):(\d\d)(?::(\d\d))?$/.exec(String(clock || ""));
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] || 0) : null;
}

/** Seconds from one clock reading to a later one, across midnight if need be. */
function between(from, to) {
  const a = clockSeconds(from);
  const b = clockSeconds(to);
  return a === null || b === null ? null : (b - a + 86400) % 86400;
}

/** The PC's clock at the moment its file was built: the user's zone
 *  (status.zone, contract 12), or this device's before a PC says. */
function clockOf(unixSeconds) {
  return wallClock(unixSeconds);
}

/** The words for a task: the schema's, the run's own, or its id. */
function labeller(schema) {
  const tasks = list(schema && schema.tasks);
  return (id, runs = []) => {
    const task = tasks.find((t) => t.id === id);
    const run = runs.find((r) => r.id === id);
    return task ? task.label : (run && run.label) || id;
  };
}

/** Home's order. Contract 2 gives it (`home_order`); a contract 1 file gets
 *  the same by the same rule: the one at work, the one next, the others
 *  latest started first, then those still to come in their order. */
function ordered(live) {
  const everyone = list(live.characters).map((who, i) => ({ who, i }));
  if (Array.isArray(live.home_order)) {
    const at = (name) => { const n = live.home_order.indexOf(name); return n < 0 ? Infinity : n; };
    return everyone.sort((a, b) => at(a.who.name) - at(b.who.name) || a.i - b.i).map(({ who }) => who);
  }
  const first = everyone.find(({ who }) => who.status === "now");
  const next = everyone.find(({ who }) => who.status === "pending");
  const rank = ({ who }) => (who === (first && first.who) ? 0 : who === (next && next.who) ? 1
    : who.status === "pending" ? 3 : 2);
  return everyone.sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? b.i - a.i : a.i - b.i))
    .map(({ who }) => who);
}

/** Row 1, right: "City Hall 25 · VIP 12 · 22.6M power", what is known of it.
 *  A file without those (contract 1) has only the reason it was run. */
function facts(who) {
  // A wide card has the status pill beside these, so there the words are cut
  // down (Hall 11 · VIP 3 · 315.8K); the long form is what a phone shows.
  const known = [
    number(who.hall) ? `<span class="long">City Hall</span><span class="short">Hall</span> ${number(who.hall)}` : "",
    number(who.vip) ? `VIP ${number(who.vip)}` : "",
    number(who.power) ? `${esc(amount(who.power))}<span class="long"> power</span>` : "",
  ].filter(Boolean);
  return (known.length ? known : [who.why].filter(Boolean).map(esc)).join(" · ");
}

/** Row 3: the status as one pill, in the status colour. */
function pill(who, ctx) {
  const runs = list(who.runs);
  const status = word(who.status, "pending");
  let kind = "wait";
  let text = "Waiting";
  if (status === "now") {
    if (ctx.running) {
      kind = "now";
      const doing = [...runs].reverse().find((r) => r.state === "running");
      const spent = between(who.started, ctx.clock);
      text = ["Running", doing && ctx.label(doing.id, runs),
        spent !== null && spent > 0 && spent <= RUNNING_LONGEST ? duration(spent) : ""]
        .filter(Boolean).join(" · ");
    } else {
      kind = "paused";
      text = "Paused";
    }
  } else if (status === "trouble") {
    kind = "trouble";
    const failed = [...runs].reverse().find((r) => r.state === "failed");
    text = failed ? `Problem · ${ctx.label(failed.id, runs)}` : "Problem";
  } else if (status === "done") {
    kind = "done";
    const took = between(who.started, who.finished);
    text = took === null ? "Done" : took < 30 ? "Done · <1 min" : `Done · ${Math.round(took / 60)} min`;
  } else if (ctx.next === who.name) {
    kind = "next";
    text = "Next";
  }
  return `<p class="who-pill pill-${kind}">${esc(text)}</p>`;
}

/** One line of the strip at the foot of a card, with a bar under it when it is
 *  known how far along it is (`fraction`, 0..1). */
function strip(kind, going) {
  const left = minutesLeft(going && going.left_minutes);
  const fraction = going && going.fraction;
  return `<div class="strip"><p><span class="strip-k">${kind}</span> · ${esc(going && going.text)}${left ? ` · ${left} left` : ""}</p>`
    + (typeof fraction === "number" && Number.isFinite(fraction)
      ? `<progress class="strip-bar" max="100" value="${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}"></progress>` : "")
    + "</div>";
}

/** What a card has going: research, and up to two buildings (15 Nov). */
function goings(who) {
  const out = [];
  if (who.research && typeof who.research === "object") out.push({ kind: "Research", slot: "r", going: who.research });
  list(who.upgrades).slice(0, 2).forEach((up, i) => out.push({ kind: "Upgrade", slot: `u${i}`, going: up }));
  return out;
}

/** One small circle with its picture in the middle - a book for research, a
 *  house for a building (15 Nov). Any of them opens all of the card's lines:
 *  what each is, the time left and a bar. */
function ring({ kind, going }, who, view) {
  const fraction = going && going.fraction;
  const known = typeof fraction === "number" && Number.isFinite(fraction);
  const percent = known ? Math.round(Math.min(1, Math.max(0, fraction)) * 100) : 0;
  const key = `ring:${who.name}`;
  const open = Boolean(view.open && view.open.has(key));
  const words = `${kind}: ${going && going.text}${known ? `, ${percent}%` : ""}`;
  const icon = kind === "Research"
    ? '<path d="M12 6.5v14M12 6.5 7 4.5 3 5v13.5l4-.5 5 2.5zM12 6.5l5-2 4 .5v13.5l-4-.5-5 2.5z"/>'
    : '<path d="M3 12 12 4l9 8M6 11v9h12v-9M10 20v-5h4v5"/>';
  return `<button type="button" class="pr-btn pr-${kind.toLowerCase()}${open ? " pr-open" : ""}" data-open="${esc(key)}" aria-expanded="${open}" `
    + `title="${esc(words)}" aria-label="${esc(words)}">`
    + '<svg class="pr" viewBox="0 0 40 40" aria-hidden="true">'
    + '<circle class="pr-track" cx="20" cy="20" r="16"/>'
    + (known ? `<circle class="pr-arc" cx="20" cy="20" r="16" pathLength="100" stroke-dasharray="${percent} 100" transform="rotate(-90 20 20)"/>` : "")
    + `<svg class="pr-ico" x="10" y="10" width="20" height="20" viewBox="0 0 24 24">${icon}</svg></svg></button>`;
}

/** The circles for the research and the buildings going up, to sit after the name. */
function rings(who, view) {
  const all = goings(who);
  return all.length ? `<span class="pr-mini">${all.map((g) => ring(g, who, view)).join("")}</span>` : "";
}

/** The full lines at the foot of the card - research and both buildings - while
 *  the circles are open. */
function strips(who, view) {
  if (!(view.open && view.open.has(`ring:${who.name}`))) return "";
  return goings(who).map(({ kind, going }) => strip(kind, going)).join("");
}

/** What the character should have going and has not (contract 7), in the
 *  warning colour. */
function missingLines(who) {
  const lines = list(who.missing).filter((line) => typeof line === "string" && line);
  return lines.length ? `<ul class="who-missing">${lines.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>` : "";
}

/** 0:07, 12:30, 1:02:03 - a countdown in seconds. */
export function leftText(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const two = (n) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

/** A countdown the page moves every second (app.js): `data-ends` is when it
 *  ends, on the PC's clock; it reads `after` once it has. */
const ticking = (ends, now, after = "") =>
  `<span class="tick" data-ends="${ends}" data-after="${esc(after)}">${ends - now > 0 ? leftText(ends - now) : esc(after)}</span>`;

const MARCH_WORDS = { walking: "Walking to the rally", returning: "Coming home", "in rally": "In the rally", out: "Out" };
// The small picture at the lower right of a march's circle, as the game's rail has it.
const MARCH_BADGE = {
  walking: '<path d="M9 4.5a1.5 1.5 0 1 0 0-.01M7 21l2-6 3 2v4M10 9l-3 3M10 9l4 3 3-1M10 9l2 5"/>',
  returning: '<path d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3"/>',
  "in rally": '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  out: '<circle cx="12" cy="12" r="3"/>',
};

function march(m, now) {
  const state = MARCH_BADGE[m.state] ? m.state : "out";
  const name = String(m.name || "Rally march");
  const words = state === "in rally" && m.detail ? String(m.detail) : MARCH_WORDS[state];
  const left = state === "in rally" && typeof m.ends === "number"
    ? ` · ${ticking(m.ends, now, "looking again")}${m.ends - now > 0 ? " left" : ""}` : "";
  return `<li class="rm rm-${state.replace(" ", "-")}"><span class="rm-face" aria-hidden="true">${esc(name.slice(0, 1))}`
    + `<svg class="rm-badge" viewBox="0 0 24 24">${MARCH_BADGE[state]}</svg></span>`
    + `<span class="rm-text"><b>${esc(name)}</b><small>${esc(words)}${left}</small></span></li>`;
}

// Under this share of the most, the AP gauge turns amber, as the panel's does.
const AP_LOW = 0.2;

/** The rally character's Action Points (contract 11): a gauge of left of max,
 *  "~" when counted down by each join since the game was last read. */
function apGauge(ap) {
  if (!ap || typeof ap !== "object") return "";
  const { left, max: most } = ap;
  if (!Number.isInteger(left) || !Number.isInteger(most) || most <= 0 || left < 0) return "";
  const shown = Math.min(left, most);
  const words = `${ap.counted ? "~" : ""}${left.toLocaleString("en-US")}/${most.toLocaleString("en-US")}`;
  const low = shown < most * AP_LOW ? " ap-low" : "";
  return `<div class="rally-ap${low}"><span class="ap-k" aria-hidden="true">AP</span>`
    + `<progress class="ap-bar" max="${most}" value="${shown}" aria-label="Action Points ${esc(words)}`
    + `${ap.counted ? ", counted since the last reading" : ""}"></progress>`
    + `<span class="ap-v">${esc(words)}</span></div>`;
}

/** Join rally fort (contract 8): on Home only while it is on, as the panel's
 *  own Home has it - what it is doing, each march out on a rally, and its
 *  switch (off from here; on from Tasks). */
function rallyCard(rally, store, now, view = {}) {
  if (!rally || typeof rally !== "object") return "";
  const until = typeof rally.until === "number" ? rally.until : null;
  const phase = String(rally.phase || "");
  let doing = esc(phase);
  if (until && until - now > 0) {
    if (phase === "Starting") doing = `Starting in ${ticking(until, now, "now")}`;
    else if (phase === "Looking for rallies") doing = `${esc(phase)} · next look ${ticking(until, now, "now")}`;
    else doing = `${esc(phase)} · ${ticking(until, now, "now")}`;
  }
  const marches = list(rally.marches).filter((m) => m && typeof m === "object");
  const facts = [
    list(rally.farming).length ? `Farming: ${list(rally.farming).map(String).join(", ")}` : "",
    number(rally.joined) ? `joined ${number(rally.joined)} this stretch` : "",
    rally.last ? `last: ${rally.last}` : "",
    `hours ${rally.hours || "any time"}`,
    number(rally.km) ? `within ${number(rally.km)} km` : "",
    rally.use_ap === true ? "AP items used when short" : "",
  ].filter(Boolean).map(esc).join(" · ");
  // When it switches itself off (contract 10), with the time left counting down.
  const offAt = typeof rally.off_at === "number" ? rally.off_at : null;
  const off = offAt && offAt - now > 0
    ? `<p class="rally-off">Turns itself off at ${esc(clockTime(offAt, now))} · ${ticking(offAt, now, "now")} left</p>` : "";
  const settings = drafted(dataOf(store, "settings"), view.staged) || {};
  const on = Boolean((settings.rally || {}).on);
  const toggle = control({ id: "rally", type: "flag", label: "On" }, on, {
    kind: "set_rally", args: {}, pending: store.pending("rally"), enabled: store.canEdit(),
    staged: draftOf(view, "rally") });
  return `<section class="card rally"><div class="rally-head"><span class="rally-flag" aria-hidden="true"></span>`
    + `<h2>Join rally fort</h2><span class="rally-who">${esc(rally.character)}</span>`
    + `<span class="rally-count">${marches.length}/${number(rally.max) || 1}</span></div>`
    + `<p class="rally-doing">${doing}</p>${apGauge(rally.ap)}`
    + (marches.length ? `<ul class="rally-marches">${marches.map((m) => march(m, now)).join("")}</ul>`
      : '<p class="rally-none">No march out on a rally - free to join</p>')
    + `<p class="rally-facts">${facts}</p>${off}<div class="rally-switch">${toggle}</div></section>`;
}

// What Home shows of the R4 sweeps before "Show all".
const SWEEPS_SHOWN = 3;

/** One R4 sweep (contract 10): when, who, how many went home, and the lines. */
function sweep(s, now) {
  const returned = list(s.returned).map(String);
  const failed = list(s.failed).map(String);
  const tags = [
    s.dry_run ? '<span class="r4-tag">dry run</span>' : "",
    s.blocked ? '<span class="r4-tag r4-tag-warn">list not read to its end</span>' : "",
  ].join("");
  const head = returned.length
    ? `${returned.length} returned` : failed.length ? "none returned" : "none full yet";
  const still = number(s.looked)
    ? `${number(s.building)} of ${number(s.looked)} still building`
      + (number(s.longest) > 0 ? ` · longest ${esc(duration(number(s.longest)))}` : "") : "";
  const lines = returned.map((line) => `<li class="r4-ok">${esc(line)}</li>`).join("")
    + failed.map((line) => `<li class="r4-fail">would not go: ${esc(line)}</li>`).join("");
  return `<li class="r4 r4-${returned.length ? "some" : "none"}${failed.length ? " r4-failed" : ""}">`
    + `<div class="r4-head"><time>${esc(clockTime(s.at, now))}</time> <b>${esc(s.character)}</b>`
    + ` <span class="r4-count">${head}</span>${tags}</div>`
    + (still ? `<small class="r4-still">${still}</small>` : "")
    + (lines ? `<ul class="r4-lines">${lines}</ul>` : "") + "</li>";
}

/** The R4 fortress sweeps of the last two days, newest first (contract 10),
 *  as the panel also posts them to Discord; nothing for a PC that sends none. */
function sweeps(live, view, now) {
  const all = list(live.r4).filter((s) => s && typeof s === "object" && typeof s.at === "number");
  if (!all.length) return "";
  const shown = view.open && view.open.has("more:r4") ? all : all.slice(0, SWEEPS_SHOWN);
  const sent = all.reduce((total, s) => total + list(s.returned).length, 0);
  // Open until folded (27 Nov: "Allow to collapse"); a tap on the head folds
  // it to its one line, and the device remembers (view.open "shut:r4").
  const open = !(view.open && view.open.has("shut:r4"));
  return `<section class="card r4s${open ? " r4s-open" : ""}">`
    + `<button type="button" class="r4s-head" data-open="shut:r4" aria-expanded="${open}">`
    + `<span class="r4s-icon" aria-hidden="true"></span>`
    + `<h2>R4 sweeps</h2><span class="r4s-sum">${sent} returned · last two days</span>`
    + `<span class="r4s-chev" aria-hidden="true"></span></button>`
    + (open ? `<ul class="r4-list">${shown.map((s) => sweep(s, now)).join("")}</ul>`
      + more(view, "r4", all.length, SWEEPS_SHOWN) : "") + "</section>";
}

function card(who, ctx) {
  const view = ctx.view;
  const status = word(who.status, "pending");
  const held = who.resources || {};
  const gained = who.gained || {};
  const resources = RESOURCES.map(([key, label]) =>
    `<li class="res res-${key}"><img class="res-ico" src="img/res-${key}.png" alt="${label}" width="16" height="16"><b>${esc(amount(held[key]))}</b>`
    + (number(gained[key]) > 0 ? `<small>+${esc(amount(gained[key]))}</small>` : "") + "</li>").join("");
  const known = facts(who);
  return `<article class="card who who-${status}"><div class="who-head">`
    + `<span class="who-name">${esc(who.name)}${rings(who, view)}</span>`
    + (known ? `<span class="who-facts">${known}</span>` : "")
    + pill(who, ctx)
    + `</div><ul class="who-res">${resources}</ul>`
    + missingLines(who)
    + strips(who, view)
    + "</article>";
}

/** "Show all N" / "Show less" for a list cut short; the page keeps which in view.open. */
function more(view, key, total, shown) {
  if (total <= shown) return "";
  const all = view.open && view.open.has(`more:${key}`);
  return `<button type="button" class="link more" data-open="more:${key}">${all ? "Show less" : `Show all ${total}`}</button>`;
}

/** Each task's last go at it, for the characters that have begun: what
 *  failed, then what found nothing to do. */
function needsLook(live) {
  const found = [];
  for (const who of list(live.characters)) {
    const last = new Map();
    for (const run of list(who.runs)) last.set(run.id, run);
    for (const run of last.values())
      if (run.state === "failed" || run.state === "nothing") found.push({ who, run });
  }
  return found.sort((a, b) => (a.run.state === "failed" ? 0 : 1) - (b.run.state === "failed" ? 0 : 1));
}

function needs(live, view, label) {
  const found = needsLook(live);
  const open = found.length > 0 && Boolean(view.open && view.open.has("more:needs"));
  const title = `Needs a look · ${found.length || "all clear"}`;
  // Closed it is its number and nothing else (15 Nov); a tap opens every line.
  const head = found.length
    ? `<button type="button" class="needs-head" data-open="more:needs" aria-expanded="${open}"><h2>${title}</h2><span class="needs-chev" aria-hidden="true"></span></button>`
    : `<h2>${title}</h2>`;
  const rows = open ? found.map(({ who, run }) => {
    const detail = String(run.detail || "");
    return `<li class="need need-${run.state === "failed" ? "failed" : "nothing"}"><b>${esc(who.name)}</b> `
      + `${esc(label(run.id, list(who.runs)))}${detail ? ` · ${esc(detail)}` : ""}</li>`;
  }).join("") : "";
  return `<section class="card needs${found.length ? "" : " needs-clear"}${open ? " needs-open" : ""}">${head}`
    + (rows ? `<ul>${rows}</ul>` : "") + "</section>";
}

/** The cycle's progress as the panel shows it: a dial with the number, and a
 *  bar with a dot for each character. Its numbers are set here; how it moves
 *  is the stylesheet's and motion.js's business. While a character is at work
 *  the bar's fill ends on that character's dot (the dots are spread evenly, so
 *  the dot of the one at index i of n is at (i + 0.5) / n), and a line under
 *  the bar says who and how far down the run they are. */
function progress(live, mode) {
  const part = Math.min(1, Math.max(0, number(live.progress)));
  const percent = Math.round(part * 100);
  const everyone = list(live.characters);
  const at = everyone.findIndex((who) => who && who.status === "now");
  const reach = at < 0 ? part : (at + 0.5) / everyone.length;
  const dots = everyone.map((who) =>
    `<li class="ms ms-${word(who && who.status, "pending")}" title="${esc(who && who.name)}"></li>`).join("");
  const dial = `<svg class="dial" viewBox="0 0 40 40" role="img" aria-label="${percent}%" data-progress="${part}">`
    + '<circle class="dial-track" cx="20" cy="20" r="15.9155"/>'
    + `<circle class="dial-ring" cx="20" cy="20" r="15.9155" pathLength="100" stroke-dasharray="${percent} 100" transform="rotate(-90 20 20)"/>`
    + `<text x="20" y="20" class="dial-text">${percent}%</text></svg>`;
  // While running the name is already in the header; stopped or waiting, the line keeps it.
  const where = at < 0 ? ""
    : `<p class="mbar-cap">${mode === "running" ? "" : `${esc(everyone[at].name)} · `}${at + 1} of ${everyone.length}</p>`;
  const bar = `<div class="mbar${mode === "running" ? " mbar-active" : ""}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}" data-progress="${reach}">`
    + '<div class="mbar-track"><div class="mbar-fill"></div></div>'
    + `<ol class="mbar-dots">${dots}</ol></div>${where}`;
  return { dial, bar };
}

/** "14:00 UTC (6:00 PST)" (28 Nov), a day in front small, the user's zone
 *  after it smaller. */
function when(unixSeconds, now) {
  const m = /^(?:(\w{3}) )?(\d\d:\d\d UTC)(?: \((.*)\))?$/.exec(clockTime(unixSeconds, now));
  if (!m) return "";
  return `${m[1] ? `<small class="next-day">${m[1]}</small> ` : ""}${m[2]}`
    + (m[3] ? ` <small class="next-zone">(${esc(m[3])})</small>` : "");
}

const countdown = (unixSeconds, now) => {
  const left = Math.ceil((unixSeconds - now) / 60);
  return left > 0 ? `in ${minutesLeft(left)}` : "due now";
};

/** The one thing in Home's header to look at: when the PC starts again, or,
 *  while it runs, who is at work. `line` is what the status line should say,
 *  short where the block says the rest. */
function focus(status, live, mode, now, fallback) {
  // The block carries the state too (15 Nov): its dot, and its label's words -
  // a line under it saying "Waiting" said the same thing twice. `line` is
  // empty when the block has said it.
  const block = (kind, label, value, sub) => `<div class="next next-${kind} pc-${mode}"><span class="next-k"><span class="dot"></span>${label}</span>`
    + `<b class="next-v">${value}</b>${sub ? `<span class="next-sub">${sub}</span>` : ""}</div>`;
  if (mode === "waiting" && typeof status.next_cycle_at === "number")
    return { html: block("waiting", "Waiting · next cycle", when(status.next_cycle_at, now), countdown(status.next_cycle_at, now)), line: "" };
  if (mode === "asleep" && typeof status.asleep_until === "number")
    return { html: block("asleep", "PC asleep · back at", when(status.asleep_until, now), countdown(status.asleep_until, now)), line: "" };
  const doing = list(live.characters).find((who) => who && who.status === "now");
  if (mode === "running" && doing) {
    const after = typeof live.next === "string" && live.next ? `Next: ${esc(live.next)}` : "";
    return { html: block("now", "Running now", esc(doing.name), after), line: "" };
  }
  return { html: "", line: fallback };
}

/** What all the characters hold, from each one's last reading, and what they
 *  gathered today. Gems are not on the cards, so not here either. */
function held(live, view) {
  const sum = (field) => Object.fromEntries(RESOURCES.map(([key]) =>
    [key, list(live.characters).reduce((total, who) => total + number(((who && who[field]) || {})[key]), 0)]));
  const have = sum("resources");
  const gained = sum("gained");
  if (!RESOURCES.some(([key]) => have[key] > 0)) return "";
  const tiles = RESOURCES.map(([key, label]) =>
    `<div class="tile tile-${key}"><img class="tile-ico" src="img/res-${key}.png" alt="${label}" width="22" height="22">`
    + `<b data-count="${have[key]}" data-as="amount">${esc(amount(have[key]))}</b>`
    + (gained[key] > 0 ? `<em class="tile-gain">+${esc(amount(gained[key]))}</em>` : "") + "</div>").join("");
  // The words behind the figures show when the "i" is tapped (a tooltip would not reach a phone).
  const open = Boolean(view.open && view.open.has("note:held"));
  return `<div class="held-head"><h2>Total resources</h2>`
    + `<button type="button" class="info${open ? " info-on" : ""}" data-open="note:held" aria-expanded="${open}" aria-label="About these totals">i</button></div>`
    + (open ? '<p class="held-note">All characters, as last read · green is gathered today</p>' : "")
    + `<div class="tiles tiles-sum tiles-held">${tiles}</div>`;
}

export function render(store, view, now) {
  // Every time on the page in UTC and the user's zone (contract 12).
  setZone(((store.state.files.status || {}).data || {}).zone);
  const live = dataOf(store, "live");
  const schema = dataOf(store, "schema");
  const { mode, text } = pcLine(store.state.files.status, now);
  const status = (store.state.files.status && store.state.files.status.data) || {};
  const line = (words) => `<p class="pc pc-${mode}"><span class="dot"></span>${esc(words)}</p>`;
  if (!live) return top("Home", store, "status", view, now, line(text)) + EMPTY;

  const totals = live.totals || {};
  const day = dayCounts(live.today, now);
  const { dial, bar } = progress(live, mode);
  const next = focus(status, live, mode, now, text);
  // How long the last finished cycle ran (contract 4), once the PC says it, in
  // minutes as the panel's own Home has it ("took 112 min").
  const ran = number(live.last_cycle_seconds);
  const last = ran > 0 ? ` · last run ${ran < 30 ? "&lt;1" : Math.round(ran / 60)} min` : "";
  const cycle = number(live.cycle)
    ? `<p class="top-sub">Cycle ${number(live.cycle)}${last}</p>` : "";
  const header = top("Home", store, "live", view, now,
    `${next.html}<div class="hero">${dial}<div class="hero-text">${next.line ? line(next.line) : ""}${cycle}</div></div>${bar}`);

  // [what it shows, its name, its colour, whether it is a plain number that can count up]
  const tiles = [
    [`${number(totals.characters_done)}/${number(totals.characters_total)}`, "Done", "characters", false],
    [number(totals.tasks_ok), "Tasks", "tasks", true],
    [number(totals.tasks_failed), "Failed", number(totals.tasks_failed) ? "failed" : "quiet", true],
    [number(totals.marches), "Marches", "marches", true],
    [number(totals.research), "Research", "research", true],
    [number(totals.upgrades), "Upgrades", "upgrades", true],
    // the day's, not the cycle's (contract 9); a PC that does not send them gets no tile
    ...(day ? [[day.returned, "Returned today", "returned", true], [day.lodes, "Lodes today", "lodes", true]] : []),
  ].map(([value, label, kind, counts]) =>
    `<div class="tile tile-${kind}"><b${counts ? ` data-count="${esc(value)}"` : ""}>${esc(value)}</b><span>${label}</span></div>`).join("");

  const label = labeller(schema);
  const ctx = {
    label, view, running: mode === "running", clock: clockOf(store.state.files.live.at),
    // contract 2 says who is next; a file of contract 1 does not
    next: typeof live.next === "string" ? live.next
      : (list(live.characters).find((who) => who.status === "pending") || {}).name,
  };
  const everyone = ordered(live).map((who) => card(who, ctx)).join("");

  const all = list(live.events);
  const shown = view.open && view.open.has("more:events") ? all : all.slice(0, EVENTS_SHOWN);
  const events = shown
    .map((e) => `<li class="ev ev-${word(e.kind, "info")}"><time>${esc(clockReading(hhmm(e.at), now))}</time> `
      + `<span class="ev-who">${esc(e.who)}</span> ${esc(e.text)}</li>`).join("");

  return header
    + rallyCard(live.rally, store, now, view)
    + `<div class="tiles tiles-home">${tiles}</div>`
    + held(live, view)
    + needs(live, view, label)
    + sweeps(live, view, now)
    + `<section class="cards">${everyone || EMPTY}</section>`
    + (events ? `<h2>Activity</h2><div class="card events"><ul>${events}</ul>${more(view, "events", all.length, EVENTS_SHOWN)}</div>` : "");
}
