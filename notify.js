// التنبيهات: نص التنبيه، إشعار الموبايل، ولينك التذكير في كالندر جوجل
import { reminders, ymNow } from './logic.js';

const money = (n) => `${Math.round(n).toLocaleString('en-US')} ج`;
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const inDays = (n) => (n === 0 ? 'النهارده' : n === 1 ? 'بكرة' : n === 2 ? 'بعد يومين' : `بعد ${n} أيام`);

export function alertText({ item, kind, days, count }) {
  const what = `${item.name} (${money(item.amount)})`;
  if (kind === 'late') return `${what}: متأخر ${count} شهر`;
  if (kind === 'passed') return `${what}: ميعاده فات ولسه متدفعش`;
  if (kind === 'soon') return `${what}: ميعاده ${inDays(days)}`;
  return `${what}: الشهر ${days ? `هيخلص ${inDays(days)}` : 'بيخلص النهارده'} ولسه متدفعش`;
}

// بنجهز تنبيهات ٤٥ يوم قدام عشان الـ service worker يقراها والتطبيق مقفول
export async function saveSchedule(items) {
  if (!('caches' in window)) return;
  const schedule = {};
  const today = new Date();
  for (let i = 0; i < 45; i++) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    const list = reminders(items, date);
    if (list.length) schedule[dayKey(date)] = list.map(alertText).join('\n');
  }
  const cache = await caches.open('budget-reminders');
  await cache.put('schedule', new Response(JSON.stringify(schedule)));
}

// إشعار مرة في اليوم لما التطبيق يتفتح
export async function notifyToday(list) {
  if (!list.length || window.Notification?.permission !== 'granted' || !navigator.serviceWorker) return;
  const today = dayKey(new Date());
  if (localStorage.getItem('notified') === today) return;
  localStorage.setItem('notified', today);
  const registration = await navigator.serviceWorker.ready;
  await registration.showNotification('ميزانيتي', {
    body: list.map(alertText).join('\n'), tag: 'budget-due', icon: 'icon-192.png', dir: 'rtl', lang: 'ar',
  });
}

async function registerBackground() {
  try {
    const registration = await navigator.serviceWorker.ready;
    await registration.periodicSync?.register('budget-due', { minInterval: 12 * 60 * 60 * 1000 });
  } catch {
    // المتصفح مش سامح (مثلاً التطبيق مش متثبت)، هنكتفي بالتنبيه وقت الفتح
  }
}

export function setupNotifications(button, onGranted) {
  if (!window.Notification || !navigator.serviceWorker) return;
  if (Notification.permission === 'granted') registerBackground();
  button.hidden = Notification.permission !== 'default';
  button.onclick = async () => {
    const result = await Notification.requestPermission();
    button.hidden = result !== 'default';
    if (result !== 'granted') return;
    registerBackground();
    onGranted();
  };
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

export function monthEndLink() {
  const ym = ymNow();
  return googleEvent('راجع ميزانيتي: دفعت كل اللي عليك؟', ym, 25, 'FREQ=MONTHLY;BYMONTHDAY=25');
}