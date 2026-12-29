import {
  occurrences, priorities, dayStats, key, addDays, addMonths, weekday, monday, toDate, iso, toMin, fromMin,
  overdue, average, streak, series, goalProgress, isPaused, diffDays
} from './core.js';

/* ---------- Formato ---------- */
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const intl = o => { const f = new Intl.DateTimeFormat('es-ES', o); return d => f.format(toDate(d)); };
export const fDay = intl({ weekday: 'long', day: 'numeric', month: 'long' });
export const fShort = intl({ day: 'numeric', month: 'short' });
const fLong = intl({ day: 'numeric', month: 'short', year: 'numeric' });
const fMonth = intl({ month: 'long', year: 'numeric' });
const fWeek = intl({ weekday: 'short' });
const LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const MONTH_LETTERS = [...'EFMAMJJASOND'];
export const fDur = m => [m >= 60 && `${Math.floor(m / 60)} h`, m % 60 && `${m % 60} min`].filter(Boolean).join(' ') || '0 min';
const pctText = p => p === null ? '—' : `${p}%`;

export function ruleText(a) {
  if (a.repeat === 'daily') return 'Cada día';
  if (a.repeat !== 'weekly') return '';
  return a.days.map(d => LETTERS[d]).join(' ') + (a.every > 1 ? `, cada ${a.every} semanas` : '');
}

const PATHS = {
  hoy: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.2l2.4 2.4 4.6-5"/>',
  plan: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M8.5 3v4M15.5 3v4"/>',
  progreso: '<path d="M4 18l5-6 4 3 7-9"/>',
  ajustes: '<path d="M4 8h9M18 8h2M4 16h2M11 16h9"/><circle cx="15.5" cy="8" r="2.3"/><circle cx="8.5" cy="16" r="2.3"/>',
  plus: '<path d="M12 6v12M6 12h12"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  left: '<path d="M14.5 6l-6 6 6 6"/>', right: '<path d="M9.5 6l6 6-6 6"/>',
  star: '<path d="M12 4l2.4 5 5.6.7-4.1 3.8 1.1 5.5-5-2.7-5 2.7 1.1-5.5L4 9.700l5.600-.7z"/>',
  edit: '<path d="M5 19l1-4L16 5l3 3L9 18z"/>', trash: '<path d="M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13"/>',
  next: '<path d="M5 12h13M13 7l5 5-5 5"/>'
};
export const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${PATHS[n]}</svg>`;
const iconBtn = (a, i, label, extra = '') => `<button class="icon-btn" data-a="${a}" aria-label="${label}" ${extra}>${icon(i)}</button>`;
const seg = (a, cur, opts) => `<div class="seg">${opts.map(([v, l]) =>
  `<button data-a="${a}" data-v="${v}" aria-pressed="${v === cur}">${l}</button>`).join('')}</div>`;

export const nav = tab => {
  const b = (id, l) => `<button data-a="tab" data-v="${id}" ${tab === id ? 'aria-current="page"' : ''}>${icon(id)}${l}</button>`;
  return b('hoy', 'Hoy') + b('plan', 'Plan') +
    `<button class="plus" data-a="quick" aria-label="Añadir actividad"><span>${icon('plus')}</span></button>` +
    b('progreso', 'Progreso') + b('ajustes', 'Ajustes');
};

/* ---------- Fila de actividad ---------- */
function row(S, a, d, fresh, now = null) {
  const k = key(a.id, d), done = Boolean(S.done[k]);
  const live = now !== null && !done && a.time && now >= toMin(a.time) && now < toMin(a.time) + a.dur;
  const meta = [a.time && `${a.time}, ${fDur(a.dur)}`, S.cats.find(c => c.id === a.catId)?.name,
    a.steps.length && `${done ? a.steps.length : (S.steps[k] || []).filter(x => a.steps.includes(x)).length}/${a.steps.length} pasos`].filter(Boolean).join(' · ');
  const at = `data-id="${esc(a.id)}" data-d="${d}"`;
  return `<li class="row ${done ? 'done' : ''} ${fresh === k ? 'fresh' : ''}">
    <button class="check" data-a="toggle" ${at} aria-pressed="${done}" aria-label="Completar ${esc(a.title)}"><i>${icon('check')}</i></button>
    <button class="body" data-a="open" ${at}><span class="t">${esc(a.title)}</span>${meta ? `<span class="m">${live ? '<em class="tag">Ahora</em>' : ''}${esc(meta)}</span>` : ''}</button></li>`;
}

/* ---------- HOY ---------- */
export const energyLevel = v => !v ? '' : v < 40 ? 'low' : v < 75 ? 'mid' : 'high';
export const energyText = v => ({ low: 'Energía baja', mid: 'Energía media', high: 'Energía alta' }[energyLevel(v)] || 'Energía');
const PARTS = [
  ['Mañana', a => a.time && a.time < '14:00'],
  ['Tarde', a => a.time && a.time >= '14:00' && a.time < '20:00'],
  ['Noche', a => a.time && a.time >= '20:00'],
  ['Sin hora', a => !a.time]
];

export function hoy(S, ui) {
  const d = ui.today, all = occurrences(S, d), pr = priorities(S, d), st = dayStats(S, d), en = S.energy[d];
  const isDone = a => S.done[key(a.id, d)];
  const main = pr.map(id => all.find(a => a.id === id)).filter(Boolean);
  const others = all.filter(a => !pr.includes(a.id)), todo = others.filter(a => !isDone(a)), done = others.filter(isDone);
  const late = overdue(S, d), light = en && en < 40 && todo.some(a => a.repeat === 'none');
  const rows = l => `<ul>${l.map(a => row(S, a, d, ui.fresh, ui.now)).join('')}</ul>`;
  const dim = main.length ? 'rest' : ''; // sin prioridades no se atenúa nada
  const groups = PARTS.map(([name, test]) => [name, todo.filter(test)]).filter(([, l]) => l.length)
    .map(([name, l]) => `<section class="${dim}"><div class="head"><h2>${name}</h2></div>${rows(l)}</section>`).join('');
  const p = st.pct ?? 0;
  return `<div id="day" data-level="${energyLevel(en)}"><header class="top"><h1>${fDay(d)}</h1></header>
  ${ui.installed ? '' : `<p class="notice"><b>Instálala antes de empezar.</b> En Safari, pulsa Compartir y «Añadir a pantalla de inicio». Los datos que crees aquí no pasan a la app instalada.</p>`}
  <div class="pulse">
    <div><svg class="ring" viewBox="0 0 46 46" aria-hidden="true"><circle class="bg" cx="23" cy="23" r="20"/>
      <circle class="fg ${p === 100 ? 'full' : ''} ${p ? '' : 'zero'}" cx="23" cy="23" r="20" pathLength="100" stroke-dasharray="100" style="stroke-dashoffset:${100 - ui.prevPct}" data-to="${100 - p}"/></svg>
      <span><strong class="num">${pctText(st.pct)}</strong><span class="sub">${st.planned ? `${st.done} de ${st.planned}` : 'Sin actividades'}</span></span></div>
    <div><svg class="battery" viewBox="0 0 42 22" aria-hidden="true"><rect x=".75" y=".75" width="36.5" height="20.5" rx="6" fill="none" stroke="#55555a" stroke-width="1.5"/>
      <rect x="39" y="7" width="2.5" height="8" rx="1.2" fill="#55555a"/><rect id="energy-fill" x="3.5" y="3.5" width="${31 * (en || 0) / 100}" height="15" rx="3.5" fill="#f5f5f7"/></svg>
      <span><strong class="num" id="energy-out">${en ? `${en}%` : '—'}</strong><span class="sub" id="energy-sub">${energyText(en)}</span></span></div>
    <input class="nrg" type="range" name="energy" min="1" max="100" value="${en || 50}" style="--v:${en || 50}%" aria-label="Energía de hoy">
  </div>
  ${light ? '<button class="notice" data-a="lighten"><b>Energía baja.</b> Elegir qué pasar a mañana</button>' : ''}
  ${late.length ? `<button class="notice" data-a="late"><b>${late.length} sin completar</b> de días anteriores</button>` : ''}
  ${all.length ? `
    <section class="prios"><div class="head"><h2>Prioridades ${main.length}/3</h2>${main.length < 3 && todo.length ? '<button class="link" data-a="pick">Elegir</button>' : ''}</div>${rows(main)}</section>
    ${groups}
    ${done.length ? `<section><button class="fold" data-a="fold" aria-expanded="${ui.showDone}">Completadas ${done.length}${icon('right')}</button>
      <div class="fold-box ${ui.showDone ? 'open' : ''}" ${ui.showDone ? '' : 'inert'}><div>${rows(done)}</div></div></section>` : ''}`
    : '<p class="empty">No hay nada previsto para hoy.<br><button class="link" data-a="quick">Añadir actividad</button></p>'}</div>`;
}

/* ---------- PLAN ---------- */
export const PX = .9; // píxeles por minuto

function layout(list) {
  const evs = list.map(a => { const s = toMin(a.time); return { a, s, e: Math.min(1440, s + Math.max(a.dur, 20)) }; }).sort((x, y) => x.s - y.s);
  let group = [], end = -1;
  const flush = () => { const n = Math.max(...group.map(g => g.c)) + 1; group.forEach(g => { g.n = n; }); group = []; };
  for (const ev of evs) {
    if (group.length && ev.s >= end) { flush(); end = -1; }
    const used = group.filter(g => g.e > ev.s).map(g => g.c);
    ev.c = 0;
    while (used.includes(ev.c)) ev.c++;
    group.push(ev);
    end = Math.max(end, ev.e);
  }
  if (group.length) flush();
  return evs;
}

function timeline(S, ui, list) {
  const d = ui.date, evs = layout(list.filter(a => a.time));
  let gaps = '', end = null;
  for (const ev of evs) {
    if (end !== null && ev.s - end >= 60) gaps += `<span class="free" style="top:${(end + ev.s) / 2 * PX}px">${fDur(ev.s - end)} libres</span>`;
    end = Math.max(end ?? 0, ev.e);
  }
  const hours = Array.from({ length: 24 }, (_, h) => `<div class="hour" style="top:${h * 60 * PX}px"><span class="num">${fromMin(h * 60)}</span></div>`).join('');
  const blocks = evs.map(({ a, s, e, c, n }) => `<button class="block ${e - s < 35 ? 'tiny' : ''} ${S.done[key(a.id, d)] ? 'done' : ''}" data-a="open" data-id="${esc(a.id)}" data-d="${d}"
    style="top:${s * PX}px;height:${(e - s) * PX - 1}px;left:${c / n * 100}%;width:calc(${100 / n}% - 2px)">${esc(a.title)}${e - s < 45 ? '' : `<small class="num">${a.time} · ${fDur(a.dur)}</small>`}</button>`).join('');
  return `<div class="tl" id="tl" style="height:${1440 * PX}px" data-first="${evs[0]?.s ?? 480}">${hours}<div class="lane" data-a="slot">${gaps}${blocks}</div>
    ${d === ui.today ? `<div class="now" id="now" style="top:${ui.now * PX}px"></div>` : ''}</div>`;
}

export function plan(S, ui) {
  const d = ui.date, mode = ui.plan, mon = monday(d);
  const week = Array.from({ length: 7 }, (_, i) => addDays(mon, i));
  const title = mode === 'mes' ? fMonth(d) : mode === 'semana' ? `${fShort(mon)} – ${fShort(week[6])}` : fDay(d);
  const cls = x => `${x === ui.today ? 'today' : ''} ${x === d ? 'sel' : ''}`;
  let body = '';
  if (mode === 'dia') {
    const list = occurrences(S, d), free = list.filter(a => !a.time);
    body = `${free.length ? `<section style="margin-top:8px"><div class="head"><h2>Sin hora</h2></div><ul>${free.map(a => row(S, a, d, ui.fresh)).join('')}</ul></section>` : ''}${timeline(S, ui, list)}`;
  } else if (mode === 'semana') {
    body = week.map(x => {
      const list = occurrences(S, x), timed = list.filter(a => a.time);
      const bars = timed.map(a => {
        const s = Math.max(360, toMin(a.time)), e = Math.min(1440, toMin(a.time) + a.dur);
        return e > s ? `<i class="${S.done[key(a.id, x)] ? 'done' : ''}" style="left:${(s - 360) / 10.8}%;width:${Math.max(1, (e - s) / 10.8 - .4)}%"></i>` : '';
      }).join('');
      const load = timed.reduce((n, a) => n + a.dur, 0);
      return `<button class="wk ${x === ui.today ? 'today' : ''}" data-a="day" data-d="${x}"><span class="name">${fWeek(x)}<b class="num">${+x.slice(8)}</b></span>
        <span class="track">${bars}</span><span class="load num">${list.length ? `${list.length} act.${load ? `<br>${fDur(load)}` : ''}` : 'Libre'}</span></button>`;
    }).join('') + '<p class="sub" style="margin-top:10px">Ocupación entre las 06:00 y las 24:00.</p>';
  } else {
    const first = addMonths(d, 0), start = monday(first), rows = Math.ceil((weekday(first) + diffDays(first, addMonths(d, 1))) / 7);
    body = `<div class="month">${LETTERS.map(l => `<span>${l}</span>`).join('')}${Array.from({ length: rows * 7 }, (_, i) => {
      const x = addDays(start, i), n = occurrences(S, x).length;
      return `<button data-a="day" data-d="${x}" class="strip-day ${cls(x)} ${x.slice(0, 7) === d.slice(0, 7) ? '' : 'out'}" aria-label="${fDay(x)}, ${n} actividades">
        <b class="num">${+x.slice(8)}</b><em class="${dayStats(S, x).pct === 100 ? 'full' : ''}">${'<i></i>'.repeat(Math.min(3, n))}</em></button>`;
    }).join('')}</div>`;
  }
  return `<div class="plan-head"><header class="top"><h1 style="font-size:18px">${title}</h1><div class="nav-group">
      ${d === ui.today ? '' : '<button class="link" data-a="day" data-d="hoy">Hoy</button>'}${iconBtn('shift', 'left', 'Anterior', 'data-v="-1"')}${iconBtn('shift', 'right', 'Siguiente', 'data-v="1"')}</div></header>
    ${seg('plan', mode, [['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes']])}
    ${mode === 'dia' ? `<div class="strip">${week.map((x, i) => `<button class="${cls(x)}" data-a="day" data-d="${x}" aria-label="${fDay(x)}">${LETTERS[i]}<b class="num">${+x.slice(8)}</b></button>`).join('')}</div>` : ''}</div>${body}`;
}

/* ---------- PROGRESO ---------- */
function heatmap(S, ui) {
  const first = `${ui.year}-01-01`, off = weekday(first), total = diffDays(first, `${ui.year + 1}-01-01`), cols = Math.ceil((off + total) / 7);
  let cells = '', full = 0;
  for (let i = 0; i < total; i++) {
    const d = addDays(first, i), future = d > ui.today, pct = future ? null : dayStats(S, d).pct;
    if (pct === 100) full++;
    const c = future ? 'fut' : pct === null ? '' : pct === 0 ? 'z' : pct < 40 ? 'l1' : pct < 70 ? 'l2' : pct < 100 ? 'l3' : 'l4';
    cells += `<rect class="${c}" x="${Math.floor((i + off) / 7) * 7 + .7}" y="${(i + off) % 7 * 7 + .7}" width="5.600" height="5.600" rx="1.300"/>`;
  }
  return { full, html: `<div class="months">${MONTH_LETTERS.map(m => `<span>${m}</span>`).join('')}</div>
    <svg id="heat" viewBox="0 0 ${cols * 7} 49" data-first="${first}" data-off="${off}" data-cols="${cols}" data-total="${total}" role="img" aria-label="Constancia de ${ui.year}: ${full} días completos">${cells}<rect class="cur" id="heat-cur" width="5.600" height="5.600" rx="1.300" x="-20"/></svg>
    <div class="heat-foot"><span id="heat-label">Toca o desliza para ver un día</span><span class="num">${full} completos</span></div>` };
}

function curve(p) {
  const m = p.slice(1).map((q, i) => (q.y - p[i].y) / (q.x - p[i].x));
  const t = p.map((_, i) => i === 0 ? m[0] : i === p.length - 1 ? m[i - 1] : m[i - 1] * m[i] <= 0 ? 0 : 2 * m[i - 1] * m[i] / (m[i - 1] + m[i]));
  return p.slice(1).reduce((s, q, i) => {
    const h = (q.x - p[i].x) / 3;
    return `${s}C${p[i].x + h} ${p[i].y + t[i] * h} ${q.x - h} ${q.y - t[i + 1] * h} ${q.x} ${q.y}`;
  }, `M${p[0].x} ${p[0].y}`);
}

function chart(S, ui) {
  const raw = series(S, ui.period, ui.today, ui.now), X = v => 24 + v * 288, Y = v => 104 - v * .94;
  const pts = raw.filter(p => p.y !== null).map(p => ({ x: X(p.x), y: Y(p.y), v: p.y }));
  if (!pts.length) return '<p class="empty">Todavía no hay datos en este periodo.</p>';
  const ticks = ui.period === 'dia' ? [0, 6, 12, 18, 24].map(h => [h / 24, `${h} h`])
    : ui.period === 'semana' ? raw.map(p => [p.x, LETTERS[weekday(p.d)]])
    : ui.period === 'mes' ? [0, 10, 19, 29].map(i => [raw[i].x, fShort(raw[i].d)])
    : raw.map(p => [p.x, MONTH_LETTERS[+p.d.slice(5, 7) - 1]]);
  const last = pts.at(-1);
  return `<svg class="chart" viewBox="0 0 320 124" role="img" aria-label="Evolución. Último valor: ${Math.round(last.v)}%">
    ${[0, 50, 100].map(v => `<line x1="24" x2="312" y1="${Y(v)}" y2="${Y(v)}"/><text x="0" y="${Y(v) + 3}">${v}</text>`).join('')}
    ${ticks.map(([x, l]) => `<text x="${X(x)}" y="121" text-anchor="middle">${l}</text>`).join('')}
    ${pts.length > 1 ? `<path class="${ui.anim ? 'draw' : ''}" pathLength="1" d="${curve(pts)}"/>` : ''}
    <circle class="${last.v === 100 ? 'full' : ''}" cx="${last.x}" cy="${last.y}" r="3"/></svg>`;
}

export function progreso(S, ui) {
  const h = heatmap(S, ui), firstYear = +S.startDate.slice(0, 4), thisYear = +ui.today.slice(0, 4);
  const goals = S.goals.map(g => {
    const { value, pct } = goalProgress(S, g), n = S.acts.filter(a => a.goalId === g.id).length;
    const meta = [`${value}${g.target ? ` de ${g.target}` : ''} ${g.mode === 'acts' ? 'completadas' : g.unit}`.trim(), g.mode === 'acts' && `${n} vinculadas`, g.due && fLong(g.due)].filter(Boolean).join(' · ');
    return `<button class="goal" data-a="goal" data-id="${esc(g.id)}"><div><span>${esc(g.name)}</span><span class="num">${pct === null ? '' : `${pct}%`}</span></div>
      <span class="sub num">${esc(meta)}</span>${pct === null ? '' : `<span class="bar"><i class="${pct === 100 ? 'full' : ''}" style="width:${pct}%"></i></span>`}</button>`;
  }).join('');
  return `<header class="top"><h1>Progreso</h1></header>
  <div class="stats"><span><strong class="num">${streak(S, ui.today)}</strong><span class="sub">Racha al 100%</span></span>
    <span><strong class="num">${pctText(average(S, addDays(ui.today, -30), ui.today, ui.today))}</strong><span class="sub">Media 30 días</span></span>
    <span><strong class="num">${pctText(dayStats(S, ui.today).pct)}</strong><span class="sub">Hoy</span></span></div>
  <section><div class="head"><h2>Constancia</h2><div class="nav-group">${iconBtn('year', 'left', 'Año anterior', `data-v="-1" ${ui.year <= firstYear ? 'disabled style="opacity:.3"' : ''}`)}
    <span class="num">${ui.year}</span>${iconBtn('year', 'right', 'Año siguiente', `data-v="1" ${ui.year >= thisYear ? 'disabled style="opacity:.3"' : ''}`)}</div></div>${h.html}</section>
  <section><div class="head"><h2>Evolución</h2></div>${seg('period', ui.period, [['dia', 'Día'], ['semana', 'Semana'], ['mes', 'Mes'], ['ano', 'Año']])}${chart(S, ui)}</section>
  <section><div class="head"><h2>Objetivos</h2><button class="link" data-a="goal">Nuevo</button></div>${goals || '<p class="empty">Crea un objetivo y vincúlalo a tus actividades.</p>'}</section>`;
}

/* ---------- AJUSTES ---------- */
export function ajustes(S, ui) {
  const line = (a, l, v = '', c = '') => `<button class="line ${c}" data-a="${a}"><span>${l}</span><span class="sub">${v}</span></button>`;
  return `<header class="top"><h1>Ajustes</h1></header>
  <section><h2>Organización</h2>${line('cats', 'Categorías', S.cats.length)}${line('repeats', 'Repeticiones', S.acts.filter(a => a.repeat !== 'none').length)}</section>
  <section><h2>Datos</h2>${line('export', 'Exportar copia', ui.lastExport ? `Última: ${fShort(ui.lastExport)}` : 'Nunca')}
    <label class="line"><span>Restaurar desde archivo</span><input type="file" id="file" accept=".json,application/json" hidden></label>
    ${line('snaps', 'Copias internas')}${line('reset', 'Reiniciar progreso', `Desde ${fShort(S.startDate)}`, 'danger')}</section>
  <section><p class="sub">Los datos se guardan solo en este iPhone. ${ui.persisted ? 'Almacenamiento persistente activo.' : 'iOS no ha confirmado el almacenamiento persistente.'} Exporta una copia a Archivos con regularidad: las copias internas se pierden si borras la app.</p></section>`;
}

/* ---------- Ventanas ---------- */
export const quick = () => `<form data-f="quick"><input class="title-in" name="text" placeholder="Gimnasio mañana 18:00 1h" aria-label="Nueva actividad" autocomplete="off" enterkeyhint="done" maxlength="200">
  <p class="preview" id="preview"></p><div class="btns"><button type="button" class="btn" data-a="details">Detalles</button><button class="btn main">Añadir</button></div></form>`;

export const previewText = f => [fShort(f.date), f.time || 'Sin hora', f.time && fDur(f.dur), ruleText(f), f.prio && 'Prioridad'].filter(Boolean).join(' · ');

export function detail(S, a, d, today) {
  const k = key(a.id, d), done = Boolean(S.done[k]), steps = done ? a.steps : S.steps[k] || [], at = `data-id="${esc(a.id)}" data-d="${d}"`;
  const goal = S.goals.find(g => g.id === a.goalId)?.name;
  return `<h3>${esc(a.title)}</h3><p class="sub" style="margin-top:4px">${esc([fDay(d), a.time && `${a.time}, ${fDur(a.dur)}`, ruleText(a), goal].filter(Boolean).join(' · '))}</p>
  ${a.steps.length ? `<ul style="margin-top:10px">${a.steps.map((x, i) => `<li class="row ${steps.includes(x) ? 'done' : ''}"><button class="check" data-a="step" ${at} data-v="${i}" aria-pressed="${steps.includes(x)}" aria-label="${esc(x)}"><i>${icon('check')}</i></button><span class="t">${esc(x)}</span></li>`).join('')}</ul>` : ''}
  <div class="btns"><button class="btn main" data-a="toggle" ${at} data-close="1">${done ? 'Desmarcar' : 'Completar'}</button></div>
  <div class="actions"><button data-a="prio" ${at} aria-pressed="${priorities(S, d).includes(a.id)}">${icon('star')}Prioridad</button>
    ${a.repeat === 'none' && !done ? `<button data-a="move" ${at} data-v="${d < today ? today : addDays(d, 1)}">${icon('next')}${d < today ? 'A hoy' : 'Día siguiente'}</button>` : ''}
    <button data-a="edit" ${at}>${icon('edit')}Editar</button><button data-a="del" ${at}>${icon('trash')}Eliminar</button></div>`;
}

const DURS = [5, 10, 15, 20, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300, 360, 480];
const options = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(cur ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('');

export function editor(S, f, id = '', occ = '') {
  const durs = [...new Set([...DURS, f.dur])].sort((a, b) => a - b).map(m => [m, fDur(m)]);
  const names = l => [['', 'Ninguno'], ...l.map(x => [x.id, x.name])];
  const extra = f.catId || f.goalId || f.steps?.length;
  return `<form data-f="act" data-id="${esc(id)}" data-occ="${occ}" data-repeat="${f.repeat}">
  <input class="title-in" name="title" value="${esc(f.title)}" placeholder="Actividad" aria-label="Título" maxlength="120" autocomplete="off" required>
  <label class="field"><span>Fecha</span><input type="date" name="date" value="${f.date}" required></label>
  <label class="field"><span>Hora (opcional)</span><input type="time" name="time" value="${f.time || ''}"></label>
  <label class="field"><span>Duración</span><select name="dur">${options(durs, f.dur)}</select></label>
  <label class="field"><span>Repetir</span><select name="repeat">${options([['none', 'Nunca'], ['daily', 'Cada día'], ['weekly', 'Días concretos']], f.repeat)}</select></label>
  <div class="field weekly"><div class="days">${LETTERS.map((l, i) => `<label><input type="checkbox" name="days" value="${i}" ${(f.days || []).includes(i) ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
  <label class="field weekly"><span>Frecuencia</span><select name="every">${options([[1, 'Cada semana'], [2, 'Cada 2 semanas'], [3, 'Cada 3 semanas'], [4, 'Cada 4 semanas']], f.every)}</select></label>
  <label class="field repeats"><span>Hasta (opcional)</span><input type="date" name="until" value="${f.until || ''}"></label>
  <label class="field"><span>Prioridad ese día</span><input type="checkbox" name="prio" ${f.prio ? 'checked' : ''}></label>
  <details ${extra ? 'open' : ''}><summary>Categoría, objetivo y pasos</summary>
    <label class="field"><span>Categoría</span><select name="catId">${options(names(S.cats), f.catId)}</select></label>
    <label class="field"><span>Objetivo</span><select name="goalId">${options(names(S.goals), f.goalId)}</select></label>
    <label class="field"><span>Pasos</span><textarea name="steps" rows="3" placeholder="Uno por línea">${esc((f.steps || []).join('\n'))}</textarea></label></details>
  <div class="btns"><button class="btn main">Guardar</button></div></form>`;
}

export const energy = v => `<form class="energy" data-f="energy"><h3>Energía de hoy</h3><output id="energy-out" class="num">${v || 50}%</output>
  <input type="range" name="v" min="1" max="100" value="${v || 50}" aria-label="Energía"><div class="btns"><button class="btn main">Guardar</button></div></form>`;

export function goalForm(g = {}) {
  const mode = g.mode || 'acts';
  return `<form data-f="goal" data-id="${esc(g.id || '')}" data-mode="${mode}"><input class="title-in" name="name" value="${esc(g.name)}" placeholder="Objetivo" aria-label="Nombre" maxlength="120" required autocomplete="off">
  <label class="field"><span>Medir por</span><select name="mode">${options([['acts', 'Actividades completadas'], ['manual', 'Valor manual']], mode)}</select></label>
  <label class="field"><span>Meta (opcional)</span><input type="number" name="target" min="0" step="any" inputmode="decimal" value="${g.target ?? ''}"></label>
  <label class="field manual"><span>Valor actual</span><input type="number" name="value" min="0" step="any" inputmode="decimal" value="${g.value ?? 0}"></label>
  <label class="field manual"><span>Unidad</span><input name="unit" maxlength="20" value="${esc(g.unit)}" placeholder="páginas, km…"></label>
  <label class="field"><span>Fecha límite</span><input type="date" name="due" value="${g.due || ''}"></label>
  <div class="btns">${g.id ? `<button type="button" class="btn danger" data-a="goal-del" data-id="${esc(g.id)}">Eliminar</button>` : ''}<button class="btn main">Guardar</button></div></form>`;
}

export const cats = S => `<h3>Categorías</h3>${S.cats.map(c => `<div class="line"><input class="title-in" style="font-size:16px" data-cat="${esc(c.id)}" value="${esc(c.name)}" maxlength="40" aria-label="Nombre de categoría">${iconBtn('cat-del', 'trash', 'Eliminar', `data-id="${esc(c.id)}"`)}</div>`).join('')}
  <form data-f="cat"><input class="title-in" style="font-size:16px" name="name" placeholder="Nueva categoría" aria-label="Nueva categoría" maxlength="40" autocomplete="off" required><div class="btns"><button class="btn main">Añadir</button></div></form>`;

export const repeats = (S, today) => {
  const list = S.acts.filter(a => a.repeat !== 'none' && (!a.until || a.until >= today));
  return `<h3>Repeticiones</h3>${list.map(a => `<div class="line"><span>${esc(a.title)}<br><span class="sub">${ruleText(a)}</span></span><button class="link" data-a="pause" data-id="${esc(a.id)}">${isPaused(a) ? 'Reanudar' : 'Pausar'}</button></div>`).join('') || '<p class="empty">No hay series activas.</p>'}`;
};

export const pickList = (title, note, list, action, label) => `<h3>${title}</h3><p class="sub" style="margin-top:4px">${note}</p>
  ${list.map(a => `<div class="line"><span>${esc(a.title)}</span><button class="link" data-a="${action}" data-id="${esc(a.id)}">${label}</button></div>`).join('') || '<p class="empty">No queda nada pendiente.</p>'}`;

export function daySheet(S, d, today) {
  const st = dayStats(S, d), list = occurrences(S, d), moved = S.moved[d];
  return `<div class="top"><h3 class="cap">${fDay(d)}</h3><div class="nav-group">${iconBtn('peek', 'left', 'Día anterior', `data-d="${addDays(d, -1)}"`)}${d < today ? iconBtn('peek', 'right', 'Día siguiente', `data-d="${addDays(d, 1)}"`) : ''}</div></div>
  <p class="sub">${st.pct === null ? 'Sin información registrada' : `${st.pct}% · ${st.done} de ${st.planned} completadas`}${S.energy[d] ? ` · Energía ${S.energy[d]}%` : ''}${moved ? ` · ${moved} movidas a otro día` : ''}</p>
  <ul style="margin-top:8px">${list.map(a => row(S, a, d)).join('')}</ul><div class="btns"><button class="btn" data-a="day" data-d="${d}">Abrir en Plan</button></div>`;
}

export const snaps = list => `<h3>Copias internas</h3>${list.map(x => `<div class="line"><span>${{ auto: 'Diaria', reset: 'Antes de reiniciar', import: 'Antes de restaurar', corrupt: 'Datos dañados' }[x.kind]}<br><span class="sub">${fLong(iso(new Date(x.at)))}</span></span><button class="link" data-a="snap" data-id="${esc(x.id)}">Restaurar</button></div>`).join('') || '<p class="empty">Aún no hay copias.</p>'}`;

export const reset = today => `<form data-f="reset"><h3>Reiniciar progreso</h3><p class="sub" style="margin:6px 0 12px">Se borran completados, energía y prioridades, y los objetivos vuelven a cero. Se conservan tus categorías, repeticiones y actividades futuras. Antes se guarda una copia recuperable.</p>
  <label class="field"><span>Nueva fecha de inicio</span><input type="date" name="date" value="${today}" min="${today}" required></label><div class="btns"><button class="btn danger">Guardar copia y reiniciar</button></div></form>`;
