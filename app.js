import * as C from './core.js';
import * as V from './views.js';

const $ = id => document.getElementById(id);
const main = $('main'), sheetEl = $('sheet'), sheetBody = $('sheet-body'), askEl = $('ask');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const today0 = C.iso(new Date());

let S = null;
const ui = {
  tab: 'hoy', plan: 'dia', period: 'semana', today: today0, date: today0, year: +today0.slice(0, 4), now: nowMin(),
  showDone: false, prevPct: 0, fresh: null, anim: false, jump: false, dir: 0, persisted: false,
  installed: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
  lastExport: localStorage.getItem('p1-export')
};

/* ---------- IndexedDB ---------- */
let conn = null;
const openDB = () => new Promise((ok, no) => {
  const r = indexedDB.open('project-1', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('snaps', { keyPath: 'id' }); };
  r.onsuccess = () => { r.result.onclose = () => { conn = null; }; ok(r.result); };
  r.onerror = () => no(r.error);
});
async function tx(store, mode, fn, retry = true) {
  try {
    const db = await (conn ??= openDB());
    return await new Promise((ok, no) => {
      const t = db.transaction(store, mode), r = fn(t.objectStore(store));
      t.oncomplete = () => ok(r?.result);
      t.onerror = t.onabort = () => no(t.error || new Error('Error de almacenamiento'));
    });
  } catch (e) {
    conn = null; // iOS puede cerrar la conexión en segundo plano: se reabre una vez.
    if (retry) return tx(store, mode, fn, false);
    throw e;
  }
}
const db = {
  load: () => tx('kv', 'readonly', s => s.get('state')),
  save: () => tx('kv', 'readwrite', s => s.put(S, 'state')),
  snaps: async () => (await tx('snaps', 'readonly', s => s.getAll())).sort((a, b) => b.at - a.at),
  drop: id => tx('snaps', 'readwrite', s => s.delete(id)),
  async snap(kind, state = S, id = `${kind}-${Date.now()}`) {
    await tx('snaps', 'readwrite', s => s.put({ id, kind, at: Date.now(), state }));
    const keep = { auto: 7, import: 5 }[kind];
    if (keep) for (const x of (await db.snaps()).filter(x => x.kind === kind).slice(keep)) await db.drop(x.id);
  }
};

/* ---------- Guardado ---------- */
let dirty = false, chain = Promise.resolve(), statusTimer, rev = 0;
function status(text, hold) {
  const el = $('status');
  clearTimeout(statusTimer);
  el.textContent = text;
  el.classList.add('on');
  if (!hold) statusTimer = setTimeout(() => el.classList.remove('on'), 1200);
}
function save() {
  dirty = true;
  chain = chain.then(async () => {
    if (!dirty) return;
    dirty = false;
    try { await db.save(); status('Guardado'); }
    catch { dirty = true; status('Sin guardar', true); toast('No se ha podido guardar', 'Reintentar', save); }
  });
  return chain;
}
// Se guarda siempre al instante; «wait» solo retrasa el repintado.
function commit(fn, undo, wait = 0) {
  const prev = structuredClone(S);
  let out;
  try { out = fn(S); } catch (e) { S = prev; throw e; }
  const mine = ++rev;
  if (toastEl?.dataset.undo) hideToast(); // Solo se puede deshacer la última acción.
  save();
  if (wait) setTimeout(render, wait); else render();
  if (undo) toast(undo, 'Deshacer', () => {
    if (rev !== mine) return;
    rev++;
    S = prev;
    save();
    render();
  }, true);
  return out;
}
async function autoSnap() {
  const id = `auto-${ui.today}`;
  try { if (!(await db.snaps()).some(x => x.id === id)) await db.snap('auto', S, id); } catch { /* se reintenta en la próxima apertura */ }
}

/* ---------- Actualización sin vaciar la pantalla ---------- */
function patch(from, to) {
  const old = [...from.childNodes], next = [...to.childNodes];
  next.forEach((n, i) => {
    const o = old[i];
    if (!o) { from.append(n); return; }
    if (o.nodeName !== n.nodeName || o.dataset?.id !== n.dataset?.id) { o.replaceWith(n); return; }
    if (o.nodeType !== 1) { if (o.data !== n.data) o.data = n.data; return; }
    for (const { name } of [...o.attributes]) if (!n.hasAttribute(name)) o.removeAttribute(name);
    for (const { name, value } of [...n.attributes]) if (o.getAttribute(name) !== value) o.setAttribute(name, value);
    if (o.nodeName === 'INPUT' && o.type !== 'file') { o.value = n.value; o.checked = n.checked; }
    patch(o, n);
  });
  old.slice(next.length).forEach(n => n.remove());
}
function patchHTML(el, html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  patch(el, t.content);
}

/* ---------- Ventanas y avisos ---------- */
let openedAt = 0, draft = null, toastTimer, toastEl = null, closing = null;
function sheet(html, focus = false, keep = false) {
  if (closing) {
    clearTimeout(closing);
    closing = null;
    sheetEl.classList.remove('closing');
    sheetEl.style.translate = '';
  }
  if (keep && sheetEl.open) return patchHTML(sheetBody, html);
  const swap = sheetEl.open;
  sheetBody.innerHTML = html;
  if (!swap) { sheetEl.showModal(); openedAt = Date.now(); }
  else if (!calm.matches) sheetBody.animate([{ opacity: .3 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
  sheetEl.scrollTop = 0;
  if (focus) sheetBody.querySelector('input')?.focus(); else document.activeElement?.blur();
}
function endClose() {
  clearTimeout(closing);
  closing = null;
  if (sheetEl.open) sheetEl.close();
  sheetEl.classList.remove('closing');
  sheetEl.style.translate = '';
}
function close() {
  if (!sheetEl.open || closing) return;
  document.activeElement?.blur();
  if (calm.matches) return endClose();
  sheetEl.classList.add('closing');
  closing = setTimeout(endClose, 200);
}
function hideToast(el = toastEl) {
  if (!el) return;
  if (el === toastEl) { toastEl = null; clearTimeout(toastTimer); }
  el.classList.add('out');
  setTimeout(() => el.remove(), 180);
}
function toast(text, label, fn, undo = false) {
  hideToast();
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  if (undo) el.dataset.undo = '1';
  el.append(text);
  if (label) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => { hideToast(el); fn(); };
    el.append(b);
  }
  (sheetEl.open && !closing ? sheetEl : document.body).append(el);
  toastEl = el;
  toastTimer = setTimeout(() => hideToast(el), label ? 6000 : 2600);
}
const ask = (title, text, opts) => new Promise(ok => {
  askEl.innerHTML = `<h3>${V.esc(title)}</h3><p>${V.esc(text)}</p>${opts.map(([v, l, c = '']) => `<button class="btn ${c}" data-v="${v}">${l}</button>`).join('')}<button class="btn" data-v="">Cancelar</button>`;
  const end = v => { askEl.onclick = askEl.oncancel = null; if (askEl.open) askEl.close(); ok(v || null); };
  askEl.onclick = e => { const b = e.target.closest('[data-v]'); if (b) end(b.dataset.v); else if (e.target === askEl) end(null); };
  askEl.oncancel = () => end(null);
  askEl.showModal();
});
const askScope = verb => ask(`${verb} repetición`, 'Los días anteriores no cambian.', [['one', 'Solo este día'], ['future', 'Este y los siguientes']]);
const fail = e => { console.error(e); toast(e?.message || 'Algo ha fallado'); };

/* ---------- Render ---------- */
let lastView = '';
function slide(dir) {
  if (!dir || calm.matches) return;
  for (const el of main.children) if (!el.matches('.plan-head')) {
    el.animate([{ opacity: 0, transform: `translateX(${dir * 18}px)` }, { opacity: 1, transform: 'none' }],
      { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}
function render() {
  const view = `${ui.tab}-${ui.tab === 'plan' ? ui.plan : ''}`;
  let html;
  try { html = V[ui.tab](S, ui); }
  catch (e) {
    console.error(e);
    html = '<p class="empty">No se ha podido mostrar esta pantalla.<br><button class="link" data-a="export">Exportar mis datos</button></p>';
  }
  if (view === lastView) patchHTML(main, html);
  else { main.innerHTML = html; main.scrollTop = 0; }
  patchHTML($('nav'), V.nav(ui.tab));
  const tl = $('tl');
  if (tl && ui.jump) {
    const at = ui.date === ui.today ? ui.now : +tl.dataset.first;
    main.scrollTop = tl.offsetTop + at * V.PX - main.clientHeight / 2;
  }
  const ring = main.querySelector('[data-to]');
  if (ring) {
    ring.getBoundingClientRect(); // fija el valor previo para que la transición sea visible
    ring.style.strokeDashoffset = ring.dataset.to;
    ui.prevPct = 100 - ring.dataset.to;
  }
  if (ui.anim) {
    const line = main.querySelector('.draw');
    line?.replaceWith(line.cloneNode()); // reinicia el trazado de la gráfica
  }
  slide(ui.dir);
  lastView = view;
  ui.anim = ui.jump = false;
  ui.dir = 0;
  ui.fresh = null;
}

/* ---------- Acciones ---------- */
const act = id => S.acts.find(a => a.id === id);
const showDetail = (id, d, keep = false) => sheet(V.detail(S, act(id), d, ui.today), false, keep);
const prioMsg = 'Máximo tres prioridades al día';
const quickData = () => {
  const f = C.parseQuick(sheetBody.querySelector('[name=text]').value, ui.today);
  if (!f.hasDate && draft.date) f.date = draft.date;
  f.time ||= draft.time;
  if (f.repeat === 'weekly' && !f.days.length) f.days = [C.weekday(f.date)];
  return f;
};
const updatePreview = () => { $('preview').textContent = V.previewText(quickData()); };
function openQuick(date, time = null) {
  draft = { date, time };
  sheet(V.quick(), true);
  updatePreview();
}
function create(f) {
  let limited = false;
  commit(s => {
    const a = C.addAct(s, f);
    if (f.prio) {
      let d = a.date;
      if (a.repeat !== 'none') d = a.anchor;
      limited = !C.setPriority(s, a.id, d, true);
    }
  });
  close();
  toast(limited ? `Creada sin prioridad. ${prioMsg}` : `Creada: ${V.previewText({ ...f, prio: false })}`);
}
async function restore(raw) {
  const next = C.validate(raw);
  const ok = await ask('Restaurar copia', `${next.acts.length} actividades, ${Object.keys(next.done).length} completados y ${next.goals.length} objetivos. Sustituirá los datos actuales, que se guardarán en Copias internas.`, [['ok', 'Restaurar']]);
  if (!ok) return;
  await db.snap('import');
  S = next;
  rev++; // invalida cualquier «Deshacer» anterior
  await save();
  close();
  ui.year = +ui.today.slice(0, 4);
  render();
  toast('Copia restaurada');
}
async function exportData() {
  const name = `project-1-${ui.today}.json`, file = new File([JSON.stringify(C.wrap(S))], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); }
    catch (e) { if (e.name === 'AbortError') return; throw e; }
  } else {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  ui.lastExport = ui.today;
  localStorage.setItem('p1-export', ui.today);
  render();
}
const pending = () => C.occurrences(S, ui.today).filter(a => !S.done[C.key(a.id, ui.today)] && !C.priorities(S, ui.today).includes(a.id));
const sheets = {
  pick: () => sheet(V.pickList('Prioridades de hoy', `${C.priorities(S, ui.today).length} de 3 elegidas`, pending(), 'pick-one', 'Elegir')),
  late: () => sheet(V.pickList('De días anteriores', 'Solo los últimos 7 días. El porcentaje de aquel día no cambia al moverlas.', C.overdue(S, ui.today), 'late-one', 'Mover a hoy')),
  lighten: () => sheet(V.pickList('Aligerar el día', 'Nada se mueve si no lo eliges. No incluye prioridades ni repeticiones.', pending().filter(a => a.repeat === 'none'), 'lighten-one', 'A mañana')),
  cats: () => sheet(V.cats(S)), repeats: () => sheet(V.repeats(S, ui.today)),
  snaps: async () => sheet(V.snaps(await db.snaps())), reset: () => sheet(V.reset(ui.today))
};
const TABS = ['hoy', 'plan', 'progreso', 'ajustes'], MODES = ['dia', 'semana', 'mes'];

const on = {
  ...sheets,
  tab(el) {
    const to = el.dataset.v;
    ui.dir = Math.sign(TABS.indexOf(to) - TABS.indexOf(ui.tab));
    ui.tab = to;
    if (to === 'plan') { ui.date = ui.today; ui.jump = true; }
    ui.anim = true;
    lastView = '';
    render();
  },
  fold() { ui.showDone = !ui.showDone; render(); },
  plan(el) {
    const to = el.dataset.v;
    ui.dir = Math.sign(MODES.indexOf(to) - MODES.indexOf(ui.plan));
    ui.plan = to;
    ui.jump = true;
    render();
  },
  day(el) {
    const to = el.dataset.d === 'hoy' ? ui.today : el.dataset.d;
    ui.dir = to > ui.date ? 1 : to < ui.date ? -1 : 0;
    ui.date = to;
    if (ui.tab !== 'plan' || !el.closest('.plan-head')) ui.plan = 'dia';
    ui.tab = 'plan'; ui.jump = true;
    close(); render();
  },
  shift(el) {
    const n = +el.dataset.v;
    ui.date = ui.plan === 'mes' ? C.addMonths(ui.date, n) : C.addDays(ui.date, ui.plan === 'semana' ? 7 * n : n);
    ui.dir = n;
    ui.jump = true;
    render();
  },
  year(el) { ui.year += +el.dataset.v; render(); },
  period(el) { ui.period = el.dataset.v; ui.anim = true; render(); },
  quick() { openQuick(ui.tab === 'plan' ? ui.date : ui.today); },
  slot(el, e) {
    const m = Math.floor((e.clientY - el.getBoundingClientRect().top) / V.PX / 30) * 30;
    openQuick(ui.date, C.fromMin(Math.min(1410, Math.max(0, m))));
  },
  details() { sheet(V.editor(S, quickData())); },
  open(el) { showDetail(el.dataset.id, el.dataset.d); },
  peek(el) { sheet(V.daySheet(S, el.dataset.d, ui.today)); },
  toggle(el) {
    const { id, d, close: shut } = el.dataset;
    if (d > ui.today) return toast('Podrás completarla cuando llegue ese día');
    const li = el.closest('#main .row');
    const leaving = ui.tab === 'hoy' && li && !calm.matches && !S.done[C.key(id, d)] && !C.priorities(S, d).includes(id);
    if (leaving) { el.setAttribute('aria-pressed', 'true'); li.classList.add('done', 'leaving'); }
    ui.fresh = C.key(id, d);
    commit(s => C.toggleDone(s, id, d, Date.now()), null, leaving ? 260 : 0);
    if (shut) close(); else if (sheetEl.open) sheet(V.daySheet(S, d, ui.today), false, true);
  },
  step(el) {
    const { id, d, v } = el.dataset;
    if (d > ui.today) return toast('Podrás completarla cuando llegue ese día');
    commit(s => C.toggleStep(s, id, d, act(id).steps[+v], Date.now()));
    showDetail(id, d, true);
  },
  prio(el) {
    const { id, d } = el.dataset, want = !C.priorities(S, d).includes(id);
    if (!commit(s => C.setPriority(s, id, d, want))) return toast(prioMsg);
    showDetail(id, d, true);
  },
  move(el) { const { id, v } = el.dataset; close(); commit(s => C.moveAct(s, id, v, ui.today), `Movida al ${V.fShort(v)}`); },
  edit(el) {
    const { id, d } = el.dataset;
    sheet(V.editor(S, { ...act(id), date: d, prio: C.priorities(S, d).includes(id) }, id, d));
  },
  async del(el) {
    const { id, d } = el.dataset;
    const scope = act(id).repeat === 'none' ? 'one' : await askScope('Eliminar');
    if (!scope) return;
    close();
    commit(s => C.removeAct(s, id, d, scope), 'Actividad eliminada');
  },
  'pick-one'(el) { if (!commit(s => C.setPriority(s, el.dataset.id, ui.today, true))) return toast(prioMsg); if (C.priorities(S, ui.today).length === 3) close(); else sheets.pick(); },
  'late-one'(el) { commit(s => C.moveAct(s, el.dataset.id, ui.today, ui.today)); sheets.late(); },
  'lighten-one'(el) { commit(s => C.moveAct(s, el.dataset.id, C.addDays(ui.today, 1), ui.today)); sheets.lighten(); },
  pause(el) { commit(s => C.togglePause(s, el.dataset.id, ui.today)); sheets.repeats(); },
  goal(el) { sheet(V.goalForm(S.goals.find(g => g.id === el.dataset.id))); },
  'goal-del'(el) {
    close();
    commit(s => { s.goals = s.goals.filter(g => g.id !== el.dataset.id); s.acts.forEach(a => { if (a.goalId === el.dataset.id) a.goalId = null; }); }, 'Objetivo eliminado');
  },
  'cat-del'(el) {
    commit(s => { s.cats = s.cats.filter(c => c.id !== el.dataset.id); s.acts.forEach(a => { if (a.catId === el.dataset.id) a.catId = null; }); });
    sheets.cats();
  },
  export: exportData,
  async snap(el) { const x = (await db.snaps()).find(y => y.id === el.dataset.id); if (x) await restore(C.wrap(x.state)); }
};

const submit = {
  quick() { const f = quickData(); if (!f.title) return toast('Escribe qué quieres hacer'); create(f); },
  async act(form) {
    const d = new FormData(form), f = Object.fromEntries(d), { id, occ } = form.dataset;
    f.title = f.title.trim();
    f.days = d.getAll('days').map(Number);
    f.steps = f.steps.split('\n');
    f.prio = d.has('prio');
    if (!f.title) return toast('Escribe un título');
    if (!C.isDate(f.date)) return toast('Elige una fecha válida');
    if (f.repeat !== 'none' && f.until && f.until < f.date) return toast('La fecha final es anterior al inicio');
    if (!id) return create({ ...f, dur: +f.dur, every: +f.every });
    const scope = act(id).repeat === 'none' ? 'one' : await askScope('Editar');
    if (!scope) return;
    const ok = commit(s => {
      const a = C.editAct(s, id, occ, f, scope, ui.today);
      return C.setPriority(s, a.id, a.date > occ ? a.date : f.date < occ && scope === 'future' ? occ : f.date, f.prio);
    });
    close();
    toast(ok ? 'Cambios guardados' : `Guardada sin prioridad. ${prioMsg}`);
  },
  goal(form) {
    const g = C.makeGoal({ ...Object.fromEntries(new FormData(form)), id: form.dataset.id });
    if (!g.name) return toast('Escribe un nombre');
    commit(s => { const i = s.goals.findIndex(x => x.id === g.id); if (i < 0) s.goals.push(g); else s.goals[i] = g; });
    close();
  },
  cat(form) {
    const name = form.elements.namedItem('name').value.trim();
    if (!name) return;
    commit(s => s.cats.push({ id: C.uid(), name }));
    sheets.cats();
  },
  async reset(form) {
    const date = form.date.value;
    if (!C.isDate(date) || date < ui.today) return toast('Elige hoy o una fecha futura');
    if (!await ask('¿Reiniciar el progreso?', 'Podrás recuperarlo en Copias internas.', [['ok', 'Reiniciar', 'danger']])) return;
    await db.snap('reset'); // Si la copia falla, no se reinicia nada.
    commit(s => C.resetProgress(s, date, ui.today));
    ui.year = +ui.today.slice(0, 4);
    close();
    render();
    toast('Progreso reiniciado');
  }
};

/* ---------- Eventos ---------- */
const run = fn => { try { fn()?.catch?.(fail); } catch (e) { fail(e); } };
let sliding = false;
document.addEventListener('touchstart', () => {}, { passive: true }); // activa :active en iOS
document.addEventListener('click', e => {
  if (e.target === sheetEl && Date.now() - openedAt > 400) return close();
  const el = e.target.closest('[data-a]');
  if (el && on[el.dataset.a]) run(() => on[el.dataset.a](el, e));
});
document.addEventListener('submit', e => {
  e.preventDefault();
  if (closing) return; // evita envíos dobles mientras se cierra
  run(() => submit[e.target.dataset.f]?.(e.target));
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.name === 'text') updatePreview();
  if (t.name === 'energy') {
    const v = +t.value;
    sliding = true;
    t.style.setProperty('--v', `${v}%`);
    $('energy-out').textContent = `${v}%`;
    $('energy-sub').textContent = V.energyText(v);
    $('energy-fill').setAttribute('width', 31 * v / 100);
    $('day').dataset.level = V.energyLevel(v);
  }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.name === 'energy') {
    const v = +t.value;
    sliding = false;
    commit(s => { s.energy[ui.today] = v; });
    return;
  }
  if (t.name === 'repeat' || t.name === 'mode') t.form.dataset[t.name] = t.value;
  if (t.name === 'repeat' && t.value === 'weekly' && !t.form.querySelector('[name=days]:checked')) {
    const date = t.form.elements.date.value;
    if (C.isDate(date)) t.form.querySelectorAll('[name=days]')[C.weekday(date)].checked = true;
  }
  if (t.dataset.cat) {
    const name = t.value.trim(), cat = S.cats.find(c => c.id === t.dataset.cat);
    if (name && cat) commit(() => { cat.name = name; }); else if (cat) t.value = cat.name;
  }
  if (t.id === 'file' && t.files[0]) {
    const file = t.files[0];
    t.value = '';
    run(async () => {
      if (file.size > 2e7) throw new Error('El archivo es demasiado grande.');
      let raw;
      try { raw = JSON.parse(await file.text()); } catch { throw new Error('El archivo está dañado o no es JSON.'); }
      await restore(raw);
    });
  }
});

/* Ventana inferior: arrastrar el tirador hacia abajo para cerrar */
const grab = $('grab');
let dragY = null;
const drop = e => {
  if (dragY === null) return;
  const far = e.type === 'pointerup' && e.clientY - dragY > 70;
  dragY = null;
  sheetEl.classList.remove('drag');
  if (far) close(); else sheetEl.style.translate = '';
};
grab?.addEventListener('pointerdown', e => {
  dragY = e.clientY;
  grab.setPointerCapture(e.pointerId);
  sheetEl.classList.add('drag');
});
grab?.addEventListener('pointermove', e => {
  if (dragY !== null) sheetEl.style.translate = `0 ${Math.max(0, e.clientY - dragY)}px`;
});
grab?.addEventListener('pointerup', drop);
grab?.addEventListener('pointercancel', drop);

/* Calendario anual: deslizar para elegir un cuadrado diminuto con precisión */
let scrubbing = null;
function scrub(e) {
  const h = scrubbing.el, r = h.getBoundingClientRect(), { first, off, cols, total } = h.dataset;
  const c = Math.min(cols - 1, Math.max(0, Math.floor((e.clientX - r.left) / r.width * cols)));
  const y = Math.min(6, Math.max(0, Math.floor((e.clientY - r.top) / r.height * 7))), i = c * 7 + y - off;
  const d = i >= 0 && i < +total ? C.addDays(first, i) : null;
  scrubbing.d = d && d <= ui.today ? d : null;
  if (!scrubbing.d) return;
  const { pct } = C.dayStats(S, d);
  $('heat-label').textContent = `${V.fShort(d)}: ${pct === null ? 'sin datos' : `${pct}%`}`;
  $('heat-cur').setAttribute('x', c * 7 + .7);
  $('heat-cur').setAttribute('y', y * 7 + .7);
}
main.addEventListener('pointerdown', e => { const el = e.target.closest('#heat'); if (el) { scrubbing = { el, d: null }; scrub(e); } });
main.addEventListener('pointermove', e => { if (scrubbing) scrub(e); });
main.addEventListener('pointerup', () => { const d = scrubbing?.d; scrubbing = null; if (d) setTimeout(() => sheet(V.daySheet(S, d, ui.today)), 30); });
main.addEventListener('pointercancel', () => { scrubbing = null; });

/* Teclado de iOS: mantiene la ventana por encima */
const vv = window.visualViewport;
const fit = () => document.documentElement.style.setProperty('--kb', `${Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop))}px`);
vv?.addEventListener('resize', fit);
vv?.addEventListener('scroll', fit);

/* Cambio de día, etiqueta «Ahora» y línea de hora actual */
function tick() {
  if (!S) return;
  const t = C.iso(new Date()), before = ui.now;
  ui.now = nowMin();
  if (t !== ui.today) {
    if (ui.date === ui.today) ui.date = t;
    if (ui.year === +ui.today.slice(0, 4)) ui.year = +t.slice(0, 4);
    ui.today = t;
    ui.prevPct = 0;
    render();
    autoSnap();
  } else if (ui.tab === 'hoy') { if (ui.now !== before && !sliding) render(); }
  else if ($('now')) $('now').style.top = `${ui.now * V.PX}px`;
}
setInterval(tick, 30000);
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (dirty) save(); } else tick(); });

/* ---------- Service Worker ---------- */
async function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
  let updating = false;
  const offer = w => toast('Nueva versión disponible', 'Actualizar', async () => { await save(); updating = true; w.postMessage('skip'); });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) location.reload(); });
  if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
}

/* ---------- Arranque ---------- */
async function recover(raw) {
  await db.snap('corrupt', raw);
  for (const x of await db.snaps()) {
    if (x.kind === 'corrupt') continue;
    try { const s = C.validate(C.wrap(x.state)); setTimeout(() => toast('Datos recuperados de la última copia interna'), 300); return s; } catch { /* prueba la anterior */ }
  }
  setTimeout(() => toast('No había ninguna copia válida. Restaura una desde Ajustes'), 300);
  return C.emptyState(ui.today);
}
async function boot() {
  try {
    const raw = await db.load();
    if (raw === undefined) S = C.emptyState(ui.today);
    else { try { S = C.validate(C.wrap(raw)); } catch { S = await recover(raw); } }
  } catch (e) {
    // Sin acceso a los datos no se arranca vacío: evita sobrescribir el historial.
    console.error(e);
    main.innerHTML = '<p class="empty">No se puede acceder a tus datos.<br>Si usas navegación privada, sal de ella. Si no, cierra la app y vuelve a abrirla.</p>';
    return;
  }
  render();
  registerSW().catch(console.error);
  autoSnap();
  try { ui.persisted = await navigator.storage?.persisted?.() || await navigator.storage?.persist?.() || false; } catch { /* informativo */ }
  if (ui.tab === 'ajustes') render();
}
boot();
