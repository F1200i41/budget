import { ymNow, addMonths, isOpen, status, calendar, pay, unpay, drop, restore, miss, undo, totals, reminders } from './logic.js';
import { alertText, saveSchedule, notifyToday, setupNotifications, calendarLink, monthEndLink } from './notify.js';
import { createStore, demo } from './store.js';

const $ = (id) => document.getElementById(id);
const money = (n) => `${Math.round(n).toLocaleString('en-US')} ج`;
const monthName = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('ar-EG-u-nu-latn', { month: 'long', year: 'numeric' });
};
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
const TYPES = { qist: 'قسط', gameya: 'جمعية', monthly: 'شهري', custom: 'دفعة', ramadan: 'رمضان' };

let store;
let data = { items: [], income: 0 };
let stopWatch = null;
let editing = null;
// الشاشة المفتوحة متسجلة في اللينك عشان الريفرش يرجعلها
const VIEWS = ['list', 'calendar', 'expenses', 'ramadan'];
let view = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'list';
const openMonths = new Set([ymNow()]);

function showView(next) {
  view = next;
  history.replaceState(null, '', `#${view}`);
  for (const id of VIEWS) $(id).hidden = view !== id;
  document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  $('addBtn').textContent = view === 'expenses' ? '+ مصروف' : '+ إضافة';
}

// المصاريف متسجلة مع باقي الحاجات بس ملهاش دعوة بالالتزامات
const bills = () => data.items.filter((i) => i.type !== 'expense');
const expenses = () => data.items.filter((i) => i.type === 'expense');
const spentIn = (ym) => expenses().filter((e) => e.date.startsWith(ym)).reduce((sum, e) => sum + e.amount, 0);

function renderCalendar(now) {
  const root = $('calendar');
  root.replaceChildren();
  for (const month of calendar(bills(), now)) {
    const box = el('details', 'card month');
    box.open = openMonths.has(month.ym);
    box.ontoggle = () => openMonths[box.open ? 'add' : 'delete'](month.ym);

    const head = el('summary');
    const total = month.due + month.paid;
    head.append(el('strong', '', `${monthName(month.ym)}${month.ym === now ? ' (الشهر ده)' : ''}`),
      el('span', 'sum', money(total)));
    if (month.due && month.ym < now) head.append(el('span', 'bad', `متأخر ${money(month.due)}`));
    else if (total && !month.due) head.append(el('span', 'good', 'اتدفع ✓'));
    for (const g of month.payouts) head.append(el('span', 'payout', `💰 قبض ${g.name}`));
    box.append(head);

    const spent = spentIn(month.ym);
    if (spent) box.append(el('p', 'muted', `مصاريف تانية: ${money(spent)}`));
    if (data.income && month.ym >= now) {
      box.append(el('p', 'muted', `فاضل من الدخل: ${money(data.income - total - spent)}`));
    }
    for (const g of month.payouts) {
      const line = el('div', 'entry');
      line.append(el('span', 'payout', `💰 هتقبض ${money(g.amount * g.total)} من ${g.name}`),
        button('غيّر الميعاد', 'link', () => openItem(g)));
      box.append(line);
    }
    for (const { item, state } of month.entries) box.append(entry(item, state, month.ym));
    box.append(button('+ إضافة في الشهر ده', 'link', () => openItem(null, month.ym)));
    root.append(box);
  }
}

function entry(item, state, ym) {
  const line = el('div', `entry ${state}`);
  const note = { paid: ' — اتدفع ✓', skipped: ' — متأجل', removed: ' — متشال', due: '' }[state];
  line.append(el('span', 'what', `${item.name} · ${money(item.amount)}${note}`));
  const actions = el('div', 'row');
  if (state === 'due') {
    actions.append(
      button('دفعت', 'primary', () => store.saveItem(pay(item, ymNow(), ym))),
      // الشهري والدفعات بمواعيدها ملهمش آخر مدة نأجل ليها
      ...(['monthly', 'custom'].includes(item.type) ? []
        : [button('أجّل', '', () => store.saveItem(drop(item, ym, 'skipped')))]),
      button('شيله', 'link bad', async () => {
        if (await confirmAction(`تشيل "${item.name}" من ${monthName(ym)}؟ المبلغ ده مش هيبقى مطلوب.`)) {
          store.saveItem(drop(item, ym, 'removed'));
        }
      }));
  } else if (state === 'paid') {
    actions.append(button('لسه متدفعش', 'link', () => store.saveItem(unpay(item, ym))));
  } else {
    actions.append(button('رجّعه', 'link', () => store.saveItem(restore(item, ym))));
  }
  line.append(actions);
  return line;
}

function button(text, cls, onClick, disabled) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.onclick = onClick;
  b.disabled = !!disabled;
  return b;
}

function render() {
  const now = ymNow();
  const t = totals(bills(), now);
  const spent = spentIn(now);
  const left = data.income - t.monthlyLoad - spent;
  $('dueNow').textContent = money(t.dueNow);
  $('paidNow').textContent = money(t.paidNow);
  $('remaining').textContent = money(t.remaining);
  $('income').textContent = data.income ? money(data.income) : 'اضغط للإضافة';
  $('spent').textContent = money(spent);
  $('left').textContent = data.income ? money(left) : '—';
  $('left').className = data.income && left < 0 ? 'bad' : '';
  renderCalendar(now);

  const list = $('list');
  list.replaceChildren();
  const regular = bills().filter((i) => i.type !== 'ramadan');
  if (!regular.length) list.append(el('p', 'empty', 'لسه مفيش حاجة. دوس "إضافة" وسجّل أول قسط أو جمعية.'));
  else appendCards(list, regular, now);
  renderRamadan(now);
  renderExpenses(now);
  renderAlerts();
}

function renderAlerts() {
  const list = reminders(bills());
  $('alerts').hidden = !list.length;
  $('alertList').replaceChildren(...list.map((r) => el('li', '', alertText(r))));
  saveSchedule(bills());
  notifyToday(list);
}

function renderExpenses(now) {
  const root = $('expenses');
  root.replaceChildren();
  const all = expenses().sort((a, b) => b.date.localeCompare(a.date));
  if (!all.length) {
    root.append(el('p', 'empty', 'سجّل هنا أي فلوس صرفتها برا الأقساط والالتزامات. دوس "+ مصروف".'));
    return;
  }
  for (const ym of [...new Set(all.map((e) => e.date.slice(0, 7)))]) {
    const box = el('details', 'card');
    box.open = ym === now;
    const head = el('summary');
    head.append(el('strong', '', monthName(ym)), el('span', 'sum', money(spentIn(ym))));
    box.append(head);
    for (const expense of all.filter((e) => e.date.startsWith(ym))) {
      const line = el('div', 'entry');
      const actions = el('div', 'row');
      actions.append(
        button('تعديل', 'link', () => openExpense(expense)),
        button('مسح', 'link bad', async () => {
          if (await confirmAction(`تمسح "${expense.name}"؟`)) store.deleteItem(expense.id);
        }));
      line.append(el('span', '', `${Number(expense.date.slice(8))}/${Number(expense.date.slice(5, 7))} · ${expense.name} · ${money(expense.amount)}`), actions);
      box.append(line);
    }
    root.append(box);
  }
}

// ---------- المصاريف ----------
const expenseForm = $('expenseForm');
let editingExpense = null;

function openExpense(expense) {
  editingExpense = expense || null;
  expenseForm.reset();
  $('expenseTitle').textContent = expense ? 'تعديل المصروف' : 'مصروف جديد';
  const today = new Date();
  expenseForm.elements.date.value = expense?.date || `${ymNow(today)}-${String(today.getDate()).padStart(2, '0')}`;
  if (expense) {
    expenseForm.elements.amount.value = expense.amount;
    expenseForm.elements.name.value = expense.name;
  }
  $('expenseDialog').showModal();
}

expenseForm.addEventListener('submit', () => {
  const { amount, name, date } = expenseForm.elements;
  store.saveItem({
    id: editingExpense?.id || crypto.randomUUID(),
    type: 'expense',
    name: name.value.trim() || 'مصروف',
    amount: Number(amount.value),
    date: date.value,
  });
});
expenseForm.querySelector('[data-close]').onclick = () => $('expenseDialog').close();

function appendCards(root, items, now) {
  // المتأخر الأول، بعدين المطلوب، وآخر حاجة الخالصانة
  const rank = (s) => (s.done ? 3 : s.lateCount ? 0 : s.dueNow ? 1 : 2);
  const rows = items.map((item) => ({ item, s: status(item, now) }))
    .sort((a, b) => rank(a.s) - rank(b.s) || a.item.name.localeCompare(b.item.name, 'ar'));
  for (const row of rows) root.append(card(row.item, row.s, now));
}

function renderRamadan(now) {
  const root = $('ramadan');
  root.replaceChildren();
  const items = data.items.filter((i) => i.type === 'ramadan');
  let planned = 0, paid = 0;
  for (const item of items) {
    const s = status(item, now);
    paid += s.paidMonths * item.amount;
    planned += item.amount * (item.total - (item.removed?.length || 0));
  }
  const budget = data.ramadanBudget;

  const box = el('div', 'summary');
  const stat = (label, value, cls) => {
    const node = el('div', 'stat');
    node.append(el('span', '', label), el('strong', cls, value));
    box.append(node);
  };
  const budgetBtn = el('button', 'stat');
  budgetBtn.type = 'button';
  budgetBtn.append(el('span', '', 'ميزانية رمضان ✎'), el('strong', '', budget ? money(budget) : 'اضغط للإضافة'));
  budgetBtn.onclick = () => editAmount('ramadanBudget', 'ميزانية رمضان');
  box.append(budgetBtn);
  stat('إجمالي المشتريات', money(planned));
  stat('اتدفع', money(paid));
  stat('لسه هيتدفع', money(planned - paid));
  if (budget) stat('فاضل من الميزانية', money(budget - planned), budget < planned ? 'bad' : '');
  root.append(box);

  if (!items.length) root.append(el('p', 'empty', 'سجّل حاجات رمضان (ياميش، فوانيس، عزومات…) ووزّع تمنها على كام شهر.'));
  else appendCards(root, items, now);
}

function card(item, s, now) {
  const box = el('article', `card item${s.done ? ' done' : ''}`);
  const head = el('div', 'head');
  head.append(el('h3', '', item.name), el('span', 'tag', TYPES[item.type]));
  let per = 'في الشهر';
  if (item.type === 'custom') {
    per = item.every ? `كل ${item.every} شهر` : item.total === 1 ? 'مرة واحدة' : 'في كل ميعاد';
  }
  box.append(head, el('p', 'amount', `${money(item.amount)} ${per}`));
  if (item.type === 'ramadan') box.append(el('p', 'muted', `التمن كله: ${money(item.amount * item.total)}`));

  if (!isOpen(item)) {
    const unit = item.type === 'custom' ? 'دفعة' : 'شهر';
    const bar = el('progress');
    bar.max = item.total;
    bar.value = s.paidMonths;
    box.append(bar, el('p', '', s.done
      ? 'خلص خالص ✓'
      : `فاضل ${s.remainingMonths} ${unit} من ${item.total} — ${money(s.remainingAmount)}`));
    if (!s.done && s.end && item.total > 1) box.append(el('p', 'end', `هيخلص في ${monthName(s.end)}`));
  }

  if (s.lateCount) box.append(el('p', 'bad', `متأخر ${s.lateCount} شهر (${money(s.lateCount * item.amount)})`));
  if (s.paidThisMonth) box.append(el('p', 'good', `اتدفع شهر ${monthName(now)} ✓`));
  else if (s.missedThisMonth) box.append(el('p', 'bad', 'متدفعش الشهر ده'));
  if (s.upcoming) box.append(el('p', 'muted', `الدفعة الجاية: ${monthName(s.upcoming)}`));

  if (item.type === 'gameya' && item.payoutMonth) {
    const row = el('label', 'check');
    const check = el('input');
    check.type = 'checkbox';
    check.checked = !!item.received;
    check.onchange = () => store.saveItem({ ...item, received: check.checked });
    row.append(check, el('span', '', `${item.received ? 'قبضت' : 'هتقبض'} ${money(item.amount * item.total)} في ${monthName(item.payoutMonth)}`));
    box.append(row);
  }

  const actions = el('div', 'row');
  const add = (...args) => actions.append(button(...args));
  if (!s.done) {
    add('دفعت ✓', 'primary', () => store.saveItem(pay(item, now)), !s.next);
    add('مدفعتش', '', () => store.saveItem(miss(item, now)),
      !s.thisMonth || s.paidThisMonth || s.missedThisMonth);
  }
  if (item.history?.length) add('تراجع', 'link', () => store.saveItem(undo(item)));
  add('تعديل', 'link', () => openItem(item));
  const reminder = calendarLink(item, s);
  if (reminder) {
    const link = el('a', 'link-btn', '📅 ذكّرني');
    link.href = reminder;
    link.target = '_blank';
    link.rel = 'noopener';
    actions.append(link);
  }
  add('مسح', 'link bad', async () => {
    if (await confirmAction(`تمسح "${item.name}" نهائيًا؟`)) store.deleteItem(item.id);
  });
  box.append(actions);
  return box;
}

// ---------- نافذة الإضافة والتعديل ----------
const form = $('itemForm');
const field = (name) => form.elements[name];

// بعد ما يتسجل دفع، تغيير المواعيد أو النوع هيلخبط الحساب
let locked = false;

function syncType() {
  const type = field('type').value;
  const repeat = field('repeat').value;
  const fixed = ['qist', 'gameya', 'ramadan'].includes(type);
  const show = (selector, on) => { form.querySelector(selector).hidden = !on; };
  show('[data-fixed]', fixed);
  show('[data-before]', fixed && type !== 'ramadan');
  show('[data-gameya]', type === 'gameya');
  show('[data-custom]', type === 'custom');
  show('[data-months]', repeat === 'months' && !locked);
  show('[data-every]', repeat === 'every');
  field('total').required = field('total').disabled = false;
  field('total').required = fixed;
  field('total').disabled = !fixed;
  field('before').disabled = !fixed || type === 'ramadan';
  field('payoutMonth').disabled = type !== 'gameya';
  field('every').required = type === 'custom' && repeat === 'every';
  field('every').disabled = locked || !field('every').required;
  field('times').disabled = !field('every').required;
  $('amountLabel').textContent = type === 'ramadan' ? 'التمن كله (جنيه)'
    : type === 'custom' ? 'المبلغ كل مرة (جنيه)' : 'المبلغ في الشهر (جنيه)';
  $('totalLabel').textContent = type === 'ramadan' ? 'هتدفعه على كام شهر؟' : 'عدد الشهور كلها';
  $('startLabel').textContent = type === 'custom' ? 'هتتدفع في شهر إيه؟' : 'أول شهر لسه هيتدفع';
}

function addMonthInput(value) {
  const input = el('input');
  input.type = 'month';
  input.value = value;
  const label = el('label', '', 'وكمان في شهر');
  label.append(input);
  $('extraMonths').append(label);
}

function openItem(item, month, type) {
  editing = item || null;
  form.reset();
  $('extraMonths').replaceChildren();
  $('itemMsg').textContent = '';
  $('itemTitle').textContent = item ? 'تعديل' : 'إضافة';
  field('start').value = month || ymNow();
  if (type) field('type').value = type;
  if (item) {
    for (const name of ['type', 'name', 'amount', 'total', 'before', 'start', 'payoutMonth', 'day']) {
      if (item[name] != null) field(name).value = item[name];
    }
    if (item.type === 'ramadan') {
      field('amount').value = Math.round(item.amount * item.total * 100) / 100;
    }
    if (item.type === 'custom') {
      field('repeat').value = item.every ? 'every' : item.dates.length > 1 ? 'months' : 'once';
      field('every').value = item.every || '';
      field('times').value = item.every ? item.total || '' : '';
      for (const ym of (item.dates || []).slice(1)) addMonthInput(ym);
    }
  } else if (field('type').value === 'ramadan') {
    field('total').value = 1;
  }
  locked = !!(item?.paid?.length || item?.skipped?.length || item?.removed?.length);
  field('start').disabled = field('type').disabled = field('repeat').disabled = locked;
  syncType();
  $('itemDialog').showModal();
}

form.addEventListener('submit', (event) => {
  const type = field('type').value;
  const item = {
    ...(editing || { id: crypto.randomUUID(), paid: [], missed: [], skipped: [], removed: [], history: [], received: false }),
    type,
    name: field('name').value.trim(),
    amount: Number(field('amount').value),
    start: field('start').value,
    total: ['qist', 'gameya', 'ramadan'].includes(type) ? Number(field('total').value) : null,
    before: ['qist', 'gameya'].includes(type) ? Number(field('before').value || 0) : 0,
    payoutMonth: type === 'gameya' ? field('payoutMonth').value || null : null,
    day: Number(field('day').value) || null,
    every: 0,
    dates: [],
  };
  if (type === 'ramadan') item.amount /= item.total;
  if (type === 'custom') {
    const repeat = field('repeat').value;
    if (locked && repeat !== 'every') {
      item.dates = editing.dates;
      item.total = editing.total;
    } else if (repeat === 'every') {
      item.every = Number(field('every').value || editing?.every);
      item.total = Number(field('times').value) || null;
    } else {
      const extra = repeat === 'months'
        ? [...$('extraMonths').querySelectorAll('input')].map((i) => i.value).filter(Boolean)
        : [];
      item.dates = [...new Set([item.start, ...extra])].sort();
      item.start = item.dates[0];
      item.total = item.dates.length;
    }
  }
  let error = '';
  if (!item.name) error = 'اكتب الاسم';
  else if (!/^\d{4}-\d{2}$/.test(item.start)) error = 'اختار الشهر';
  else if (item.total && item.before + item.paid.length + (item.removed?.length || 0) > item.total) {
    error = 'اللي اتدفع أو اتشال أكتر من عدد الشهور';
  }
  if (error) {
    event.preventDefault();
    $('itemMsg').textContent = error;
    return;
  }
  store.saveItem(item);
});

field('type').addEventListener('change', () => {
  if (field('type').value === 'ramadan' && !field('total').value) field('total').value = 1;
  syncType();
});
field('repeat').addEventListener('change', () => {
  if (field('repeat').value === 'months' && !$('extraMonths').children.length) {
    addMonthInput(addMonths(field('start').value || ymNow(), 1));
  }
  syncType();
});
$('addMonthBtn').onclick = () => {
  const last = [...$('extraMonths').querySelectorAll('input')].pop()?.value || field('start').value || ymNow();
  addMonthInput(addMonths(last, 1));
};
form.querySelector('[data-close]').onclick = () => $('itemDialog').close();
// ---------- الشكل (بيتحفظ على كل موبايل لوحده) ----------
function markTheme() {
  const mode = localStorage.getItem('theme-mode') || 'auto';
  const accent = localStorage.getItem('theme-accent') || '#0f766e';
  document.querySelectorAll('[data-theme-mode]').forEach((b) => b.classList.toggle('active', b.dataset.themeMode === mode));
  document.querySelectorAll('[data-accent]').forEach((b) => b.classList.toggle('active', b.dataset.accent === accent));
  $('accentPick').value = accent;
}
function setTheme(key, value) {
  localStorage.setItem(key, value);
  window.applyTheme();
  markTheme();
}
$('themeBtn').onclick = () => { markTheme(); $('themeDialog').showModal(); };
document.querySelectorAll('[data-theme-mode]').forEach((b) => { b.onclick = () => setTheme('theme-mode', b.dataset.themeMode); });
document.querySelectorAll('[data-accent]').forEach((b) => { b.onclick = () => setTheme('theme-accent', b.dataset.accent); });
$('accentPick').oninput = () => setTheme('theme-accent', $('accentPick').value);

$('addBtn').onclick = () => {
  if (view === 'expenses') openExpense();
  else openItem(null, undefined, view === 'ramadan' ? 'ramadan' : undefined);
};
document.querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => showView(b.dataset.view); });
showView(view);
// نوافذ خاصة بينا: prompt و confirm بتوع المتصفح مش شغالين في كل مكان
function ask(dialog) {
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((done) => {
    dialog.addEventListener('close', () => done(dialog.returnValue === 'ok'), { once: true });
  });
}
function confirmAction(text) {
  $('confirmText').textContent = text;
  return ask($('confirmDialog'));
}
async function editAmount(key, title) {
  $('amountTitle').textContent = title;
  $('incomeInput').value = data[key] || '';
  if (!await ask($('incomeDialog'))) return;
  const value = Number($('incomeInput').value);
  if (Number.isFinite(value) && value >= 0) store.saveSettings({ [key]: value });
}
$('incomeBtn').onclick = () => editAmount('income', 'الدخل الشهري');

// ---------- تسجيل الدخول ----------
let mode = 'in';
const authForm = $('authForm');
const ERRORS = {
  'auth/invalid-credential': 'الإيميل أو الباسورد غلط',
  'auth/email-already-in-use': 'الإيميل ده له حساب بالفعل، ادخل بيه',
  'auth/weak-password': 'الباسورد لازم 6 حروف على الأقل',
  'auth/invalid-email': 'الإيميل مكتوب غلط',
  'auth/network-request-failed': 'مفيش نت',
  'auth/too-many-requests': 'محاولات كتير، استنى شوية وجرّب تاني',
};
const authError = (e) => ERRORS[e.code] || `حصلت مشكلة: ${e.code || e.message}`;

for (const tab of authForm.querySelectorAll('[data-mode]')) {
  tab.onclick = () => {
    mode = tab.dataset.mode;
    authForm.querySelectorAll('[data-mode]').forEach((t) => t.classList.toggle('active', t === tab));
    $('nameField').hidden = mode !== 'up';
    $('forgot').hidden = mode === 'up';
    $('authSubmit').textContent = mode === 'up' ? 'إنشاء الحساب' : 'دخول';
    authForm.elements.password.autocomplete = mode === 'up' ? 'new-password' : 'current-password';
    $('authMsg').textContent = '';
  };
}

authForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const { name, email, password } = authForm.elements;
  $('authSubmit').disabled = true;
  $('authMsg').textContent = '';
  try {
    if (mode === 'up') {
      const user = await store.signUp(name.value.trim(), email.value.trim(), password.value);
      $('hello').textContent = `أهلاً ${user.name || ''}`;
    } else {
      await store.signIn(email.value.trim(), password.value);
    }
    authForm.reset();
  } catch (e) {
    $('authMsg').textContent = authError(e);
  } finally {
    $('authSubmit').disabled = false;
  }
});

$('forgot').onclick = async () => {
  const email = authForm.elements.email.value.trim();
  if (!email) { $('authMsg').textContent = 'اكتب الإيميل الأول'; return; }
  try {
    await store.resetPassword(email);
    $('authMsg').textContent = 'لو الإيميل مسجل هتوصلك رسالة لتغيير الباسورد';
  } catch (e) {
    $('authMsg').textContent = authError(e);
  }
};
$('logout').onclick = () => store.signOut();
$('demoBtn').onclick = () => store.tryDemo();

// ---------- التشغيل ----------
function onUser(user) {
  stopWatch?.();
  stopWatch = null;
  data = { items: [], income: 0 };
  $('loading').hidden = true;
  $('auth').hidden = !!user;
  $('app').hidden = !user;
  $('error').textContent = '';
  $('itemDialog').close();
  $('expenseDialog').close();
  // بعد الخروج ميفضلش تنبيهات من الحساب ده على الموبايل
  if (!user) { saveSchedule([]); return; }
  $('hello').textContent = `أهلاً ${user.name}`;
  render();
  stopWatch = store.watch((next) => { data = next; render(); });
}

try {
  store = await createStore();
  $('demoBox').hidden = !demo;
  authForm.hidden = demo;
  store.onError?.((e) => { $('error').textContent = `البيانات متحفظتش: ${e.code || e.message}`; });
  store.onUser(onUser);
} catch (e) {
  $('loading').textContent = 'معرفتش أحمّل التطبيق. اتأكد إن النت شغال وافتحه تاني.';
  console.error(e);
}

// لو التطبيق فضل مفتوح والشهر اتغير، نحدّث الأرقام لما يرجع للشاشة
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !$('app').hidden) render();
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
$('monthEndLink').href = monthEndLink();
setupNotifications($('notifyBtn'), () => { if (!$('app').hidden) render(); });
