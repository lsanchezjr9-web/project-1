export const APP = 'project-1';
export const SCHEMA = 1;
export const MAX_PRIORITIES = 3;

/* ---------- Fechas: siempre 'YYYY-MM-DD' en hora local ---------- */
const pad = n => String(n).padStart(2, '0');
export const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// Mediodía: evita errores en los cambios de hora de verano e invierno.
export const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
export const addMonths = (s, n) => { const d = toDate(s); return iso(new Date(d.getFullYear(), d.getMonth() + n, 1, 12)); };
export const diffDays = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);
export const weekday = s => (toDate(s).getDay() + 6) % 7; // 0 = lunes
export const monday = s => addDays(s, -weekday(s));
export const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(toDate(s)) === s;
export const isTime = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const toMin = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
export const fromMin = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

/* ---------- Utilidades ---------- */
export const uid = () => crypto.randomUUID();
export const key = (id, d) => `${id}|${d}`;
const clean = (v, max = 120) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const int = (v, min, max, def) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= min && n <= max ? n : def;
};

export const emptyState = today => ({
  v: SCHEMA, startDate: today, acts: [], cats: [], goals: [],
  done: {}, steps: {}, prio: {}, energy: {}, moved: {}
});

/* ---------- Actividades y repeticiones ---------- */
export function makeAct(f) {
  const repeat = ['daily', 'weekly'].includes(f.repeat) ? f.repeat : 'none';
  let days = [];
  if (repeat === 'weekly') {
    days = [...new Set((f.days || []).map(Number))].filter(n => Number.isInteger(n) && n >= 0 && n <= 6).sort();
    if (!days.length) days = [weekday(f.date)];
  }
  let anchor = f.date; // Primera semana real: fija la fase de «cada N semanas».
  if (repeat === 'weekly') while (!days.includes(weekday(anchor))) anchor = addDays(anchor, 1);
  return {
    id: uid(), title: clean(f.title), date: f.date, time: isTime(f.time) ? f.time : null,
    dur: int(f.dur, 5, 1440, 30), repeat, days, every: repeat === 'weekly' ? int(f.every, 1, 4, 1) : 1,
    until: repeat !== 'none' && isDate(f.until) && f.until >= f.date ? f.until : null,
    anchor, catId: f.catId || null, goalId: f.goalId || null,
    steps: [...new Set((f.steps || []).map(x => clean(x)).filter(Boolean))].slice(0, 30),
    ex: [], pauses: []
  };
}

export function occurs(a, d) {
  if (d < a.date || (a.until && d > a.until) || a.ex.includes(d)) return false;
  if (a.repeat === 'none') return d === a.date;
  if (a.pauses.some(p => d >= p.from && (!p.to || d < p.to))) return false;
  if (a.repeat === 'daily') return true;
  if (!a.days.includes(weekday(d))) return false;
  return a.every === 1 || (diffDays(monday(a.anchor), monday(d)) / 7) % a.every === 0;
}

// Una actividad completada sigue en su día aunque luego cambie la serie.
const planned = (s, d) => s.acts.filter(a => occurs(a, d) || s.done[key(a.id, d)]);
export const occurrences = (s, d) => planned(s, d).sort((a, b) =>
  (a.time || '').localeCompare(b.time || '') || a.title.localeCompare(b.title, 'es'));

export function addAct(s, f) { const a = makeAct(f); s.acts.push(a); return a; }

function dropKeys(s, id, d) {
  delete s.done[key(id, d)];
  delete s.steps[key(id, d)];
  if (s.prio[d]) {
    s.prio[d] = s.prio[d].filter(x => x !== id);
    if (!s.prio[d].length) delete s.prio[d];
  }
}

function rekey(s, id, from, newId, to, today) {
  const done = s.done[key(id, from)], steps = s.steps[key(id, from)], prio = s.prio[from]?.includes(id);
  dropKeys(s, id, from);
  if (done && to <= today) s.done[key(newId, to)] = done;
  if (steps) s.steps[key(newId, to)] = steps;
  if (prio && (s.prio[to]?.length || 0) < MAX_PRIORITIES) (s.prio[to] ||= []).push(newId);
}

function datesOf(s, id) {
  const out = new Set();
  for (const map of [s.done, s.steps])
    for (const k of Object.keys(map)) if (k.startsWith(`${id}|`)) out.add(k.slice(id.length + 1));
  for (const [d, ids] of Object.entries(s.prio)) if (ids.includes(id)) out.add(d);
  return [...out];
}

function prune(s, a) {
  if (Object.keys(s.done).some(k => k.startsWith(`${a.id}|`))) return;
  for (let d = a.date; a.until && d <= a.until; d = addDays(d, 1)) if (occurs(a, d)) return;
  datesOf(s, a.id).forEach(d => dropKeys(s, a.id, d));
  s.acts = s.acts.filter(x => x !== a);
}

// scope: 'one' = solo ese día; 'future' = ese día y los siguientes.
export function editAct(s, id, occ, f, scope, today) {
  const i = s.acts.findIndex(a => a.id === id), a = s.acts[i];
  if (!a) return null;
  if (a.repeat === 'none') {
    const next = { ...makeAct(f), id };
    s.acts[i] = next;
    if (f.date !== occ) rekey(s, id, occ, id, f.date, today);
    return next;
  }
  if (scope === 'one') {
    const single = makeAct({ ...f, repeat: 'none' });
    a.ex.push(occ);
    s.acts.push(single);
    rekey(s, id, occ, single.id, single.date, today);
    return single;
  }
  const next = makeAct({ ...f, date: f.date < occ ? occ : f.date });
  const sameRule = next.repeat === a.repeat && next.every === a.every && String(next.days) === String(a.days);
  if (sameRule) next.anchor = a.anchor;
  next.ex = a.ex.filter(d => d >= occ);
  next.pauses = a.pauses.map(p => ({ ...p }));
  if (occ <= a.date) { next.id = id; s.acts[i] = next; return next; }
  a.until = addDays(occ, -1);
  s.acts.push(next);
  datesOf(s, id).filter(d => d >= occ).forEach(d => rekey(s, id, d, next.id, d, today));
  prune(s, a);
  return next;
}

export function removeAct(s, id, occ, scope) {
  const a = s.acts.find(x => x.id === id);
  if (!a) return;
  if (a.repeat === 'none') {
    datesOf(s, id).forEach(d => dropKeys(s, id, d));
    s.acts = s.acts.filter(x => x !== a);
  } else if (scope === 'one') {
    a.ex.push(occ);
    dropKeys(s, id, occ);
  } else {
    a.until = addDays(occ, -1); // Lo ya completado permanece en el historial.
    prune(s, a);
  }
}

export const isPaused = a => a.pauses.some(p => !p.to);
export function togglePause(s, id, today) {
  const a = s.acts.find(x => x.id === id), open = a.pauses.find(p => !p.to);
  if (!open) a.pauses.push({ from: s.done[key(id, today)] ? addDays(today, 1) : today, to: null });
  else if (open.from >= today) a.pauses = a.pauses.filter(p => p !== open);
  else open.to = today;
}

/* ---------- Completado, pasos y prioridades ---------- */
export function toggleDone(s, id, d, at) {
  const k = key(id, d);
  if (s.done[k]) delete s.done[k]; else s.done[k] = at;
  return Boolean(s.done[k]);
}

export function toggleStep(s, id, d, step, at) {
  const a = s.acts.find(x => x.id === id), k = key(id, d);
  const cur = new Set(s.done[k] ? a.steps : s.steps[k] || []);
  if (!cur.delete(step)) cur.add(step);
  s.steps[k] = a.steps.filter(x => cur.has(x));
  if (s.steps[k].length === a.steps.length) s.done[k] ||= at; else delete s.done[k];
}

export const priorities = (s, d) =>
  (s.prio[d] || []).filter(id => s.acts.some(a => a.id === id && (occurs(a, d) || s.done[key(id, d)])));

export function setPriority(s, id, d, on) {
  const cur = priorities(s, d).filter(x => x !== id);
  if (on && cur.length >= MAX_PRIORITIES) return false;
  if (on) cur.push(id);
  if (cur.length) s.prio[d] = cur; else delete s.prio[d];
  return true;
}

/* ---------- Replanificación ---------- */
export const overdue = (s, today) => s.acts.filter(a => a.repeat === 'none' && a.date < today &&
  a.date >= s.startDate && a.date >= addDays(today, -7) && !s.done[key(a.id, a.date)]);

export function moveAct(s, id, to, today) {
  const a = s.acts.find(x => x.id === id), from = a.date;
  // El día pasado conserva constancia de que esa actividad estaba prevista.
  if (from < today) s.moved[from] = (s.moved[from] || 0) + 1;
  rekey(s, id, from, id, to, today);
  a.date = a.anchor = to;
}

/* ---------- Estadísticas ---------- */
export function dayStats(s, d) {
  if (d < s.startDate) return { planned: 0, done: 0, pct: null };
  const list = planned(s, d), total = list.length + (s.moved[d] || 0);
  const done = list.filter(a => s.done[key(a.id, d)]).length;
  if (!total) return { planned: 0, done: 0, pct: null };
  return { planned: total, done, pct: done === total ? 100 : Math.min(99, Math.round(done / total * 100)) };
}

// Media de días cerrados: hoy se excluye porque aún está en curso.
export function average(s, from, to, today) {
  let sum = 0, n = 0;
  const last = to < today ? to : addDays(today, -1);
  for (let d = from > s.startDate ? from : s.startDate; d <= last; d = addDays(d, 1)) {
    const { pct } = dayStats(s, d);
    if (pct !== null) { sum += pct; n++; }
  }
  return n ? Math.round(sum / n) : null;
}

export function streak(s, today) {
  let n = 0;
  for (let d = today; d >= s.startDate; d = addDays(d, -1)) {
    const { pct } = dayStats(s, d);
    if (pct === 100) n++;
    else if (pct !== null && d !== today) break;
  }
  return n;
}

export function series(s, period, today, nowMin) {
  if (period === 'dia') {
    const total = dayStats(s, today).planned;
    if (!total) return [];
    const times = occurrences(s, today).map(a => s.done[key(a.id, today)]).filter(Boolean)
      .map(t => { const x = new Date(t); return Math.min(nowMin, x.getHours() * 60 + x.getMinutes()); }).sort((a, b) => a - b);
    const map = new Map([[0, 0]]);
    times.forEach((m, i) => map.set(m, (i + 1) / total * 100));
    map.set(nowMin, times.length / total * 100);
    return [...map].map(([m, y]) => ({ x: m / 1440, y }));
  }
  if (period === 'ano') return Array.from({ length: 12 }, (_, i) => {
    const d = addMonths(today, i - 11);
    return { x: i / 11, d, y: average(s, d, addDays(addMonths(d, 1), -1), today) };
  });
  const n = period === 'mes' ? 30 : 7;
  return Array.from({ length: n }, (_, i) => {
    const d = addDays(today, i - n + 1);
    return { x: i / (n - 1), d, y: dayStats(s, d).pct };
  });
}

export function goalProgress(s, g) {
  let value = g.value;
  if (g.mode === 'acts') {
    const ids = new Set(s.acts.filter(a => a.goalId === g.id).map(a => a.id));
    value = Object.keys(s.done).filter(k => ids.has(k.split('|')[0])).length;
  }
  return { value, pct: g.target ? Math.min(100, Math.floor(value / g.target * 100)) : null };
}

/* ---------- Reinicio ---------- */
export function resetProgress(s, start, today) {
  s.acts = s.acts.filter(a => a.repeat === 'none' ? a.date >= today : !a.until || a.until >= start);
  s.acts.forEach(a => { if (a.repeat !== 'none' && a.date < start) a.date = start; });
  s.goals.forEach(g => { g.value = 0; });
  Object.assign(s, { startDate: start, done: {}, steps: {}, prio: {}, energy: {}, moved: {} });
}

/* ---------- Validación de copias ---------- */
export const wrap = state => ({ app: APP, exportedAt: new Date().toISOString(), state });

export function makeGoal(g) {
  const num = v => Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.min(Number(v), 1e12) : 0;
  return {
    id: g.id || uid(), name: clean(g.name), mode: g.mode === 'manual' ? 'manual' : 'acts',
    target: num(g.target) || null, value: num(g.value), unit: clean(g.unit, 20), due: isDate(g.due) ? g.due : null
  };
}

export function validate(raw) {
  const bad = what => new Error(`Copia no válida: ${what}.`);
  const r = raw?.app === APP ? raw.state : null;
  if (!r || typeof r !== 'object') throw new Error('Este archivo no es una copia de PROJECT 1%.');
  if (r.v !== SCHEMA) throw new Error('La copia pertenece a una versión no compatible.');
  if (!isDate(r.startDate)) throw bad('fecha de inicio');
  const okId = x => typeof x === 'string' && /^[\w-]{1,64}$/.test(x);
  const list = (name, fn) => {
    if (!Array.isArray(r[name]) || r[name].length > 20000) throw bad(name);
    const seen = new Set();
    return r[name].map(x => {
      if (!x || !okId(x.id) || seen.has(x.id)) throw bad(`identificador en ${name}`);
      seen.add(x.id);
      return fn(x);
    });
  };
  const cats = list('cats', c => {
    if (!clean(c.name, 40)) throw bad('categoría sin nombre');
    return { id: c.id, name: clean(c.name, 40) };
  });
  const goals = list('goals', g => {
    if (!clean(g.name)) throw bad('objetivo sin nombre');
    return makeGoal(g);
  });
  const has = (arr, id) => arr.some(x => x.id === id) ? id : null;
  const acts = list('acts', a => {
    if (!clean(a.title) || !isDate(a.date)) throw bad('actividad incompleta');
    for (const k of ['days', 'steps', 'ex', 'pauses']) if (!Array.isArray(a[k])) throw bad('actividad dañada');
    if (!a.ex.every(isDate) || !a.pauses.every(p => isDate(p?.from) && (p.to === null || isDate(p.to)))) throw bad('repetición dañada');
    return {
      ...makeAct(a), id: a.id, catId: has(cats, a.catId), goalId: has(goals, a.goalId),
      until: isDate(a.until) ? a.until : null, anchor: isDate(a.anchor) ? a.anchor : a.date,
      ex: [...a.ex], pauses: a.pauses.map(p => ({ from: p.from, to: p.to }))
    };
  });
  const ids = new Set(acts.map(a => a.id));
  const map = (name, okKey, okVal) => {
    const src = r[name];
    if (!src || typeof src !== 'object' || Array.isArray(src)) throw bad(name);
    return Object.fromEntries(Object.entries(src).filter(([k]) => okKey(k)).map(([k, v]) => {
      if (!okVal(v)) throw bad(name);
      return [k, v];
    }));
  };
  const actKey = k => { const [id, d, extra] = k.split('|'); return extra === undefined && ids.has(id) && isDate(d); };
  return {
    v: SCHEMA, startDate: r.startDate, acts, cats, goals,
    done: map('done', actKey, v => Number.isFinite(v) && v > 0),
    steps: map('steps', actKey, v => Array.isArray(v) && v.every(x => typeof x === 'string')),
    prio: map('prio', isDate, v => Array.isArray(v) && v.length <= MAX_PRIORITIES && v.every(okId)),
    energy: map('energy', isDate, v => Number.isInteger(v) && v >= 1 && v <= 100),
    moved: map('moved', isDate, v => Number.isInteger(v) && v > 0)
  };
}

/* ---------- Creación rápida en español ---------- */
const DAY = '(?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bados?|domingos?)';
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const dayIndex = w => ['lu', 'ma', 'mi', 'ju', 'vi', 'sa', 'do']
  .indexOf(w.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().slice(0, 2));
const rx = body => new RegExp(`\\s(?:${body})(?=[\\s,.]|$)`, 'i');

export function parseQuick(text, today) {
  let t = ` ${text.normalize('NFC')} `;
  const o = { title: '', date: today, hasDate: false, time: null, dur: 30, repeat: 'none', days: [], every: 1, prio: false };
  // Si la función devuelve false, el texto se conserva en el título.
  const take = (body, fn) => {
    const m = t.match(rx(body));
    if (m && fn(m) !== false) t = `${t.slice(0, m.index)} ${t.slice(m.index + m[0].length)}`;
  };
  const setDate = (d, m, y) => {
    let year = Number(y) || Number(today.slice(0, 4));
    if (!y && `${year}-${pad(m)}-${pad(d)}` < today) year++;
    const v = `${year}-${pad(m)}-${pad(d)}`;
    if (!isDate(v)) return false;
    o.date = v; o.hasDate = true;
  };
  const setTime = (h, m, part) => {
    h = Number(h); m = Number(m);
    if (/tarde|noche/i.test(part || '') && h < 12) h += 12;
    else if (/noche/i.test(part || '') && h === 12) h = 0;
    if (h > 23 || m > 59) return false;
    o.time = `${pad(h)}:${pad(m)}`;
  };
  const setDur = n => { if (n < 5 || n > 1440) return false; o.dur = Math.round(n); };
  const PART = '(?: de la (ma[ñn]ana|tarde|noche))?';

  take('!+', () => { o.prio = true; });
  take(`(?:a las? )?(\\d{1,2}):(\\d{2})${PART}`, m => setTime(m[1], m[2], m[3]));
  if (!o.time) take(`a las? (\\d{1,2})(?: y (media|cuarto))?${PART}`, m =>
    setTime(m[1], { media: 30, cuarto: 15 }[m[2]?.toLowerCase()] || 0, m[3]));
  take('cada d[ií]a|todos los d[ií]as|a diario|diariamente', () => { o.repeat = 'daily'; });
  take('cada semana', () => { o.repeat = 'weekly'; });
  take('cada (dos|tres|cuatro|[1-4]) semanas?', m => {
    o.repeat = 'weekly';
    o.every = { dos: 2, tres: 3, cuatro: 4 }[m[1].toLowerCase()] || Number(m[1]);
  });
  take(`(?:de )?(${DAY}) a (${DAY})`, m => {
    const a = dayIndex(m[1]), b = dayIndex(m[2]);
    if (b <= a) return false;
    o.repeat = 'weekly';
    o.days = Array.from({ length: b - a + 1 }, (_, i) => a + i);
  });
  take(`((?:cada|todos los|los|el|este) )?(${DAY}(?:(?:\\s*,\\s*|\\s+[ye]\\s+)${DAY})*)`, m => {
    if (o.days.length) return false;
    const days = m[2].match(new RegExp(DAY, 'gi')).map(dayIndex);
    if (days.length > 1 || /cada|los/i.test(m[1] || '') || o.repeat === 'weekly') { o.repeat = 'weekly'; o.days = days; }
    else { o.date = addDays(today, (days[0] - weekday(today) + 7) % 7 || 7); o.hasDate = true; }
  });
  take('pasado ma[ñn]ana|ma[ñn]ana|hoy', m => {
    if (/\s(la|cada|de)$/i.test(t.slice(0, m.index))) return false;
    o.date = addDays(today, /pasado/i.test(m[0]) ? 2 : /hoy/i.test(m[0]) ? 0 : 1);
    o.hasDate = true;
  });
  take('(?:el )?(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}))?', m => setDate(m[1], m[2], m[3]));
  take(`(?:el )?(\\d{1,2}) de (${MONTHS.join('|')})`, m => setDate(m[1], MONTHS.indexOf(m[2].toLowerCase()) + 1));
  take('(?:durante )?media hora', () => setDur(30));
  take('(?:durante )?(\\d{1,2})\\s?h(?:oras?)?(?:(\\d{2})|\\s?(\\d{1,2})\\s?min(?:utos)?)', m => setDur(m[1] * 60 + Number(m[2] ?? m[3])));
  take('(?:durante )?(\\d+(?:[.,]\\d+)?)\\s?(h|horas?|min|minutos?)', m =>
    setDur(Number(m[1].replace(',', '.')) * (/^h/i.test(m[2]) ? 60 : 1)));

  const title = t.replace(/\s+/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '');
  o.title = title.charAt(0).toUpperCase() + title.slice(1);
  return o;
}
