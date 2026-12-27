import { ymNow, addMonths, isOpen, status, calendar, pay, unpay, drop, restore, miss, undo, totals, reminders, loanLeft, salaryFor, monthSummary } from './logic.js';
import {
  alertText, saveSchedule, notifyToday, calendarLink, monthEndLink,
  notificationsOn, notificationState, setNotifications, registerBackground, testNotification,
} from './notify.js';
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
const VIEWS = ['list', 'calendar', 'expenses', 'loans', 'ramadan'];
let view = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'list';
const openMonths = new Set([ymNow()]);
let expenseMonth = ymNow();
let user = null;
const reminderOptions = () => ({ soon: data.soonDays || 3, monthEnd: data.monthEndDays || 5 });

function showView(next) {
  view = next;
  history.replaceState(null, '', `#${view}`);
  for (const id of VIEWS) $(id).hidden = view !== id;
  document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  // صفحة المصاريف والسلف لوحدهم من غير أرقام الشهر والتنبيهات
  $('app').classList.toggle('on-own', view === 'expenses' || view === 'loans');
  $('addBtn').textContent = view === 'expenses' ? '+ مصروف' : view === 'loans' ? '+ سلفة أو دين' : '+ إضافة';
}

// المصاريف متسجلة مع باقي الحاجات بس ملهاش دعوة بالالتزامات
const bills = () => data.items.filter((i) => !['expense', 'extra', 'loan'].includes(i.type));
const loans = () => data.items.filter((i) => i.type === 'loan');
const extras = (ym) => data.items.filter((i) => i.type === 'extra' && i.date.startsWith(ym));
const EXTRA = { overtime: 'أوفر تايم', bonus: 'مكافأة', other: 'دخل تاني' };
let homeMonth = ymNow();
const shortDate = (date) => new Date(`${date}T00:00`)
  .toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' });
// النهارده لو الشهر الحالي، وإلا أول الشهر المختار
const dayIn = (ym) => {
  const today = new Date();
  return ym === ymNow(today) ? `${ym}-${String(today.getDate()).padStart(2, '0')}` : `${ym}-01`;
};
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

    const spent = data.countExpenses ? spentIn(month.ym) : 0;
    if (spent) box.append(el('p', 'muted', `مصاريف تانية: ${money(spent)}`));
    if (month.ym >= now && salaryFor(data, month.ym)) {
      box.append(el('p', 'muted', `فاضل من الدخل: ${money(monthSummary(data, month.ym, now).free)}`));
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
  renderHome(now);
  renderLoans(now);
  renderCalendar(now);

  const list = $('list');
  list.replaceChildren();
  const regular = bills().filter((i) => i.type !== 'ramadan');
  if (!regular.length) list.append(el('p', 'empty', 'لسه مفيش حاجة. دوس "إضافة" وسجّل أول قسط أو جمعية.'));
  else appendCards(list, regular, now);
  renderRamadan(now);
  renderExpenses();
  renderAlerts();
}

function renderAlerts() {
  const watched = [...bills(), ...loans()];
  const list = reminders(watched, new Date(), reminderOptions());
  $('alerts').hidden = !list.length;
  $('alertList').replaceChildren(...list.map((r) => el('li', '', alertText(r))));
  saveSchedule(watched, reminderOptions());
  notifyToday(list);
}

// شهر واحد في المرة: جاب إيه، بكام، وامتى
function renderExpenses() {
  const root = $('expenses');
  root.replaceChildren();
  const picker = el('div', 'card month-picker');
  const input = el('input');
  input.type = 'month';
  input.value = expenseMonth;
  input.setAttribute('aria-label', 'الشهر');
  const go = (ym) => { expenseMonth = ym || ymNow(); renderExpenses(); };
  input.onchange = () => go(input.value);
  const arrow = (text, label, step) => {
    const b = button(text, 'link', () => go(addMonths(expenseMonth, step)));
    b.setAttribute('aria-label', label);
    return b;
  };
  picker.append(arrow('→', 'الشهر اللي فات', -1), input, arrow('←', 'الشهر اللي بعده', 1));

  const total = el('div', 'stat big');
  total.append(el('span', '', `مصاريف ${monthName(expenseMonth)}`), el('strong', '', money(spentIn(expenseMonth))));
  root.append(picker, total);

  const month = expenses().filter((e) => e.date.startsWith(expenseMonth)).sort((a, b) => b.date.localeCompare(a.date));
  if (!month.length) {
    root.append(el('p', 'empty', 'مفيش مصاريف في الشهر ده. دوس "+ مصروف" وسجّل جبت إيه وبكام.'));
    return;
  }
  for (const expense of month) {
    const box = el('article', 'card');
    const head = el('div', 'head');
    head.append(el('strong', '', expense.name), el('strong', '', money(expense.amount)));
    const actions = el('div', 'row');
    const date = new Date(`${expense.date}T00:00`)
      .toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' });
    actions.append(el('span', 'muted', date),
      button('تعديل', 'link', () => openExpense(expense)),
      button('مسح', 'link bad', async () => {
        if (await confirmAction(`تمسح "${expense.name}"؟`)) store.deleteItem(expense.id);
      }));
    box.append(head, actions);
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
  expenseMonth = date.value.slice(0, 7);
  store.saveItem({
    id: editingExpense?.id || crypto.randomUUID(),
    type: 'expense',
    name: name.value.trim() || 'مصروف',
    amount: Number(amount.value),
    date: date.value,
  });
});
expenseForm.querySelector('[data-close]').onclick = () => $('expenseDialog').close();

// ---------- الصفحة الرئيسية: حسبة الشهر المختار ----------
function renderHome(now) {
  const today = new Date();
  const left = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate() - today.getDate();
  const leftText = left === 0 ? 'النهارده آخر يوم في الشهر'
    : left === 1 ? 'فاضل يوم على آخر الشهر'
      : left === 2 ? 'فاضل يومين على آخر الشهر'
        : `فاضل ${left} ${left <= 10 ? 'أيام' : 'يوم'} على آخر الشهر`;
  const date = today.toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  $('today').textContent = `${date} · ${leftText}`;

  const s = monthSummary(data, homeMonth, now);
  const current = homeMonth === now;
  $('homeMonth').value = homeMonth;
  $('dueLabel').textContent = current ? 'المطلوب دفعه دلوقتي' : `لسه متدفعش في ${monthName(homeMonth)}`;
  $('dueNow').textContent = money(s.due + s.debtDue);
  $('paidNow').textContent = money(s.paid + s.repaid);
  $('remaining').textContent = money(totals(bills(), now).remaining
    + loans().filter((l) => l.dir === 'onMe').reduce((sum, l) => sum + loanLeft(l), 0));
  $('income').textContent = s.salary ? money(s.salary) : 'اضغط للإضافة';
  $('extra').textContent = money(s.extra);
  const known = s.salary || s.extra || s.borrowed || s.collected;
  $('leftLabel').textContent = `فاضلك من ${monthName(homeMonth)}`;
  $('left').textContent = known ? money(s.free) : '—';
  $('left').className = known && s.free < 0 ? 'bad' : '';
  const notes = [];
  if (s.borrowed) notes.push(`سلف أخدتها ${money(s.borrowed)}`);
  if (s.collected) notes.push(`فلوس رجعتلك ${money(s.collected)}`);
  if (s.lent) notes.push(`سلّفت غيرك ${money(s.lent)}`);
  if (s.spent) notes.push(`مصاريف ${money(s.spent)}${data.countExpenses ? '' : ' (مش مخصومة)'}`);
  $('leftNote').textContent = notes.join(' · ');

  $('extraList').replaceChildren(...extras(homeMonth).sort((a, b) => b.date.localeCompare(a.date)).map((x) => {
    const box = el('article', 'card');
    const head = el('div', 'head');
    head.append(el('strong', '', `${EXTRA[x.kind]}${x.note ? ` · ${x.note}` : ''}`), el('strong', 'good', `+${money(x.amount)}`));
    const actions = el('div', 'row');
    actions.append(el('span', 'muted', shortDate(x.date)),
      button('تعديل', 'link', () => openExtra(x)),
      button('مسح', 'link bad', async () => {
        if (await confirmAction(`تمسح ${EXTRA[x.kind]} ${money(x.amount)}؟`)) store.deleteItem(x.id);
      }));
    box.append(head, actions);
    return box;
  }));
}

const goMonth = (ym) => { homeMonth = ym || ymNow(); render(); };
$('homeMonth').onchange = () => goMonth($('homeMonth').value);
$('prevMonth').onclick = () => goMonth(addMonths(homeMonth, -1));
$('nextMonth').onclick = () => goMonth(addMonths(homeMonth, 1));

const extraForm = $('extraForm');
let editingExtra = null;
function openExtra(x) {
  editingExtra = x || null;
  extraForm.reset();
  $('extraTitle').textContent = x ? 'تعديل' : 'أوفر تايم أو مكافأة';
  const f = extraForm.elements;
  f.date.value = x?.date || dayIn(homeMonth);
  if (x) { f.kind.value = x.kind; f.amount.value = x.amount; f.note.value = x.note || ''; }
  $('extraDialog').showModal();
}
extraForm.addEventListener('submit', () => {
  const f = extraForm.elements;
  homeMonth = f.date.value.slice(0, 7);
  store.saveItem({
    id: editingExtra?.id || crypto.randomUUID(), type: 'extra', kind: f.kind.value,
    name: EXTRA[f.kind.value], amount: Number(f.amount.value), date: f.date.value, note: f.note.value.trim(),
  });
});
extraForm.querySelector('[data-close]').onclick = () => $('extraDialog').close();
$('extraBtn').onclick = () => openExtra();

// ---------- السلف والديون ----------
function renderLoans(now) {
  const root = $('loans');
  root.replaceChildren();
  const all = loans();
  const total = (dir) => all.filter((l) => l.dir === dir).reduce((sum, l) => sum + loanLeft(l), 0);
  const box = el('div', 'summary');
  for (const [label, dir, cls] of [['ليا عند الناس', 'forMe', 'good'], ['عليا للناس', 'onMe', 'bad']]) {
    const stat = el('div', 'stat');
    stat.append(el('span', '', label), el('strong', cls, money(total(dir))));
    box.append(stat);
  }
  root.append(box);
  if (!all.length) {
    root.append(el('p', 'empty', 'سجّل هنا مستحقاتك عند الناس، أو أي دين أو سلفة عليك.'));
    return;
  }
  for (const [title, dir] of [['مستحقاتي', 'forMe'], ['ديون وسلف عليا', 'onMe']]) {
    const list = all.filter((l) => l.dir === dir)
      .sort((a, b) => (loanLeft(a) <= 0) - (loanLeft(b) <= 0) || b.date.localeCompare(a.date));
    if (!list.length) continue;
    root.append(el('h2', 'section', title), ...list.map((loan) => loanCard(loan, now)));
  }
}

function loanCard(loan, now) {
  const left = loanLeft(loan);
  const forMe = loan.dir === 'forMe';
  const box = el('article', `card item${left <= 0 ? ' done' : ''}`);
  const head = el('div', 'head');
  head.append(el('h3', '', loan.name), el('strong', '', money(loan.amount)));
  box.append(head, el('p', 'muted', `${shortDate(loan.date)}${loan.note ? ` · ${loan.note}` : ''}`));
  box.append(el('p', left <= 0 ? 'good' : '', left <= 0 ? 'خلصت ✓' : `فاضل ${money(left)}`));
  if (loan.due && left > 0) {
    box.append(el('p', !forMe && loan.due < now ? 'bad' : 'end', `ميعادها ${monthName(loan.due)}`));
  }
  for (const p of loan.payments || []) {
    box.append(el('p', 'muted', `${forMe ? 'استلمت' : 'دفعت'} ${money(p.amount)} يوم ${shortDate(p.date)}`));
  }
  const actions = el('div', 'row');
  if (left > 0) actions.append(button(forMe ? 'استلمت فلوس' : 'دفعت منها', 'primary', () => payLoan(loan)));
  if (loan.payments?.length) {
    actions.append(button('تراجع', 'link', () => store.saveItem({ ...loan, payments: loan.payments.slice(0, -1) })));
  }
  actions.append(button('تعديل', 'link', () => openLoan(loan)),
    button('مسح', 'link bad', async () => {
      if (await confirmAction(`تمسح "${loan.name}" نهائيًا؟`)) store.deleteItem(loan.id);
    }));
  box.append(actions);
  return box;
}

// دفعة كاملة أو جزء منها
async function payLoan(loan) {
  const left = loanLeft(loan);
  $('amountTitle').textContent = loan.dir === 'forMe' ? `استلمت كام من ${loan.name}؟` : `دفعت كام لـ ${loan.name}؟`;
  $('incomeInput').value = left;
  if (!await ask($('incomeDialog'))) return;
  const amount = Math.min(left, Number($('incomeInput').value));
  if (!(amount > 0)) return;
  store.saveItem({ ...loan, payments: [...(loan.payments || []), { amount, date: dayIn(ymNow()) }] });
}

const loanForm = $('loanForm');
let editingLoan = null;
function syncLoan() {
  $('countedLabel').textContent = loanForm.elements.dir.value === 'onMe'
    ? 'زوّد المبلغ على فلوس الشهر ده (استلمته دلوقتي)'
    : 'اخصم المبلغ من فلوس الشهر ده (اديته دلوقتي)';
}
loanForm.elements.dir.onchange = syncLoan;
function openLoan(loan) {
  editingLoan = loan || null;
  loanForm.reset();
  $('loanMsg').textContent = '';
  $('loanTitle').textContent = loan ? 'تعديل' : 'سلفة أو دين';
  const f = loanForm.elements;
  f.date.value = loan?.date || dayIn(ymNow());
  if (loan) {
    for (const name of ['dir', 'name', 'amount', 'due', 'note']) f[name].value = loan[name] ?? '';
    f.counted.checked = !!loan.counted;
  }
  syncLoan();
  $('loanDialog').showModal();
}
loanForm.addEventListener('submit', (event) => {
  const f = loanForm.elements;
  const amount = Number(f.amount.value);
  const payments = editingLoan?.payments || [];
  if (!f.name.value.trim() || amount < payments.reduce((sum, p) => sum + p.amount, 0)) {
    event.preventDefault();
    $('loanMsg').textContent = f.name.value.trim() ? 'المبلغ أقل من اللي اتدفع منه' : 'اكتب الاسم';
    return;
  }
  store.saveItem({
    id: editingLoan?.id || crypto.randomUUID(), type: 'loan', dir: f.dir.value, name: f.name.value.trim(),
    amount, date: f.date.value, due: f.due.value || null, note: f.note.value.trim(),
    counted: f.counted.checked, payments,
  });
});
loanForm.querySelector('[data-close]').onclick = () => $('loanDialog').close();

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
  else if (view === 'loans') openLoan();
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
$('incomeBtn').onclick = async () => {
  $('amountTitle').textContent = `المرتب من ${monthName(homeMonth)} ورايح`;
  $('incomeInput').value = salaryFor(data, homeMonth) || '';
  if (!await ask($('incomeDialog'))) return;
  const value = Number($('incomeInput').value);
  if (!Number.isFinite(value) || value < 0) return;
  const salaries = { ...data.salaries, [homeMonth]: value };
  store.saveSettings(data.income ? { salaries } : { salaries, income: value });
};

// ---------- الإعدادات ----------
const nameForm = $('nameForm');
const passForm = $('passForm');
const note = (id, text, ok) => {
  $(id).textContent = text;
  $(id).className = `msg ${ok ? 'good' : ''}`;
};

function showNotifyState() {
  const state = notificationState();
  $('notifyOn').checked = state === 'granted' && notificationsOn();
  $('notifyOn').disabled = state === 'unsupported';
  $('testNotify').disabled = !$('notifyOn').checked;
  $('notifyState').textContent = {
    unsupported: 'المتصفح ده مش بيدعم الإشعارات.',
    denied: 'الإشعارات مقفولة من المتصفح. افتحها من إعدادات الموقع في المتصفح.',
    default: 'علّم على المربع ووافق على الإذن.',
    granted: '',
  }[state];
}

$('settingsBtn').onclick = () => {
  nameForm.reset();
  passForm.reset();
  note('nameMsg', '');
  note('passMsg', '');
  nameForm.elements.username.value = user.name || '';
  $('accountEmail').textContent = user.email || 'وضع التجربة';
  passForm.hidden = demo;
  $('soonDays').value = reminderOptions().soon;
  $('monthEndDays').value = reminderOptions().monthEnd;
  $('reminderDay').value = data.reminderDay || 25;
  $('monthEndLink').href = monthEndLink(data.reminderDay || 25);
  $('countExpenses').checked = !!data.countExpenses;
  showNotifyState();
  $('settingsDialog').showModal();
};

nameForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = nameForm.elements.username.value.trim();
  if (!name) return;
  try {
    await store.updateName(name);
    user.name = name;
    $('hello').textContent = `أهلاً ${name}`;
    note('nameMsg', 'الاسم اتغير ✓', true);
  } catch (e) {
    note('nameMsg', authError(e));
  }
});

passForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const { current, next, again } = passForm.elements;
  if (next.value !== again.value) { note('passMsg', 'الباسورد الجديد مش متطابق'); return; }
  try {
    await store.changePassword(current.value, next.value);
    passForm.reset();
    note('passMsg', 'الباسورد اتغير ✓', true);
  } catch (e) {
    const wrong = ['auth/invalid-credential', 'auth/wrong-password'].includes(e.code);
    note('passMsg', wrong ? 'الباسورد الحالي غلط' : authError(e));
  }
});

$('notifyOn').onchange = async () => {
  await setNotifications($('notifyOn').checked);
  showNotifyState();
  render();
};
$('testNotify').onclick = () => testNotification();
$('soonDays').onchange = () => store.saveSettings({ soonDays: Number($('soonDays').value) });
$('monthEndDays').onchange = () => store.saveSettings({ monthEndDays: Number($('monthEndDays').value) });
$('reminderDay').onchange = () => {
  const day = Math.min(31, Math.max(1, Math.round(Number($('reminderDay').value)) || 25));
  $('reminderDay').value = day;
  $('monthEndLink').href = monthEndLink(day);
  store.saveSettings({ reminderDay: day });
};
$('countExpenses').onchange = () => store.saveSettings({ countExpenses: $('countExpenses').checked });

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
      const created = await store.signUp(name.value.trim(), email.value.trim(), password.value);
      if (user) user.name = created.name;
      $('hello').textContent = `أهلاً ${created.name || ''}`;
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
function onUser(next) {
  user = next;
  expenseMonth = ymNow();
  homeMonth = ymNow();
  $('extraDialog').close();
  $('loanDialog').close();
  $('settingsDialog').close();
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
  stopWatch = store.watch((latest) => { data = latest; render(); });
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
if (notificationsOn()) registerBackground();
