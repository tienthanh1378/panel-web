// Tasks: each task's ticks and options, drawn from the schema. A card is its
// title, its switch and one line of what it does until it is tapped; then it
// opens (view.open) to the description and the options.
//
// Until the PC says which tasks have a Lower Hall of their own (contract 6,
// settings.sections.lower.separate) the two halls are both drawn, a narrow
// screen showing the chosen one and a wide one both. From then on a task is
// one card for both halls - "All halls" - and gives Lower Hall a switch and
// options of its own only when its "Different for Lower Hall" is on.
//
// A Special task may be on a tab of its own after the halls' tabs (contract 13,
// schema.special_tabs: Attack, with Join rally fort): one card, for one
// character - no "All halls", no "Different for Lower Hall", no How often - and
// its switch may be an edit of its own (`switch`: set_rally).
import { esc } from "../format.js";
import { draftOf, drafted, targetKey } from "../edits.js";
import { control, groups } from "../fields.js";
import { EMPTY, dataOf, pick, plural, rejectedNotices, top } from "./parts.js";

const SPECIAL = "special";
const HIGH = "high";
const LOWER = "lower";

/** Whether the PC says, per task, if Lower Hall has its own config (contract 6). */
export function knowsSeparate(settings) {
  const flags = (((settings || {}).sections || {})[LOWER] || {}).separate;
  return flags !== null && typeof flags === "object" && !Array.isArray(flags);
}

/** The tab a Special task's card is on (contract 13), when this page draws it
 *  there: one of schema.special_tabs, with the one list for both halls. */
export function specialTabOf(schema, settings, task) {
  const named = Array.isArray(schema.special_tabs) ? schema.special_tabs : [];
  return knowsSeparate(settings) && task && task.tab === SPECIAL
    && named.some((t) => t && t.id === task.special_tab) ? task.special_tab : "";
}

/** The Tasks page's tabs: the halls', then those of the Special tasks that have one. */
function tabsOf(schema, settings) {
  const extra = (Array.isArray(schema.special_tabs) ? schema.special_tabs : []).filter((t) =>
    t && (schema.tasks || []).some((task) => specialTabOf(schema, settings, task) === t.id));
  return [...(schema.tabs || []), ...extra];
}

/** A group's fields as rows: a number marked `inline` (contract 13) goes on the
 *  row of the number before it - "From [08] h [00] min" - unless it has a
 *  prefix, which starts a row of its own. */
function rowsOf(fields) {
  const rows = [];
  for (const field of fields) {
    const last = rows[rows.length - 1];
    const before = last && last[last.length - 1];
    if (before && before.type === "number" && field.type === "number" && field.inline === true && !field.prefix)
      last.push(field);
    else rows.push([field]);
  }
  return rows;
}

const isOpen = (view, key) => Boolean(view.open instanceof Set && view.open.has(key));

/** The line a closed card shows: what the task does; the page cuts it to fit. */
const brief = (text, key) =>
  (text ? `<p class="brief" data-open="${esc(key)}">${esc(text)}</p>` : "");

const chevron = (key, open) =>
  `<button type="button" class="chev" data-open="${esc(key)}" aria-expanded="${open ? "true" : "false"}" `
  + `aria-label="${open ? "Hide" : "Show"} the details">${open ? "▾" : "▸"}</button>`;

/** The per-character pick of what to farm: a row for each character of the account. */
function perCharacter(store, schema, settings, canEdit, draw) {
  const words = schema.farm_resource;
  const people = Array.isArray(schema.characters) ? schema.characters : [];
  if (!words || !people.length) return "";
  const picks = settings.farm_resources || {};
  const choices = [["", words.none || ""], ...(words.choices || [])];
  const reloading = store.pending("reload");
  let html = `<h4>${esc(words.label)}</h4>`;
  if (words.help) html += `<p class="row-help">${esc(words.help)}</p>`;
  html += `<div class="chars">${people.map((c) => draw(
    { id: `char-${c.id}`, type: "choice", label: c.name, choices },
    typeof picks[c.id] === "string" ? picks[c.id] : "", "set_farm_resource", { character: c.id }, canEdit)).join("")}</div>`;
  html += `<p class="row-actions"><button type="button" class="link" data-reload${canEdit && !reloading ? "" : " disabled"}>`
    + `${reloading ? "Reloading characters" : "Reload characters"}</button></p>`;
  return html;
}

/** One section's cards for the chosen tab. `merged`: the cards of both halls
 *  in one (the section is then "high"). The Special section's are those of the
 *  Special page, or with `onTab` (a special tab's id) those of that tab. */
export function column(store, view, section, merged = false, onTab = "") {
  const schema = dataOf(store, "schema");
  // As this device shows it: with the changes made here, not saved yet.
  const settings = drafted(dataOf(store, "settings"), view.staged);
  if (!schema || !settings) return EMPTY;
  const canEdit = store.canEdit();
  const sections = settings.sections || {};
  const tabs = schema.tabs || [];
  const tab = tabs.some((t) => t.id === view.tab) ? view.tab : (tabs[0] && tabs[0].id);
  const tasks = (schema.tasks || []).filter((t) => t && (section === SPECIAL
    ? t.tab === SPECIAL && specialTabOf(schema, settings, t) === onTab : t.tab === tab));
  const sameOn = (merged || section === LOWER) && (sections[LOWER] || {}).same_as_high === true;
  const flags = (sections[LOWER] || {}).separate || {};
  // The halls' names are the PC's (schema.sections), not this page's.
  const named = (id, otherwise) => ((schema.sections || []).find((s) => s.id === id) || {}).label || otherwise;
  const first = named(HIGH, "First");
  const second = named(LOWER, "Second");
  const draw = (field, value, kind, args, enabled, idTag = "") =>
    control(field, value, {
      kind, args, pending: store.pending(targetKey(kind, args)), enabled, idTag,
      staged: draftOf(view, targetKey(kind, args)),
    });

  /** The options of a task for one section. */
  const options = (task, sec, label = "") => {
    const values = ((sections[sec] || {}).params || {})[task.id] || {};
    let body = label ? `<h4 class="half">${esc(label)}</h4>` : "";
    for (const group of groups(task.params || [])) {
      // A heading that only says its one field's label again is left out.
      const repeats = group.fields.length === 1 && group.fields[0].label === group.heading;
      if (group.heading && !repeats) body += `<h4>${esc(group.heading)}</h4>`;
      for (const row of rowsOf(group.fields)) {
        const cells = row.map((field) =>
          draw(row.length > 1 ? { ...field, help: "" } : field, values[field.id], "set_option",
               { section: sec, task: task.id, option: field.id },
               canEdit && (!field.depends_on || values[field.depends_on] === true)));
        // A row of numbers says its words once, under it.
        body += cells.length > 1
          ? `<div class="row-pair">${cells.join("")}</div>${row[0].help ? `<p class="row-help">${esc(row[0].help)}</p>` : ""}`
          : cells[0];
      }
    }
    return body;
  };

  let html = "";
  const sameCard = () => (schema.same_as_high
    ? `<div class="card same">${draw(
      { id: "same_as_high", type: "flag", label: schema.same_as_high.label, help: schema.same_as_high.help },
      (sections[LOWER] || {}).same_as_high === true, "set_same_as_high", {}, canEdit)}</div>` : "");
  if (merged ? section === HIGH : section === LOWER) html += sameCard();

  const features = [...new Set(tasks.map((t) => t.feature || ""))];
  for (const feature of features) {
    if (features.length > 1 && feature) html += `<h3 class="feature">${esc(feature)}</h3>`;
    for (const task of tasks.filter((t) => (t.feature || "") === feature)) {
      const ticks = (sections[section] || {}).tasks || {};
      const separate = merged && flags[task.id] === true;
      const key = merged ? `card:${task.id}` : `card:${section}:${task.id}`;
      const open = isOpen(view, key);
      const lowerTicks = (sections[LOWER] || {}).tasks || {};
      // The title row is the task's switch: for both halls, or for the first one
      // when Lower Hall has a row of its own under it.
      // Join rally fort's switch is set_rally's (contract 13 `switch`): on only
      // once its character is chosen, here or on the PC.
      const rally = task.switch === "set_rally" ? (settings.rally || {}) : null;
      const chosen = rally && (Boolean(rally.character)
        || Boolean((((sections[SPECIAL] || {}).params || {})[task.id] || {}).character));
      const on = rally ? rally.on === true : ticks[task.id] === true;
      let heads = rally
        ? draw({ id: task.id, type: "flag", label: task.label }, on, "set_rally", {}, canEdit && (on || chosen))
        : draw({ id: task.id, type: "flag", label: separate ? `${task.label} (${first})` : task.label },
               ticks[task.id] === true, "set_tick", { section, task: task.id }, canEdit && !(section === LOWER && sameOn));
      if (separate)
        heads += draw({ id: `${task.id}-lower`, type: "flag", label: "Lower Hall" },
                      lowerTicks[task.id] === true, "set_tick", { section: LOWER, task: task.id }, canEdit && !sameOn);
      let body = task.description ? `<p class="row-help">${esc(task.description)}</p>` : "";
      // The PC names a setting that lets a task offer this switch (shown_by);
      // until it is on only a task already set apart has it.
      const gate = schema.separate && schema.separate.shown_by;
      const offered = !gate || (settings.settings || {})[gate] === true || separate;
      if (merged && schema.separate && offered)
        body += draw({ id: `${task.id}-separate`, type: "flag", label: schema.separate.label, help: schema.separate.help },
                     separate, "set_separate", { task: task.id }, canEdit);
      body += merged
        ? (separate ? options(task, HIGH, first) + options(task, LOWER, second)
          : options(task, HIGH, "All halls"))
        : options(task, section);
      if (task.often && section !== SPECIAL)
        body += draw({ id: "often", type: "choice", label: "How often", choices: schema.often_choices || [] },
                     (settings.how_often || {})[task.id], "set_often", { task: task.id }, canEdit, section);
      const excluded = (task.excludes || []).map((id) => {
        const other = (schema.tasks || []).find((t) => t.id === id);
        return other ? other.label : id;
      });
      if (excluded.length) body += `<p class="row-help">Turns off ${esc(excluded.join(", "))} when on</p>`;
      if (merged && task.id === "farm") body += perCharacter(store, schema, settings, canEdit, draw);
      if (rally && !on && !chosen) body = `<p class="row-help">Choose its character to switch it on.</p>${body}`;
      html += `<article class="card task${on || (separate && lowerTicks[task.id] === true) ? "" : " task-off"}${open ? " open" : ""}">`
        + `<div class="task-head">${chevron(key, open)}<div class="task-switches">${heads}</div></div>`
        + `${brief(task.description, key)}<div class="task-body"${open ? "" : " hidden"}>${body}</div></article>`;
    }
  }
  return html || '<p class="empty">No tasks here</p>';
}

/** Join rally fort's switch (contract 8): its other options are the PC's,
 *  so only this - on or off, as its Save there does. */
function rallySwitch(store, schema, settings, view) {
  const rally = settings && settings.rally;
  if (!rally || typeof rally !== "object") return "";
  // Contract 13 lists the card itself, switch and all.
  if (schema && (schema.tasks || []).some((t) => t && t.switch === "set_rally")) return "";
  const who = rally.character ? `For ${rally.character}. ` : "Choose its character on the PC first. ";
  return `<div class="card same rally-task">${control(
    { id: "rally", type: "flag", label: "Join rally fort",
      help: `${who}Its other options are set on the PC.` },
    rally.on === true, { kind: "set_rally", args: {}, pending: store.pending(targetKey("set_rally", {})),
      staged: draftOf(view, targetKey("set_rally", {})),
      enabled: store.canEdit() && (rally.on === true || Boolean(rally.character)) })}</div>`;
}

export function render(store, view, now) {
  const schema = dataOf(store, "schema");
  const settings = drafted(dataOf(store, "settings"), view.staged);
  const waiting = store.state.edits.length;
  const merged = Boolean(schema && settings && knowsSeparate(settings));
  // Merged: one list for both halls, so no chip for the second.
  const sections = ((schema && schema.sections) || []).filter((s) => !merged || s.id !== LOWER)
    .map((s) => (merged && s.id === HIGH ? { ...s, label: "Hall tasks" } : s));
  const section = sections.some((s) => s.id === view.section) ? view.section : (sections[0] && sections[0].id);
  const sub = (waiting ? `<p class="top-sub">${plural(waiting, "change")} pending</p>` : "")
    + (sections.length ? `<div class="picks picks-top">${sections.map((s) =>
      pick("section", s.id, s.label, s.id === section)).join("")}</div>` : "");
  const header = top("Tasks", store, "settings", view, now, sub) + rejectedNotices(store)
    + rallySwitch(store, schema, settings, view);
  if (!schema || !settings) return header + EMPTY;

  if (section === SPECIAL)
    return `${header}<div class="columns"><section class="col on" data-col="${SPECIAL}">${column(store, view, SPECIAL)}</section></div>`;

  const tabs = tabsOf(schema, settings);
  const tab = tabs.some((t) => t.id === view.tab) ? view.tab : (tabs[0] && tabs[0].id);
  const chips = tabs.map((t) => pick("tab", t.id, t.label, t.id === tab)).join("");
  // A tab of Special tasks (Attack): their one card each, not the halls'.
  if (merged && (schema.tasks || []).some((t) => specialTabOf(schema, settings, t) === tab))
    return `${header}<div class="picks">${chips}</div><div class="columns"><section class="col on" data-col="${SPECIAL}">`
      + `${column(store, view, SPECIAL, false, tab)}</section></div>`;
  if (merged)
    return `${header}<div class="picks">${chips}</div><div class="columns"><section class="col on" data-col="${HIGH}">`
      + `${column(store, view, HIGH, true)}</section></div>`;
  const columns = sections.filter((s) => s.id !== SPECIAL).map((s) =>
    `<section class="col${s.id === section ? " on" : ""}" data-col="${esc(s.id)}"><h2>${esc(s.label)}</h2>`
    + `${column(store, view, s.id)}</section>`).join("");
  return `${header}<div class="picks">${chips}</div><div class="columns two">${columns}</div>`;
}
