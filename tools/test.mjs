import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../core.js';

const T = '2026-12-27'; // domingo
const base = (start = '2026-12-01') => C.emptyState(start);
const f = (o = {}) => ({ title: 'Leer', date: T, time: null, dur: 30, repeat: 'none', days: [], every: 1, steps: [], ...o });

test('crear, editar, mover y eliminar', () => {
  const s = base(), a = C.addAct(s, f());
  C.toggleDone(s, a.id, T, 1);
  C.editAct(s, a.id, T, f({ title: 'Leer más', date: '2026-12-26' }), 'one', T);
  assert.equal(C.occurrences(s, T).length, 0);
  assert.equal(C.occurrences(s, '2026-12-26')[0].title, 'Leer más');
  assert.equal(C.dayStats(s, '2026-12-26').pct, 100);
  C.removeAct(s, a.id, '2026-12-26', 'one');
  assert.equal(s.acts.length, 0);
  assert.deepEqual(s.done, {});
});

test('completar una repetición no afecta a otros días', () => {
  const s = base(), a = C.addAct(s, f({ repeat: 'daily' }));
  assert.equal(C.toggleDone(s, a.id, T, 1), true);
  assert.equal(C.dayStats(s, T).pct, 100);
  assert.equal(C.dayStats(s, C.addDays(T, 1)).pct, 0);
  assert.equal(C.toggleDone(s, a.id, T, 1), false);
  assert.equal(C.dayStats(s, T).pct, 0);
});

test('días concretos y cada dos semanas', () => {
  const s = base(), a = C.addAct(s, f({ repeat: 'weekly', days: [0], every: 2 }));
  assert.equal(C.occurs(a, '2026-12-28'), true);
  assert.equal(C.occurs(a, '2027-01-04'), false);
  assert.equal(C.occurs(a, '2027-01-11'), true);
  const b = C.addAct(s, f({ repeat: 'weekly', days: [1, 3] }));
  assert.deepEqual([28, 29, 30, 31].map(d => C.occurs(b, `2026-12-${d}`)), [false, true, false, true]);
});

test('editar desde un día conserva el pasado', () => {
  const s = base(), a = C.addAct(s, f({ date: '2026-12-20', repeat: 'daily' }));
  C.toggleDone(s, a.id, '2026-12-21', 1);
  C.toggleDone(s, a.id, T, 1);
  C.editAct(s, a.id, '2026-12-25', f({ title: 'Nuevo', date: '2026-12-25', repeat: 'daily' }), 'future', T);
  assert.equal(C.occurrences(s, '2026-12-21')[0].title, 'Leer');
  assert.equal(C.occurrences(s, T)[0].title, 'Nuevo');
  for (const d of ['2026-12-21', T]) assert.deepEqual(C.dayStats(s, d), { planned: 1, done: 1, pct: 100 });
});

test('editar y eliminar una sola repetición', () => {
  const s = base(), a = C.addAct(s, f({ repeat: 'daily' })), next = C.addDays(T, 1);
  C.editAct(s, a.id, T, f({ title: 'Especial', repeat: 'daily' }), 'one', T);
  assert.deepEqual(C.occurrences(s, T).map(x => x.title), ['Especial']);
  assert.deepEqual(C.occurrences(s, next).map(x => x.title), ['Leer']);
  C.removeAct(s, a.id, next, 'one');
  assert.equal(C.occurrences(s, next).length, 0);
  assert.equal(C.occurrences(s, C.addDays(T, 2)).length, 1);
});

test('pausar y reanudar conserva el historial', () => {
  const s = base(), a = C.addAct(s, f({ date: '2026-12-20', repeat: 'daily' }));
  C.togglePause(s, a.id, '2026-12-22');
  assert.equal(C.occurs(a, '2026-12-21'), true);
  assert.equal(C.occurs(a, '2026-12-23'), false);
  C.togglePause(s, a.id, '2026-12-25');
  assert.equal(C.occurs(a, '2026-12-24'), false);
  assert.equal(C.occurs(a, '2026-12-25'), true);
});

test('porcentajes, días vacíos y medias', () => {
  const s = base();
  assert.equal(C.dayStats(s, T).pct, null);
  const l = [1, 2, 3].map(n => C.addAct(s, f({ title: `A${n}`, date: '2026-12-26' })));
  C.toggleDone(s, l[0].id, '2026-12-26', 1);
  C.toggleDone(s, l[1].id, '2026-12-26', 1);
  assert.equal(C.dayStats(s, '2026-12-26').pct, 67);
  assert.equal(C.average(s, '2026-12-01', T, T), 67);
  assert.equal(C.series(s, 'semana', T, 600).at(-2).y, 67);
  assert.equal(C.series(s, 'mes', T, 600).length, 30);
  assert.equal(C.series(s, 'ano', T, 600).at(-1).y, 67);
  assert.deepEqual(C.series(s, 'dia', T, 600), []);
});

test('racha: los días sin actividades no la rompen', () => {
  const s = base();
  for (const d of ['2026-12-23', '2026-12-26']) C.toggleDone(s, C.addAct(s, f({ date: d })).id, d, 1);
  C.addAct(s, f({ date: '2026-12-22' }));
  assert.equal(C.streak(s, T), 2);
});

test('máximo tres prioridades', () => {
  const s = base(), ids = [1, 2, 3, 4].map(n => C.addAct(s, f({ title: `A${n}` })).id);
  assert.deepEqual(ids.map(id => C.setPriority(s, id, T, true)), [true, true, true, false]);
  assert.equal(C.priorities(s, T).length, 3);
});

test('los pasos completan la actividad', () => {
  const s = base(), a = C.addAct(s, f({ steps: ['Uno', 'Dos'] }));
  C.toggleStep(s, a.id, T, 'Uno', 1);
  assert.equal(C.dayStats(s, T).pct, 0);
  C.toggleStep(s, a.id, T, 'Dos', 1);
  assert.equal(C.dayStats(s, T).pct, 100);
});

test('mover algo atrasado no maquilla el pasado', () => {
  const s = base(), a = C.addAct(s, f({ date: '2026-12-26' }));
  assert.equal(C.overdue(s, T).length, 1);
  C.moveAct(s, a.id, T, T);
  assert.deepEqual(C.dayStats(s, '2026-12-26'), { planned: 1, done: 0, pct: 0 });
  assert.equal(C.occurrences(s, T).length, 1);
});

test('objetivos con datos reales', () => {
  const s = base(), g = C.makeGoal({ name: 'Constancia', target: 4 });
  s.goals.push(g);
  const a = C.addAct(s, f({ goalId: g.id }));
  C.toggleDone(s, a.id, T, 1);
  assert.deepEqual(C.goalProgress(s, g), { value: 1, pct: 25 });
});

test('exportar, restaurar y rechazar copias dañadas', () => {
  const s = base(), a = C.addAct(s, f({ repeat: 'weekly', days: [6], time: '18:00', steps: ['Uno'] }));
  C.toggleDone(s, a.id, T, 5);
  C.setPriority(s, a.id, T, true);
  s.energy[T] = 70;
  const copy = JSON.parse(JSON.stringify(C.wrap(s)));
  assert.deepEqual(C.validate(copy), s);
  assert.throws(() => C.validate({ app: 'otra' }));
  copy.state.energy[T] = 500;
  assert.throws(() => C.validate(copy));
  copy.state.energy[T] = 50;
  copy.state.acts[0].date = '2026-02-31';
  assert.throws(() => C.validate(copy));
});

test('reiniciar limpia estadísticas y conserva las series', () => {
  const s = base(), a = C.addAct(s, f({ date: '2026-12-20', repeat: 'daily' }));
  C.addAct(s, f({ date: '2026-12-21' }));
  C.toggleDone(s, a.id, '2026-12-21', 1);
  s.energy[T] = 60;
  C.resetProgress(s, T, T);
  assert.deepEqual([s.done, s.energy, s.startDate, s.acts.length], [{}, {}, T, 1]);
  assert.equal(C.dayStats(s, '2026-12-21').pct, null);
  assert.equal(C.dayStats(s, T).pct, 0);
});

test('creación rápida en español', () => {
  const q = t => C.parseQuick(t, T);
  const a = q('gimnasio mañana 18:00 1h');
  assert.deepEqual([a.title, a.date, a.time, a.dur], ['Gimnasio', '2026-12-28', '18:00', 60]);
  const b = q('Inglés lunes y jueves 17:00 45 min');
  assert.deepEqual([b.title, b.repeat, b.days, b.dur], ['Inglés', 'weekly', [0, 3], 45]);
  const c = q('Leer 10 páginas cada día');
  assert.deepEqual([c.title, c.repeat], ['Leer 10 páginas', 'daily']);
  const d = q('Estudiar por la mañana');
  assert.deepEqual([d.title, d.date], ['Estudiar por la mañana', T]);
  assert.equal(q('Examen 31/02').title, 'Examen 31/02');
  assert.equal(q('Examen 15 de junio').date, '2027-06-15');
  assert.equal(q('Cena a las 9 de la noche').time, '21:00');
});
