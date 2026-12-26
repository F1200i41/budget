// حسابات الأقساط والجمعيات والالتزامات (من غير أي شاشة)
// الشهر بيتكتب كده: "2026-12"
//
// item = { id, type: 'qist' | 'gameya' | 'monthly' | 'custom' | 'ramadan',
//          name, amount, start, every, dates: [],
//          total, before, paid: [], missed: [], skipped: [], removed: [],
//          payoutMonth, received, history: [] }
//   start   = أول شهر لسه مطلوب دفعه وقت الإضافة
//   total   = عدد الشهور الكلي (مش موجود في الالتزام الشهري)
//   before  = شهور اتدفعت قبل ما تتسجل هنا
//   skipped = شهور اتأجلت (الدفعة بتتنقل لآخر المدة)
//   removed = شهور اتشالت خالص (الدفعة مبقتش مطلوبة)

export function ymNow(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  return ymNow(new Date(y, m - 1 + n, 1));
}

export function monthsBetween(a, b) {
  const [ay, am] = a.split('-').map(Number);
  const [by, bm] = b.split('-').map(Number);
  return (by - ay) * 12 + (bm - am);
}

// ملوش نهاية: التزام شهري، أو حاجة بتتكرر كل كام شهر من غير عدد مرات
export function isOpen(item) {
  return item.type === 'monthly' || (item.type === 'custom' && item.every > 0 && !item.total);
}

// الشهر رقم i في مواعيد الدفع
function slot(item, i) {
  if (item.type !== 'custom') return addMonths(item.start, i);
  return item.every > 0 ? addMonths(item.start, i * item.every) : item.dates[i];
}

// الشهور اللي لسه متدفعتش. اللي ملوش نهاية بنقف فيه عند until
function unpaidMonths(item, until) {
  const taken = new Set([...(item.paid || []), ...(item.skipped || []), ...(item.removed || [])]);
  const open = isOpen(item);
  const need = open ? Infinity
    : item.total - (item.before || 0) - (item.paid || []).length - (item.removed || []).length;
  const months = [];
  for (let i = 0; months.length < need; i++) {
    const ym = slot(item, i);
    if (!ym || (open && ym > until)) break;
    if (!taken.has(ym)) months.push(ym);
  }
  return months;
}

export function status(item, now = ymNow()) {
  const paid = new Set(item.paid || []);
  const open = isOpen(item);
  const unpaid = unpaidMonths(item, now);
  const late = unpaid.filter((ym) => ym < now);
  const thisMonth = unpaid.includes(now);

  return {
    next: unpaid[0] || null,
    // الميعاد الجاي للعرض حتى لو لسه مجاش
    upcoming: unpaid[0] || (open ? unpaidMonths(item, addMonths(now, 120))[0] : null) || null,
    lateCount: late.length,
    dueNow: (late.length + (thisMonth ? 1 : 0)) * item.amount,
    thisMonth: thisMonth || paid.has(now),
    paidThisMonth: paid.has(now),
    missedThisMonth: (item.missed || []).includes(now) && !paid.has(now),
    remainingMonths: open ? null : unpaid.length,
    remainingAmount: open ? null : unpaid.length * item.amount,
    paidMonths: (item.before || 0) + paid.size,
    end: open ? null : [...paid, ...unpaid].sort().pop() || null,
    done: !open && unpaid.length === 0,
  };
}

// كل شهر وفيه إيه: من أقدم شهر متأخر لحد آخر قسط (وعلى الأقل سنة قدام)
export function calendar(items, now = ymNow()) {
  let from = now;
  let to = addMonths(now, 11);
  for (const item of items) {
    const s = status(item, now);
    if (s.next && s.next < from) from = s.next;
    if (s.end && s.end > to) to = s.end;
    if (item.payoutMonth > to) to = item.payoutMonth;
  }
  const months = [];
  for (let ym = from; ym <= to && months.length < 240; ym = addMonths(ym, 1)) {
    months.push({ ym, entries: [], payouts: [], due: 0, paid: 0 });
  }
  const byMonth = new Map(months.map((m) => [m.ym, m]));
  const put = (ym, item, state) => {
    const month = byMonth.get(ym);
    if (!month) return;
    month.entries.push({ item, state });
    if (state === 'due') month.due += item.amount;
    if (state === 'paid') month.paid += item.amount;
  };
  for (const item of items) {
    for (const ym of unpaidMonths(item, to)) put(ym, item, 'due');
    for (const ym of item.paid || []) put(ym, item, 'paid');
    for (const ym of item.skipped || []) put(ym, item, 'skipped');
    for (const ym of item.removed || []) put(ym, item, 'removed');
    if (item.type === 'gameya' && item.payoutMonth) byMonth.get(item.payoutMonth)?.payouts.push(item);
  }
  return months;
}

const LISTS = ['paid', 'missed', 'skipped', 'removed'];

// كل تغيير بيحفظ الحالة اللي قبله عشان "تراجع"
function change(item, edit) {
  const before = Object.fromEntries(LISTS.map((k) => [k, [...(item[k] || [])]]));
  const next = Object.fromEntries(LISTS.map((k) => [k, [...before[k]]]));
  edit(next);
  return { ...item, ...next, history: [...(item.history || []), before].slice(-20) };
}

const without = (list, ym) => list.filter((m) => m !== ym);

// دفع شهر معين، ولو متحددش يبقى أقدم شهر لسه متدفعش
export function pay(item, now = ymNow(), ym = status(item, now).next) {
  if (!ym || (item.paid || []).includes(ym)) return item;
  return change(item, (l) => {
    l.paid.push(ym);
    for (const k of ['missed', 'skipped', 'removed']) l[k] = without(l[k], ym);
  });
}

export function unpay(item, ym) {
  return change(item, (l) => { l.paid = without(l.paid, ym); });
}

// kind = 'skipped' (تأجيل) أو 'removed' (شيل خالص)
export function drop(item, ym, kind) {
  if ((item.paid || []).includes(ym)) return item;
  return change(item, (l) => {
    l.missed = without(l.missed, ym);
    l[kind].push(ym);
  });
}

export function restore(item, ym) {
  return change(item, (l) => {
    l.skipped = without(l.skipped, ym);
    l.removed = without(l.removed, ym);
  });
}

// تسجيل إن الشهر الحالي متدفعش (الشهر بيفضل مطلوب)
export function miss(item, now = ymNow()) {
  const s = status(item, now);
  if (!s.thisMonth || s.paidThisMonth || s.missedThisMonth) return item;
  return change(item, (l) => { l.missed.push(now); });
}

export function undo(item) {
  const history = [...(item.history || [])];
  const last = history.pop();
  return last ? { ...item, ...last, history } : item;
}

// التنبيهات في يوم معين: المتأخر، واللي ميعاده قرب، واللي الشهر هيخلص ولسه متدفعش
export function reminders(items, today = new Date(), { soon = 3, monthEnd = 5 } = {}) {
  const now = ymNow(today);
  const next = addMonths(now, 1);
  const day = today.getDate();
  const monthDays = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const list = [];
  for (const item of items) {
    const unpaid = unpaidMonths(item, next);
    const late = unpaid.filter((ym) => ym < now).length;
    if (late) list.push({ item, kind: 'late', count: late });
    if (unpaid.includes(now)) {
      if (item.day) {
        const days = Math.min(item.day, monthDays) - day;
        if (days < 0) list.push({ item, kind: 'passed', days: -days });
        else if (days <= soon) list.push({ item, kind: 'soon', days });
        else if (monthDays - day <= monthEnd) list.push({ item, kind: 'monthEnd', days: monthDays - day });
      } else if (monthDays - day <= monthEnd) {
        list.push({ item, kind: 'monthEnd', days: monthDays - day });
      }
    }
    // ميعاد أول الشهر الجاي بننبه له من آخر الشهر ده
    if (item.day && unpaid.includes(next) && monthDays - day + item.day <= soon) {
      list.push({ item, kind: 'soon', days: monthDays - day + item.day });
    }
  }
  return list;
}

export function totals(items, now = ymNow()) {
  let dueNow = 0, remaining = 0, paidNow = 0, monthlyLoad = 0;
  for (const item of items) {
    const s = status(item, now);
    dueNow += s.dueNow;
    remaining += s.remainingAmount || 0;
    if (s.paidThisMonth) paidNow += item.amount;
    if (s.thisMonth) monthlyLoad += item.amount;
  }
  return { dueNow, remaining, paidNow, monthlyLoad };
}
