/* Shape — app pessoal de treino e dieta. Sem dependências.
   Dados do plano: data.js · lógica pura (testada): logic.js · interface: este arquivo. */
'use strict';

const L = window.Logic;
const { SEQ, parseISO, dayKey, addDays, mondayOf } = L;
const CFG = DATA.config;
const START = CFG.cycleStartDate;

/* ---------------- datas ---------------- */
const WD_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
function sameDay(a, b) { return dayKey(a) === dayKey(b); }
function today() { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); }
function todayKey() { return dayKey(today()); }
function fmtLong(d) { return `${WD_SHORT[d.getDay()]}, ${d.getDate()} de ${MONTHS[d.getMonth()]}`; }
function fmtShort(d) { return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`; }
function num(n, dec = 1) { return String(Math.round(n * 10 ** dec) / 10 ** dec).replace('.', ','); }
function kcalFmt(n) { return Math.round(n).toLocaleString('pt-BR'); }

/* ---------------- estado (localStorage — só neste aparelho) ---------------- */
const store = {
  get(k, fb) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch { return fb; } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
};
function scanKeys(prefix) {
  const out = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(prefix)) out.push(k.slice(prefix.length));
  }
  return out.sort();
}

/* Backup automático, uma única vez, antes de gravar qualquer coisa no formato novo.
   Nenhuma chave antiga é apagada ou reescrita; o formato novo só ADICIONA campos/chaves. */
(function backupBeforeV2() {
  const BK = 'shape:backup:pre-v2';
  try {
    if (localStorage.getItem(BK)) return;
    const data = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('shape:')) data[k] = localStorage.getItem(k);
    }
    localStorage.setItem(BK, JSON.stringify({ at: new Date().toISOString(), data }));
  } catch { /* sem espaço: segue sem snapshot (nada é migrado mesmo) */ }
})();

const DAY_DEFAULT = () => ({
  meals: [false, false, false, false, false], workout: false, extras: false, calf: false, exDone: [],
  letter: null, cardio: { type: '', min: 0 }, forearm: false, coffee: 'none', absDone: [], manual: false,
});
function dayState(key) {
  const s = { ...DAY_DEFAULT(), ...store.get('shape:day:' + key, {}) };
  if (!s.cardio || typeof s.cardio !== 'object') s.cardio = { type: '', min: 0 };
  return s;
}
let planCache = null;
function saveDayState(key, s) { store.set('shape:day:' + key, s); planCache = null; }
const getWeights = () => store.get('shape:weights', []);
const setWeights = (w) => store.set('shape:weights', w.sort((a, b) => a.d < b.d ? -1 : 1));
const getSettings = () => ({ cardioPhase3: false, dietReviewedAt: null, recalcAckStep: 0, ...store.get('shape:settings', {}) });
const saveSettings = (patch) => store.set('shape:settings', { ...getSettings(), ...patch });
const getProfile = () => ({ age: null, heightCm: null, startKg: null, ...store.get('shape:profile', {}) });
const getCheckin = (key) => store.get('shape:checkin:' + key, {});

/* ---------------- rotação (último treino concluído) ---------------- */
function planContext() {
  if (planCache && planCache.todayKey === todayKey()) return planCache;
  const completions = { ...(CFG.seedCompletions || {}) }, restDone = {};
  for (const dk of scanKeys('shape:day:')) {
    if (dk < START) continue;
    const s = dayState(dk);
    const kind = L.dayKind(dk, CFG).kind;
    if (kind === 'train' && L.trainingDone(s, L.logHasData(store.get('shape:log:' + dk, null)))) completions[dk] = s.letter;
    if (kind === 'rest' && s.extras) restDone[dk] = true;
  }
  planCache = { cfg: CFG, completions, restDone, todayKey: todayKey() };
  return planCache;
}
function planFor(date) { return L.planDay(dayKey(date), planContext()); }
function nextWorkoutLetter() {
  const ctx = planContext();
  return L.nextLetter(Object.keys(ctx.completions).sort().map(k => ctx.completions[k]).pop() || null);
}
function cardioFor(date) { return L.cardioTarget(date, DATA.cardio, START, getSettings().cardioPhase3); }
function cardioGoalMin(p, target) { return p.kind === 'train' ? target.train : p.kind === 'rest' ? target.rest : 0; }
function weekCardioMinutes(date) {
  const mon = mondayOf(date);
  let total = 0;
  for (let i = 0; i < 7; i++) total += Number(dayState(dayKey(addDays(mon, i))).cardio.min) || 0;
  return total;
}

/* ---------------- registro de carga por exercício ---------------- */
function saveExerciseLog(dk, exerciseKey, patch) {
  const k = 'shape:log:' + dk;
  const obj = store.get(k, {});
  obj[exerciseKey] = { ...(obj[exerciseKey] || {}), ...patch };
  store.set(k, obj);
  planCache = null;
}
function allLogs() {
  const out = {};
  for (const dk of scanKeys('shape:log:')) out[dk] = store.get('shape:log:' + dk, {});
  return out;
}
// histórico do exercício: registros do aparelho + cargas de referência (data.js) sem registro no mesmo dia
// sub = índice do exercício dentro do bi-set (0 para exercício simples).
// Registro novo: séries em v.sets (resumo das de trabalho); registro antigo: v.weight/v.reps.
function exerciseHistory(exKey, logs, sub = 0) {
  const h = [];
  for (const [dk, log] of Object.entries(logs)) {
    const v = log && log[exKey];
    if (!v) continue;
    const sm = Array.isArray(v.sets) ? L.summarizeSets(v.sets, sub) : sub === 0 ? { weight: v.weight, reps: v.reps || '' } : null;
    if (sm && (sm.weight != null || sm.reps)) h.push({ date: dk, weight: sm.weight, reps: sm.reps });
  }
  if (sub === 0) {
    for (const [dk, refs] of Object.entries(DATA.referenceLoads || {})) {
      if (refs[exKey] && !h.some(x => x.date === dk)) h.push({ date: dk, ...refs[exKey], ref: true });
    }
  }
  return h.sort((a, b) => (a.date < b.date ? 1 : -1));
}
function lastAndSuggestion(exKey, dk, logs, sub = 0) {
  const hist = exerciseHistory(exKey, logs, sub).filter(x => x.date < dk);
  return { last: hist[0] || null, sugg: L.suggestLoad(hist, dk, DATA.progression) };
}
// info por exercício: lista com um item (simples) ou dois (bi-set)
function exerciseInfo(letter, ex, dk, logs) {
  const key = letter + '::' + ex.name;
  const names = ex.pair ? ex.name.split(' + ') : [ex.name];
  return names.map((n, i) => ({ label: ex.pair ? n : '', ...lastAndSuggestion(key, dk, logs, i) }));
}
const SET_LABEL = { W: 'Aq.', P: 'Prep.', T: 'Trab.' };
function suggestedKg(sugg) {
  if (!sugg) return null;
  if (sugg.kind === 'return') return sugg.low;
  if (sugg.kind === 'increase' || sugg.kind === 'keep') return sugg.weight;
  return null;
}
function formatLog(v) {
  const parts = [];
  if (v.weight != null) parts.push(`${num(v.weight)} kg`);
  if (v.reps) parts.push(v.reps);
  return `${parts.join(' × ')} · ${fmtShort(parseISO(v.date))}`;
}
function formatSugg(s) {
  if (!s || s.kind === 'none') return 'Sem registro anterior — preencha sua carga';
  if (s.kind === 'return') return `Retomada: ${num(s.low)}–${num(s.high)} kg (60–70% de ${num(s.base)} kg) · sem ir à falha`;
  if (s.kind === 'increase') return `Sugestão: ${num(s.weight)} kg (fez 2 × 10 com ${num(s.from)} kg)`;
  return `Sugestão: ${num(s.weight)} kg (repetir até fechar 2 × 10)`;
}
function setsOf(ex) {
  if (ex.sets) return ex.sets;
  const s = DATA.setScheme;
  if (ex.pair) return [s.pair];
  return (ex.warmup ? [s.warmup] : []).concat([s.prep, s.work]);
}

/* ---------------- streak (dias seguidos com plano 100% concluído) ---------------- */
function isDayComplete(d) {
  const s = dayState(dayKey(d));
  const mealsDone = Array.isArray(s.meals) && s.meals.length >= 5 && s.meals.slice(0, 5).every(Boolean);
  if (!mealsDone) return false;
  const kind = L.dayKind(d, CFG).kind;
  if (kind === 'train') return Boolean(s.workout);
  if (kind === 'rest') return Boolean(s.extras);
  return true;
}
function computeStreak(date) {
  let streak = 0;
  let d = addDays(date, -1);
  let guard = 0;
  while (isDayComplete(d) && guard++ < 400) { streak++; d = addDays(d, -1); }
  if (isDayComplete(date)) streak++;
  return streak;
}

/* ---------------- dieta ---------------- */
function coffeeOpt(id) { return DATA.diet.coffee.options.find(o => o.id === id) || DATA.diet.coffee.options[0]; }
function mealMacroLine(m) { return `${kcalFmt(m.kcal)} kcal · P ${num(m.p)} · C ${num(m.c)} · G ${num(m.g)}`; }

/* ---------------- fotos (IndexedDB) ---------------- */
let dbPromise = null;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('shape-db', 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('photos')) {
          const s = d.createObjectStore('photos', { keyPath: 'id' });
          s.createIndex('date', 'date');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}
async function putPhoto(rec) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction('photos', 'readwrite');
    tx.objectStore('photos').put(rec);
    // QuotaExceededError (storage cheio) normalmente só dispara 'abort' na transação, não
    // 'error' — sem esse handler a Promise nunca resolve nem rejeita.
    tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('transação abortada'));
  });
}
async function allPhotos() {
  const d = await db();
  return new Promise((res, rej) => {
    const req = d.transaction('photos').objectStore('photos').getAll();
    req.onsuccess = () => res(req.result || []); req.onerror = () => rej(req.error);
  });
}
async function deletePhoto(id) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction('photos', 'readwrite');
    tx.objectStore('photos').delete(id);
    tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('transação abortada'));
  });
}
function compressImage(file, maxDim = 1280) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => b ? resolve(b) : reject(new Error('toBlob falhou')), 'image/jpeg', 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('imagem inválida')); };
    img.src = url;
  });
}

/* ---------------- helpers de UI ---------------- */
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
function h(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
const CHECK_SVG = '<svg viewBox="0 0 24 24"><path d="M5 13l4 4 10-11"/></svg>';

let toastTimer = null;
function toast(msg) {
  let el = $('.toast');
  if (!el) { el = h('<div class="toast"></div>'); document.body.appendChild(el); }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}


/* ---------------- exercícios (markup compartilhado) ---------------- */
function exerciseInner(ex, info) {
  const sets = setsOf(ex);
  return `<div class="ex-name">${esc(ex.name)}${ex.pair ? '<span class="pair-tag">BI-SET</span>' : ''}</div>
    <div class="ex-sets">${(Array.isArray(sets) ? sets : [])
      .map(s => `<div class="ex-set"><span class="st">${esc(s[0])}</span><span>${esc(s[1])}</span></div>`).join('')}
      ${typeof sets === 'string' ? `<div class="ex-set"><span>${esc(sets)}</span></div>` : ''}
    </div>
    ${ex.note ? `<div class="ex-note">${esc(ex.note)}</div>` : ''}
    ${ex.link ? `<a class="ex-link" href="${esc(ex.link)}" target="_blank" rel="noopener">▶ ver execução</a>` : ''}
    ${ex.link2 ? `<a class="ex-link" href="${esc(ex.link2)}" target="_blank" rel="noopener" style="margin-left:10px">▶ vídeo 2</a>` : ''}
    ${(info || []).map(it => `${it.label ? `<div class="ex-sub">${esc(it.label)}</div>` : ''}
      ${it.last ? `<div class="ex-last">Última vez: ${esc(formatLog(it.last))}</div>` : ''}
      <div class="ex-sugg ${it.sugg && it.sugg.kind === 'return' ? 'warn' : ''}">${esc(formatSugg(it.sugg))}</div>`).join('')}`;
}
function exerciseHTML(ex, info) { return `<div class="exercise">${exerciseInner(ex, info)}</div>`; }

const STATUS_LABEL = { done: 'feito', pending: 'pendente', missed: 'perdido', future: 'previsto', legacy: 'plano anterior' };

/* ---------------- HOJE (renderiza qualquer dia) ---------------- */
function renderDayPlan(container, date) {
  container.innerHTML = '';
  const key = dayKey(date);
  const tk = todayKey();
  const isToday = key === tk;
  const p = planFor(date);
  const rerender = () => { renderDayPlan(container, date); renderTopbar(); };

  if (p.status === 'legacy') { renderLegacyDay(container, date); return; }

  const readOnly = key > tk; // dias futuros: só visualização
  const state = dayState(key);
  const target = cardioFor(date);
  const save = () => saveDayState(key, state);

  let letter = null, exCount = 0, absList = [];
  if (p.kind === 'train') {
    // letra do dia: a já feita/registrada, a escolhida à mão, ou a da rotação
    letter = (p.status === 'done' || state.manual) && SEQ.includes(state.letter) ? state.letter : p.letter;
    exCount = DATA.workouts[letter].exercises.length;
    if (!Array.isArray(state.exDone) || state.exDone.length !== exCount) state.exDone = new Array(exCount).fill(false);
  } else if (p.kind === 'rest') {
    absList = DATA.activeRest[p.abs].exercises;
    if (!Array.isArray(state.absDone) || state.absDone.length !== absList.length) state.absDone = new Array(absList.length).fill(Boolean(state.extras));
  }

  // progresso do dia + streak (só hoje)
  if (isToday) {
    const trackDone = p.kind === 'train' ? state.exDone.filter(Boolean).length : p.kind === 'rest' ? state.absDone.filter(Boolean).length : 0;
    const trackTotal = p.kind === 'train' ? exCount : absList.length;
    const mealsDone = state.meals.filter(Boolean).length;
    const totalItems = trackTotal + state.meals.length;
    const doneItems = trackDone + mealsDone;
    const pct = totalItems ? Math.round(doneItems / totalItems * 100) : 0;
    const streak = computeStreak(date);
    container.appendChild(h(`<div class="card progress-card">
      <div class="progress-row">
        <div>
          <div class="progress-main">${doneItems}/${totalItems} concluído hoje</div>
          ${streak > 0 ? `<div class="progress-streak">🔥 ${streak} dia${streak > 1 ? 's' : ''} seguido${streak > 1 ? 's' : ''}</div>` : ''}
        </div>
        <div class="progress-pct">${pct}%</div>
      </div>
      <div class="bar"><i style="width:${pct}%"></i></div>
    </div>`));
  }

  const statusChip = !isToday ? `<span class="chip chip-status ${p.status}">${STATUS_LABEL[p.status]}</span>` : '';

  if (p.kind === 'train') {
    const w = DATA.workouts[letter];
    const doneCount = state.exDone.filter(Boolean).length;
    const logs = allLogs();
    const dayLog = logs[key] || {};
    const card = h(`<div class="card">
      <div class="hero">
        <div class="hero-info">
          <div class="t">Treino ${letter} — ${esc(w.name)} ${statusChip}</div>
          <div class="s">${doneCount}/${exCount} exercícios · descanso ${w.rest} · ${CFG.workoutTime.replace(':00', 'h')}${p.status === 'future' ? ' · previsto pela rotação' : ''}</div>
        </div>
        <button class="bigcheck hero-check ${state.workout ? 'on' : ''}" ${readOnly ? 'disabled' : ''} aria-label="Concluir treino">${CHECK_SVG}</button>
      </div>
      ${readOnly ? '' : `<div class="swap-row"><span>Trocar treino:</span>${SEQ.map(x => `<button class="mini-btn ${x === letter ? 'accent' : ''}" data-swap="${x}">${x}</button>`).join('')}</div>`}
      <div class="ex-checklist"></div>
    </div>`);
    card.addEventListener('click', (e) => {
      const b = e.target.closest('[data-swap]');
      if (!b || readOnly || b.dataset.swap === letter) return;
      const hasData = state.exDone.some(Boolean) || L.logHasData(allLogs()[key]);
      if (hasData && !confirm(`Trocar para o Treino ${b.dataset.swap}? O que já foi registrado hoje continua salvo no Treino ${letter}.`)) return;
      state.letter = b.dataset.swap;
      state.manual = true;
      state.workout = false;
      state.exDone = [];
      save();
      rerender();
    });
    const markWorkout = () => {
      state.letter = letter;
      state.workout = state.exDone.every(Boolean);
      save();
    };
    $('.hero-check', card).addEventListener('click', () => {
      if (readOnly) return;
      const allDone = state.exDone.every(Boolean);
      state.exDone = new Array(exCount).fill(!allDone);
      markWorkout();
      if (state.workout) toast(`Treino ${letter} concluído 💪`);
      rerender();
    });
    const listEl = $('.ex-checklist', card);
    w.exercises.forEach((ex, i) => {
      const exerciseKey = letter + '::' + ex.name;
      const info = exerciseInfo(letter, ex, key, logs);
      const todayVal = dayLog[exerciseKey] || {};
      // linhas de série: as salvas hoje, ou as padrão do plano
      const rows = Array.isArray(todayVal.sets) && todayVal.sets.length
        ? todayVal.sets.map(s => ({ ...s }))
        : L.defaultSetRows(ex, DATA.setScheme).map(r => ({ ...r, kg: null, reps: null }));
      // registro antigo do dia (kg/reps únicos) aparece na 1ª série de trabalho
      if (!Array.isArray(todayVal.sets) && (todayVal.weight != null || todayVal.reps)) {
        const t = rows.find(r => r.t === 'T');
        if (t) { t.kg = todayVal.weight ?? null; t.reps = L.parseReps(todayVal.reps)[0] ?? null; }
      }
      const row = h(`<div class="exercise ex-track ${state.exDone[i] ? 'done' : ''}">
        <button class="bigcheck small ${state.exDone[i] ? 'on' : ''}" ${readOnly ? 'disabled' : ''} aria-label="Marcar ${esc(ex.name)}">${CHECK_SVG}</button>
        <div class="ex-track-body">
          ${exerciseInner(ex, info)}
          ${readOnly ? '' : `<div class="set-log"></div>`}
        </div>
      </div>`);
      $('.bigcheck', row).addEventListener('click', () => {
        if (readOnly) return;
        state.exDone[i] = !state.exDone[i];
        markWorkout();
        if (state.workout) toast(`Treino ${letter} concluído 💪`);
        rerender();
      });
      if (!readOnly) {
        const names = ex.pair ? ex.name.split(' + ') : [ex.name];
        const defaults = L.defaultSetRows(ex, DATA.setScheme);
        const box = $('.set-log', row);
        const persist = () => {
          const sets = rows.map(r => ({ t: r.t, ex: r.ex || 0, kg: r.kg, reps: r.reps }));
          const sm = L.summarizeSets(sets, 0);
          saveExerciseLog(key, exerciseKey, { sets, weight: sm.weight, reps: sm.reps });
          if (state.letter !== letter) { state.letter = letter; save(); }
        };
        const draw = () => {
          box.innerHTML = '';
          names.forEach((n, sub) => {
            const mine = rows.map((r, idx) => ({ r, idx })).filter(x => (x.r.ex || 0) === sub);
            const ph = suggestedKg(info[sub] && info[sub].sugg);
            const counter = { W: 0, P: 0, T: 0 };
            const grp = h(`<div class="set-group">
              ${ex.pair ? `<div class="ex-sub">${esc(n)}</div>` : ''}
              <div class="set-head"><span>Série</span><span>kg</span><span>reps</span></div>
              ${mine.map(({ r, idx }) => `<div class="set-row" data-idx="${idx}">
                <span class="set-lbl ${r.t}">${SET_LABEL[r.t]} ${++counter[r.t]}</span>
                <input type="number" inputmode="decimal" step="0.5" min="0" max="500" class="set-kg" aria-label="kg" placeholder="${r.t === 'T' && ph != null ? esc(num(ph)) : 'kg'}" value="${r.kg != null ? esc(String(r.kg)) : ''}">
                <input type="number" inputmode="numeric" step="1" min="0" max="100" class="set-reps" aria-label="reps" placeholder="reps" value="${r.reps != null ? esc(String(r.reps)) : ''}">
              </div>`).join('')}
              <div class="set-btns">
                <button class="mini-btn" data-add="${sub}">+ série</button>
                ${mine.length > defaults.filter(d => d.ex === sub).length ? `<button class="mini-btn" data-del="${sub}">− série</button>` : ''}
              </div>
            </div>`);
            box.appendChild(grp);
          });
        };
        draw();
        box.addEventListener('change', (e) => {
          const rowEl = e.target.closest('.set-row');
          if (!rowEl) return;
          const r = rows[Number(rowEl.dataset.idx)];
          const v = parseFloat(String(e.target.value).replace(',', '.'));
          if (e.target.classList.contains('set-kg')) r.kg = Number.isFinite(v) && v >= 0 && v <= 500 ? v : null;
          else r.reps = Number.isFinite(v) && v >= 0 && v <= 100 ? Math.round(v) : null;
          persist();
        });
        box.addEventListener('click', (e) => {
          const add = e.target.closest('[data-add]');
          const del = e.target.closest('[data-del]');
          if (!add && !del) return;
          const sub = Number((add || del).dataset.add ?? (add || del).dataset.del);
          if (add) {
            let at = -1;
            rows.forEach((r, idx) => { if ((r.ex || 0) === sub) at = idx; });
            rows.splice(at + 1, 0, { t: 'T', ex: sub, kg: null, reps: null });
          } else {
            let at = -1;
            rows.forEach((r, idx) => { if ((r.ex || 0) === sub) at = idx; });
            if (at >= 0) rows.splice(at, 1);
          }
          persist();
          draw();
        });
      }
      listEl.appendChild(row);
    });
    container.appendChild(card);
  } else if (p.kind === 'rest') {
    const ar = DATA.activeRest[p.abs];
    const card = h(`<div class="card">
      <div class="hero">
        <div class="hero-letter rest">🧘</div>
        <div class="hero-info">
          <div class="t">Descanso ativo — ${esc(ar.name)} ${statusChip}</div>
          <div class="s">Cardio + abdômen · descanso ${DATA.activeRest.rest}</div>
        </div>
        <button class="bigcheck hero-check ${state.extras ? 'on' : ''}" ${readOnly ? 'disabled' : ''} aria-label="Concluir descanso ativo">${CHECK_SVG}</button>
      </div>
      <div class="ex-checklist"></div>
    </div>`);
    $('.hero-check', card).addEventListener('click', () => {
      if (readOnly) return;
      const all = state.absDone.every(Boolean);
      state.absDone = state.absDone.map(() => !all);
      state.extras = !all;
      save();
      if (state.extras) toast('Descanso ativo concluído ✔');
      rerender();
    });
    absList.forEach((ex, i) => {
      const row = h(`<div class="exercise ex-track ${state.absDone[i] ? 'done' : ''}">
        <button class="bigcheck small ${state.absDone[i] ? 'on' : ''}" ${readOnly ? 'disabled' : ''} aria-label="Marcar ${esc(ex.name)}">${CHECK_SVG}</button>
        <div class="ex-track-body">${exerciseInner(ex)}</div>
      </div>`);
      $('.bigcheck', row).addEventListener('click', () => {
        if (readOnly) return;
        state.absDone[i] = !state.absDone[i];
        state.extras = state.absDone.every(Boolean);
        save();
        if (state.extras) toast('Descanso ativo concluído ✔');
        rerender();
      });
      $('.ex-checklist', card).appendChild(row);
    });
    container.appendChild(card);

    // antebraço: opcional, não conta na conclusão
    const fa = h(`<div class="card">
      <div class="hero">
        <div class="hero-letter rest" style="font-size:20px">✚</div>
        <div class="hero-info">
          <div class="t">Antebraço <span class="chip chip-status">opcional</span></div>
          <div class="s">${DATA.activeRest.forearm.map(e => `${esc(e.name)} ${esc(e.sets)}`).join(' · ')}</div>
        </div>
        <button class="bigcheck hero-check ${state.forearm ? 'on' : ''}" ${readOnly ? 'disabled' : ''} aria-label="Marcar antebraço">${CHECK_SVG}</button>
      </div>
    </div>`);
    $('.hero-check', fa).addEventListener('click', (e) => {
      if (readOnly) return;
      state.forearm = !state.forearm; save();
      e.currentTarget.classList.toggle('on', state.forearm);
    });
    container.appendChild(fa);
  }

  if (key === tk && today().getDay() === CFG.checkinWeekday) {
    container.appendChild(h(`<div class="card" style="border-color: rgba(252,211,77,0.35)">
      <div class="hero">
        <div class="hero-letter" style="background: var(--amber-dim); color: var(--amber); font-size:22px">⚖️</div>
        <div class="hero-info">
          <div class="t">Dia de Check-in</div>
          <div class="s">Peso em jejum + fotos frente/lado/costas</div>
        </div>
      </div>
    </div>`));
  }

  // cardio do dia + total da semana
  const goalMin = cardioGoalMin(p, target);
  if (goalMin > 0) container.appendChild(cardioCard(date, state, goalMin, target, letter, readOnly, rerender));

  // dieta do dia
  renderDayDiet(container, date, state, p, readOnly, isToday, rerender);
}

function cardioCard(date, state, goalMin, target, letter, readOnly, rerender) {
  const key = dayKey(date);
  const weekMin = weekCardioMinutes(date);
  const hint = letter && DATA.workouts[letter].cardioHint ? ` · hoje: ${DATA.workouts[letter].cardioHint}` : '';
  const min = Number(state.cardio.min) || 0;
  const card = h(`<div class="card">
    <h2>Cardio <span class="sub">· semana ${target.week} · fase ${target.phase}</span></h2>
    <div class="cardio-row">
      <div class="cardio-item">
        <span class="lbl">Hoje</span>
        <div class="bar"><i style="width:${Math.min(100, min / goalMin * 100)}%"></i></div>
        <span class="val">${min} / ${goalMin} min</span>
      </div>
      <div class="cardio-item">
        <span class="lbl">Semana</span>
        <div class="bar"><i style="width:${Math.min(100, weekMin / target.weekly * 100)}%"></i></div>
        <span class="val">${weekMin} / ${target.weekly} min</span>
      </div>
    </div>
    <div class="seg cardio-type">${DATA.cardio.types.map(t => `<button data-type="${esc(t)}" class="${state.cardio.type === t ? 'active' : ''}" ${readOnly ? 'disabled' : ''}>${esc(t)}</button>`).join('')}</div>
    ${readOnly ? '' : `<div class="cardio-btns">
      <button class="mini-btn accent" data-add="5">+5</button>
      <button class="mini-btn accent" data-add="10">+10</button>
      <button class="mini-btn accent" data-add="${goalMin}">Meta (${goalMin})</button>
      <button class="mini-btn" data-add="-5">−5</button>
    </div>`}
    <p class="hint">Depois da musculação · ${esc(DATA.cardio.intensity.split('.')[0])}${esc(hint)}</p>
  </div>`);
  card.addEventListener('click', (e) => {
    if (readOnly) return;
    const s = dayState(key);
    const t = e.target.closest('[data-type]');
    const a = e.target.closest('[data-add]');
    if (t) s.cardio.type = t.dataset.type;
    else if (a) {
      const add = Number(a.dataset.add);
      s.cardio.min = a.textContent.startsWith('Meta') ? goalMin : Math.max(0, Math.min(600, (Number(s.cardio.min) || 0) + add));
      if (!s.cardio.type) s.cardio.type = letter && DATA.workouts[letter].group === 'lower' ? 'Bike' : DATA.cardio.types[0];
    } else return;
    Object.assign(state, s);
    saveDayState(key, s);
    rerender();
  });
  return card;
}

function renderDayDiet(container, date, state, p, readOnly, isToday, rerender) {
  const key = dayKey(date);
  const meals = DATA.diet.meals;
  const coffee = coffeeOpt(state.coffee);
  const { plan, eaten } = L.dietTotals(meals, state.meals, coffee.kcal ? coffee : null);
  const G = DATA.goals;

  if (isToday) {
    const nextIdx = state.meals.findIndex(x => !x);
    const next = nextIdx >= 0 ? meals[nextIdx] : null;
    const rem = { kcal: G.kcal - eaten.kcal, p: G.macros.p - eaten.p, c: G.macros.c - eaten.c, g: G.macros.g - eaten.g };
    container.appendChild(h(`<div class="card">
      <h2>Dieta <span class="sub">· restante hoje</span></h2>
      <div class="stat-row macro-row">
        <div class="stat"><div class="v">${kcalFmt(rem.kcal)}</div><div class="l">kcal</div></div>
        <div class="stat"><div class="v">${num(rem.p, 0)}</div><div class="l">prot (g)</div></div>
        <div class="stat"><div class="v">${num(rem.c, 0)}</div><div class="l">carbo (g)</div></div>
        <div class="stat"><div class="v">${num(rem.g, 0)}</div><div class="l">gord (g)</div></div>
      </div>
      <p class="hint">${next ? `Próxima: <b>${esc(mealTime(next, p))} · ${esc(next.name)}</b> — ${esc(next.items.join(', '))}` : 'Todas as refeições feitas ✔'}</p>
    </div>`));
  }

  container.appendChild(h(`<p class="section-label">Refeições · ${kcalFmt(eaten.kcal)} / ${kcalFmt(plan.kcal)} kcal</p>`));
  const mealsCard = h('<div class="card"></div>');
  meals.forEach((meal, i) => {
    const row = h(`<div class="meal ${state.meals[i] ? 'done' : ''}">
      <button class="bigcheck ${state.meals[i] ? 'on' : ''}" ${readOnly ? 'disabled' : ''} aria-label="Marcar ${esc(meal.name)}">${CHECK_SVG}</button>
      <div class="meal-body">
        <div class="meal-name">${esc(mealTime(meal, p))} · ${esc(meal.name)}</div>
        <div class="meal-items">${meal.items.map(esc).join(' · ')}</div>
        <div class="meal-macros">${mealMacroLine(meal)}</div>
      </div>
    </div>`);
    $('.bigcheck', row).addEventListener('click', () => {
      if (readOnly) return;
      state.meals[i] = !state.meals[i];
      saveDayState(key, state);
      rerender();
    });
    mealsCard.appendChild(row);
  });
  const cof = h(`<div class="meal">
    <div class="meal-body">
      <div class="meal-name">☕ Café <span class="sub">· até as 15h</span></div>
      <div class="seg coffee-seg">${DATA.diet.coffee.options.map(o => `<button data-c="${o.id}" class="${state.coffee === o.id ? 'active' : ''}" ${readOnly ? 'disabled' : ''}>${esc(o.label)}${o.kcal ? ` +${o.kcal}` : ''}</button>`).join('')}</div>
    </div>
  </div>`);
  cof.addEventListener('click', (e) => {
    const b = e.target.closest('[data-c]');
    if (!b || readOnly) return;
    state.coffee = b.dataset.c;
    saveDayState(key, state);
    rerender();
  });
  mealsCard.appendChild(cof);
  container.appendChild(mealsCard);

  const g = DATA.diet.guidance;
  container.appendChild(h(`<div class="card">
    <h2>Diário</h2>
    <div class="guide-grid">
      <div class="guide-item"><span class="ico">🧂</span><span>${esc(DATA.diet.seasoning)}</span></div>
      <div class="guide-item"><span class="ico">💧</span><span>${esc(g.water)}</span></div>
      <div class="guide-item"><span class="ico">💊</span><span>${g.supplements.map(esc).join(' · ')}</span></div>
    </div>
  </div>`));
}
function mealTime(meal, p) {
  if (meal.restDayAnyTime && p && p.kind !== 'train') return 'qualquer horário';
  return meal.time.replace(':', 'h').replace('h00', 'h');
}

/* dias antes do novo ciclo: histórico somente leitura (nada é regravado) */
function renderLegacyDay(container, date) {
  const key = dayKey(date);
  const s = store.get('shape:day:' + key, null);
  const letter = L.legacyLetter(date, CFG, DATA.archive.legacyRotation);
  const logs = store.get('shape:log:' + key, {});
  const logLines = Object.entries(logs).filter(([, v]) => v && (v.weight != null || v.reps))
    .map(([k, v]) => `<div class="ex-last">${esc(k.split('::')[1] || k)}: ${esc(formatLog({ ...v, date: key }))}</div>`).join('');
  const mealsDone = s && Array.isArray(s.meals) ? s.meals.filter(Boolean).length : 0;
  container.appendChild(h(`<div class="card">
    <div class="hero">
      <div class="hero-info">
        <div class="t">${letter ? `Treino ${letter} — ${esc(DATA.workouts[letter].name)}` : 'Descanso ativo'} <span class="chip chip-status legacy">plano anterior</span></div>
        <div class="s">${s ? `${(letter ? s.workout : s.extras) ? 'feito ✔' : 'não concluído'} · ${mealsDone}/5 refeições` : 'sem registro'}</div>
      </div>
    </div>
    ${logLines ? `<div style="margin-top:8px">${logLines}</div>` : ''}
  </div>`));
}


/* ---------------- SEMANA ---------------- */
let weekOffset = 0;
let weekSelected = null;

function renderSemana() {
  const view = $('#view-semana');
  view.innerHTML = '';
  const monday = addDays(mondayOf(today()), weekOffset * 7);
  const sel = weekSelected && mondayOf(weekSelected).getTime() === monday.getTime() ? weekSelected : (weekOffset === 0 ? today() : monday);
  weekSelected = sel;

  const nav = h(`<div class="week-nav">
    <button class="mini-btn" data-nav="-1">‹</button>
    <span class="title">${fmtShort(monday)} – ${fmtShort(addDays(monday, 6))}${weekOffset === 0 ? ' · esta semana' : ''}</span>
    <button class="mini-btn" data-nav="1">›</button>
  </div>`);
  nav.addEventListener('click', (e) => {
    const b = e.target.closest('[data-nav]');
    if (!b) return;
    weekOffset += Number(b.dataset.nav);
    weekSelected = null;
    renderSemana();
  });
  view.appendChild(nav);

  const strip = h('<div class="week-strip"></div>');
  const marks = { done: '✓', missed: '✕', pending: '•', future: '', legacy: '' };
  let trainDone = 0, trainTotal = 0;
  for (let i = 0; i < 7; i++) {
    const d = addDays(monday, i);
    const p = planFor(d);
    let label, cls;
    if (p.status === 'legacy') {
      const ll = L.legacyLetter(d, CFG, DATA.archive.legacyRotation);
      label = ll || 'DESC'; cls = ll ? DATA.workouts[ll].group : 'rest';
    } else if (p.kind === 'train') {
      label = p.letter; cls = DATA.workouts[p.letter].group;
      trainTotal++; if (p.status === 'done') trainDone++;
    } else { label = p.abs === 'abs1' ? 'AB1' : 'AB2'; cls = 'rest'; }
    const cell = h(`<div class="day-cell ${sameDay(d, sel) ? 'selected' : ''} ${sameDay(d, today()) ? 'today' : ''} st-${p.status}">
      <div class="dw">${WD_SHORT[d.getDay()]}</div>
      <div class="dn">${d.getDate()}</div>
      <div class="dl ${cls}">${label}</div>
      <div class="dmark">${p.status === 'missed' && p.kind === 'train' ? '✕' : marks[p.status] || ''}</div>
    </div>`);
    cell.addEventListener('click', () => { weekSelected = d; renderSemana(); });
    strip.appendChild(cell);
  }
  view.appendChild(strip);

  if (dayKey(addDays(monday, 6)) >= START) {
    const target = cardioFor(addDays(monday, 6) < parseISO(START) ? parseISO(START) : monday < parseISO(START) ? parseISO(START) : monday);
    const weekMin = weekCardioMinutes(monday);
    view.appendChild(h(`<div class="card">
      <div class="cardio-row">
        <div class="cardio-item">
          <span class="lbl">Cardio</span>
          <div class="bar"><i style="width:${Math.min(100, weekMin / target.weekly * 100)}%"></i></div>
          <span class="val">${weekMin} / ${target.weekly} min</span>
        </div>
      </div>
      <p class="hint">Semana ${target.week} · treinos ${trainDone}/${trainTotal} · cardio ${target.train} min nos treinos, ${target.rest} min qui/dom</p>
    </div>`));
  }

  const p = planFor(sel);
  view.appendChild(h(`<p class="section-label">${esc(fmtLong(sel))} · ${STATUS_LABEL[p.status]}</p>`));
  const planBox = h('<div style="display:flex;flex-direction:column;gap:12px"></div>');
  view.appendChild(planBox);
  renderDayPlan(planBox, sel);
}

/* ---------------- TREINO ---------------- */
function renderTreino() {
  const view = $('#view-treino');
  view.innerHTML = '';
  const tp = planFor(today());
  const next = tp.kind === 'train' ? tp.letter : nextWorkoutLetter();
  const tk = todayKey();
  const logs = allLogs();

  view.appendChild(h(`<p class="section-label">${tp.kind === 'train' ? `Treino de hoje: ${next}` : `Hoje é descanso ativo · próximo treino: ${next}`}</p>`));

  for (const Lt of SEQ) {
    const w = DATA.workouts[Lt];
    view.appendChild(h(`<details class="acc" data-letter="${Lt}" ${Lt === next ? 'open' : ''}>
      <summary>
        <span class="acc-letter ${w.group}">${Lt}</span>
        <span>${esc(w.name)} <div class="acc-sub">${w.exercises.length} exercícios · descanso ${w.rest}</div></span>
        <span class="chev">›</span>
      </summary>
      <div class="acc-body">${w.exercises.map(ex => exerciseHTML(ex, exerciseInfo(Lt, ex, tk, logs))).join('')}</div>
    </details>`));
  }

  const ar = DATA.activeRest;
  view.appendChild(h(`<p class="section-label">Abdômen — descanso ativo (qui/dom) · descanso ${ar.rest}</p>`));
  for (const id of ['abs1', 'abs2']) {
    view.appendChild(h(`<details class="acc" data-abs="${id}" ${tp.abs === id ? 'open' : ''}>
      <summary>
        <span class="acc-letter rest">${id === 'abs1' ? '1' : '2'}</span>
        <span>${esc(ar[id].name)} <div class="acc-sub">${id === 'abs1' ? 'quinta' : 'domingo'}</div></span>
        <span class="chev">›</span>
      </summary>
      <div class="acc-body">${ar[id].exercises.map(ex => exerciseHTML(ex)).join('')}</div>
    </details>`));
  }
  view.appendChild(h(`<details class="acc">
    <summary>
      <span class="acc-letter rest">✚</span>
      <span>Antebraço <div class="acc-sub">opcional nos descansos ativos · não conta na conclusão</div></span>
      <span class="chev">›</span>
    </summary>
    <div class="acc-body">${ar.forearm.map(ex => exerciseHTML(ex)).join('')}</div>
  </details>`));

  // cardio
  const settings = getSettings();
  const target = cardioFor(today());
  const c = DATA.cardio;
  const rows = c.phases.concat([c.plateau]).map(ph => `<div class="ex-set ${ph.id === target.phase ? 'cur' : ''}"><span class="st">${esc(ph.label)}</span><span>${ph.train} / ${ph.rest} min · ${ph.train * 5 + ph.rest * 2} min/sem</span></div>`).join('');
  const cc = h(`<div class="card">
    <h2>Cardio <span class="sub">· semana ${target.week} · fase ${target.phase}</span></h2>
    <div class="ex-sets">${rows}</div>
    <p class="hint">Treino / quinta e domingo. ${esc(c.intensity)} Opções: ${c.types.map(esc).join(', ')}. Nos treinos B e D: bike leve ou caminhada plana.</p>
    <div class="cardio-btns"><button class="mini-btn ${settings.cardioPhase3 ? '' : 'accent'}" data-p3>${settings.cardioPhase3 ? 'Voltar da fase 3' : 'Ativar fase 3 (peso travou)'}</button></div>
  </div>`);
  $('[data-p3]', cc).addEventListener('click', () => {
    const on = !getSettings().cardioPhase3;
    if (on && !confirm('Ativar a fase 3 do cardio (30 min nos treinos, 50 min qui/dom)?')) return;
    saveSettings({ cardioPhase3: on });
    toast(on ? 'Fase 3 do cardio ativada' : 'Fase 3 desativada');
    renderTreino(); renderTopbar();
  });
  view.appendChild(h('<p class="section-label">Cardio</p>'));
  view.appendChild(cc);

  view.appendChild(h('<p class="section-label">Como executar as séries</p>'));
  view.appendChild(h(`<div class="card"><div class="note-list">
    ${DATA.setNotes.map(([t, d]) => `<div class="n"><b>${esc(t)}:</b> ${esc(d)}</div>`).join('')}
    <div class="n"><b>Progressão:</b> ao fechar 2 × 10 com boa execução, pequeno aumento no treino seguinte. Registro com mais de 4 semanas: retomar com 60–70% por 2 semanas, sem ir à falha.</div>
  </div></div>`));

  view.appendChild(h('<p class="section-label">Mobilidade</p>'));
  view.appendChild(h(`<div class="card"><div class="note-list">
    <div class="n"><b>Inferiores:</b> ${DATA.mobility.inferiores.map((u, i) => `<a class="ex-link" href="${esc(u)}" target="_blank" rel="noopener">vídeo ${i + 1}</a>`).join(' · ')}</div>
    <div class="n"><b>Superiores:</b> ${DATA.mobility.superiores.map((u, i) => `<a class="ex-link" href="${esc(u)}" target="_blank" rel="noopener">vídeo ${i + 1}</a>`).join(' · ')}</div>
  </div></div>`));

  // arquivados (plano anterior) — preservados com links "ver execução"
  const A = DATA.archive;
  view.appendChild(h(`<details class="acc archived">
    <summary>
      <span class="acc-letter rest">⌂</span>
      <span>Arquivados <div class="acc-sub">protocolos antigos de abdômen e panturrilha</div></span>
      <span class="chev">›</span>
    </summary>
    <div class="acc-body">
      ${['A', 'B'].map(P => `<p class="section-label">Abdômen — Protocolo ${P}</p>${A.abs[P].map(ex => exerciseHTML(ex)).join('')}`).join('')}
      ${['A', 'B'].map(P => `<p class="section-label">Panturrilha — Protocolo ${P}</p>${A.calves[P].map(ex => exerciseHTML(ex)).join('')}`).join('')}
    </div>
  </details>`));
}

function showWorkoutInTab(letter) {
  switchView('treino');
  requestAnimationFrame(() => {
    const target = $(`details.acc[data-letter="${letter}"]`, $('#view-treino'));
    if (target) { target.open = true; target.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  });
}

/* ---------------- DIETA ---------------- */
function renderDieta() {
  const view = $('#view-dieta');
  view.innerHTML = '';
  const G = DATA.goals;
  const d = DATA.diet;
  const tk = todayKey();
  const state = dayState(tk);
  const p = planFor(today());
  const coffee = coffeeOpt(state.coffee);
  const { plan, eaten } = L.dietTotals(d.meals, state.meals, coffee.kcal ? coffee : null);
  const base = L.sumMacros(d.meals);

  view.appendChild(h(`<div class="stat-row macro-row">
    <div class="stat"><div class="v">${kcalFmt(base.kcal)}</div><div class="l">kcal / ${kcalFmt(G.kcal)}</div></div>
    <div class="stat"><div class="v">${num(base.p, 0)}</div><div class="l">P / ${G.macros.p}</div></div>
    <div class="stat"><div class="v">${num(base.c, 0)}</div><div class="l">C / ${G.macros.c}</div></div>
    <div class="stat"><div class="v">${num(base.g, 0)}</div><div class="l">G / ${G.macros.g}</div></div>
  </div>`));
  view.appendChild(h(`<p class="section-label">Refeições de hoje · ${kcalFmt(eaten.kcal)} / ${kcalFmt(plan.kcal)} kcal · ${esc(d.note)}</p>`));

  const mealsCard = h('<div class="card"></div>');
  d.meals.forEach((meal, i) => {
    const row = h(`<div class="meal ${state.meals[i] ? 'done' : ''}">
      <button class="bigcheck ${state.meals[i] ? 'on' : ''}" aria-label="Marcar ${esc(meal.name)}">${CHECK_SVG}</button>
      <div class="meal-body">
        <div class="meal-name">${esc(mealTime(meal, p))} · ${esc(meal.name)}</div>
        <div class="meal-items">${meal.items.map(esc).join(' · ')}</div>
        <div class="meal-macros">${mealMacroLine(meal)}</div>
      </div>
    </div>`);
    $('.bigcheck', row).addEventListener('click', () => {
      const s = dayState(tk);
      s.meals[i] = !s.meals[i];
      saveDayState(tk, s);
      renderDieta();
    });
    mealsCard.appendChild(row);
  });
  view.appendChild(mealsCard);
  if (p.kind !== 'train') view.appendChild(h(`<p class="hint" style="padding:0 4px">${esc(d.restDayNote)}</p>`));

  const cof = h(`<div class="card">
    <h2>Café <span class="sub">· opcional</span></h2>
    <div class="seg coffee-seg">${d.coffee.options.map(o => `<button data-c="${o.id}" class="${state.coffee === o.id ? 'active' : ''}">${esc(o.label)}${o.kcal ? ` +${o.kcal}` : ''}</button>`).join('')}</div>
    <p class="hint">${esc(d.coffee.note)} Expresso/lungo sem açúcar ≈ 0 kcal · au lait ≈ 45 kcal (2,4 P · 4 C · 2 G).</p>
  </div>`);
  cof.addEventListener('click', (e) => {
    const b = e.target.closest('[data-c]');
    if (!b) return;
    const s = dayState(tk); s.coffee = b.dataset.c; saveDayState(tk, s); renderDieta();
  });
  view.appendChild(cof);

  view.appendChild(h(`<div class="card">
    <h2>Trocas equivalentes</h2>
    <div class="note-list">${d.swaps.map(s => `<div class="n">${esc(s)}</div>`).join('')}</div>
  </div>`));
  view.appendChild(h(`<div class="card">
    <h2>Orientações</h2>
    <div class="guide-grid">
      <div class="guide-item"><span class="ico">🧂</span><span>${esc(d.seasoning)}</span></div>
      <div class="guide-item"><span class="ico">💧</span><span>${esc(d.guidance.water)}</span></div>
      <div class="guide-item"><span class="ico">💊</span><span>${d.guidance.supplements.map(esc).join(' · ')}</span></div>
      <div class="guide-item"><span class="ico">🎯</span><span>Meta ${kcalFmt(G.kcal)} kcal · P ${G.macros.p} g · C ${G.macros.c} g · G ${G.macros.g} g · manutenção estimada ~${kcalFmt(G.maintenanceKcal)} kcal</span></div>
    </div>
  </div>`));
  view.appendChild(h(`<p class="disclaimer">${esc(DATA.disclaimer)}</p>`));
}

/* ---------------- CHECK-IN ---------------- */
const POSES = ['frente', 'lado', 'costas'];

// URLs de blob criadas para as fotos do check-in — revogadas a cada re-render.
let checkinObjectURLs = [];
function trackObjectURL(blob) {
  const url = URL.createObjectURL(blob);
  checkinObjectURLs.push(url);
  return url;
}

function startWeight(weights) {
  const prof = getProfile();
  if (prof.startKg) return prof.startKg;
  const first = weights.find(w => w.d >= START) || weights[0];
  return first ? first.kg : null;
}

function renderCheckin() {
  const view = $('#view-checkin');
  view.innerHTML = '';
  checkinObjectURLs.forEach(u => URL.revokeObjectURL(u));
  checkinObjectURLs = [];
  const weights = getWeights();
  const G = DATA.goals;
  const tk = todayKey();
  const avg = L.avg7(weights, tk) ?? (weights.length ? weights[weights.length - 1].kg : null);
  const startKg = startWeight(weights);
  const lost = startKg != null && avg != null ? startKg - avg : null;
  const toGo = avg != null ? avg - G.targetKg : null;
  const nextMilestone = avg != null ? G.milestones.find(m => m < avg) : null;

  // ritmo: média das últimas 4 semanas
  let pace = null;
  const cutoff = dayKey(addDays(today(), -28));
  const recent = weights.filter(w => w.d >= cutoff);
  if (recent.length >= 2) {
    const days = L.daysBetween(recent[0].d, recent[recent.length - 1].d);
    if (days > 0) pace = (recent[0].kg - recent[recent.length - 1].kg) / days * 7;
  }

  view.appendChild(h(`<div class="stat-row">
    <div class="stat"><div class="v">${avg != null ? num(avg) : '—'}</div><div class="l">média 7d</div></div>
    <div class="stat"><div class="v" style="color:var(--accent)">${lost != null ? (lost > 0 ? '−' : '') + num(Math.abs(lost)) : '—'}</div><div class="l">perdido</div></div>
    <div class="stat"><div class="v">${toGo != null ? num(Math.max(0, toGo)) : '—'}</div><div class="l">até 80</div></div>
    <div class="stat"><div class="v">${pace != null ? num(pace) : '—'}</div><div class="l">kg/sem</div></div>
  </div>`));

  // avisos (sugestões — nunca alteram metas)
  const settings = getSettings();
  const sleeps = scanKeys('shape:checkin:').filter(k => k >= dayKey(addDays(today(), -6)) && k <= tk)
    .map(k => Number(getCheckin(k).sleep)).filter(n => n >= 1 && n <= 5);
  const byEx = {};
  const logs = allLogs();
  for (const [dk, log] of Object.entries(logs)) {
    for (const [ek, v] of Object.entries(log || {})) if (v && typeof v.weight === 'number') (byEx[ek] = byEx[ek] || []).push({ date: dk, weight: v.weight });
  }
  const alerts = L.checkinAlerts({
    weights, todayKey: tk, cycleStartKey: START, goals: G, phase3: settings.cardioPhase3,
    sleepAvg: sleeps.length ? sleeps.reduce((a, b) => a + b, 0) / sleeps.length : null,
    loadFallingWeeks: L.loadFallingStreak(byEx, tk, DATA.progression.returnAfterDays),
    dietReviewedAt: settings.dietReviewedAt, startKg, recalcAckStep: settings.recalcAckStep, profile: getProfile(),
  });
  if (alerts.length) {
    const ac = h(`<div class="card alert-card"><h2>Avisos <span class="sub">· sugestões, nada muda sozinho</span></h2></div>`);
    alerts.forEach(a => {
      const row = h(`<div class="alert-row"><span>${esc(a.text)}</span>${a.ack ? '<button class="mini-btn">ok</button>' : ''}</div>`);
      if (a.ack) $('button', row).addEventListener('click', () => {
        if (a.id === 'review') saveSettings({ dietReviewedAt: tk });
        if (a.id === 'recalc') saveSettings({ recalcAckStep: a.step });
        renderCheckin();
      });
      ac.appendChild(row);
    });
    view.appendChild(ac);
  }

  // registrar check-in do dia
  const ci = getCheckin(tk);
  const todayW = weights.find(w => w.d === tk);
  const scale = (name, val) => `<div class="seg scale" data-scale="${name}">${[1, 2, 3, 4, 5].map(n => `<button data-v="${n}" class="${Number(val) === n ? 'active' : ''}">${n}</button>`).join('')}</div>`;
  const form = h(`<div class="card">
    <h2>Check-in de hoje <span class="sub">· peso em jejum</span></h2>
    <div class="checkin-form">
      <label>Peso (kg)<input type="number" inputmode="decimal" step="0.1" min="40" max="200" name="kg" value="${todayW ? esc(String(todayW.kg)) : ''}"></label>
      <label>Cintura (cm, opcional)<input type="number" inputmode="decimal" step="0.5" min="40" max="200" name="waist" value="${ci.waist != null ? esc(String(ci.waist)) : ''}"></label>
      <div class="lbl">Sono (1 ruim – 5 ótimo)</div>${scale('sleep', ci.sleep)}
      <div class="lbl">Energia (1–5)</div>${scale('energy', ci.energy)}
      <label>Observações<textarea name="notes" maxlength="500" rows="2">${esc(ci.notes || '')}</textarea></label>
      <button class="btn">Salvar</button>
    </div>
  </div>`);
  form.addEventListener('click', (e) => {
    const b = e.target.closest('[data-scale] button');
    if (!b) return;
    const seg = b.parentElement;
    $$('button', seg).forEach(x => x.classList.toggle('active', x === b));
  });
  $('.btn', form).addEventListener('click', () => {
    const val = (n) => parseFloat(String($(`[name="${n}"]`, form).value).replace(',', '.'));
    const kg = val('kg');
    if ($('[name="kg"]', form).value && (!kg || kg < 40 || kg > 200)) { toast('Peso inválido'); return; }
    if (kg) {
      const w = getWeights().filter(x => x.d !== tk);
      w.push({ d: tk, kg: Math.round(kg * 10) / 10 });
      setWeights(w);
    }
    const waist = val('waist');
    const pick = (n) => { const a = $(`[data-scale="${n}"] button.active`, form); return a ? Number(a.dataset.v) : null; };
    store.set('shape:checkin:' + tk, {
      waist: Number.isFinite(waist) && waist >= 40 && waist <= 200 ? waist : null,
      sleep: pick('sleep'), energy: pick('energy'),
      notes: $('[name="notes"]', form).value.trim().slice(0, 500),
    });
    toast('Check-in salvo ✔');
    renderCheckin();
  });
  view.appendChild(form);

  // gráfico com marcos
  const proj = pace && pace > 0 && toGo > 0 ? Math.ceil(toGo / pace) : null;
  const chartCard = h(`<div class="card chart-wrap"><h2>Evolução <span class="sub">· marcos ${G.milestones.join(', ')} kg</span></h2></div>`);
  chartCard.appendChild(buildChart(weights));
  chartCard.appendChild(h('<div class="chart-info"></div>'));
  chartCard.appendChild(h(`<div class="chart-projection">${nextMilestone ? `Próximo marco: <b>${nextMilestone} kg</b>` : ''}${proj ? ` · no ritmo atual, 80 kg em ~<b>${proj} semanas</b>` : ''} · estimativa do plano: ${esc(G.estimate)}</div>`));
  view.appendChild(chartCard);

  // histórico
  if (weights.length) {
    const histCard = h('<div class="card"><h2>Histórico</h2><div class="w-history"></div></div>');
    const list = $('.w-history', histCard);
    [...weights].reverse().forEach((w, ri) => {
      const idx = weights.length - 1 - ri;
      const prev = weights[idx - 1];
      const diff = prev ? w.kg - prev.kg : 0;
      const extra = getCheckin(w.d);
      const extraTxt = [extra.waist ? `cint. ${num(extra.waist)}` : '', extra.sleep ? `sono ${extra.sleep}` : '', extra.energy ? `energia ${extra.energy}` : ''].filter(Boolean).join(' · ');
      const row = h(`<div class="w-row">
        <span class="d">${fmtShort(parseISO(w.d))}</span>
        <span class="kg">${esc(num(Number(w.kg) || 0))} kg${extraTxt ? `<span class="w-extra">${esc(extraTxt)}</span>` : ''}</span>
        <span class="diff ${diff < 0 ? 'down' : diff > 0 ? 'up' : ''}">${prev ? (diff > 0 ? '+' : '') + num(diff) : ''}</span>
        <button class="del" aria-label="Excluir">✕</button>
      </div>`);
      $('.del', row).addEventListener('click', () => {
        if (!confirm(`Excluir registro de ${fmtShort(parseISO(w.d))}?`)) return;
        setWeights(getWeights().filter(x => x.d !== w.d));
        renderCheckin();
      });
      list.appendChild(row);
    });
    view.appendChild(histCard);
  }

  // perfil (só no aparelho) — usado no recálculo da manutenção
  const prof = getProfile();
  const pf = h(`<div class="card">
    <h2>Perfil <span class="sub">· fica só neste aparelho</span></h2>
    <div class="checkin-form two">
      <label>Idade<input type="number" inputmode="numeric" min="14" max="99" name="age" value="${prof.age ?? ''}"></label>
      <label>Altura (cm)<input type="number" inputmode="numeric" min="120" max="230" name="heightCm" value="${prof.heightCm ?? ''}"></label>
      <label>Peso inicial (kg)<input type="number" inputmode="decimal" step="0.1" min="40" max="200" name="startKg" placeholder="${startKg != null ? esc(num(startKg)) : '1º check-in'}" value="${prof.startKg ?? ''}"></label>
      <button class="btn ghost small">Salvar perfil</button>
    </div>
    ${prof.age && prof.heightCm && avg ? `<p class="hint">Manutenção estimada hoje: ~${kcalFmt(L.maintenance(avg, prof.heightCm, prof.age, G.activityFactor))} kcal/dia (Mifflin-St Jeor × ${String(G.activityFactor).replace('.', ',')})</p>` : ''}
  </div>`);
  $('.btn', pf).addEventListener('click', () => {
    const v = (n) => { const x = parseFloat(String($(`[name="${n}"]`, pf).value).replace(',', '.')); return Number.isFinite(x) ? x : null; };
    store.set('shape:profile', { age: v('age'), heightCm: v('heightCm'), startKg: v('startKg') });
    toast('Perfil salvo ✔');
    renderCheckin();
  });
  view.appendChild(pf);

  // fotos/vídeos da semana
  const photosCard = h(`<div class="card">
    <h2>Fotos e vídeos desta semana <span class="sub">· domingo em jejum</span></h2>
    <div class="photo-slots">
      ${POSES.map(p => `<label class="photo-slot" data-pose="${p}">
        <span>+ ${p}</span>
        <span class="pose-tag" hidden>${p}</span>
        <input type="file" accept="image/*,video/*">
      </label>`).join('')}
    </div>
  </div>`);
  view.appendChild(photosCard);
  const galleryCard = h('<div class="card"><h2>Acompanhamento</h2><div class="gallery"></div></div>');
  view.appendChild(galleryCard);
  loadPhotosUI(photosCard, galleryCard);

  // backup
  const backup = h(`<div class="card">
    <h2>Backup <span class="sub">· dados ficam só neste aparelho</span></h2>
    <div class="backup-row">
      <button class="btn ghost small" data-exp>Exportar</button>
      <button class="btn ghost small" data-imp>Importar</button>
    </div>
    <input type="file" accept="application/json" hidden>
  </div>`);
  $('[data-exp]', backup).addEventListener('click', exportBackup);
  $('[data-imp]', backup).addEventListener('click', () => $('input', backup).click());
  $('input', backup).addEventListener('change', (e) => importBackup(e.target.files[0]));
  view.appendChild(backup);
  view.appendChild(h(`<p class="disclaimer">${esc(DATA.disclaimer)}</p>`));
}

/* ---------------- gráfico SVG ---------------- */
function buildChart(weights) {
  const G = DATA.goals;
  const W = 520, H = 240, PAD = { t: 14, r: 14, b: 26, l: 34 };
  const firstT = weights.length ? parseISO(weights[0].d).getTime() : parseISO(START).getTime();
  const x0 = Math.min(firstT, parseISO(START).getTime());
  const lastT = weights.length ? parseISO(weights[weights.length - 1].d).getTime() : x0;
  const x1 = Math.max(lastT + 14 * 86400000, x0 + 90 * 86400000);
  const kgs = weights.map(w => w.kg);
  const hi = kgs.length ? Math.max(...kgs) : 110;
  const lo = Math.min(kgs.length ? Math.min(...kgs) : 100, G.milestones.find(m => m < hi) ?? G.targetKg);
  const yMin = Math.floor(lo / 5) * 5 - 2;
  const yMax = Math.ceil(hi / 5) * 5 + 2;
  const X = t => PAD.l + (t - x0) / (x1 - x0) * (W - PAD.l - PAD.r);
  const Y = kg => PAD.t + (yMax - kg) / (yMax - yMin) * (H - PAD.t - PAD.b);

  let grid = '', labels = '';
  for (let kg = Math.ceil(yMin / 5) * 5; kg <= yMax; kg += 5) {
    grid += `<line x1="${PAD.l}" y1="${Y(kg)}" x2="${W - PAD.r}" y2="${Y(kg)}" stroke="#20262330" stroke-width="1"/>`;
    labels += `<text x="${PAD.l - 6}" y="${Y(kg) + 3.5}" text-anchor="end" font-size="10" fill="#6E7A74">${kg}</text>`;
  }
  const shortMonths = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const startD = new Date(x0), endD = new Date(x1);
  for (let y = startD.getFullYear(), m = startD.getMonth(); y < endD.getFullYear() || (y === endD.getFullYear() && m <= endD.getMonth()); m++) {
    if (m > 11) { m = 0; y++; }
    const t = new Date(y, m, 1).getTime();
    if (t > x0 && t < x1) labels += `<text x="${X(t)}" y="${H - 8}" text-anchor="middle" font-size="10" fill="#6E7A74">${shortMonths[m]}</text>`;
  }

  let marks = '';
  G.milestones.forEach(m => {
    if (m < yMin || m > yMax) return;
    marks += `<line x1="${PAD.l}" y1="${Y(m)}" x2="${W - PAD.r}" y2="${Y(m)}" stroke="#FCD34D" stroke-opacity="0.55" stroke-width="1.2" stroke-dasharray="5 5"/>
      <text x="${W - PAD.r - 4}" y="${Y(m) - 5}" text-anchor="end" font-size="10.5" fill="#FCD34D">${m === G.targetKg ? 'Meta ' : ''}${m}</text>`;
  });

  let line = '', dots = '', avgLine = '';
  if (weights.length) {
    const pts = weights.map(w => [X(parseISO(w.d).getTime()), Y(w.kg), w]);
    line = `<polyline points="${pts.map(p => p[0] + ',' + p[1]).join(' ')}" fill="none" stroke="#FF6B57" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    const ap = weights.map(w => [X(parseISO(w.d).getTime()), Y(L.avg7(weights, w.d))]);
    if (ap.length >= 2) avgLine = `<polyline points="${ap.map(p => p[0] + ',' + p[1]).join(' ')}" fill="none" stroke="#67E8F9" stroke-opacity="0.8" stroke-width="1.5" stroke-dasharray="3 3"/>`;
    pts.forEach(([px, py, w], i) => {
      const isLast = i === pts.length - 1;
      dots += `<circle cx="${px}" cy="${py}" r="${isLast ? 5 : 4}" fill="#FF6B57" stroke="#0B0D0C" stroke-width="2"
        data-d="${esc(w.d)}" data-kg="${esc(String(Number(w.kg) || 0))}" style="cursor:pointer"/>`;
      if (isLast) dots += `<text x="${px}" y="${py - 10}" text-anchor="middle" font-size="11" font-weight="700" fill="#F0F4F1">${esc(num(Number(w.kg) || 0))}</text>`;
    });
  }

  const svg = h(`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolução do peso">
    ${grid}${labels}${marks}${avgLine}${line}${dots}
  </svg>`);
  svg.addEventListener('click', (e) => {
    const c = e.target.closest('circle[data-d]');
    const info = svg.parentElement && $('.chart-info', svg.parentElement);
    if (c && info) info.textContent = `${fmtShort(parseISO(c.dataset.d))}: ${num(Number(c.dataset.kg))} kg · média 7d ${num(L.avg7(weights, c.dataset.d))} kg`;
  });
  return svg;
}
function mediaTagHTML(rec, src, altText) {
  return rec.kind === 'video'
    ? `<video src="${src}" muted playsinline preload="metadata" controls></video>`
    : `<img src="${src}" alt="${esc(altText || '')}">`;
}

async function loadPhotosUI(photosCard, galleryCard) {
  let photos = [];
  try { photos = await allPhotos(); } catch { /* indexeddb indisponível */ }
  const weekKey = dayKey(mondayOf(today()));

  // slots da semana atual
  for (const slot of $$('.photo-slot', photosCard)) {
    const pose = slot.dataset.pose;
    const mine = photos.filter(p => p.week === weekKey && p.pose === pose);
    if (mine.length) {
      const rec = mine[0];
      const url = trackObjectURL(rec.blob);
      slot.insertBefore(h(mediaTagHTML(rec, url, pose)), slot.firstChild);
      $('.pose-tag', slot).hidden = false;
    }
    $('input', slot).addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const isVideo = file.type.startsWith('video/');
      try {
        const blob = isVideo ? file : await compressImage(file);
        await putPhoto({ id: `${weekKey}:${pose}`, week: weekKey, date: dayKey(today()), pose, kind: isVideo ? 'video' : 'photo', blob });
        toast(isVideo ? 'Vídeo salvo ✔' : 'Foto salva ✔');
        renderCheckin();
      } catch (err) { toast(isVideo ? 'Erro ao salvar vídeo' : 'Erro ao salvar foto'); }
    });
  }

  // galeria por semana
  const gallery = $('.gallery', galleryCard);
  const byWeek = {};
  photos.forEach(p => { (byWeek[p.week] = byWeek[p.week] || []).push(p); });
  const weeks = Object.keys(byWeek).sort().reverse();
  if (!weeks.length) {
    gallery.appendChild(h('<p class="empty">Sem fotos ou vídeos ainda. Primeira sessão: domingo de manhã.</p>'));
    return;
  }

  // comparação primeira vs última semana
  if (weeks.length >= 2) {
    const first = byWeek[weeks[weeks.length - 1]];
    const lastW = byWeek[weeks[0]];
    const cmp = h(`<div class="compare-grid" style="margin-bottom:12px">
      <div class="col"><h3>Início · ${fmtShort(parseISO(weeks[weeks.length - 1]))}</h3><div class="gallery-imgs"></div></div>
      <div class="col"><h3>Agora · ${fmtShort(parseISO(weeks[0]))}</h3><div class="gallery-imgs"></div></div>
    </div>`);
    const cols = $$('.gallery-imgs', cmp);
    [first, lastW].forEach((set, ci) => {
      POSES.forEach(pose => {
        const p = set.find(x => x.pose === pose);
        if (p) cols[ci].appendChild(h(`<div class="ph">${mediaTagHTML(p, trackObjectURL(p.blob), pose)}</div>`));
      });
    });
    gallery.appendChild(cmp);
  }

  weeks.forEach(week => {
    const group = h(`<div class="gallery-group">
      <div class="gallery-date">Semana de ${fmtShort(parseISO(week))}</div>
      <div class="gallery-imgs"></div>
    </div>`);
    byWeek[week].sort((a, b) => POSES.indexOf(a.pose) - POSES.indexOf(b.pose)).forEach(p => {
      const ph = h(`<div class="ph">${mediaTagHTML(p, trackObjectURL(p.blob), p.pose)}</div>`);
      const label = p.kind === 'video' ? 'vídeo' : 'foto';
      let pressTimer = null;
      ph.addEventListener('touchstart', () => {
        pressTimer = setTimeout(async () => {
          if (confirm(`Excluir ${label} (${p.pose}, semana ${fmtShort(parseISO(week))})?`)) {
            await deletePhoto(p.id); renderCheckin();
          }
        }, 650);
      }, { passive: true });
      ph.addEventListener('touchend', () => clearTimeout(pressTimer));
      ph.addEventListener('touchmove', () => clearTimeout(pressTimer));
      ph.addEventListener('touchcancel', () => clearTimeout(pressTimer));
      ph.addEventListener('contextmenu', async (e) => {
        e.preventDefault();
        if (confirm(`Excluir ${label} (${p.pose})?`)) { await deletePhoto(p.id); renderCheckin(); }
      });
      $('.gallery-imgs', group).appendChild(ph);
    });
    gallery.appendChild(group);
  });
}


function blobToB64(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}
async function exportBackup() {
  try {
    const days = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('shape:') && !k.startsWith('shape:backup:')) days[k] = store.get(k, null);
    }
    const photos = [];
    for (const p of await allPhotos()) {
      photos.push({ id: p.id, week: p.week, date: p.date, pose: p.pose, kind: p.kind === 'video' ? 'video' : 'photo', b64: await blobToB64(p.blob) });
    }
    const payload = { app: 'shape', version: 1, exportedAt: new Date().toISOString(), store: days, photos };
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `shape-backup-${dayKey(today())}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast('Backup exportado ✔');
  } catch { toast('Erro no backup'); }
}
/* Valida a forma de cada chave conhecida antes de gravar — um backup vindo de fora
   (arquivo editado à mão, ou adulterado) nunca deve poder gravar HTML/JS via innerHTML
   nem quebrar o app com um tipo inesperado (ex.: array virar objeto). */
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function sanitizeStoreValue(k, v) {
  if (k === 'shape:weights') {
    if (!Array.isArray(v)) return null;
    return v.filter(w => w && DATE_RE.test(w.d) && typeof w.kg === 'number' && w.kg >= 40 && w.kg <= 200)
      .map(w => ({ d: w.d, kg: Math.round(w.kg * 10) / 10 }));
  }
  if (k.startsWith('shape:cardio:')) {
    if (!DATE_RE.test(k.slice('shape:cardio:'.length)) || !v || typeof v !== 'object') return null;
    const num = (n) => (typeof n === 'number' && n >= 0 && n <= 2000) ? n : 0;
    return { bike: num(v.bike), escada: num(v.escada) };
  }
  if (k.startsWith('shape:day:')) {
    if (!DATE_RE.test(k.slice('shape:day:'.length)) || !v || typeof v !== 'object') return null;
    const meals = Array.isArray(v.meals) ? v.meals.slice(0, 5).map(Boolean) : [false, false, false, false, false];
    while (meals.length < 5) meals.push(false);
    const exDone = Array.isArray(v.exDone) ? v.exDone.slice(0, 8).map(Boolean) : [];
    const bools = (a, n) => Array.isArray(a) ? a.slice(0, n).map(Boolean) : [];
    const types = DATA.cardio.types;
    const c = v.cardio && typeof v.cardio === 'object' ? v.cardio : {};
    return {
      meals, workout: Boolean(v.workout), extras: Boolean(v.extras), calf: Boolean(v.calf), exDone,
      letter: SEQ.includes(v.letter) ? v.letter : null,
      cardio: { type: types.includes(c.type) ? c.type : '', min: typeof c.min === 'number' && c.min >= 0 && c.min <= 600 ? c.min : 0 },
      forearm: Boolean(v.forearm),
      coffee: DATA.diet.coffee.options.some(o => o.id === v.coffee) ? v.coffee : 'none',
      absDone: bools(v.absDone, 6),
      manual: Boolean(v.manual),
    };
  }
  if (k.startsWith('shape:checkin:')) {
    if (!DATE_RE.test(k.slice('shape:checkin:'.length)) || !v || typeof v !== 'object') return null;
    const scale = (n) => (Number.isInteger(n) && n >= 1 && n <= 5) ? n : null;
    return {
      waist: typeof v.waist === 'number' && v.waist >= 40 && v.waist <= 200 ? v.waist : null,
      sleep: scale(v.sleep), energy: scale(v.energy),
      notes: typeof v.notes === 'string' ? v.notes.slice(0, 500) : '',
    };
  }
  if (k === 'shape:settings') {
    if (!v || typeof v !== 'object') return null;
    return {
      cardioPhase3: Boolean(v.cardioPhase3),
      dietReviewedAt: DATE_RE.test(v.dietReviewedAt || '') ? v.dietReviewedAt : null,
      recalcAckStep: Number.isInteger(v.recalcAckStep) && v.recalcAckStep >= 0 && v.recalcAckStep < 50 ? v.recalcAckStep : 0,
    };
  }
  if (k === 'shape:profile') {
    if (!v || typeof v !== 'object') return null;
    const r = (n, lo, hi) => (typeof n === 'number' && n >= lo && n <= hi) ? n : null;
    return { age: r(v.age, 14, 99), heightCm: r(v.heightCm, 120, 230), startKg: r(v.startKg, 40, 200) };
  }
  if (k.startsWith('shape:log:')) {
    if (!DATE_RE.test(k.slice('shape:log:'.length)) || !v || typeof v !== 'object') return null;
    const out = {};
    for (const [ek, val] of Object.entries(v)) {
      if (typeof ek !== 'string' || ek.length > 120 || !val || typeof val !== 'object') continue;
      const weight = typeof val.weight === 'number' && val.weight >= 0 && val.weight <= 500 ? val.weight : null;
      const reps = typeof val.reps === 'string' ? val.reps.slice(0, 40) : '';
      const sets = Array.isArray(val.sets) ? val.sets.slice(0, 20).filter(x => x && typeof x === 'object').map(x => ({
        t: ['W', 'P', 'T'].includes(x.t) ? x.t : 'T',
        ex: x.ex === 1 ? 1 : 0,
        kg: typeof x.kg === 'number' && x.kg >= 0 && x.kg <= 500 ? x.kg : null,
        reps: Number.isInteger(x.reps) && x.reps >= 0 && x.reps <= 100 ? x.reps : null,
      })) : null;
      if (weight == null && !reps && !sets) continue;
      out[ek] = sets ? { weight, reps, sets } : { weight, reps };
    }
    return out;
  }
  return null; // chave desconhecida: ignora (nunca grava fora do formato esperado)
}

async function importBackup(file) {
  if (!file) return;
  try {
    const payload = JSON.parse(await file.text());
    if (payload.app !== 'shape') throw new Error('arquivo inválido');
    if (!confirm('Importar backup? Dados atuais com mesma data serão sobrescritos.')) return;
    for (const [k, v] of Object.entries(payload.store || {})) {
      const clean = sanitizeStoreValue(k, v);
      if (clean !== null) store.set(k, clean);
    }
    for (const p of payload.photos || []) {
      if (!POSES.includes(p.pose) || !DATE_RE.test(p.week) || !DATE_RE.test(p.date)) continue;
      // nunca busca URL remota — só aceita dados embutidos como imagem ou vídeo
      if (typeof p.b64 !== 'string' || !(p.b64.startsWith('data:image/') || p.b64.startsWith('data:video/'))) continue;
      const kind = p.kind === 'video' ? 'video' : 'photo';
      const blob = await (await fetch(p.b64)).blob();
      await putPhoto({ id: `${p.week}:${p.pose}`, week: p.week, date: p.date, pose: p.pose, kind, blob });
    }
    toast('Backup importado ✔');
    renderAll();
  } catch { toast('Arquivo de backup inválido'); }
}

/* ---------------- navegação ---------------- */
const renderers = { hoje: renderHoje, semana: renderSemana, treino: renderTreino, dieta: renderDieta, checkin: renderCheckin };

function renderHoje() {
  const view = $('#view-hoje');
  view.innerHTML = '';
  renderDayPlan(view, today());
}

function switchView(name) {
  $$('.view').forEach(v => { v.hidden = v.id !== 'view-' + name; });
  $$('.tab').forEach(t => {
    const on = t.dataset.view === name;
    t.classList.toggle('active', on);
    t.setAttribute('aria-selected', on);
  });
  renderTopbar();
  renderers[name]();
  window.scrollTo({ top: 0 });
}

function renderTopbar() {
  const t = today();
  $('#topbar-date').textContent = fmtLong(t);
  const k = dayKey(t);
  if (k < START) { $('#phase-chip').textContent = `Novo ciclo em ${fmtShort(parseISO(START))}`; return; }
  const c = cardioFor(t);
  $('#phase-chip').textContent = `Semana ${c.week} · cardio ${c.train}/${c.rest}`;
}

function renderAll() {
  renderTopbar();
  const active = $('.tab.active');
  switchView(active ? active.dataset.view : 'hoje');
}

$$('.tab').forEach(t => t.addEventListener('click', () => switchView(t.dataset.view)));

/* re-renderiza na virada de dia — ao voltar pro app (visibilitychange) e também com o
   app aberto e em primeiro plano (setInterval), para não gravar check-marks no dia errado
   nem deixar a topbar defasada se a aba nunca for ocultada cruzando a meia-noite. */
let lastRenderDay = dayKey(today());
function checkDayChange() {
  if (dayKey(today()) !== lastRenderDay) {
    lastRenderDay = dayKey(today());
    renderAll();
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDayChange(); });
setInterval(() => { if (!document.hidden) checkDayChange(); }, 60000);

/* ---------------- init ---------------- */
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // só recarrega em troca de controller que representa uma ATUALIZAÇÃO real — não a
    // ativação inicial do service worker na primeira visita (clients.claim() dispara
    // controllerchange mesmo sem update algum, o que recarregaria a página à toa).
    const hadControllerAtLoad = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').then(reg => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            nw.postMessage('skipWaiting');
          }
        });
      });
    }).catch(() => {});
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloaded || !hadControllerAtLoad) { reloaded = true; return; }
      reloaded = true;
      location.reload();
    });
  });
}

renderAll();
