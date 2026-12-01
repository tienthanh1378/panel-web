// An edit: one change to one thing, as contract/sync.md has it.

// The version a page writes, and the ones it can read: 2, 3 and 4 added fields
// to `live` only, so a page writes 2 and the PC takes it at 2, 3 or 4. 5 added
// a setting (Chosen characters) a page that does not know it just lists. 6 added
// each character's own farm resource, a task's "Different for Lower Hall" and
// reloading the characters, which a page that does not know them leaves alone
// (the PC refuses an edit to the second section for a task that follows the first).
// 7 added what each card is missing (`live` only). 8 added the rally card on
// Home and its switch (`set_rally`). 9 and 10 added to `live` only (the day's
// counts; the R4 sweeps and when the rally switches itself off). 13 listed Join
// rally fort's options on a tab of their own (special_tabs), edited with
// set_option; its switch is still set_rally.
export const CONTRACT = 2;
export const CONTRACTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
export const KINDS = ["set_setting", "set_often", "set_tick", "set_option", "set_same_as_high",
  "set_farm_resource", "set_separate", "reload_characters", "set_rally"];

/** The one thing an edit changes, as a string two edits can be compared by. */
export function targetKey(kind, args = {}) {
  switch (kind) {
    case "set_setting": return `setting:${args.id}`;
    case "set_often": return `often:${args.task}`;
    case "set_tick": return `tick:${args.section}:${args.task}`;
    case "set_option": return `option:${args.section}:${args.task}:${args.option}`;
    case "set_same_as_high": return "same_as_high";
    case "set_farm_resource": return `farm_resource:${args.character}`;
    case "set_separate": return `separate:${args.task}`;
    case "reload_characters": return "reload";
    case "set_rally": return "rally";
    default: throw new Error(`not a kind of edit: ${kind}`);
  }
}

/** What pc/settings.json holds for an edit's target; undefined if nothing. */
export function currentValue(settings, kind, args = {}) {
  const s = settings || {};
  const section = (s.sections || {})[args.section] || {};
  switch (kind) {
    case "set_setting": return (s.settings || {})[args.id];
    case "set_often": return (s.how_often || {})[args.task];
    case "set_tick": return (section.tasks || {})[args.task];
    case "set_option": return ((section.params || {})[args.task] || {})[args.option];
    case "set_same_as_high": return ((s.sections || {}).lower || {}).same_as_high;
    case "set_farm_resource": {
      const pick = (s.farm_resources || {})[args.character];
      return typeof pick === "string" ? pick : "";
    }
    case "set_separate": return (((s.sections || {}).lower || {}).separate || {})[args.task];
    case "set_rally": return (s.rally || {}).on;
    default: return undefined;
  }
}

/** pc/settings.json with `value` where an edit of kind/args puts it - a copy. */
export function withValue(settings, kind, args = {}, value) {
  const s = JSON.parse(JSON.stringify(settings || {}));
  const sec = (name) => {
    s.sections = s.sections || {};
    s.sections[name] = s.sections[name] || {};
    return s.sections[name];
  };
  switch (kind) {
    case "set_setting": (s.settings = s.settings || {})[args.id] = value; break;
    case "set_often": (s.how_often = s.how_often || {})[args.task] = value; break;
    case "set_tick": { const x = sec(args.section); (x.tasks = x.tasks || {})[args.task] = value; break; }
    case "set_option": {
      const x = sec(args.section);
      x.params = x.params || {};
      (x.params[args.task] = x.params[args.task] || {})[args.option] = value;
      break;
    }
    case "set_same_as_high": sec("lower").same_as_high = value; break;
    case "set_farm_resource": (s.farm_resources = s.farm_resources || {})[args.character] = value; break;
    case "set_separate": { const x = sec("lower"); (x.separate = x.separate || {})[args.task] = value; break; }
    case "set_rally": (s.rally = s.rally || {}).on = value; break;
    default: break;
  }
  return s;
}

/** A change made on this device and not saved yet (28 Nov: "allow me to
 *  change anything, then press Save"): {kind, args, value}, kept by target. */
export const isDraft = (d) => Boolean(d && typeof d === "object" && typeof d.kind === "string" && "value" in d);

/** pc/settings.json as this device shows it: with its drafts (a Map of
 *  targetKey -> draft) put in, so a switch's options follow the switch. */
export function drafted(settings, drafts) {
  if (!settings || !(drafts instanceof Map) || !drafts.size) return settings;
  let s = settings;
  for (const d of drafts.values()) if (isDraft(d)) s = withValue(s, d.kind, d.args, d.value);
  return s;
}

/** The draft value for a target, or undefined. */
export function draftOf(view, key) {
  const d = view && view.staged instanceof Map ? view.staged.get(key) : undefined;
  return isDraft(d) ? d.value : undefined;
}

/** The edit file for a change, carrying the value the page was showing. */
export function makeEdit(kind, args, settings, { id, now, device }) {
  if (!KINDS.includes(kind)) throw new Error(`not a kind of edit: ${kind}`);
  return {
    contract: CONTRACT,
    id,
    kind,
    args: { ...args, seen: currentValue(settings, kind, args) },
    created_at: now,
    device,
  };
}
