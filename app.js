'use strict';

/* ---------- Данные ---------- */

const KEY = 'spiski.v1';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
const str = (v, fallback = '') => (typeof v === 'string' ? v : fallback);

// Приводит любые прочитанные данные (хранилище, файл копии) к ожидаемой форме.
function normalize(raw) {
  if (!raw || !Array.isArray(raw.lists)) throw new Error('Нет списков');
  const seen = new Set();
  const id = (v) => {
    const ok = typeof v === 'string' && /^[\w-]{1,64}$/.test(v) && !seen.has(v);
    const out = ok ? v : uid();
    seen.add(out);
    return out;
  };
  const items = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
  return {
    started: raw.started === true || raw.lists.length > 0,
    lists: items(raw.lists).map((l) => ({
      id: id(l.id),
      name: str(l.name).trim() || 'Без названия',
      tasks: items(l.tasks).map((t) => ({
        id: id(t.id),
        title: str(t.title).trim() || 'Без названия',
        done: t.done === true,
        note: str(t.note),
        steps: items(t.steps).map((s) => ({ id: id(s.id), title: str(s.title), done: s.done === true })),
      })),
    })),
  };
}

function load() {
  let text = null;
  try {
    text = localStorage.getItem(KEY);
    if (text) return normalize(JSON.parse(text));
  } catch (e) {
    // Нечитаемые данные не выбрасываем: откладываем под отдельным ключом.
    try { if (text) localStorage.setItem(KEY + '.broken', text); } catch (e2) { /* хранилище недоступно */ }
  }
  return { started: false, lists: [] };
}

let state = load();
let toast = null;
let toastTimer = 0;
let installPrompt = null;

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch (e) {
    showToast('Не удалось сохранить: нет места или доступа');
    return false;
  }
}

const snapshot = () => JSON.stringify(state);

// Любое изменение проходит здесь. undoText включает кнопку «Вернуть».
function change(fn, undoText) {
  const before = undoText ? snapshot() : null;
  fn();
  hideToast();
  if (save() && undoText) showToast(undoText, before);
}

const findList = (id) => state.lists.find((l) => l.id === id);
function findTask(id) {
  for (const list of state.lists) {
    const task = list.tasks.find((t) => t.id === id);
    if (task) return { list, task };
  }
  return null;
}
const without = (arr, item) => { const i = arr.indexOf(item); if (i >= 0) arr.splice(i, 1); };

/* ---------- Навигация ---------- */

const hashNow = () => location.hash || '#/';
const listHash = (l) => '#/list/' + l.id;
const taskHash = (t) => '#/task/' + t.id;

function go(hash) {
  if (hash === hashNow()) return;
  history.pushState({ from: hashNow() }, '', hash);
  render();
}
// Переход «вверх»: если пришли оттуда же, шагаем назад, чтобы не копить историю.
function up(hash) {
  if (history.state && history.state.from === hash) return history.back();
  history.replaceState(null, '', hash);
  render();
}

function route() {
  const [, page, id] = hashNow().split('/');
  if (page === 'data') return { page: 'data' };
  if (page === 'list' && findList(id)) return { page: 'list', list: findList(id) };
  if (page === 'task') { const f = findTask(id); if (f) return { page: 'task', ...f }; }
  return { page: 'lists' };
}

/* ---------- Построение DOM ---------- */

function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}

function svg(w, hgt, box, parts) {
  const NS = 'http://www.w3.org/2000/svg';
  const make = ([tag, attrs, kids]) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    (kids || []).forEach((k) => el.append(make(k)));
    return el;
  };
  return make(['svg', { width: w, height: hgt, viewBox: box, fill: 'none', stroke: 'currentColor',
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, parts]);
}
const iconPlus = () => svg(22, 22, '0 0 22 22', [['path', { d: 'M11 3v16M3 11h16', 'stroke-width': 3 }]]);
const iconBack = () => svg(18, 18, '0 0 18 18', [['path', { d: 'M11 3 5 9l6 6', 'stroke-width': 2.5 }]]);
const iconClose = () => svg(16, 16, '0 0 16 16', [['path', { d: 'm3 3 10 10M13 3 3 13', 'stroke-width': 2 }]]);
const iconGrip = () => svg(18, 18, '0 0 18 18', [['path', { d: 'M2 5.5h14M2 12.5h14', 'stroke-width': 2.5 }]]);
const iconCheck = () => svg(22, 22, '0 0 22 22', [['path', { d: 'm4 12 5 5 9-11', 'stroke-width': 3 }]]);
const iconUndo = () => svg(22, 22, '0 0 22 22', [['path', { d: 'M8 4 4 8l4 4M4 8h9a5 5 0 0 1 0 10H8', 'stroke-width': 2.5 }]]);
const iconDevice = () => svg(26, 40, '0 0 28 46', [['g', { 'stroke-width': 3.5 }, [
  ['rect', { x: 2, y: 2, width: 24, height: 42, rx: 6 }], ['path', { d: 'm9 23 4 4 7-8' }]]]]);

const link = (hash, props, ...kids) => h('a', { href: hash, ...props, onclick: (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  go(hash);
} }, ...kids);
const back = (hash, label) => h('a', { href: hash, class: 'back', onclick: (e) => { e.preventDefault(); up(hash); } }, iconBack(), h('span', {}, label));

function fit(el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; }

function addForm(id, label, onAdd) {
  const input = h('input', { id, placeholder: label, autocomplete: 'off', enterkeyhint: 'done', maxlength: 500 });
  return h('form', { class: 'add', onsubmit: (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v) return input.focus();
    input.value = '';
    onAdd(v);
  } }, h('label', { for: id, class: 'sr' }, label), input,
  h('button', { type: 'submit', 'aria-label': 'Добавить: ' + label.toLowerCase() }, iconPlus()));
}

// Обновляет повторы названия на экране, не трогая поле, в котором печатают.
function mirror(id, text) {
  document.querySelectorAll('[data-name="' + id + '"]').forEach((el) => { el.textContent = text; });
}

/* ---------- Перестановка ---------- */

// Ставит элемент id на место to среди переставляемых (canMove). Остальные, то есть
// выполненные задачи, сохраняют свои места в массиве.
function reorder(arr, canMove, id, to) {
  const items = arr.filter(canMove);
  const from = items.findIndex((x) => x.id === id);
  const target = Math.max(0, Math.min(items.length - 1, to));
  if (from < 0 || from === target) return;
  items.splice(target, 0, items.splice(from, 1)[0]);
  change(() => { arr.forEach((x, i) => { if (canMove(x)) arr[i] = items.shift(); }); });
  render();
  const grip = document.getElementById('grip-' + id);
  if (grip) grip.closest('[data-sort]').scrollIntoView({ block: 'nearest' });
  document.getElementById('say').textContent = 'Место ' + (target + 1) + ' из ' + arr.filter(canMove).length;
}

// Ручка для строки с атрибутом data-sort: мышь, палец или стрелки вверх и вниз.
function gripFor(arr, item, name, canMove = () => true) {
  const items = arr.filter(canMove);
  if (items.length < 2) return null;
  const index = items.indexOf(item);
  return h('button', { type: 'button', id: 'grip-' + item.id, class: 'icon grip',
    'aria-label': 'Переместить: ' + name + '. Стрелки вверх и вниз',
    onkeydown: (e) => {
      const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
      if (!step) return;
      e.preventDefault();
      reorder(arr, canMove, item.id, index + step);
    },
    onpointerdown: (e) => {
      if (e.button !== 0 || !e.isPrimary) return;
      e.preventDefault();
      startDrag(e, (to) => reorder(arr, canMove, item.id, to));
    } }, iconGrip());
}

function startDrag(e, drop) {
  const grip = e.currentTarget;
  const row = grip.closest('[data-sort]');
  const rows = [...row.parentElement.querySelectorAll(':scope > [data-sort]')];
  const box = rows.map((el) => el.getBoundingClientRect());
  const from = rows.indexOf(row);
  const me = box[from];
  const shift = me.height + (box[1].top - box[0].bottom);
  const scroller = row.closest('[data-scroll]');
  const view = scroller.getBoundingClientRect();
  const scrollStart = scroller.scrollTop;
  let y = e.clientY;
  let to = from;
  let frame = 0;

  const update = () => {
    // Рядом с краем экрана список прокручивается сам.
    const speed = y < view.top + 48 ? y - view.top - 48 : y > view.bottom - 48 ? y - view.bottom + 48 : 0;
    const moved = y - e.clientY;
    if (speed && Math.abs(moved) > 4) scroller.scrollTop += Math.max(-12, Math.min(12, speed / 4));
    const dy = Math.max(box[0].top - me.top, Math.min(box[box.length - 1].bottom - me.bottom, moved + scroller.scrollTop - scrollStart));
    row.style.transform = 'translateY(' + dy + 'px)';
    to = from;
    rows.forEach((el, i) => {
      if (i === from) return;
      const mid = box[i].top + box[i].height / 2;
      const down = i > from && me.bottom + dy > mid;
      const upward = i < from && me.top + dy < mid;
      to += down ? 1 : upward ? -1 : 0;
      el.style.transform = down ? 'translateY(' + -shift + 'px)' : upward ? 'translateY(' + shift + 'px)' : '';
    });
  };
  const loop = () => { update(); frame = requestAnimationFrame(loop); };
  const move = (ev) => { if (ev.pointerId === e.pointerId) y = ev.clientY; };
  const finish = (ok) => {
    cancelAnimationFrame(frame);
    grip.removeEventListener('pointermove', move);
    grip.removeEventListener('pointerup', end);
    grip.removeEventListener('lostpointercapture', cancel);
    removeEventListener('keydown', esc, true);
    rows.forEach((el) => { el.style.transform = ''; });
    row.classList.remove('dragging');
    if (row.parentElement) row.parentElement.classList.remove('sorting');
    if (ok && row.isConnected && to !== from) drop(to);
  };
  const end = (ev) => { if (ev.pointerId === e.pointerId) { move(ev); update(); finish(true); } };
  const cancel = () => finish(false);
  const esc = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); finish(false); } };

  grip.setPointerCapture(e.pointerId);
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', end);
  grip.addEventListener('lostpointercapture', cancel);
  addEventListener('keydown', esc, true);
  row.classList.add('dragging');
  row.parentElement.classList.add('sorting');
  loop();
}

/* ---------- Свайп ---------- */

const SWIPE = 90;

// Свайп вправо пальцем по строке задачи. Вертикальную прокрутку браузер ведёт сам (touch-action: pan-y).
function swipeStart(e, done) {
  if (e.pointerType === 'mouse' || !e.isPrimary || e.target.closest('.grip')) return;
  const row = e.currentTarget;
  if (row.classList.contains('swiping')) return;
  let active = false;
  let dx = 0;
  const move = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    dx = ev.clientX - e.clientX;
    const dy = Math.abs(ev.clientY - e.clientY);
    if (!active) {
      if (dy > 10 || dx < -10) return stop();
      if (dx < 10 || dx < dy) return;
      active = true;
      row.classList.add('swiping');
    }
    row.style.setProperty('--dx', Math.max(0, dx) + 'px');
    row.classList.toggle('ready', dx >= SWIPE);
  };
  const stop = () => {
    row.removeEventListener('pointermove', move);
    row.removeEventListener('pointerup', up);
    row.removeEventListener('pointercancel', cancel);
  };
  const settle = (width, then) => {
    row.classList.add('settle');
    row.style.setProperty('--dx', width + 'px');
    setTimeout(() => {
      row.classList.remove('swiping', 'settle', 'ready');
      row.style.removeProperty('--dx');
      if (then && row.isConnected) then();
    }, 180);
  };
  const up = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    stop();
    if (!active) return;
    // Свайп не должен заодно открыть задачу.
    const block = (c) => { c.preventDefault(); c.stopPropagation(); };
    row.addEventListener('click', block, true);
    setTimeout(() => row.removeEventListener('click', block, true), 400);
    if (dx >= SWIPE) settle(row.offsetWidth, done); else settle(0);
  };
  const cancel = (ev) => { if (ev.pointerId === e.pointerId) { stop(); if (active) settle(0); } };
  row.addEventListener('pointermove', move);
  row.addEventListener('pointerup', up);
  row.addEventListener('pointercancel', cancel);
}

/* ---------- Части экранов ---------- */

const openTasks = (l) => l.tasks.filter((t) => !t.done);

function createList(name) {
  const list = { id: uid(), name, tasks: [] };
  change(() => { state.lists.push(list); state.started = true; });
  // Просим браузер не удалять данные при нехватке места.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  go(listHash(list));
}

function listCard(l) {
  const open = openTasks(l);
  const sub = open.length ? null : l.tasks.length ? 'Всё сделано' : 'Пока пусто';
  return h('div', { class: 'card list-row', 'data-sort': true }, link(listHash(l), { class: 'list-card' },
    h('span', { class: open.length ? 'tile open' : 'tile' }, h('span', { class: 'sr' }, 'Осталось: '), String(open.length)),
    h('span', { class: 'text' }, h('b', {}, l.name), sub && h('small', {}, sub))), gripFor(state.lists, l, l.name));
}

function listHead(l) {
  const done = l.tasks.length - openTasks(l).length;
  return h('div', { class: 'list-head' },
    h('input', { id: 'list-name', 'aria-label': 'Название списка', value: l.name, maxlength: 200, autocomplete: 'off',
      oninput: (e) => { const v = e.target.value; change(() => { l.name = v.trim() || 'Без названия'; }); mirror(l.id, l.name); },
      onchange: (e) => { e.target.value = l.name; },
      onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) e.target.blur(); } }),
    h('div', {}, l.tasks.length ? done + ' из ' + l.tasks.length + ' готово' : 'Нет задач'));
}

function addTaskForm(l) {
  return addForm('new-task', 'Новая задача', (title) => {
    const task = { id: uid(), title, done: false, note: '', steps: [] };
    change(() => l.tasks.push(task));
    render();
    const row = document.getElementById('row-' + task.id);
    if (row) row.scrollIntoView({ block: 'nearest' });
  });
}

function checkbox(id, label, item) {
  return h('label', { class: 'check' }, h('span', { class: 'sr' }, label),
    h('input', { type: 'checkbox', id: 'check-' + id, checked: item.done,
      onchange: (e) => { const v = e.target.checked; change(() => { item.done = v; }); render(); } }));
}

function taskRows(l, current) {
  if (!l.tasks.length) return h('p', { class: 'hint' }, 'Здесь пока нет задач. Добавьте первую.');
  const sorted = openTasks(l).concat(l.tasks.filter((t) => t.done));
  return h('ul', { class: 'card rows' }, sorted.map((t) =>
    h('li', { id: 'row-' + t.id, class: 'row' + (t.done ? ' done' : '') + (t === current ? ' current' : ''), 'data-sort': !t.done,
      onpointerdown: (e) => swipeStart(e, () => {
        change(() => { t.done = !t.done; }, t.done ? 'Задача снова в работе' : 'Задача выполнена');
        render();
      }) },
      h('span', { class: 'swipe-bg', 'aria-hidden': 'true' }, t.done ? iconUndo() : iconCheck()),
      checkbox(t.id, 'Готово: ' + t.title, t),
      link(taskHash(t), { id: 'open-' + t.id, 'aria-current': t === current && 'true' }, h('span', { 'data-name': t.id }, t.title)),
      !t.done && gripFor(l.tasks, t, t.title, (x) => !x.done))));
}

const removeListButton = (l) => h('button', { class: 'textbtn', type: 'button', onclick: () => {
  change(() => without(state.lists, l), 'Список удалён');
  up('#/');
} }, 'Удалить список');

function removeDoneButton(l) {
  const count = l.tasks.length - openTasks(l).length;
  if (!count) return null;
  return h('button', { class: 'textbtn', type: 'button', onclick: () => {
    change(() => { l.tasks = openTasks(l); }, 'Удалено выполненных: ' + count);
    // Открытая задача могла быть среди удалённых: тогда возвращаемся к списку.
    if (hashNow().startsWith('#/task/') && route().page !== 'task') up(listHash(l)); else render();
  } }, 'Удалить выполненные');
}
const listActions = (l) => h('div', { class: 'list-actions' }, removeDoneButton(l), removeListButton(l));

function taskDetail(l, task) {
  const title = h('textarea', { id: 'task-title', class: 'title', rows: 1, 'aria-label': 'Название задачи', value: task.title, maxlength: 500,
    oninput: (e) => { const v = e.target.value.replace(/\s*\n\s*/g, ' '); change(() => { task.title = v.trim() || 'Без названия'; }); mirror(task.id, task.title); fit(e.target); },
    onchange: (e) => { e.target.value = task.title; fit(e.target); },
    onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.target.blur(); } } });
  const note = h('textarea', { id: 'note', rows: 2, placeholder: 'Добавить заметку', value: task.note,
    oninput: (e) => { const v = e.target.value; change(() => { task.note = v; }); fit(e.target); } });
  const step = h('input', { id: 'new-step', placeholder: 'Новый шаг', autocomplete: 'off', enterkeyhint: 'done', maxlength: 500 });
  return [
    title,
    h('section', { class: 'card pad' }, h('h2', {}, 'Список'), h('div', { class: 'chips' }, state.lists.map((x) =>
      h('button', { type: 'button', id: 'move-' + x.id, 'aria-pressed': String(x === l), onclick: () => {
        if (x === l) return;
        change(() => { without(l.tasks, task); x.tasks.push(task); });
        render();
      } }, x.name)))),
    h('section', { class: 'card steps' }, h('h2', {}, 'Шаги'),
      task.steps.map((s) => h('div', { class: s.done ? 'step done' : 'step' }, checkbox(s.id, 'Готово: ' + s.title, s), h('span', {}, s.title),
        h('button', { type: 'button', class: 'icon', 'aria-label': 'Удалить шаг: ' + s.title, onclick: () => {
          change(() => without(task.steps, s), 'Шаг удалён'); render();
        } }, iconClose()))),
      h('form', { class: 'add-step', onsubmit: (e) => {
        e.preventDefault();
        const v = step.value.trim();
        if (!v) return step.focus();
        step.value = '';
        change(() => task.steps.push({ id: uid(), title: v, done: false }));
        render();
      } }, h('label', { for: 'new-step', class: 'sr' }, 'Новый шаг'), step, h('button', { type: 'submit' }, 'Добавить'))),
    h('section', { class: 'card pad note' }, h('label', { for: 'note' }, 'Заметка'), note),
  ];
}

function taskActions(l, task) {
  return h('div', { class: 'actions' },
    h('button', { type: 'button', id: 'task-done', class: 'btn dark', onclick: () => {
      change(() => { task.done = !task.done; });
      if (task.done && !wide.matches) up(listHash(l)); else render();
    } }, task.done ? 'Вернуть в работу' : 'Готово'),
    h('button', { type: 'button', class: 'btn', onclick: () => {
      change(() => without(l.tasks, task), 'Задача удалена');
      up(listHash(l));
    } }, 'Удалить'));
}

/* ---------- Копия и установка ---------- */

function exportFile() {
  const d = new Date();
  const day = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  const blob = new Blob([JSON.stringify({ app: 'spiski', version: 1, lists: state.lists }, null, 2)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: 'spiski-' + day + '.json' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

async function importFile(file) {
  let next;
  try {
    next = normalize(JSON.parse(await file.text()));
  } catch (e) {
    return showToast('Это не файл копии. Данные не изменились');
  }
  next.started = true;
  change(() => { state = next; }, 'Копия загружена');
  render();
}

function installSection() {
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) return null;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const text = installPrompt ? 'Установите приложение, чтобы открывать его без браузера.'
    : ios ? 'Нажмите в браузере «Поделиться», затем «На экран „Домой“».'
      : 'Откройте меню браузера и выберите установку приложения или добавление на главный экран.';
  return h('section', { class: 'card data' }, h('h2', {}, 'Иконка на экране'), h('p', {}, text),
    installPrompt && h('button', { type: 'button', class: 'btn', onclick: async () => {
      const p = installPrompt;
      installPrompt = null;
      await p.prompt();
      render();
    } }, 'Установить'));
}

function dataSections() {
  const file = h('input', { type: 'file', accept: '.json,application/json', class: 'sr', tabindex: '-1', 'aria-label': 'Файл копии',
    onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importFile(f); } });
  return [
    h('section', { class: 'local' }, h('h2', {}, iconDevice(), 'Интернет не нужен'),
      h('p', {}, 'Все задачи хранятся на этом устройстве. Изменения сохраняются сразу.')),
    h('section', { class: 'card data' }, h('h2', {}, 'Резервная копия'),
      h('p', {}, 'Очистка данных браузера удалит и задачи. Храните копию в файле. При загрузке копия заменит текущие списки.'),
      h('button', { type: 'button', class: 'btn dark', onclick: exportFile }, 'Сохранить копию'),
      h('button', { type: 'button', class: 'btn', onclick: () => file.click() }, 'Загрузить из файла'), file),
    installSection(),
  ];
}

/* ---------- Экраны ---------- */

const wide = matchMedia('(min-width: 900px)');
const screen = (top, body, bottom) => h('div', { class: 'screen' }, top, h('main', { class: 'body', 'data-scroll': 'main' }, body), bottom && h('div', { class: 'bottom' }, bottom));

function startScreen() {
  const input = h('input', { id: 'first', placeholder: 'Например, Дом', autocomplete: 'off', maxlength: 200 });
  const ink = '#12262F';
  const art = svg(342, 250, '0 20 342 230', [['g', { stroke: ink, 'stroke-width': 5 }, [
    ['rect', { x: 34, y: 78, width: 226, height: 150, rx: 24, fill: '#EDF1F3', transform: 'rotate(-7 152 145)' }],
    ['rect', { x: 62, y: 60, width: 244, height: 158, rx: 24, fill: '#FFFFFF', transform: 'rotate(4 184 139)' }],
    ['g', { transform: 'rotate(4 184 139)' }, [
      ['rect', { x: 88, y: 90, width: 40, height: 40, rx: 12, fill: ink }], ['path', { d: 'm98 111 8 8 14-17', stroke: '#FFD43B' }],
      ['path', { d: 'M148 110h124' }], ['rect', { x: 88, y: 150, width: 40, height: 40, rx: 12 }], ['path', { d: 'M148 170h82' }]]]]]]);
  return h('main', { class: 'start' }, h('div', {}, art, h('div', {},
    h('h1', {}, 'Задачи, которые всегда с вами'),
    h('p', {}, 'Работает в самолёте, в метро и на даче. Без регистрации: всё хранится на вашем устройстве.'),
    h('form', { onsubmit: (e) => { e.preventDefault(); const v = input.value.trim(); if (v) createList(v); else input.focus(); } },
      h('label', { for: 'first' }, 'Как назвать первый список?'), input,
      h('button', { type: 'submit', class: 'btn dark' }, 'Создать список'),
      link('#/data', { class: 'textbtn back' }, 'Загрузить из копии')))));
}

function phone(r) {
  if (r.page === 'data') return screen(h('header', { class: 'top' }, back('#/', 'Списки'), h('h1', {}, 'Данные')), dataSections());
  if (r.page === 'task') return screen(h('header', { class: 'top' }, back(listHash(r.list), r.list.name)), taskDetail(r.list, r.task), taskActions(r.list, r.task));
  if (r.page === 'list') return screen(h('header', { class: 'top' }, back('#/', 'Списки')), [listHead(r.list), taskRows(r.list), listActions(r.list)], addTaskForm(r.list));
  return screen(h('header', { class: 'top home' }, h('h1', {}, 'Списки'), link('#/data', { class: 'link' }, 'Данные')),
    state.lists.length ? state.lists.map(listCard) : h('p', { class: 'hint' }, 'Списков пока нет. Добавьте первый.'),
    addForm('new-list', 'Новый список', createList));
}

function desktop(r) {
  const list = r.page === 'data' ? null : r.list || state.lists[0];
  const side = h('aside', { class: 'side', 'data-scroll': 'side' }, h('h1', {}, 'Списки'),
    h('nav', { 'aria-label': 'Списки' }, state.lists.map((l) => h('div', { class: l === list ? 'nav-row current' : 'nav-row', 'data-sort': true }, link(listHash(l), { 'aria-current': l === list && 'page' },
      h('span', { 'data-name': l.id }, l.name), h('span', {}, String(openTasks(l).length))), gripFor(state.lists, l, l.name)))),
    addForm('new-list', 'Новый список', createList),
    h('footer', {}, h('div', {}, 'Работает без интернета. Задачи хранятся на этом компьютере.'), link('#/data', {}, 'Резервная копия')));
  let stage;
  if (r.page === 'data') stage = h('div', { class: 'col single' }, dataSections());
  else if (!list) stage = h('p', { class: 'hint' }, 'Списков пока нет. Добавьте первый слева.');
  else {
    stage = h('div', { class: 'cols' },
      h('section', { class: 'col', 'aria-label': 'Список' }, listHead(list), addTaskForm(list), taskRows(list, r.task), listActions(list)),
      r.task ? h('section', { class: 'col', 'aria-label': 'Задача' }, taskDetail(list, r.task), taskActions(list, r.task))
        : list.tasks.length > 0 && h('p', { class: 'hint' }, 'Выберите задачу, чтобы добавить шаги или заметку.'));
  }
  return h('div', { class: 'wide' }, side, h('main', { class: 'stage', 'data-scroll': 'main' }, stage));
}

const root = document.getElementById('app');
let lastKey = '';

function render() {
  const r = route();
  const key = hashNow() + wide.matches;
  const same = key === lastKey;
  lastKey = key;
  // Перерисовка сохраняет фокус, черновики и прокрутку, если экран тот же.
  const active = document.activeElement && document.activeElement.id;
  const scroll = {};
  const drafts = {};
  root.querySelectorAll('[data-scroll]').forEach((el) => { if (same || el.dataset.scroll === 'side') scroll[el.dataset.scroll] = el.scrollTop; });
  if (same) ['new-task', 'new-list', 'new-step', 'first'].forEach((id) => { const el = document.getElementById(id); if (el) drafts[id] = el.value; });

  const start = !state.started && r.page !== 'data';
  // Поля вокруг страницы и панель Safari берут цвет отсюда.
  document.documentElement.classList.toggle('starting', start);
  document.querySelector('meta[name=theme-color]').content = start ? '#FFD43B' : '#EDF1F3';
  root.replaceChildren(start ? startScreen() : wide.matches && state.started ? desktop(r) : phone(r));
  root.querySelectorAll('textarea').forEach(fit);
  for (const id in drafts) { const el = document.getElementById(id); if (el) el.value = drafts[id]; }
  root.querySelectorAll('[data-scroll]').forEach((el) => { el.scrollTop = scroll[el.dataset.scroll] || 0; });
  const again = active && document.getElementById(active);
  if (again && root.contains(again)) again.focus({ preventScroll: true });
  document.title = r.task ? r.task.title : r.list ? r.list.name : r.page === 'data' ? 'Данные' : 'Списки';
}

/* ---------- Сообщения ---------- */

function hideToast() {
  clearTimeout(toastTimer);
  toast = null;
  document.getElementById('toast').replaceChildren();
}
function showToast(text, before) {
  hideToast();
  toast = before || null;
  document.getElementById('toast').replaceChildren(h('div', {}, h('span', {}, text), before && h('button', { type: 'button', onclick: () => {
    state = normalize(JSON.parse(toast));
    hideToast();
    save();
    render();
  } }, 'Вернуть')));
  toastTimer = setTimeout(hideToast, 8000);
}

/* ---------- Клавиатура ---------- */

// iOS не сжимает страницу под клавиатуру, а сдвигает её вверх вместе со списком.
// Поэтому сами подгоняем экран под видимую часть.
function followKeyboard() {
  const vv = window.visualViewport;
  const page = document.documentElement;
  const open = vv.scale === 1 && page.clientHeight - vv.height > 120;
  const opened = open && !page.classList.contains('kb');
  page.style.setProperty('--vvh', vv.height + 'px');
  page.style.setProperty('--vvt', vv.offsetTop + 'px');
  page.classList.toggle('kb', open);
  const el = document.activeElement;
  if (opened && el && el.closest('.body')) el.scrollIntoView({ block: 'nearest' });
}

/* ---------- Запуск ---------- */

addEventListener('popstate', render);
// Без этого слушателя Safari на iOS теряет первое касание после перетаскивания или прокрутки.
addEventListener('touchstart', () => {}, { passive: true });
if (window.visualViewport) {
  visualViewport.addEventListener('resize', followKeyboard);
  visualViewport.addEventListener('scroll', followKeyboard);
}
wide.addEventListener('change', render);
// Высота полей зависит от ширины окна и загруженного шрифта.
const refit = () => root.querySelectorAll('textarea').forEach(fit);
addEventListener('resize', refit);
document.fonts.addEventListener('loadingdone', refit);
// Другая вкладка изменила данные: подхватываем, чтобы не затереть их своими.
addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) { state = load(); hideToast(); render(); } });
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; if (route().page === 'data') render(); });
addEventListener('appinstalled', () => { installPrompt = null; render(); });

render();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((e) => console.error('Офлайн-режим не включился:', e));
}
