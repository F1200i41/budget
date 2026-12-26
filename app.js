import { ymNow, status, calendar, pay, unpay, drop, restore, miss, undo, totals } from './logic.js';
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
const TYPES = { qist: 'قسط', gameya: 'جمعية', monthly: 'شهري' };

let store;
let data = { items: [], income: 0 };
let stopWatch = null;
let editing = null;
// الشاشة المفتوحة متسجلة في اللينك عشان الريفرش يرجعلها
let view = location.hash === '#calendar' ? 'calendar' : 'list';
const openMonths = new Set([ymNow()]);

function showView(next) {
  view = next;
  history.replaceState(null, '', `#${view}`);
  $('list').hidden = view !== 'list';
  $('calendar').hidden = view !== 'calendar';
  document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
}

function renderCalendar(now) {
  const root = $('calendar');
  root.replaceChildren();
  for (const month of calendar(data.items, now)) {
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

    if (data.income && month.ym >= now) {
      box.append(el('p', 'muted', `فاضل من الدخل: ${money(data.income - total)}`));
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
      // الالتزام الشهري ملوش آخر مدة نأجل ليها
      ...(item.type === 'monthly' ? [] : [button('أجّل', '', () => store.saveItem(drop(item, ym, 'skipped')))]),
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
  const t = totals(data.items, now);
  $('dueNow').textContent = money(t.dueNow);
  $('paidNow').textContent = money(t.paidNow);
  $('remaining').textContent = money(t.remaining);
  $('income').textContent = data.income ? money(data.income) : 'اضغط للإضافة';
  $('left').textContent = data.income ? money(data.income - t.monthlyLoad) : '—';
  $('left').className = data.income && data.income < t.monthlyLoad ? 'bad' : '';
  renderCalendar(now);

  const list = $('list');
  list.replaceChildren();
  if (!data.items.length) {
    list.append(el('p', 'empty', 'لسه مفيش حاجة. دوس "إضافة" وسجّل أول قسط أو جمعية.'));
    return;
  }
  // المتأخر الأول، بعدين المطلوب، وآخر حاجة الخالصانة
  const rank = (s) => (s.done ? 3 : s.lateCount ? 0 : s.dueNow ? 1 : 2);
  const rows = data.items.map((item) => ({ item, s: status(item, now) }))
    .sort((a, b) => rank(a.s) - rank(b.s) || a.item.name.localeCompare(b.item.name, 'ar'));
  for (const row of rows) list.append(card(row.item, row.s, now));
}

function card(item, s, now) {
  const box = el('article', `card item${s.done ? ' done' : ''}`);
  const head = el('div', 'head');
  head.append(el('h3', '', item.name), el('span', 'tag', TYPES[item.type]));
  box.append(head, el('p', 'amount', `${money(item.amount)} في الشهر`));

  if (item.type !== 'monthly') {
    const bar = el('progress');
    bar.max = item.total;
    bar.value = s.paidMonths;
    box.append(bar, el('p', '', s.done
      ? 'خلص خالص ✓'
      : `فاضل ${s.remainingMonths} شهر من ${item.total} — ${money(s.remainingAmount)}`));
    if (!s.done && s.end) box.append(el('p', 'end', `هيخلص في ${monthName(s.end)}`));
  }

  if (s.lateCount) box.append(el('p', 'bad', `متأخر ${s.lateCount} شهر (${money(s.lateCount * item.amount)})`));
  if (s.paidThisMonth) box.append(el('p', 'good', `اتدفع شهر ${monthName(now)} ✓`));
  else if (s.missedThisMonth) box.append(el('p', 'bad', 'متدفعش الشهر ده'));
  if (s.next) box.append(el('p', 'muted', `الدفعة الجاية: ${monthName(s.next)}`));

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
  add('مسح', 'link bad', async () => {
    if (await confirmAction(`تمسح "${item.name}" نهائيًا؟`)) store.deleteItem(item.id);
  });
  box.append(actions);
  return box;
}

// ---------- نافذة الإضافة والتعديل ----------
const form = $('itemForm');
const field = (name) => form.elements[name];

function syncType() {
  const type = field('type').value;
  form.querySelector('[data-fixed]').hidden = type === 'monthly';
  form.querySelector('[data-gameya]').hidden = type !== 'gameya';
  field('total').required = type !== 'monthly';
  field('before').disabled = type === 'monthly';
  field('total').disabled = type === 'monthly';
  field('payoutMonth').disabled = type !== 'gameya';
}

function openItem(item, month) {
  editing = item || null;
  form.reset();
  $('itemMsg').textContent = '';
  $('itemTitle').textContent = item ? 'تعديل' : 'إضافة';
  field('start').value = month || ymNow();
  if (item) {
    for (const name of ['type', 'name', 'amount', 'total', 'before', 'start', 'payoutMonth']) {
      if (item[name] != null) field(name).value = item[name];
    }
  }
  // بعد ما يتسجل دفع، تغيير شهر البداية أو النوع هيلخبط الحساب
  field('start').disabled = field('type').disabled =
    !!(item?.paid?.length || item?.skipped?.length || item?.removed?.length);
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
    total: type === 'monthly' ? null : Number(field('total').value),
    before: type === 'monthly' ? 0 : Number(field('before').value || 0),
    payoutMonth: type === 'gameya' ? field('payoutMonth').value || null : null,
  };
  let error = '';
  if (!item.name) error = 'اكتب الاسم';
  else if (!/^\d{4}-\d{2}$/.test(item.start)) error = 'اختار الشهر';
  else if (type !== 'monthly' && item.before + item.paid.length + (item.removed?.length || 0) > item.total) {
    error = 'اللي اتدفع أو اتشال أكتر من عدد الشهور';
  }
  if (error) {
    event.preventDefault();
    $('itemMsg').textContent = error;
    return;
  }
  store.saveItem(item);
});

field('type').addEventListener('change', syncType);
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

$('addBtn').onclick = () => openItem();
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
$('incomeBtn').onclick = async () => {
  $('incomeInput').value = data.income || '';
  if (!await ask($('incomeDialog'))) return;
  const income = Number($('incomeInput').value);
  if (Number.isFinite(income) && income >= 0) store.saveIncome(income);
};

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
  if (!user) return;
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
