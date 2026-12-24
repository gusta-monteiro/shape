'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const DATA = require('../data.js');
const L = require('../logic.js');

const cfg = { ...DATA.config, cycleStartDate: '2026-12-21' }; // segunda

// percorre os dias "vivendo" a rotina: em cada dia, hoje = esse dia; treina conforme o plano,
// exceto nos dias listados em `skip`.
function simulate(days, skip = []) {
  const completions = {};
  const out = [];
  let d = L.parseISO(cfg.cycleStartDate);
  for (let i = 0; i < days; i++, d = L.addDays(d, 1)) {
    const key = L.dayKey(d);
    const p = L.planDay(key, { cfg, completions, todayKey: key });
    if (p.kind === 'train') {
      if (!skip.includes(key)) { completions[key] = p.letter; out.push(p.letter); } else out.push('falta');
    } else out.push(p.kind === 'rest' ? `(${p.abs})` : '-');
  }
  return out;
}

test('rotação: 2 semanas sem faltas seguem A→B→C→D contínuo', () => {
  assert.deepEqual(simulate(14), [
    'A', 'B', 'C', '(abs1)', 'D', 'A', '(abs2)',
    'B', 'C', 'D', '(abs1)', 'A', 'B', '(abs2)',
  ]);
});

test('rotação: falta no meio não pula a sequência', () => {
  // falta na quarta 23/12: sexta faz o C que ficou pendente
  assert.deepEqual(simulate(14, ['2026-12-23']), [
    'A', 'B', 'falta', '(abs1)', 'C', 'D', '(abs2)',
    'A', 'B', 'C', '(abs1)', 'D', 'A', '(abs2)',
  ]);
});

test('rotação: novo ciclo começa pelo A e quinta/domingo são sempre descanso ativo', () => {
  const todayKey = '2026-12-21';
  for (let i = 0; i < 60; i++) {
    const key = L.dayKey(L.addDays(L.parseISO(todayKey), i));
    const p = L.planDay(key, { cfg, completions: {}, todayKey });
    const wd = L.parseISO(key).getDay();
    if (wd === 4) assert.equal(p.abs, 'abs1');
    if (wd === 0) assert.equal(p.abs, 'abs2');
    if (wd === 4 || wd === 0) assert.equal(p.kind, 'rest');
  }
  assert.equal(L.planDay('2026-12-21', { cfg, completions: {}, todayKey }).letter, 'A');
});

test('rotação: projeção futura e status perdido', () => {
  const completions = { '2026-12-21': 'A' };
  const todayKey = '2026-12-23'; // terça (22) faltou
  const opts = { cfg, completions, todayKey };
  assert.equal(L.planDay('2026-12-22', opts).status, 'missed');
  const hoje = L.planDay('2026-12-23', opts);
  assert.equal(hoje.letter, 'B');
  assert.equal(hoje.status, 'pending');
  assert.equal(L.planDay('2026-12-25', opts).letter, 'C');
  assert.equal(L.planDay('2026-12-26', opts).letter, 'D');
  assert.equal(L.planDay('2026-12-20', opts).status, 'legacy');
});

test('cardio: 15/30 nas semanas 1–2, 25/40 a partir da semana 3, fase 3 só com confirmação', () => {
  const c = DATA.cardio;
  const s = cfg.cycleStartDate;
  const w1 = L.cardioTarget('2026-12-21', c, s, false);
  const w2 = L.cardioTarget('2027-01-03', c, s, false);
  const w3 = L.cardioTarget('2027-01-04', c, s, false);
  assert.deepEqual([w1.week, w1.train, w1.rest, w1.weekly], [1, 15, 30, 135]);
  assert.deepEqual([w2.week, w2.train, w2.rest], [2, 15, 30]);
  assert.deepEqual([w3.week, w3.train, w3.rest, w3.weekly], [3, 25, 40, 205]);
  const p3 = L.cardioTarget('2027-01-04', c, s, true);
  assert.deepEqual([p3.train, p3.rest, p3.weekly], [30, 50, 250]);
  // sem confirmação, nunca vai para a fase 3, mesmo muito depois
  assert.equal(L.cardioTarget('2027-06-01', c, s, false).train, 25);
});

const prog = DATA.progression;

test('carga: 60–70% só quando o último registro tem mais de 4 semanas', () => {
  const ref = [{ date: '2026-09-23', weight: 55, reps: '7' }];
  const s = L.suggestLoad(ref, '2026-12-21', prog);
  assert.equal(s.kind, 'return');
  assert.equal(s.low, 33);   // 55 × 0,6
  assert.equal(s.high, 38.5); // 55 × 0,7
  // exatamente 28 dias: ainda não é retomada
  assert.equal(L.suggestLoad([{ date: '2026-11-23', weight: 50, reps: '8,8' }], '2026-12-21', prog).kind, 'keep');
  // 29 dias: retomada
  assert.equal(L.suggestLoad([{ date: '2026-11-22', weight: 50, reps: '8,8' }], '2026-12-21', prog).kind, 'return');
});

test('carga: retomada dura 2 semanas a partir da volta, depois progressão normal', () => {
  const h = [
    { date: '2026-09-23', weight: 55, reps: '7' },
    { date: '2026-12-21', weight: 35, reps: '10,10' },
  ];
  const mid = L.suggestLoad(h, '2026-12-30', prog);
  assert.equal(mid.kind, 'return');
  assert.equal(mid.base, 55);
  const after = L.suggestLoad(h, '2027-01-04', prog);
  assert.equal(after.kind, 'increase');
  assert.equal(after.weight, 37.5);
});

test('carga: 2 × 10 → aumento; abaixo disso mantém; sem registro → em branco', () => {
  assert.equal(L.suggestLoad([{ date: '2026-12-20', weight: 40, reps: '10,11' }], '2026-12-22', prog).weight, 42.5);
  assert.equal(L.suggestLoad([{ date: '2026-12-20', weight: 40, reps: '2x10' }], '2026-12-22', prog).kind, 'increase');
  assert.equal(L.suggestLoad([{ date: '2026-12-20', weight: 40, reps: '10,9' }], '2026-12-22', prog).kind, 'keep');
  assert.equal(L.suggestLoad([{ date: '2026-12-20', weight: 10, reps: '10,10' }], '2026-12-22', prog).weight, 11);
  assert.equal(L.suggestLoad([], '2026-12-22', prog).kind, 'none');
});

test('dieta: totais somados das refeições, sem banana', () => {
  const { plan } = L.dietTotals(DATA.diet.meals, [], null);
  assert.deepEqual(plan, { kcal: 1769, p: 156, c: 187, g: 41 });
  const aulait = DATA.diet.coffee.options.find(o => o.id === 'aulait');
  const t = L.dietTotals(DATA.diet.meals, [true, false, false, false, false], aulait);
  assert.equal(t.eaten.kcal, 455);
  assert.equal(L.mentionsExcluded(DATA.diet), false);
  assert.equal(L.mentionsExcluded({ ...DATA.diet, swaps: ['Mamão ↔ banana'] }), true);
});

test('check-in: média de 7 dias, manutenção e avisos', () => {
  const w = [{ d: '2026-12-15', kg: 111 }, { d: '2026-12-18', kg: 110 }, { d: '2026-12-21', kg: 109 }];
  assert.equal(L.avg7(w, '2026-12-21'), 110);
  assert.equal(L.avg7(w, '2026-12-22'), 109.5); // 15/12 sai da janela
  assert.equal(L.maintenance(110, 175, 25, 1.375), 2851);

  const base = { todayKey: '2027-01-25', cycleStartKey: '2026-12-21', goals: DATA.goals, phase3: false };
  // peso parado → fase 3 do cardio
  const flat = [{ d: '2027-01-08', kg: 105 }, { d: '2027-01-11', kg: 105 }, { d: '2027-01-22', kg: 105 }, { d: '2027-01-25', kg: 104.9 }];
  assert.ok(L.checkinAlerts({ ...base, weights: flat }).some(a => a.id === 'plateau'));
  // perda rápida após as 2 primeiras semanas
  const fast = [{ d: '2027-01-15', kg: 106 }, { d: '2027-01-18', kg: 106 }, { d: '2027-01-25', kg: 104.5 }];
  assert.ok(L.checkinAlerts({ ...base, weights: fast }).some(a => a.id === 'fast'));
  // 5 semanas em 1.800 → reavaliar
  assert.ok(L.checkinAlerts({ ...base, weights: [] }).some(a => a.id === 'review'));
  // sono ruim → ~2.000
  assert.ok(L.checkinAlerts({ ...base, weights: [], sleepAvg: 2 }).some(a => a.id === 'recovery'));
  // 5 kg perdidos → recalcular
  const r = L.checkinAlerts({ ...base, weights: [{ d: '2027-01-25', kg: 104.5 }], startKg: 110, profile: { age: 25, heightCm: 175 } });
  assert.ok(r.find(a => a.id === 'recalc').text.includes('kcal/dia'));
});

test('carga caindo 2 semanas seguidas', () => {
  const byEx = {
    a: [{ date: '2027-01-04', weight: 50 }, { date: '2027-01-11', weight: 48 }, { date: '2027-01-18', weight: 46 }],
    b: [{ date: '2027-01-05', weight: 30 }, { date: '2027-01-12', weight: 28 }, { date: '2027-01-19', weight: 27 }],
  };
  assert.equal(L.loadFallingStreak(byEx, '2027-01-20', 28), 2);
  assert.equal(L.loadFallingStreak({ a: byEx.a }, '2027-01-20', 28), 0);
});

test('séries: linhas padrão por exercício e resumo das séries de trabalho', () => {
  const s = DATA.setScheme;
  const A = DATA.workouts.A.exercises;
  const types = (ex) => L.defaultSetRows(ex, s).map(r => r.t + r.ex).join(' ');
  assert.equal(types(A[0]), 'W0 P0 P0 T0 T0');          // com aquecimento
  assert.equal(types(A[1]), 'P0 P0 T0 T0');             // padrão
  assert.equal(types(DATA.workouts.B.exercises[5]), 'T0 T0 T0 T0'); // panturrilha 4 × 8–12
  assert.equal(types(A[5]), 'P0 P0 T0 T0 P1 P1 T1 T1'); // bi-set: cada exercício

  const sets = [
    { t: 'P', ex: 0, kg: 20, reps: 5 }, { t: 'T', ex: 0, kg: 40, reps: 10 }, { t: 'T', ex: 0, kg: 40, reps: 10 },
    { t: 'T', ex: 1, kg: 15, reps: 9 },
  ];
  assert.deepEqual(L.summarizeSets(sets, 0), { weight: 40, reps: '10,10' });
  assert.deepEqual(L.summarizeSets(sets, 1), { weight: 15, reps: '9' });
  // o resumo alimenta a carga sugerida: 2 × 10 → aumento
  const sm = L.summarizeSets(sets, 0);
  assert.equal(L.suggestLoad([{ date: '2026-12-21', ...sm }], '2026-12-23', DATA.progression).weight, 42.5);
});

test('rotação: treino conta como feito com qualquer registro, não só com tudo marcado', () => {
  const log = { 'A::Remada Articulada Pronada': { sets: [{ t: 'T', ex: 0, kg: 30, reps: 10 }], weight: 30, reps: '10' } };
  assert.equal(L.trainingDone({ letter: 'A', workout: false, exDone: [] }, L.logHasData(log)), true);
  assert.equal(L.trainingDone({ letter: 'A', workout: false, exDone: [true, false] }, false), true);
  assert.equal(L.trainingDone({ letter: 'A', workout: true, exDone: [] }, false), true);
  assert.equal(L.trainingDone({ letter: 'A', workout: false, exDone: [false] }, false), false);
  assert.equal(L.trainingDone({ letter: null, workout: true }, true), false);
  // séries vazias não contam
  assert.equal(L.logHasData({ x: { sets: [{ t: 'T', kg: null, reps: null }], weight: null, reps: '' } }), false);

  // seg: só registrou séries do A → ter vira B
  const completions = {};
  const s1 = { letter: 'A', workout: false, exDone: [] };
  if (L.trainingDone(s1, L.logHasData(log))) completions['2026-12-21'] = s1.letter;
  assert.equal(L.planDay('2026-12-22', { cfg, completions, todayKey: '2026-12-22' }).letter, 'B');
});

test('rotação: A na segunda e B na terça (ajuste do ciclo) → quarta é C', () => {
  const completions = { ...DATA.config.seedCompletions };
  const opts = { cfg, completions, todayKey: '2026-12-23' };
  assert.equal(L.planDay('2026-12-21', opts).status, 'done');
  assert.equal(L.planDay('2026-12-22', opts).letter, 'B');
  assert.equal(L.planDay('2026-12-23', opts).letter, 'C');
  assert.equal(L.planDay('2026-12-25', opts).letter, 'D');
});
