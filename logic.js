/* Lógica pura do Shape (sem DOM, sem localStorage) — roda no navegador e no Node (testes). */
(function (root) {
  'use strict';

  const SEQ = ['A', 'B', 'C', 'D'];
  const DAY = 86400000;

  /* ---------------- datas ---------------- */
  function parseISO(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
  function dayKey(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function addDays(d, n) { const c = new Date(d); c.setDate(c.getDate() + n); return c; }
  function mondayOf(d) { return addDays(d, -((d.getDay() + 6) % 7)); }
  function daysBetween(a, b) { return Math.round((toDate(b) - toDate(a)) / DAY); }
  function toDate(x) { return typeof x === 'string' ? parseISO(x) : x; }

  /* ---------------- semana / rotação ---------------- */
  function dayKind(date, cfg) {
    const wd = toDate(date).getDay();
    if (cfg.activeRestDays[wd]) return { kind: 'rest', abs: cfg.activeRestDays[wd] };
    if (cfg.trainingWeekdays.includes(wd)) return { kind: 'train' };
    return { kind: 'off' };
  }

  function nextLetter(letter) { return letter ? SEQ[(SEQ.indexOf(letter) + 1) % 4] : 'A'; }

  // último treino concluído em [cycleStart, limitKey] (inclusivo se inclusive=true)
  function lastCompletion(completions, cycleStartKey, limitKey, inclusive) {
    let best = null;
    for (const k of Object.keys(completions)) {
      if (k < cycleStartKey) continue;
      if (inclusive ? k > limitKey : k >= limitKey) continue;
      if (!best || k > best) best = k;
    }
    return best ? completions[best] : null;
  }

  /**
   * Plano de um dia.
   * opts: { cfg, completions: {dateKey: letra concluída}, restDone: {dateKey: true}, todayKey }
   * status: done | pending | missed | future | legacy
   * O treino sugerido é sempre o seguinte ao último concluído — faltas não pulam a sequência.
   */
  function planDay(date, opts) {
    const { cfg, completions = {}, restDone = {}, todayKey } = opts;
    const key = typeof date === 'string' ? date : dayKey(date);
    const startKey = cfg.cycleStartDate;
    const k = dayKind(key, cfg);
    const base = { date: key, kind: k.kind, abs: k.abs || null, letter: null };

    if (key < startKey) return { ...base, status: 'legacy' };

    const when = key < todayKey ? 'past' : key === todayKey ? 'today' : 'future';

    if (k.kind !== 'train') {
      const done = !!restDone[key];
      return { ...base, status: done ? 'done' : when === 'past' ? 'missed' : when === 'today' ? 'pending' : 'future' };
    }

    if (completions[key]) return { ...base, letter: completions[key], status: 'done' };

    if (when !== 'future') {
      const letter = nextLetter(lastCompletion(completions, startKey, key, false));
      return { ...base, letter, status: when === 'past' ? 'missed' : 'pending' };
    }

    // futuro: projeta a partir do último concluído até hoje (inclusive)
    let cursor = nextLetter(lastCompletion(completions, startKey, todayKey, true));
    for (let d = parseISO(todayKey > startKey ? todayKey : startKey); dayKey(d) < key; d = addDays(d, 1)) {
      const dk = dayKey(d);
      if (dayKind(dk, cfg).kind === 'train' && !completions[dk]) cursor = nextLetter(cursor);
    }
    return { ...base, letter: cursor, status: 'future' };
  }

  /**
   * Dia de treino conta como FEITO para a rotação quando tem a letra gravada e qualquer sinal
   * de que o treino aconteceu: tudo concluído, algum exercício marcado ou alguma série/carga
   * registrada. (Antes exigia os 6 exercícios marcados — quem só registrava séries ficava
   * preso no mesmo treino.)
   */
  function trainingDone(dayState, hasLog) {
    if (!dayState || !SEQ.includes(dayState.letter)) return false;
    return Boolean(dayState.workout) || (Array.isArray(dayState.exDone) && dayState.exDone.some(Boolean)) || Boolean(hasLog);
  }
  // registro do dia tem algum dado real (kg ou reps em alguma série)?
  function logHasData(log) {
    if (!log || typeof log !== 'object') return false;
    return Object.values(log).some(v => v && (
      v.weight != null || (v.reps && String(v.reps).trim()) ||
      (Array.isArray(v.sets) && v.sets.some(s => s && (s.kg != null || s.reps != null)))));
  }

  /* Rotação antiga (por data), só para rotular o histórico anterior ao novo ciclo. */
  function legacyLetter(date, cfg, legacy) {
    const d0 = toDate(date);
    if (dayKind(d0, cfg).kind !== 'train') return null;
    const anchor = parseISO(legacy.anchorDate);
    let count = 0;
    if (d0 >= anchor) {
      for (let d = addDays(anchor, 1); d <= d0; d = addDays(d, 1)) if (dayKind(d, cfg).kind === 'train') count++;
      return SEQ[(legacy.anchorWorkoutIndex + count) % 4];
    }
    for (let d = d0; d < anchor; d = addDays(d, 1)) if (dayKind(d, cfg).kind === 'train') count++;
    return SEQ[((legacy.anchorWorkoutIndex - count) % 4 + 4) % 4];
  }

  /* ---------------- cardio ---------------- */
  function cycleWeek(date, cycleStartKey) {
    return Math.floor(daysBetween(mondayOf(parseISO(cycleStartKey)), mondayOf(toDate(date))) / 7) + 1;
  }

  /** Meta de cardio do dia/semana. phase3 só entra com confirmação do usuário. */
  function cardioTarget(date, cardioCfg, cycleStartKey, phase3) {
    const week = Math.max(1, cycleWeek(date, cycleStartKey));
    let phase = cardioCfg.phases[0];
    for (const p of cardioCfg.phases) if (week >= p.fromWeek) phase = p;
    if (phase3) phase = cardioCfg.plateau;
    return { week, phase: phase.id, label: phase.label, train: phase.train, rest: phase.rest, weekly: phase.train * 5 + phase.rest * 2 };
  }

  /* ---------------- carga sugerida ---------------- */
  function parseReps(s) {
    if (!s) return [];
    const str = String(s).toLowerCase();
    const m = str.match(/^\s*(\d+)\s*[x×]\s*(\d+)\s*$/);
    if (m) return new Array(Number(m[1])).fill(Number(m[2]));
    return (str.match(/\d+/g) || []).map(Number);
  }

  function hitTarget(reps, prog) {
    const r = parseReps(reps);
    if (r.length < prog.targetSets) return false;
    return r.slice(-prog.targetSets).every(n => n >= prog.targetReps);
  }

  function roundHalf(n) { return Math.round(n * 2) / 2; }
  function increment(w) { return w < 20 ? 1 : 2.5; }

  /**
   * history: registros do exercício ANTES de dateKey, [{date, weight, reps}] (qualquer ordem).
   * Retorna { kind: 'none' | 'return' | 'increase' | 'keep', ... }.
   *  - return: último registro (ou a volta após uma pausa) com mais de 4 semanas → 60–70%
   *    da carga anterior à pausa, por 2 semanas, sem ir à falha.
   *  - increase: completou 2 × 10 → pequeno aumento.
   *  - keep: repetir a carga.
   *  - none: sem registro → deixar em branco.
   */
  function suggestLoad(history, dateKey, prog) {
    const h = history.filter(x => x && x.date < dateKey && typeof x.weight === 'number')
      .sort((a, b) => (a.date < b.date ? 1 : -1));
    if (!h.length) return { kind: 'none' };
    const latest = h[0];
    const pct = prog.returnPct;
    const mk = (base, since) => ({ kind: 'return', base, since, low: roundHalf(base * pct[0]), high: roundHalf(base * pct[1]) });

    if (daysBetween(latest.date, dateKey) > prog.returnAfterDays) return mk(latest.weight, dateKey);

    // pausa mais recente dentro do histórico: retomada vale por N semanas a partir da volta
    for (let i = 0; i < h.length - 1; i++) {
      if (daysBetween(h[i + 1].date, h[i].date) > prog.returnAfterDays) {
        const since = h[i].date;
        if (daysBetween(since, dateKey) < prog.returnWeeks * 7) return mk(h[i + 1].weight, since);
        break;
      }
    }
    if (hitTarget(latest.reps, prog)) return { kind: 'increase', weight: roundHalf(latest.weight + increment(latest.weight)), from: latest.weight };
    return { kind: 'keep', weight: latest.weight };
  }

  /* ---------------- séries (registro por série) ---------------- */
  // "1–2 × 15–20" → 1 · "4 × 8–12" → 4 (limite inferior da faixa de séries)
  function setCount(spec) {
    const m = String(spec).match(/^\s*(\d+)/);
    return m ? Number(m[1]) : 1;
  }
  const SET_TYPES = { Aquecimento: 'W', Preparação: 'P', Trabalho: 'T' };
  /**
   * Linhas padrão de séries de um exercício: [{t:'W'|'P'|'T', ex: índice do exercício no bi-set}].
   * Bi-set: cada exercício com 2 de preparação + 2 de trabalho.
   */
  function defaultSetRows(ex, scheme) {
    const rows = [];
    if (ex.pair) {
      const parts = ex.name.split(' + ');
      parts.forEach((_, i) => {
        for (let k = 0; k < 2; k++) rows.push({ t: 'P', ex: i });
        for (let k = 0; k < 2; k++) rows.push({ t: 'T', ex: i });
      });
      return rows;
    }
    const specs = ex.sets || (ex.warmup ? [scheme.warmup] : []).concat([scheme.prep, scheme.work]);
    for (const [label, spec] of specs) {
      const t = SET_TYPES[label] || 'T';
      for (let k = 0; k < setCount(spec); k++) rows.push({ t, ex: 0 });
    }
    return rows;
  }
  /**
   * Resumo das séries de TRABALHO de um exercício (ou de um dos exercícios do bi-set):
   * weight = maior carga, reps = repetições na ordem ("10,9"). Mantém o formato antigo do
   * registro, usado pela carga sugerida e pelo histórico.
   */
  function summarizeSets(sets, sub) {
    const work = (sets || []).filter(s => s && s.t === 'T' && (s.ex || 0) === (sub || 0));
    const kgs = work.map(s => s.kg).filter(n => typeof n === 'number');
    const reps = work.map(s => s.reps).filter(n => typeof n === 'number');
    return { weight: kgs.length ? Math.max(...kgs) : null, reps: reps.join(',') };
  }

  /* ---------------- dieta ---------------- */
  function r1(n) { return Math.round(n * 10) / 10; }
  function sumMacros(list) {
    const t = { kcal: 0, p: 0, c: 0, g: 0 };
    for (const m of list) { t.kcal += m.kcal || 0; t.p += m.p || 0; t.c += m.c || 0; t.g += m.g || 0; }
    return { kcal: r1(t.kcal), p: r1(t.p), c: r1(t.c), g: r1(t.g) };
  }
  /** Totais do plano e do consumido (refeições marcadas + café), calculados das refeições. */
  function dietTotals(meals, doneFlags, coffee) {
    const extra = coffee ? [coffee] : [];
    const plan = sumMacros(meals.concat(extra));
    const eaten = sumMacros(meals.filter((_, i) => doneFlags && doneFlags[i]).concat(extra));
    return { plan, eaten };
  }
  function mentionsExcluded(diet) {
    const words = (diet.excluded || []).map(w => w.toLowerCase());
    const texts = [];
    diet.meals.forEach(m => texts.push(m.name, ...m.items));
    texts.push(...diet.swaps);
    return texts.some(t => words.some(w => t.toLowerCase().includes(w)));
  }

  /* ---------------- check-in ---------------- */
  function avgWindow(weights, endKey, days) {
    const startKey = dayKey(addDays(parseISO(endKey), -(days - 1)));
    const xs = weights.filter(w => w.d >= startKey && w.d <= endKey).map(w => w.kg);
    if (!xs.length) return null;
    return r1(xs.reduce((a, b) => a + b, 0) / xs.length);
  }
  function avg7(weights, endKey) { return avgWindow(weights, endKey, 7); }

  /** Mifflin-St Jeor (homem) × fator de atividade. */
  function maintenance(weightKg, heightCm, age, factor) {
    return Math.round((10 * weightKg + 6.25 * heightCm - 5 * age + 5) * (factor || 1.375));
  }

  /**
   * Semanas em que a carga caiu: para cada exercício, compara cada registro com o anterior
   * (só se o anterior tiver ≤ 4 semanas — retomada não conta). Semana "caindo" = mais
   * quedas que subidas e pelo menos 2 quedas. byExercise: {key: [{date, weight}]}.
   * Retorna o número de semanas seguidas caindo, terminando na semana atual ou na anterior.
   */
  function loadFallingStreak(byExercise, todayKey, maxGap) {
    const weeks = {};
    for (const list of Object.values(byExercise)) {
      const s = list.filter(x => typeof x.weight === 'number').sort((a, b) => (a.date < b.date ? -1 : 1));
      for (let i = 1; i < s.length; i++) {
        if (daysBetween(s[i - 1].date, s[i].date) > maxGap) continue;
        const wk = dayKey(mondayOf(parseISO(s[i].date)));
        const w = weeks[wk] || (weeks[wk] = { up: 0, down: 0 });
        if (s[i].weight < s[i - 1].weight) w.down++;
        else if (s[i].weight > s[i - 1].weight) w.up++;
      }
    }
    const falling = (wk) => { const w = weeks[wk]; return !!w && w.down >= 2 && w.down > w.up; };
    let monday = mondayOf(parseISO(todayKey));
    if (!falling(dayKey(monday))) monday = addDays(monday, -7);
    let streak = 0;
    while (falling(dayKey(monday)) && streak < 52) { streak++; monday = addDays(monday, -7); }
    return streak;
  }

  /**
   * Avisos do check-in — só sugestões; nunca alteram metas.
   * ctx: { weights:[{d,kg}], todayKey, cycleStartKey, phase3, sleepAvg, loadFallingWeeks,
   *        dietReviewedAt, startKg, recalcAckStep, profile:{age,heightCm}, goals }
   */
  function checkinAlerts(ctx) {
    const out = [];
    const { weights, todayKey, cycleStartKey, goals } = ctx;
    const now = avg7(weights, todayKey);
    const back = (n) => avg7(weights, dayKey(addDays(parseISO(todayKey), -n)));
    const daysIn = daysBetween(cycleStartKey, todayKey);

    // 1) média parada por 2–3 semanas
    const a14 = back(14);
    if (now != null && a14 != null && a14 - now < 0.3) {
      out.push({ id: 'plateau', text: ctx.phase3
        ? 'Média do peso parada há 2+ semanas, mesmo com a fase 3 do cardio. Reavalie com calma antes de cortar comida.'
        : 'Média do peso parada há 2+ semanas. Sugestão: ativar a fase 3 do cardio (30/50 min) antes de cortar comida.' });
    }
    // 2) perda acima de 1 kg/semana após as 2 primeiras semanas
    const a7 = back(7);
    if (daysIn >= 14 && now != null && a7 != null && a7 - now > 1) {
      out.push({ id: 'fast', text: `Perda de ${String(r1(a7 - now)).replace('.', ',')} kg na última semana (acima de 1 kg). Sugestão: subir para ~2.100 kcal.` });
    }
    // 3) carga caindo 2 semanas seguidas ou sono ruim
    if ((ctx.loadFallingWeeks || 0) >= 2 || (ctx.sleepAvg != null && ctx.sleepAvg <= 2)) {
      out.push({ id: 'recovery', text: 'Carga caindo há 2 semanas ou sono ruim. Sugestão: ~2.000 kcal antes de cortar treino.' });
    }
    // 4) 4–6 semanas em 1.800 kcal
    const reviewFrom = ctx.dietReviewedAt && ctx.dietReviewedAt > cycleStartKey ? ctx.dietReviewedAt : cycleStartKey;
    const weeksOn = Math.floor(daysBetween(reviewFrom, todayKey) / 7);
    if (weeksOn >= 4) {
      out.push({ id: 'review', ack: true, text: `${weeksOn} semanas em ${goals.kcal.toLocaleString('pt-BR')} kcal. Hora de reavaliar a dieta.` });
    }
    // 5) a cada 5 kg perdidos: recalcular manutenção
    if (ctx.startKg && now != null) {
      const step = Math.floor((ctx.startKg - now) / 5);
      if (step >= 1 && step > (ctx.recalcAckStep || 0)) {
        const p = ctx.profile || {};
        const m = p.age && p.heightCm ? maintenance(now, p.heightCm, p.age, goals.activityFactor) : null;
        out.push({ id: 'recalc', ack: true, step, text: `${step * 5} kg perdidos. Recalcular a manutenção${m ? `: ~${m.toLocaleString('pt-BR')} kcal/dia` : ' (preencha idade e altura no perfil)'}.` });
      }
    }
    return out;
  }

  const Logic = {
    SEQ, parseISO, dayKey, addDays, mondayOf, daysBetween,
    dayKind, nextLetter, planDay, legacyLetter, trainingDone, logHasData,
    cycleWeek, cardioTarget,
    parseReps, hitTarget, suggestLoad, setCount, defaultSetRows, summarizeSets,
    sumMacros, dietTotals, mentionsExcluded,
    avg7, maintenance, loadFallingStreak, checkinAlerts,
  };
  if (typeof module !== 'undefined') module.exports = Logic;
  else root.Logic = Logic;
})(typeof window !== 'undefined' ? window : this);
