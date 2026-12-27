// التنبيهات: نص التنبيه، إشعار الموبايل، ولينك التذكير في كالندر جوجل
import { reminders, ymNow } from './logic.js';

const money = (n) => `${Math.round(n).toLocaleString('en-US')} ج`;
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const inDays = (n) => (n === 0 ? 'النهارده' : n === 1 ? 'بكرة' : n === 2 ? 'بعد يومين' : `بعد ${n} أيام`);

export function alertText({ item, kind, days, count }) {
  const what = `${item.name} (${money(item.amount)})`;
  if (kind === 'loanLate') return `دين ${what}: ميعاد سداده فات`;
  if (kind === 'late') return `${what}: متأخر ${count} شهر`;
  if (kind === 'passed') return `${what}: ميعاده فات ولسه متدفعش`;
  if (kind === 'soon') return `${what}: ميعاده ${inDays(days)}`;
  return `${what}: الشهر ${days ? `هيخلص ${inDays(days)}` : 'بيخلص النهارده'} ولسه متدفعش`;
}

// الإشعارات بتتقفل وتتفتح لكل موبايل لوحده
export const notificationsOn = () => localStorage.getItem('notify-off') !== '1';

const icon = { tag: 'budget-due', icon: 'icon-192.png', dir: 'rtl', lang: 'ar' };

async function show(body) {
  const registration = await navigator.serviceWorker.ready;
  await registration.showNotification('ميزانيتي', { body, ...icon });
}

// بنجهز تنبيهات ٤٥ يوم قدام عشان الـ service worker يقراها والتطبيق مقفول
export async function saveSchedule(items, options) {
  if (!('caches' in window)) return;
  const schedule = {};
  const today = new Date();
  for (let i = 0; i < 45 && notificationsOn(); i++) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    const list = reminders(items, date, options);
    if (list.length) schedule[dayKey(date)] = list.map(alertText).join('\n');
  }
  const cache = await caches.open('budget-reminders');
  await cache.put('schedule', new Response(JSON.stringify(schedule)));
}

// إشعار مرة في اليوم لما التطبيق يتفتح
export async function notifyToday(list) {
  if (!list.length || !notificationsOn() || window.Notification?.permission !== 'granted' || !navigator.serviceWorker) return;
  const today = dayKey(new Date());
  if (localStorage.getItem('notified') === today) return;
  localStorage.setItem('notified', today);
  await show(list.map(alertText).join('\n'));
}

export async function registerBackground() {
  if (!navigator.serviceWorker || window.Notification?.permission !== 'granted') return;
  try {
    const registration = await navigator.serviceWorker.ready;
    await registration.periodicSync?.register('budget-due', { minInterval: 12 * 60 * 60 * 1000 });
  } catch {
    // المتصفح مش سامح (مثلاً التطبيق مش متثبت)، هنكتفي بالتنبيه وقت الفتح
  }
}

export function notificationState() {
  if (!window.Notification || !navigator.serviceWorker) return 'unsupported';
  return Notification.permission;
}

// بيطلب الإذن لو لسه متحددش، ويرجع true لو الإشعارات بقت شغالة
export async function setNotifications(on) {
  localStorage.setItem('notify-off', on ? '0' : '1');
  if (!on) return false;
  if (notificationState() === 'unsupported') return false;
  if (await Notification.requestPermission() !== 'granted') return false;
  registerBackground();
  return true;
}

export async function testNotification() {
  await show('الإشعارات شغالة ✓');
}
// يوم ٢٩ أو ٣٠ أو ٣١ في الشهر القصير يبقى آخر يوم فيه
function monthDayRule(day) {
  if (day <= 28) return `BYMONTHDAY=${day}`;
  return `BYMONTHDAY=${Array.from({ length: day - 27 }, (_, i) => 28 + i)};BYSETPOS=-1`;
}

function googleEvent(title, ym, day, rule) {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  const start = new Date(y, m - 1, Math.min(day, last));
  const end = new Date(y, m - 1, start.getDate() + 1);
  const fmt = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const query = new URLSearchParams({
    action: 'TEMPLATE', text: title, dates: `${fmt(start)}/${fmt(end)}`, recur: `RRULE:${rule}`,
  });
  return `https://calendar.google.com/calendar/render?${query}`;
}

// تذكير في كالندر الموبايل لحاجة ليها يوم دفع (ده بيرن حتى والتطبيق مقفول)
export function calendarLink(item, status) {
  if (!item.day || status.done || !status.upcoming) return null;
  // الدفعات بشهور مختارة ملهاش تكرار ثابت، فالتذكير للدفعة الجاية بس
  const scattered = item.type === 'custom' && !item.every;
  let rule = `FREQ=MONTHLY;INTERVAL=${item.every || 1};${monthDayRule(item.day)}`;
  if (scattered) rule += ';COUNT=1';
  else if (status.remainingMonths) rule += `;COUNT=${status.remainingMonths}`;
  return googleEvent(`ادفع ${item.name} - ${money(item.amount)}`, status.upcoming, item.day, rule);
}

export function monthEndLink(day = 25) {
  return googleEvent('راجع ميزانيتي: دفعت كل اللي عليك؟', ymNow(), day, `FREQ=MONTHLY;${monthDayRule(day)}`);
}