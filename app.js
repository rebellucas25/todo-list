'use strict';

/* ================= Réglages ================= */
const LONG_PRESS_MS = 800;      // durée de l'appui long pour déplacer une tâche
const MOVE_TOLERANCE = 10;      // px de mouvement avant de décider du geste
const SWIPE_RATIO = 0.3;        // fraction de la largeur pour valider un glissement
const UNDO_MS = 5000;           // durée du bouton « Annuler »
const STORE_KEY = 'todo.v1';
const COLOR_COUNT = 7;
const COLOR_NAMES = ['Bleu', 'Mauve', 'Jaune', 'Rose', 'Pêche', 'Vert', 'Lime'];
const DAY_SHORT = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
const DAY_INITIAL = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];

/* ================= Date (avec ?today=AAAA-MM-JJ pour tester) ================= */
const FAKE_TODAY = /^\d{4}-\d{2}-\d{2}$/.test(new URLSearchParams(location.search).get('today') || '')
  ? new URLSearchParams(location.search).get('today') : null;

function now() {
  const real = new Date();
  if (!FAKE_TODAY) return real;
  const [y, m, d] = FAKE_TODAY.split('-').map(Number);
  return new Date(y, m - 1, d, real.getHours(), real.getMinutes(), real.getSeconds());
}
function dayKey(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/* ================= Données ================= */
let state = load();

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY));
    if (raw && Array.isArray(raw.tasks)) {
      return { tasks: raw.tasks, templates: raw.templates || [], nextColor: raw.nextColor || 0 };
    }
  } catch (e) { /* données illisibles : on repart à neuf */ }
  return { tasks: [], templates: [], nextColor: 0 };
}
function save() {
  normalizeOrder();
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
}

/* Les tâches à faire d'abord, puis les tâches rayées (chaque groupe garde son ordre). */
function normalizeOrder() {
  state.tasks = [...state.tasks.filter((t) => !t.done), ...state.tasks.filter((t) => t.done)];
}

/* Rayer : on retient sa place parmi les tâches à faire, puis elle va en tête des tâches rayées. */
function markDone(t) {
  normalizeOrder();
  t.prevIndex = state.tasks.filter((x) => !x.done).indexOf(t);
  state.tasks.splice(state.tasks.indexOf(t), 1);
  t.done = true;
  t.doneAt = now().getTime();
  justDoneId = t.id;
  const firstDone = state.tasks.findIndex((x) => x.done);
  state.tasks.splice(firstDone < 0 ? state.tasks.length : firstDone, 0, t);
}

/* Dé-rayer : elle retourne à son ancienne place parmi les tâches à faire. */
function markUndone(t) {
  normalizeOrder();
  state.tasks.splice(state.tasks.indexOf(t), 1);
  t.done = false;
  t.doneAt = null;
  const todoCount = state.tasks.filter((x) => !x.done).length;
  const pos = Number.isInteger(t.prevIndex) && t.prevIndex >= 0 ? Math.min(t.prevIndex, todoCount) : todoCount;
  delete t.prevIndex;
  state.tasks.splice(pos, 0, t);
}
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
function takeColor() {
  const c = state.nextColor % COLOR_COUNT;
  state.nextColor = (c + 1) % COLOR_COUNT;
  return c;
}
const findTask = (id) => state.tasks.find((t) => t.id === id);
const findTemplate = (id) => state.templates.find((t) => t.id === id);

/* ================= Récurrences ================= */
function ruleMatches(rule, date) {
  if (!rule) return false;
  if (rule.type === 'daily') return true;
  if (rule.type === 'weekly') return rule.days.includes(date.getDay());
  if (rule.type === 'monthly') {
    const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    return date.getDate() === Math.min(rule.day, lastDay);
  }
  return false;
}

function ruleLabel(rule) {
  if (!rule) return '';
  if (rule.type === 'daily') return 'chaque jour';
  if (rule.type === 'monthly') return `le ${rule.day}`;
  const days = [...rule.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)); // lundi d'abord
  const key = days.join(',');
  if (days.length === 7) return 'chaque jour';
  if (key === '1,2,3,4,5') return 'la semaine';
  if (key === '6,0') return 'fin de sem.';
  if (days.length <= 3) return days.map((d) => DAY_SHORT[d]).join('-');
  return days.map((d) => DAY_INITIAL[d]).join(' ');
}

/* ================= Eau ================= */
const WATER_LITERS = 3;
const WATER_TEXT = "Boire de l'eau";
const SVG_BOTTLE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 2h4v3l1.5 2.2A3 3 0 0116 9v11a2 2 0 01-2 2h-4a2 2 0 01-2-2V9a3 3 0 01.5-1.8L10 5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8.5 13h7v5.5a1.5 1.5 0 01-1.5 1.5h-4a1.5 1.5 0 01-1.5-1.5z" fill="currentColor" opacity=".55"/></svg>';
const SVG_DROP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3s6 6.6 6 11a6 6 0 01-12 0c0-4.4 6-11 6-11z" fill="currentColor"/></svg>';

const isWater = (t) => t && t.kind === 'water';
const waterTemplate = () => state.templates.find((t) => t.kind === 'water');

function newWaterTask(tpl, date) {
  return {
    id: uid(), text: tpl.text, color: tpl.color, done: false, doneAt: null,
    createdAt: date.getTime(), templateId: tpl.id, kind: 'water', progress: 0,
  };
}

/* Nettoyage de minuit + création des tâches récurrentes du jour */
let lastMaintenanceDay = null;

function runDailyMaintenance(date = now()) {
  const today = dayKey(date);
  const before = state.tasks.length;

  // 1. Les tâches rayées avant aujourd'hui disparaissent.
  state.tasks = state.tasks.filter((t) => !(t.done && t.doneAt && dayKey(new Date(t.doneAt)) < today));
  let changed = state.tasks.length !== before;

  // 2. Les tâches récurrentes prévues aujourd'hui apparaissent (sans doublon).
  for (const tpl of state.templates) {
    if (tpl.lastGenerated === today || !ruleMatches(tpl.rule, date)) continue;

    if (tpl.kind === 'water') {
      // L'eau repart à zéro chaque jour : on retire celle d'hier, finie ou non, et on en met une neuve en haut.
      state.tasks = state.tasks.filter((t) =>
        !(t.templateId === tpl.id && dayKey(new Date(t.createdAt)) < today));
      if (!state.tasks.some((t) => t.templateId === tpl.id)) {
        state.tasks.unshift(newWaterTask(tpl, date));
      }
      tpl.lastGenerated = today;
      changed = true;
      continue;
    }

    const pending = state.tasks.some((t) => t.templateId === tpl.id && !t.done);
    if (!pending) {
      state.tasks.push({
        id: uid(), text: tpl.text, color: tpl.color, done: false, doneAt: null,
        createdAt: date.getTime(), templateId: tpl.id,
      });
    }
    tpl.lastGenerated = today;
    changed = true;
  }

  lastMaintenanceDay = today;
  if (changed) save();
  return changed;
}

function maybeMaintain() {
  if (drag) return; // jamais pendant un déplacement
  if (dayKey(now()) !== lastMaintenanceDay && runDailyMaintenance()) render();
}

/* ================= Annuler ================= */
const toastEl = document.getElementById('toast');
const toastText = document.getElementById('toastText');
let undoSnapshot = null;
let toastTimer = null;

function remember() {
  return JSON.stringify(state);
}
function showToast(text, snapshot) {
  toastText.textContent = text;
  undoSnapshot = snapshot || null;
  document.getElementById('toastUndo').hidden = !snapshot;
  toastEl.hidden = false;
  toastEl.style.animation = 'none';
  void toastEl.offsetWidth;          // relance l'animation d'entrée
  toastEl.style.animation = '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, UNDO_MS);
}
function hideToast() {
  toastEl.hidden = true;
  undoSnapshot = null;
}
document.getElementById('toastUndo').addEventListener('click', () => {
  if (!undoSnapshot) return;
  state = JSON.parse(undoSnapshot);
  save();
  render();
  hideToast();
});

const buzz = (ms) => { if (navigator.vibrate) navigator.vibrate(ms); };

/* ================= Affichage ================= */
const listEl = document.getElementById('list');
const emptyEl = document.getElementById('empty');
const counterEl = document.getElementById('counter');

// Quelques traits de stylo légèrement différents, pour un rendu « à la main ».
const STRIKE_PATHS = [
  'M1 6.5 C 14 3.5, 26 7.5, 40 5 S 66 3, 80 5.5 S 94 6.5, 99 4',
  'M1 5 C 12 7, 28 3.5, 44 5.5 S 70 7, 84 4.5 S 95 4, 99 6',
  'M1 4.5 C 16 6.5, 30 5, 46 4 S 68 6.5, 82 5 S 96 3.5, 99 5.5',
];
let justDoneId = null;   // tâche qu'on vient de rayer : son trait s'anime

/* Dessine un trait par ligne de texte d'une tâche rayée. */
function drawStrikes(li) {
  const text = li.querySelector('.text');
  if (!text) return;
  text.querySelectorAll('.strike').forEach((s) => s.remove());
  const node = text.firstChild;
  if (!node || node.nodeType !== Node.TEXT_NODE) return;

  const range = document.createRange();
  range.selectNodeContents(node);
  const box = text.getBoundingClientRect();

  // Regroupe les rectangles par ligne (même hauteur à l'écran).
  const lines = [];
  for (const r of range.getClientRects()) {
    if (r.width < 1) continue;
    const mid = r.top + r.height / 2;
    const line = lines.find((l) => Math.abs(l.mid - mid) < r.height / 2);
    if (line) { line.left = Math.min(line.left, r.left); line.right = Math.max(line.right, r.right); }
    else lines.push({ mid, left: r.left, right: r.right });
  }

  const animate = li.dataset.id === justDoneId;
  lines.forEach((l, i) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'strike' + (animate ? ' draw' : ''));
    svg.setAttribute('viewBox', '0 0 100 10');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.left = `${l.left - box.left - 6}px`;
    svg.style.top = `${l.mid - box.top - 7}px`;
    svg.style.width = `${l.right - l.left + 12}px`;
    if (animate) svg.style.animationDelay = `${i * 0.22}s`;
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', STRIKE_PATHS[i % STRIKE_PATHS.length]);
    svg.appendChild(path);
    text.appendChild(svg);
  });
}

function drawAllStrikes() {
  listEl.querySelectorAll('.task.done').forEach(drawStrikes);
}

const SVG_CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SVG_UNDO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SVG_TRASH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function render() {
  cancelFlip();
  listEl.textContent = '';
  let rank = 0;   // numéros = seulement les tâches à faire (ni l'eau, ni les tâches rayées)
  state.tasks.forEach((t) => listEl.appendChild(renderTask(t, isWater(t) || t.done ? -1 : rank++)));
  emptyEl.hidden = state.tasks.length > 0;

  // Petit titre « Fait aujourd'hui (n) » au-dessus de la première tâche rayée.
  const doneCount = state.tasks.filter((t) => t.done).length;
  const firstDone = listEl.querySelector('.task.done');
  if (firstDone) {
    firstDone.classList.add('first-done');
    firstDone.dataset.sep = `Fait aujourd'hui (${doneCount})`;
  }

  drawAllStrikes();
  justDoneId = null;
  popDrop = null;
  updateWaterButton();

  const total = state.tasks.length;
  const done = state.tasks.filter((t) => t.done).length;
  if (total === 0) counterEl.textContent = 'Aucune tâche';
  else if (done === total) counterEl.innerHTML = '<b>Tout est fait</b>, bravo !';
  else counterEl.innerHTML = `<b>${done}</b> sur ${total} ${done > 1 ? 'faites' : 'faite'}`;
}

/* ----- Animation « FLIP » : les tâches glissent de leur ancienne place vers la nouvelle ----- */
let flipTimers = [];

function cancelFlip() {
  flipTimers.forEach(clearTimeout);
  flipTimers = [];
  listEl.querySelectorAll('.task.flipping, .task.holding').forEach((el) => {
    el.classList.remove('flipping', 'holding');
    el.style.transform = '';
  });
}

/* doneId : tâche qu'on vient de rayer. On attend que son trait soit dessiné avant de la faire descendre. */
function renderAnimated(doneId) {
  const before = new Map();
  listEl.querySelectorAll('.task').forEach((el) => before.set(el.dataset.id, el.getBoundingClientRect().top));
  render();

  let hold = 60;
  if (doneId) {
    const li = listEl.querySelector(`.task[data-id="${doneId}"]`);
    const lines = li ? Math.max(1, li.querySelectorAll('.strike').length) : 1;
    hold = 500 + 220 * (lines - 1);
  }

  const moved = [];
  listEl.querySelectorAll('.task').forEach((el) => {
    const old = before.get(el.dataset.id);
    if (old === undefined) return;
    const dy = old - el.getBoundingClientRect().top;
    if (Math.abs(dy) > 1) {
      el.style.transform = `translateY(${dy}px)`;
      el.classList.add('holding');
      moved.push(el);
    }
  });
  if (!moved.length) return;

  flipTimers.push(setTimeout(() => {
    moved.forEach((el) => {
      el.classList.remove('holding');
      el.classList.add('flipping');
      el.style.transform = '';
    });
    flipTimers.push(setTimeout(() => moved.forEach((el) => el.classList.remove('flipping')), 500));
  }, hold));
}

function renderTask(t, index) {
  const li = document.createElement('li');
  li.className = `task c${t.color}` + (t.done ? ' done' : '');
  li.dataset.id = t.id;

  const doneSide = document.createElement('div');
  doneSide.className = 'task-under done-side';
  doneSide.innerHTML = t.done ? SVG_UNDO + '&nbsp; Remettre' : SVG_CHECK + '&nbsp; Fait';

  const delSide = document.createElement('div');
  delSide.className = 'task-under del-side';
  delSide.innerHTML = 'Effacer &nbsp;' + SVG_TRASH;

  const card = document.createElement('div');
  card.className = 'card';

  const num = document.createElement('button');
  num.type = 'button';
  if (isWater(t)) {
    li.classList.add('water');
    num.className = 'num bottle';
    num.innerHTML = SVG_BOTTLE;
    num.setAttribute('aria-label', `Bouteille d'eau, changer la couleur (${COLOR_NAMES[t.color]})`);
  } else if (t.done) {
    num.className = 'num check';
    num.innerHTML = SVG_CHECK;
    num.setAttribute('aria-label', `Terminée, changer la couleur (${COLOR_NAMES[t.color]})`);
  } else {
    num.className = 'num';
    num.textContent = index + 1;
    num.setAttribute('aria-label', `Priorité ${index + 1}, changer la couleur (${COLOR_NAMES[t.color]})`);
  }

  const body = document.createElement('div');
  body.className = 'body';
  const text = document.createElement('span');
  text.className = 'text';
  text.textContent = t.text;
  body.appendChild(text);

  if (isWater(t)) body.appendChild(renderWaterRow(t));

  card.append(num, body);

  const tpl = t.templateId && findTemplate(t.templateId);
  if (tpl && !isWater(t)) {
    const badge = document.createElement('button');
    badge.type = 'button';
    badge.className = 'badge';
    badge.textContent = '↻ ' + ruleLabel(tpl.rule);
    badge.setAttribute('aria-label', `Répétée ${ruleLabel(tpl.rule)}, modifier`);
    card.appendChild(badge);
  }

  li.append(doneSide, delSide, card);
  return li;
}

let popDrop = null;   // { id, index } : rond qu'on vient de remplir, pour une petite animation

function renderWaterRow(t) {
  const row = document.createElement('div');
  row.className = 'water-row';
  const progress = t.progress || 0;
  for (let i = 0; i < WATER_LITERS; i++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'drop' + (i < progress ? ' full' : '');
    if (popDrop && popDrop.id === t.id && popDrop.index === i) b.classList.add('pop');
    b.dataset.index = i;
    b.innerHTML = i < progress ? SVG_DROP : '1 L';
    b.setAttribute('aria-label', `Litre ${i + 1} : ${i < progress ? 'bu' : 'pas encore bu'}`);
    b.setAttribute('aria-pressed', i < progress ? 'true' : 'false');
    row.appendChild(b);
  }
  const count = document.createElement('span');
  count.className = 'water-count';
  count.textContent = `${progress} L sur ${WATER_LITERS}`;
  row.appendChild(count);
  return row;
}

/* ================= Actions ================= */

/* Toucher un rond : remplit jusqu'à celui-là, ou vide le dernier rond plein. */
function setWater(id, index) {
  const t = findTask(id);
  if (!isWater(t)) return;
  const snap = remember();
  const before = t.progress || 0;
  t.progress = index + 1 === before ? index : index + 1;

  const wasDone = t.done;
  const nowDone = t.progress >= WATER_LITERS;
  if (nowDone && !wasDone) markDone(t);
  else if (!nowDone && wasDone) markUndone(t);
  if (t.progress > before) popDrop = { id, index };

  save();
  renderAnimated(t.done && !wasDone ? id : null);
  buzz(t.progress > before ? 20 : 10);
  if (t.done && !wasDone) showToast("Objectif d'eau atteint !", snap);
}

/* Bouton bouteille : active ou arrête le rappel d'eau quotidien. */
function toggleWater() {
  const snap = remember();
  const tpl = waterTemplate();
  if (tpl) {
    state.templates = state.templates.filter((x) => x.id !== tpl.id);
    state.tasks = state.tasks.filter((t) => t.templateId !== tpl.id);
    save();
    render();
    showToast("Rappel d'eau arrêté", snap);
    return;
  }
  const date = now();
  const newTpl = {
    id: uid(), kind: 'water', text: WATER_TEXT, color: 0,
    rule: { type: 'daily' }, lastGenerated: dayKey(date),
  };
  state.templates.push(newTpl);
  state.tasks.unshift(newWaterTask(newTpl, date));
  save();
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  buzz(20);
  showToast("Rappel d'eau activé : il revient chaque jour", snap);
}

const waterBtn = document.getElementById('waterBtn');
function updateWaterButton() {
  const on = !!waterTemplate();
  waterBtn.classList.toggle('on', on);
  waterBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  waterBtn.setAttribute('aria-label', on ? "Arrêter le rappel d'eau" : "Activer le rappel d'eau");
}
waterBtn.addEventListener('click', toggleWater);

function addTask(text, rule) {
  const snap = remember();
  const date = now();
  const color = takeColor();

  if (rule) {
    const tpl = { id: uid(), text, color, rule, lastGenerated: null };
    state.templates.push(tpl);
    if (ruleMatches(rule, date)) {
      state.tasks.push({ id: uid(), text, color, done: false, doneAt: null, createdAt: date.getTime(), templateId: tpl.id });
      tpl.lastGenerated = dayKey(date);
    } else {
      showToast(`Elle apparaîtra : ${ruleLabel(rule)}`, snap);
    }
  } else {
    state.tasks.push({ id: uid(), text, color, done: false, doneAt: null, createdAt: date.getTime() });
  }
  save();
  render();
  const last = listEl.lastElementChild;
  if (last) last.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function toggleDone(id) {
  const t = findTask(id);
  if (!t) return;
  const snap = remember();
  if (t.done) markUndone(t);
  else markDone(t);
  if (isWater(t)) t.progress = t.done ? WATER_LITERS : WATER_LITERS - 1;
  save();
  renderAnimated(t.done ? id : null);
  buzz(t.done ? 25 : 15);
  showToast(t.done ? 'Tâche terminée' : 'Tâche remise', snap);
}

function deleteTask(id) {
  const snap = remember();
  state.tasks = state.tasks.filter((t) => t.id !== id);
  save();
  render();
  buzz(20);
  showToast('Tâche effacée', snap);
}

function moveTask(id, newIndex) {
  const from = state.tasks.findIndex((t) => t.id === id);
  if (from < 0 || from === newIndex) return;
  const [t] = state.tasks.splice(from, 1);
  state.tasks.splice(newIndex, 0, t);
  save();
}

/* ================= Modifier le texte ================= */
/* Position dans le texte de l'endroit touché (x, y), pour y mettre le curseur. */
function caretOffsetAt(textEl, x, y) {
  const node = textEl && textEl.firstChild;
  if (!node || node.nodeType !== Node.TEXT_NODE || x == null) return null;
  let container = null, offset = 0;
  if (document.caretPositionFromPoint) {
    const p = document.caretPositionFromPoint(x, y);
    if (p) { container = p.offsetNode; offset = p.offset; }
  } else if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(x, y);
    if (r) { container = r.startContainer; offset = r.startOffset; }
  }
  return container === node ? offset : null;
}

function startEdit(li, x, y) {
  const t = findTask(li.dataset.id);
  if (!t || li.querySelector('.text-edit')) return;
  const body = li.querySelector('.body');
  const tapped = caretOffsetAt(li.querySelector('.text'), x, y);
  const input = document.createElement('textarea');
  input.className = 'text-edit';
  input.value = t.text;
  input.maxLength = 200;
  input.rows = 1;
  input.enterKeyHint = 'done';
  body.textContent = '';
  body.appendChild(input);

  // La boîte prend la hauteur de tout le texte (2, 3 lignes…) et grandit en écrivant.
  const fit = () => {
    input.style.height = 'auto';
    input.style.height = input.scrollHeight + (input.offsetHeight - input.clientHeight) + 'px';
  };
  fit();
  input.focus();
  const pos = tapped == null ? input.value.length : tapped;
  input.setSelectionRange(pos, pos);

  let finished = false;
  const finish = (keep) => {
    if (finished) return;
    finished = true;
    const value = input.value.trim();
    if (keep && value && value !== t.text) {
      t.text = value;
      const tpl = t.templateId && findTemplate(t.templateId);
      if (tpl) tpl.text = value;
      save();
    }
    render();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') finish(false);
  });
  // Touche « Entrée » du clavier du téléphone : termine au lieu de faire une nouvelle ligne.
  input.addEventListener('beforeinput', (e) => {
    if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') {
      e.preventDefault();
      finish(true);
    }
  });
  input.addEventListener('input', () => {
    if (/[\r\n]/.test(input.value)) {
      const hadEnter = /\n$/.test(input.value.slice(0, input.selectionStart));
      input.value = input.value.replace(/\s*[\r\n]+\s*/g, ' ');
      if (hadEnter) { finish(true); return; }
    }
    fit();
  });
  input.addEventListener('blur', () => finish(true));
}

/* ================= Gestes : glisser et appui long ================= */
let gesture = null;   // geste en cours (avant décision ou glissement)
let drag = null;      // déplacement en cours
let suppressClick = false;

listEl.addEventListener('contextmenu', (e) => e.preventDefault());

listEl.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || gesture || drag) return;
  const li = e.target.closest('.task');
  if (!li || e.target.closest('.text-edit') || e.target.closest('.drop')) return;

  gesture = {
    li, card: li.querySelector('.card'),
    id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: Date.now(),
    mode: null, dx: 0, target: e.target,
  };
  li.classList.add('pressing');
  gesture.timer = setTimeout(() => startDrag(e.clientY), LONG_PRESS_MS);
});

listEl.addEventListener('pointermove', (e) => {
  if (drag) return;
  if (!gesture || e.pointerId !== gesture.id) return;
  const dx = e.clientX - gesture.x0;
  const dy = e.clientY - gesture.y0;

  if (!gesture.mode) {
    if (Math.abs(dx) > MOVE_TOLERANCE && Math.abs(dx) > Math.abs(dy)) {
      gesture.mode = 'swipe';
      clearTimeout(gesture.timer);
      gesture.li.classList.remove('pressing');
      gesture.li.classList.add('swiping');
      try { gesture.li.setPointerCapture(e.pointerId); } catch (_) {}
    } else if (Math.abs(dy) > MOVE_TOLERANCE) {
      cancelGesture();          // c'est un défilement : on laisse le navigateur faire
      return;
    } else {
      return;
    }
  }

  if (gesture.mode === 'swipe') {
    gesture.dx = dx;
    gesture.card.style.transform = `translateX(${dx}px)`;
    const width = gesture.li.offsetWidth;
    const progress = Math.min(1, Math.abs(dx) / (width * SWIPE_RATIO));
    gesture.li.querySelector('.done-side').style.opacity = dx > 0 ? progress : 0;
    gesture.li.querySelector('.del-side').style.opacity = dx < 0 ? progress : 0;
  }
});

listEl.addEventListener('pointerup', (e) => {
  if (drag) return;
  if (!gesture || e.pointerId !== gesture.id) return;
  const g = gesture;
  clearTimeout(g.timer);
  g.li.classList.remove('pressing');

  if (g.mode === 'swipe') {
    suppressClick = true;
    const width = g.li.offsetWidth;
    const id = g.li.dataset.id;
    gesture = null;
    if (g.dx > width * SWIPE_RATIO) {
      snapBack(g, () => toggleDone(id));
    } else if (g.dx < -width * SWIPE_RATIO) {
      // On ne l'efface pas tout de suite : la tâche revient à sa place et on demande confirmation.
      snapBack(g, () => askDelete(id));
    } else {
      snapBack(g);
    }
    return;
  }

  // Simple toucher sur le texte : modifier
  gesture = null;
  if (!g.mode && g.target.closest('.body') && !g.target.closest('.water-row')) startEdit(g.li, g.x0, g.y0);
});

listEl.addEventListener('pointercancel', (e) => {
  if (drag) { if (e.pointerId === drag.pointerId) endDrag(false); return; }
  if (gesture && e.pointerId === gesture.id) {
    if (gesture.mode === 'swipe') snapBack(gesture);
    cancelGesture();
  }
});

function cancelGesture() {
  if (!gesture) return;
  clearTimeout(gesture.timer);
  gesture.li.classList.remove('pressing');
  gesture = null;
}

function snapBack(g, after) {
  g.li.classList.remove('swiping');
  g.card.style.transition = 'transform .2s ease-out';
  g.card.style.transform = '';
  g.li.querySelectorAll('.task-under').forEach((u) => { u.style.opacity = 0; });
  setTimeout(() => {
    g.card.style.transition = '';
    if (after) after();
  }, after ? 150 : 200);
}

/* ----- Déplacement après appui long ----- */
function startDrag(clientY) {
  const g = gesture;
  if (!g || g.mode) return;
  gesture = null;
  g.li.classList.remove('pressing');
  cancelFlip();   // une animation en cours fausserait les positions mesurées

  const items = [...listEl.children];
  const index = items.indexOf(g.li);
  const gap = parseFloat(getComputedStyle(g.li).marginBottom) || 0;
  const scrollY = window.scrollY;

  drag = {
    li: g.li, id: g.li.dataset.id, pointerId: g.id, items, index, target: index,
    startY: clientY, startScroll: scrollY, lastY: clientY,
    height: g.li.offsetHeight + gap,
    tops: items.map((el) => el.getBoundingClientRect().top + scrollY),
    heights: items.map((el) => el.offsetHeight),
    raf: null,
  };
  try { g.li.setPointerCapture(g.id); } catch (_) {}
  g.li.classList.add('dragging');
  items.forEach((el) => { if (el !== g.li) el.classList.add('shifting'); });
  suppressClick = true;
  buzz(35);
  drag.raf = requestAnimationFrame(autoScroll);
}

function updateDrag() {
  const d = drag;
  const offset = (d.lastY + window.scrollY) - (d.startY + d.startScroll);
  d.li.style.transform = `translateY(${offset}px)`;

  const center = d.tops[d.index] + d.heights[d.index] / 2 + offset;
  let target = 0;
  d.items.forEach((el, i) => {
    if (i !== d.index && d.tops[i] + d.heights[i] / 2 < center) target++;
  });
  if (target !== d.target) { d.target = target; buzz(8); }

  const order = [];   // ordre visuel pendant le déplacement
  d.items.forEach((el, i) => {
    if (i === d.index) return;
    let shift = 0;
    if (i > d.index && i <= target) shift = -d.height;
    else if (i < d.index && i >= target) shift = d.height;
    el.style.transform = shift ? `translateY(${shift}px)` : '';
    order.push(el);
  });
  order.splice(target, 0, d.li);

  // Renumérote en sautant la tâche d'eau et les tâches rayées (qui n'ont pas de numéro).
  let rank = 0;
  order.forEach((el) => {
    if (!el.classList.contains('water') && !el.classList.contains('done')) {
      el.querySelector('.num').textContent = ++rank;
    }
  });
}

function autoScroll(time) {
  if (!drag) return;
  const dt = Math.min(100, drag.lastFrame ? time - drag.lastFrame : 16);
  drag.lastFrame = time;
  const edge = 90;
  const bottomLimit = window.innerHeight - document.getElementById('composer').offsetHeight;
  // vitesse en px par milliseconde : plus le doigt est près du bord, plus ça défile vite
  let speed = 0;
  if (drag.lastY < edge) speed = -(edge - drag.lastY) / 90;
  else if (drag.lastY > bottomLimit - edge) speed = (drag.lastY - (bottomLimit - edge)) / 90;
  if (speed) {
    window.scrollBy(0, Math.round(speed * dt) || Math.sign(speed));
    updateDrag();
  }
  drag.raf = requestAnimationFrame(autoScroll);
}

function endDrag(commit) {
  const d = drag;
  if (!d) return;
  cancelAnimationFrame(d.raf);
  drag = null;
  if (commit) moveTask(d.id, d.target);
  render();
  maybeMaintain();
}

// Pendant un déplacement, on suit le doigt partout sur la page.
window.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.pointerId) return;
  drag.lastY = e.clientY;
  updateDrag();
});
window.addEventListener('pointerup', (e) => {
  if (drag && e.pointerId === drag.pointerId) endDrag(true);
});

// Empêche la page de défiler sous le doigt pendant un déplacement.
document.addEventListener('touchmove', (e) => {
  if (drag && e.cancelable) e.preventDefault();
}, { passive: false });

// Après un glissement ou un déplacement, on ignore le « clic » qui suit.
document.addEventListener('click', (e) => {
  if (suppressClick) {
    suppressClick = false;
    if (e.target.closest('.task')) { e.stopPropagation(); e.preventDefault(); }
  }
}, true);
listEl.addEventListener('pointerdown', () => { suppressClick = false; }, true);

/* ================= Boutons des tâches ================= */
listEl.addEventListener('click', (e) => {
  const li = e.target.closest('.task');
  if (!li) return;
  const drop = e.target.closest('.drop');
  if (drop) setWater(li.dataset.id, Number(drop.dataset.index));
  else if (e.target.closest('.num')) openColorSheet(li.dataset.id);
  else if (e.target.closest('.badge')) {
    const t = findTask(li.dataset.id);
    if (t && t.templateId) openRepeatSheet({ templateId: t.templateId });
  }
});

/* ================= Feuilles ================= */
function openSheet(el) { el.hidden = false; }
function closeSheet(el) { el.hidden = true; }
document.querySelectorAll('.sheet-backdrop').forEach((bd) => {
  bd.addEventListener('click', (e) => { if (e.target === bd) closeSheet(bd); });
});

/* ----- Confirmer l'effacement ----- */
const deleteSheet = document.getElementById('deleteSheet');
let deleteTaskId = null;

function askDelete(id) {
  const t = findTask(id);
  if (!t) return;
  deleteTaskId = id;
  document.getElementById('deleteText').textContent = t.text;
  buzz(10);
  openSheet(deleteSheet);
}
document.getElementById('deleteKeep').addEventListener('click', () => {
  deleteTaskId = null;
  closeSheet(deleteSheet);
});
document.getElementById('deleteOk').addEventListener('click', () => {
  const id = deleteTaskId;
  deleteTaskId = null;
  closeSheet(deleteSheet);
  if (id) deleteTask(id);
});

/* ----- Couleur ----- */
const colorSheet = document.getElementById('colorSheet');
const swatchesEl = document.getElementById('swatches');
let colorTaskId = null;

for (let c = 0; c < COLOR_COUNT; c++) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `swatch c${c}`;
  b.dataset.color = c;
  b.setAttribute('aria-label', COLOR_NAMES[c]);
  swatchesEl.appendChild(b);
}
function openColorSheet(id) {
  const t = findTask(id);
  if (!t) return;
  colorTaskId = id;
  swatchesEl.querySelectorAll('.swatch').forEach((b) => {
    b.classList.toggle('selected', Number(b.dataset.color) === t.color);
  });
  openSheet(colorSheet);
}
swatchesEl.addEventListener('click', (e) => {
  const b = e.target.closest('.swatch');
  const t = colorTaskId && findTask(colorTaskId);
  if (!b || !t) return;
  t.color = Number(b.dataset.color);
  const tpl = t.templateId && findTemplate(t.templateId);
  if (tpl) tpl.color = t.color;
  save();
  render();
  closeSheet(colorSheet);
});

/* ----- Récurrence ----- */
const repeatSheet = document.getElementById('repeatSheet');
const repeatTypeEl = document.getElementById('repeatType');
const weekdaysEl = document.getElementById('weekdays');
const monthdayEl = document.getElementById('monthday');
const monthdaySelect = document.getElementById('monthdaySelect');
const repeatBtn = document.getElementById('repeatBtn');
const repeatDot = document.getElementById('repeatDot');

for (let d = 1; d <= 31; d++) {
  const o = document.createElement('option');
  o.value = d;
  o.textContent = d;
  monthdaySelect.appendChild(o);
}

let pendingRule = null;   // règle choisie pour la prochaine tâche ajoutée
let repeatCtx = null;     // { composer: true } ou { templateId }
let draft = null;         // { type, days:Set, day }

function openRepeatSheet(ctx) {
  repeatCtx = ctx;
  const today = now();
  const rule = ctx.templateId ? findTemplate(ctx.templateId)?.rule : pendingRule;
  draft = {
    type: rule ? rule.type : 'none',
    days: new Set(rule && rule.type === 'weekly' ? rule.days : [today.getDay()]),
    day: rule && rule.type === 'monthly' ? rule.day : today.getDate(),
  };
  document.getElementById('repeatTitle').textContent = ctx.templateId ? 'Modifier la répétition' : 'Répéter la tâche';
  repeatTypeEl.querySelector('[data-type="none"]').textContent = ctx.templateId ? 'Arrêter' : 'Aucune';
  monthdaySelect.value = draft.day;
  syncRepeatSheet();
  openSheet(repeatSheet);
}
function syncRepeatSheet() {
  repeatTypeEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.type === draft.type));
  weekdaysEl.hidden = draft.type !== 'weekly';
  monthdayEl.hidden = draft.type !== 'monthly';
  weekdaysEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', draft.days.has(Number(b.dataset.day))));
}
repeatTypeEl.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  draft.type = b.dataset.type;
  syncRepeatSheet();
});
weekdaysEl.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = Number(b.dataset.day);
  if (draft.days.has(d)) { if (draft.days.size > 1) draft.days.delete(d); }
  else draft.days.add(d);
  syncRepeatSheet();
});
monthdaySelect.addEventListener('change', () => { draft.day = Number(monthdaySelect.value); });

function draftToRule() {
  if (draft.type === 'daily') return { type: 'daily' };
  if (draft.type === 'weekly') return { type: 'weekly', days: [...draft.days] };
  if (draft.type === 'monthly') return { type: 'monthly', day: draft.day };
  return null;
}

document.getElementById('repeatCancel').addEventListener('click', () => closeSheet(repeatSheet));
document.getElementById('repeatOk').addEventListener('click', () => {
  const rule = draftToRule();
  if (repeatCtx.templateId) {
    const snap = remember();
    const tpl = findTemplate(repeatCtx.templateId);
    if (tpl && rule) {
      tpl.rule = rule;
    } else if (tpl) {
      // Arrêter la répétition : la tâche du jour reste, comme une tâche normale.
      state.templates = state.templates.filter((x) => x.id !== tpl.id);
      state.tasks.forEach((t) => { if (t.templateId === tpl.id) delete t.templateId; });
      showToast('Répétition arrêtée', snap);
    }
    save();
    render();
  } else {
    pendingRule = rule;
    updateRepeatButton();
    document.getElementById('newTask').focus();
  }
  closeSheet(repeatSheet);
});

function updateRepeatButton() {
  repeatBtn.classList.toggle('on', !!pendingRule);
  repeatDot.hidden = !pendingRule;
  repeatBtn.setAttribute('aria-label', pendingRule ? `Répéter : ${ruleLabel(pendingRule)}` : 'Répéter la tâche');
}
repeatBtn.addEventListener('click', () => openRepeatSheet({ composer: true }));

/* ================= Ajout ================= */
const input = document.getElementById('newTask');
document.getElementById('composer').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) { input.focus(); return; }
  addTask(text, pendingRule);
  input.value = '';
  pendingRule = null;
  updateRepeatButton();
  input.focus();
});

/* ================= Démarrage ================= */
normalizeOrder();   // anciennes données : on remet les tâches rayées en bas
runDailyMaintenance();
render();

// Le texte peut changer de nombre de lignes (police chargée, rotation de l'écran) : on retrace les traits.
if (document.fonts && document.fonts.ready) document.fonts.ready.then(drawAllStrikes);
let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (!drag) drawAllStrikes(); }, 150);
});

document.addEventListener('visibilitychange', () => { if (!document.hidden) maybeMaintain(); });
window.addEventListener('focus', maybeMaintain);
setInterval(maybeMaintain, 60 * 1000);

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && !FAKE_TODAY) {
  // Quand une nouvelle version arrive, on recharge la page une fois pour l'utiliser tout de suite.
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    location.reload();
  });
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
