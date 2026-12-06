/* خادم خلاصة الفكرة (Cloudflare Worker)
   - الملفات الثابتة (الموقع) يقدّمها Cloudflare مباشرة من dist/.
   - /api/*  : حسابات العملاء (رقم الجوال + رمز سري)، الطلبات، النقاط، الكوبونات.
   - /tg/*   : بوت تيليجرام خاص بصاحب المتجر: إشعار بكل طلب، وأزرار لتحديث الحالة وإضافة النقاط.
   كل البيانات في Durable Object واحد بقاعدة SQLite (Store)، فالعمليات متسلسلة ولا تتعارض.

   الأسرار والإعدادات (Cloudflare ← المشروع ← Settings ← Variables and Secrets):
   - TELEGRAM_TOKEN (Secret): رمز البوت من BotFather. بدونه يعمل الموقع والنقاط، لكن بلا إشعارات.
   - OWNER_PHONE: رقم صاحب المتجر؛ من يشارك هذا الرقم في البوت يصير المدير.
   - SITE_HOST: النطاق الرسمي؛ يُسجَّل رابط البوت عليه فقط (لا على روابط المعاينة). */

import { DurableObject } from 'cloudflare:workers';

/* النقاط: ربع نقطة لكل ريال من أول ريال، والنقاط الكاملة فقط (20 ريال = 5، 30 ريال = 7) */
const RIYALS_PER_POINT = 4;
const pointsFor = amount => Math.floor(amount / RIYALS_PER_POINT);
const WELCOME_POINTS = 5;
const DAILY_LIMIT = 15;
const MIN_PRICE = 20;
const REWARDS = [{ points: 10, value: 2 }, { points: 25, value: 6 }, { points: 50, value: 15 }];
const STAGES = ['استلام', 'مراجعة', 'تنفيذ', 'تسليم'];
const STAGE_ICON = ['📥', '🔍', '🛠', '✅'];
const URGENCY = {
  normal: { label: 'عادي', ico: '🕒', time: 'التسليم حسب حجم الطلب', pct: 0 },
  fast: { label: 'مستعجل', ico: '⚡', time: 'التسليم خلال يوم إلى يوم ونص', pct: 10 },
  now: { label: 'ضروري', ico: '🔥', time: 'التسليم في نفس اليوم', pct: 30 }
};
const PAY_AMOUNTS = [20, 25, 30, 40, 50, 75, 100, 150];
const PIN_ITER = 50000;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const SESSION_DAYS = 180;
const COOKIE = 'kf_s';

/* ---------------------------------------------------------------- الدخول من الإنترنت */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/tg/')) {
      const stub = env.STORE.get(env.STORE.idFromName('main'));
      return stub.fetch(request);
    }
    return env.ASSETS.fetch(request);
  }
};

/* ---------------------------------------------------------------- أدوات */
const enc = s => new TextEncoder().encode(s);
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const fromHex = h => new Uint8Array(h.match(/../g).map(x => parseInt(x, 16)));
const randHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', enc(s)));
const ALPH = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const randCode = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => ALPH[b % ALPH.length]).join('');
function sameHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function hashPin(pin, saltHex) {
  const key = await crypto.subtle.importKey('raw', enc(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations: PIN_ITER }, key, 256);
  return hex(bits);
}
const toLatin = s => String(s).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
/* نفس قواعد الموقع: 05xxxxxxxx أو 9665xxxxxxxx أو رقم دولي */
function normPhone(raw) {
  let d = toLatin(raw || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (/^05\d{8}$/.test(d)) d = '966' + d.slice(1);
  else if (/^5\d{8}$/.test(d)) d = '966' + d;
  if (/^966/.test(d) && !/^9665\d{8}$/.test(d)) return null;
  if (!/^\d{9,15}$/.test(d)) return null;
  return d;
}
const showPhone = p => /^9665\d{8}$/.test(p) ? '0' + p.slice(3) : '+' + p;
const cleanText = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
const startPrice = u => Math.round(MIN_PRICE * (100 + (URGENCY[u] || URGENCY.normal).pct)) / 100;
const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const money = n => nf.format(n) + ' ريال';
/* العدد مع كلمة «نقطة» بصيغتها الصحيحة: نقطة واحدة، نقطتان، 3 إلى 10 نقاط، وما سواها نقطة */
const ptsTxt = n => n === 1 ? 'نقطة واحدة' : n === 2 ? 'نقطتان' : (n >= 3 && n <= 10 ? n + ' نقاط' : n + ' نقطة');
/* اليوم بتوقيت السعودية، لحد الطلبات اليومي */
const dayKey = (t = Date.now()) => new Date(t + 3 * 3600 * 1000).toISOString().slice(0, 10);
const fmtDay = t => new Date(t + 3 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, '/');
function ago(t) {
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 60) return m <= 1 ? 'الآن' : `قبل ${m} دقيقة`;
  const h = Math.round(m / 60);
  if (h < 24) return `قبل ${h} ساعة`;
  return `قبل ${Math.round(h / 24)} يوم`;
}
const escHtml = s => String(s == null ? '' : s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }
  });
}
const fail = (status, error, extra = {}) => json({ error, ...extra }, status);

/* ---------------------------------------------------------------- قاعدة البيانات */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS customers (
  phone TEXT PRIMARY KEY, name TEXT NOT NULL, pin_hash TEXT NOT NULL, pin_salt TEXT NOT NULL,
  created INTEGER NOT NULL, fails INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0,
  pin_reset INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, phone TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_phone ON sessions(phone);
CREATE TABLE IF NOT EXISTS orders (
  code TEXT PRIMARY KEY, phone TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL, urgency TEXT NOT NULL,
  coupon TEXT, discount REAL NOT NULL DEFAULT 0, status INTEGER NOT NULL DEFAULT 0, paid REAL, points INTEGER,
  created INTEGER NOT NULL, updated INTEGER NOT NULL, day TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS orders_phone ON orders(phone);
CREATE INDEX IF NOT EXISTS orders_day ON orders(day);
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT, phone TEXT NOT NULL, points INTEGER NOT NULL, status TEXT NOT NULL,
  type TEXT NOT NULL, label TEXT NOT NULL, order_code TEXT, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ledger_phone ON ledger(phone);
CREATE TABLE IF NOT EXISTS coupons (
  code TEXT PRIMARY KEY, phone TEXT NOT NULL, points INTEGER NOT NULL, value REAL NOT NULL,
  created INTEGER NOT NULL, used_order TEXT, used_at INTEGER);
CREATE INDEX IF NOT EXISTS coupons_phone ON coupons(phone);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS hits (k TEXT PRIMARY KEY, n INTEGER NOT NULL, reset INTEGER NOT NULL);
`;

export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    this.sql = ctx.storage.sql;
    this.sql.exec(SCHEMA);
    // مرة واحدة: تصفير نقاط النظام السابق (10 نقاط لكل ريال) بطلب صاحب المتجر. الكوبونات تبقى صالحة.
    if (!this.getKv('wipe_points_2026_12')) {
      this.sql.exec('DELETE FROM ledger');
      this.sql.exec('UPDATE orders SET points = 0 WHERE points IS NOT NULL');
      this.setKv('wipe_points_2026_12', String(Date.now()));
    }
  }

  /* ---------- SQL */
  all(q, ...a) { return this.sql.exec(q, ...a).toArray(); }
  row(q, ...a) { return this.all(q, ...a)[0] || null; }
  run(q, ...a) { this.sql.exec(q, ...a); }
  getKv(k) { const r = this.row('SELECT v FROM kv WHERE k = ?', k); return r ? r.v : null; }
  setKv(k, v) { this.run('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, String(v)); }
  delKv(k) { this.run('DELETE FROM kv WHERE k = ?', k); }

  /* عدّاد محاولات بسيط: يرجع false إذا تجاوز الحد خلال النافذة */
  hit(key, limit, windowMs) {
    const now = Date.now();
    const r = this.row('SELECT n, reset FROM hits WHERE k = ?', key);
    if (!r || r.reset < now) { this.run('INSERT OR REPLACE INTO hits (k, n, reset) VALUES (?, 1, ?)', key, now + windowMs); return true; }
    if (r.n >= limit) return false;
    this.run('UPDATE hits SET n = n + 1 WHERE k = ?', key);
    return true;
  }

  async fetch(request) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/tg/webhook') return await this.telegramWebhook(request);
      if (url.pathname.startsWith('/api/')) return await this.api(request, url);
      return fail(404, 'غير موجود');
    } catch (e) {
      console.error('error', url.pathname, e && e.stack || e);
      return fail(500, 'حدث خطأ في الخادم. حاول مرة أخرى بعد قليل.');
    }
  }

  /* ================================================================ API الموقع */
  async api(request, url) {
    const path = url.pathname.slice(5);
    const method = request.method;
    const ip = request.headers.get('cf-connecting-ip') || 'local';

    if (method === 'POST') {
      // حماية من الطلبات القادمة من مواقع أخرى: رأس خاص لا ترسله النماذج العادية، ونفس المصدر
      const origin = request.headers.get('origin');
      if (request.headers.get('x-kf') !== '1' || (origin && origin !== url.origin)) return fail(403, 'طلب غير مسموح.');
    }
    let body = {};
    if (method === 'POST') {
      const text = await request.text();
      if (text.length > 20000) return fail(413, 'البيانات كبيرة جداً.');
      try { body = text ? JSON.parse(text) : {}; } catch (e) { return fail(400, 'بيانات غير صالحة.'); }
      if (!body || typeof body !== 'object') body = {};
    }

    if (path === 'status' && method === 'GET') {
      await this.ensureWebhook(url);
      return json({ today: this.todayCount(), limit: DAILY_LIMIT, rewards: REWARDS, welcome: WELCOME_POINTS, riyalsPerPoint: RIYALS_PER_POINT });
    }
    if (path === 'login' && method === 'POST') return this.login(body, ip, url);
    if (path === 'logout' && method === 'POST') {
      const s = await this.session(request);
      if (s) this.run('DELETE FROM sessions WHERE token = ?', s.token);
      return json({ ok: true }, 200, { 'set-cookie': this.cookie(url, '', 0) });
    }

    const s = await this.session(request);
    if (path === 'me' && method === 'GET') return json({ me: s ? this.me(s.phone) : null });
    if (!s) return fail(401, 'سجّل دخولك أولاً.', { me: null });
    if (path === 'orders' && method === 'POST') return this.createOrder(s.phone, body, ip);
    if (path === 'redeem' && method === 'POST') return this.redeem(s.phone, body);
    return fail(404, 'غير موجود');
  }

  cookie(url, value, maxAge) {
    const secure = url.protocol === 'https:' ? '; Secure' : '';
    return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
  }

  async session(request) {
    const m = /(?:^|;\s*)kf_s=([a-f0-9]{64})/.exec(request.headers.get('cookie') || '');
    if (!m) return null;
    const token = await sha256(m[1]);
    const r = this.row('SELECT token, phone, seen FROM sessions WHERE token = ?', token);
    if (!r) return null;
    if (Date.now() - r.seen > SESSION_DAYS * 864e5) { this.run('DELETE FROM sessions WHERE token = ?', token); return null; }
    if (Date.now() - r.seen > 36e5) this.run('UPDATE sessions SET seen = ? WHERE token = ?', Date.now(), token);
    return r;
  }

  async startSession(phone, url) {
    const raw = randHex(32);
    const now = Date.now();
    this.run('INSERT INTO sessions (token, phone, created, seen) VALUES (?, ?, ?, ?)', await sha256(raw), phone, now, now);
    return this.cookie(url, raw, SESSION_DAYS * 86400);
  }

  /* الدخول: رقم + رمز. رقم جديد يحتاج الاسم وتأكيد الرمز، ورقم أُعيد رمزه يختار رمزاً جديداً */
  async login(body, ip, url) {
    const phone = normPhone(body.phone);
    const pin = toLatin(body.pin || '');
    if (!phone) return fail(400, 'اكتب رقم جوال صحيح، مثل 05XXXXXXXX.', { field: 'phone' });
    if (!/^\d{4}$/.test(pin)) return fail(400, 'الرمز السري 4 أرقام.', { field: 'pin' });
    if (!this.hit('ip:' + ip, 40, 10 * 60 * 1000)) return fail(429, 'محاولات كثيرة. حاول بعد قليل.');

    const c = this.row('SELECT * FROM customers WHERE phone = ?', phone);
    const now = Date.now();

    if (!c || c.pin_reset) {
      // حساب جديد، أو رمز أعاده صاحب المتجر: نطلب تأكيد الرمز (والاسم للجديد)
      const name = cleanText(body.name, 60);
      if (!c && name.length < 2) return json({ need: 'register' });
      if (c && !body.pin2) return json({ need: 'newpin', name: c.name });
      if (toLatin(body.pin2 || '') !== pin) return fail(400, 'الرمزان غير متطابقين.', { field: 'pin2' });
      if (/^(\d)\1{3}$/.test(pin) || pin === '1234' || pin === '4321') return fail(400, 'اختر رمزاً أصعب من هذا.', { field: 'pin' });
      if (!c && !this.hit('reg:' + ip, 8, 60 * 60 * 1000)) return fail(429, 'محاولات تسجيل كثيرة. حاول بعد ساعة.');
      const salt = randHex(16);
      const h = await hashPin(pin, salt);
      if (!c) {
        this.run('INSERT INTO customers (phone, name, pin_hash, pin_salt, created) VALUES (?, ?, ?, ?, ?)', phone, name, h, salt, now);
        this.run(`INSERT INTO ledger (phone, points, status, type, label, created) VALUES (?, ?, 'pending', 'welcome', ?, ?)`,
          phone, WELCOME_POINTS, 'نقاط ترحيبية (تُضاف مع أول طلب مكتمل)', now);
      } else {
        this.run('UPDATE customers SET pin_hash = ?, pin_salt = ?, pin_reset = 0, fails = 0, locked_until = 0 WHERE phone = ?', h, salt, phone);
      }
      return json({ me: this.me(phone), created: !c }, 200, { 'set-cookie': await this.startSession(phone, url) });
    }

    if (c.locked_until > now) {
      const mins = Math.ceil((c.locked_until - now) / 60000);
      return fail(429, `أُوقف الدخول مؤقتاً بعد محاولات خاطئة. حاول بعد ${mins} دقيقة، أو اطلب من صاحب المتجر إعادة رمزك.`);
    }
    const ok = sameHex(await hashPin(pin, c.pin_salt), c.pin_hash);
    if (!ok) {
      const fails = c.fails + 1;
      const lock = fails >= MAX_FAILS ? now + LOCK_MS : 0;
      this.run('UPDATE customers SET fails = ?, locked_until = ? WHERE phone = ?', lock ? 0 : fails, lock, phone);
      return fail(401, lock ? 'أخطأت الرمز عدة مرات، فأوقفنا الدخول 15 دقيقة.' : `الرمز غير صحيح. بقي ${MAX_FAILS - fails} محاولات.`, { field: 'pin' });
    }
    this.run('UPDATE customers SET fails = 0, locked_until = 0 WHERE phone = ?', phone);
    return json({ me: this.me(phone) }, 200, { 'set-cookie': await this.startSession(phone, url) });
  }

  balance(phone) {
    const r = this.row(`SELECT
      COALESCE(SUM(CASE WHEN status = 'confirmed' THEN points END), 0) AS confirmed,
      COALESCE(SUM(CASE WHEN status = 'pending' THEN points END), 0) AS pending
      FROM ledger WHERE phone = ?`, phone);
    return { confirmed: r.confirmed, pending: r.pending };
  }

  me(phone) {
    const c = this.row('SELECT phone, name, created FROM customers WHERE phone = ?', phone);
    if (!c) return null;
    const b = this.balance(phone);
    return {
      phone: c.phone, name: c.name, balance: b.confirmed, pending: b.pending,
      ledger: this.all('SELECT points, status, type, label, order_code, created FROM ledger WHERE phone = ? ORDER BY id DESC LIMIT 100', phone)
        .map(e => ({ points: e.points, status: e.status, type: e.type, label: e.label, orderCode: e.order_code, date: e.created })),
      coupons: this.all('SELECT code, points, value, created, used_order, used_at FROM coupons WHERE phone = ? ORDER BY created DESC LIMIT 50', phone)
        .map(x => ({ code: x.code, points: x.points, value: x.value, createdAt: x.created, usedAt: x.used_at, orderCode: x.used_order })),
      orders: this.all('SELECT * FROM orders WHERE phone = ? ORDER BY created DESC LIMIT 50', phone).map(o => this.orderOut(o))
    };
  }

  orderOut(o) {
    const d = JSON.parse(o.data);
    return {
      code: o.code, name: o.name, phone: o.phone, items: d.items, notes: d.notes, pdf: d.pdf, urgency: o.urgency,
      coupon: o.coupon, discount: o.discount, status: o.status, paid: o.paid, points: o.points,
      pointsStatus: o.points != null ? 'confirmed' : 'expected', createdAt: o.created
    };
  }

  todayCount() { return this.row('SELECT COUNT(*) AS n FROM orders WHERE day = ?', dayKey()).n; }

  async createOrder(phone, body, ip) {
    const c = this.row('SELECT name FROM customers WHERE phone = ?', phone);
    if (!c) return fail(401, 'سجّل دخولك أولاً.', { me: null });
    const code = String(body.code || '');
    if (!/^KF-[A-Z0-9]{5}$/.test(code)) return fail(400, 'كود الطلب غير صالح.');
    if (this.row('SELECT code FROM orders WHERE code = ?', code)) return json({ me: this.me(phone), duplicate: true });
    if (this.todayCount() >= DAILY_LIMIT) return fail(429, `اكتمل عدد طلبات اليوم (${DAILY_LIMIT}). أرسل طلبك غداً، وتبقى سلتك محفوظة.`, { full: true });
    if (!this.hit('order:' + phone, 6, 24 * 3600 * 1000)) return fail(429, 'أرسلت طلبات كثيرة اليوم. راسلنا في واتساب.');

    const items = Array.isArray(body.items) ? body.items.slice(0, 20).map(it => ({
      kind: 'custom', service: cleanText(it && it.service, 80), desc: cleanText(it && it.desc, 800)
    })).filter(it => it.service || it.desc) : [];
    if (!items.length) return fail(400, 'السلة فارغة.');
    const urgency = URGENCY[body.urgency] ? body.urgency : 'normal';
    const notes = cleanText(body.notes, 1000);
    const pdf = body.pdf && body.pdf.name ? { name: cleanText(body.pdf.name, 120), size: Math.max(0, Math.min(1e9, +body.pdf.size || 0)) } : null;
    const name = cleanText(body.name, 60) || c.name;

    let coupon = null;
    if (body.coupon) {
      coupon = this.row('SELECT * FROM coupons WHERE code = ? AND phone = ?', String(body.coupon).toUpperCase(), phone);
      if (!coupon) return fail(400, 'الكوبون غير موجود في حسابك.', { field: 'coupon' });
      if (coupon.used_at) return fail(400, 'هذا الكوبون استُخدم في طلب سابق.', { field: 'coupon' });
    }
    const now = Date.now();
    this.run(`INSERT INTO orders (code, phone, name, data, urgency, coupon, discount, status, created, updated, day)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`, code, phone, name, JSON.stringify({ items, notes, pdf }), urgency,
      coupon ? coupon.code : null, coupon ? coupon.value : 0, now, now, dayKey(now));
    if (coupon) this.run('UPDATE coupons SET used_order = ?, used_at = ? WHERE code = ?', code, now, coupon.code);

    await this.notifyNewOrder(code);
    return json({ me: this.me(phone), order: this.orderOut(this.row('SELECT * FROM orders WHERE code = ?', code)) });
  }

  async redeem(phone, body) {
    const r = REWARDS[body.i];
    if (!r) return fail(400, 'اختيار غير صالح.');
    if (this.balance(phone).confirmed < r.points) return fail(400, 'رصيدك لا يكفي لهذا الخصم.');
    let code;
    do { code = 'KFD-' + randCode(6); } while (this.row('SELECT code FROM coupons WHERE code = ?', code));
    const now = Date.now();
    this.run(`INSERT INTO ledger (phone, points, status, type, label, created) VALUES (?, ?, 'confirmed', 'redeem', ?, ?)`,
      phone, -r.points, `استبدال كوبون خصم ${money(r.value)}`, now);
    this.run('INSERT INTO coupons (code, phone, points, value, created) VALUES (?, ?, ?, ?, ?)', code, phone, r.points, r.value, now);
    const c = this.row('SELECT name FROM customers WHERE phone = ?', phone);
    await this.tgOwner(`🎟 <b>${escHtml(c.name)}</b> (${showPhone(phone)}) استبدل ${ptsTxt(r.points)} بكوبون خصم ${money(r.value)}\nالكوبون: <code>${code}</code>\nيُخصم من طلبه القادم تلقائياً.`);
    return json({ me: this.me(phone), coupon: code });
  }

  /* ================================================================ تيليجرام */
  tgReady() { return !!this.env.TELEGRAM_TOKEN; }

  async tg(method, payload) {
    if (!this.tgReady()) return null;
    const base = this.env.TG_API || 'https://api.telegram.org';
    try {
      const res = await fetch(`${base}/bot${this.env.TELEGRAM_TOKEN}/${method}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => null);
      if (!data || !data.ok) console.error('telegram', method, res.status, data && data.description);
      return data && data.ok ? data.result : null;
    } catch (e) { console.error('telegram', method, e && e.message); return null; }
  }

  async tgOwner(text, extra = {}) {
    const chat = this.getKv('owner_chat');
    if (!chat) return null;
    return this.tg('sendMessage', { chat_id: Number(chat), text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });
  }

  /* يسجّل رابط البوت تلقائياً على النطاق الرسمي، مرة لكل رمز بوت */
  async ensureWebhook(url) {
    if (!this.tgReady()) return;
    const host = this.env.SITE_HOST;
    if (host && url.host !== host) return;
    const tokenId = await sha256(this.env.TELEGRAM_TOKEN);
    if (this.getKv('hook_for') === tokenId) return;
    const secret = randHex(24);
    const ok = await this.tg('setWebhook', {
      url: `${url.origin}/tg/webhook`, secret_token: secret, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true
    });
    if (ok) { this.setKv('hook_secret', secret); this.setKv('hook_for', tokenId); }
  }

  mainMenu() {
    return { keyboard: [[{ text: '📋 الطلبات المفتوحة' }, { text: '🔎 عميل' }], [{ text: '📊 اليوم' }]], resize_keyboard: true, is_persistent: true };
  }

  async telegramWebhook(request) {
    const secret = this.getKv('hook_secret');
    if (!secret || request.headers.get('x-telegram-bot-api-secret-token') !== secret) return new Response('forbidden', { status: 403 });
    let u = null;
    try { u = await request.json(); } catch (e) { return new Response('ok'); }
    try {
      if (u.callback_query) await this.onCallback(u.callback_query);
      else if (u.message) await this.onMessage(u.message);
    } catch (e) { console.error('tg update', e && e.stack || e); }
    return new Response('ok');
  }

  isOwner(from) { const o = this.getKv('owner_chat'); return !!o && from && String(from.id) === o; }

  async onMessage(m) {
    const chat = m.chat && m.chat.id;
    if (!chat || (m.chat.type && m.chat.type !== 'private')) return;
    const text = (m.text || '').trim();

    if (!this.isOwner(m.from)) {
      // التحقق من صاحب المتجر: يشارك رقمه من زر تيليجرام، ويجب أن يطابق OWNER_PHONE
      if (m.contact) {
        const mine = m.contact.user_id && m.from && m.contact.user_id === m.from.id;
        const ownerPhone = normPhone(this.env.OWNER_PHONE || '');
        if (mine && ownerPhone && normPhone(m.contact.phone_number) === ownerPhone && !this.getKv('owner_chat')) {
          this.setKv('owner_chat', String(m.from.id));
          await this.tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', reply_markup: this.mainMenu(),
            text: '✅ أهلاً بك! صار هذا البوت مربوطاً بمتجرك.\n\nيوصلك هنا كل طلب جديد مع أزرار لتحديث حالته. وعند التسليم تختار المبلغ المدفوع فتُضاف نقاط العميل تلقائياً.' });
          return;
        }
        await this.tg('sendMessage', { chat_id: chat, text: 'هذا البوت خاص بصاحب متجر خلاصة الفكرة.', reply_markup: { remove_keyboard: true } });
        return;
      }
      if (!this.getKv('owner_chat')) {
        await this.tg('sendMessage', { chat_id: chat, text: 'أهلاً! اضغط الزر بالأسفل لتأكيد أنك صاحب المتجر.',
          reply_markup: { keyboard: [[{ text: '📱 أنا صاحب المتجر، شارك رقمي', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true } });
      } else {
        await this.tg('sendMessage', { chat_id: chat, text: 'هذا البوت خاص بصاحب متجر خلاصة الفكرة. لطلب خدمة افتح الموقع.' });
      }
      return;
    }

    // صاحب المتجر
    const awaiting = this.getKv('await');
    if (text === '/start' || text === 'القائمة') { this.delKv('await'); return this.tgOwner('القائمة جاهزة بالأسفل 👇', { reply_markup: this.mainMenu() }); }
    if (text === '📋 الطلبات المفتوحة') { this.delKv('await'); return this.sendOpenOrders(); }
    if (text === '📊 اليوم') { this.delKv('await'); return this.sendToday(); }
    if (text === '🔎 عميل') { this.setKv('await', JSON.stringify({ t: 'find' })); return this.tgOwner('اكتب رقم جوال العميل:'); }
    if (awaiting) return this.onAwaitedText(JSON.parse(awaiting), text);
    const phone = normPhone(text);
    if (phone) return this.sendCustomer(phone);
    const code = /^KF-[A-Z0-9]{5}$/i.exec(text);
    if (code) return this.sendOrderCard(code[0].toUpperCase());
    return this.tgOwner('اختر من القائمة بالأسفل، أو أرسل رقم جوال عميل أو كود طلب.', { reply_markup: this.mainMenu() });
  }

  async onAwaitedText(a, text) {
    const num = Number(toLatin(text).replace(/[^\d.-]/g, ''));
    if (a.t === 'find') {
      const phone = normPhone(text);
      if (!phone) return this.tgOwner('الرقم غير صحيح. اكتبه مثل 0551234567.');
      this.delKv('await');
      return this.sendCustomer(phone);
    }
    if (a.t === 'pay') {
      if (!(num > 0 && num <= 100000)) return this.tgOwner('اكتب المبلغ بالأرقام فقط، مثل 35.');
      this.delKv('await');
      return this.deliver(a.code, num, null);
    }
    if (a.t === 'pin') {
      const pin = toLatin(text).trim();
      if (!/^\d{4}$/.test(pin)) return this.tgOwner('الرمز 4 أرقام فقط، مثل 4821. اكتبه مرة ثانية:');
      if (/^(\d)\1{3}$/.test(pin) || pin === '1234' || pin === '4321') return this.tgOwner('هذا الرمز سهل التخمين. اختر غيره:');
      this.delKv('await');
      const c = this.row('SELECT name FROM customers WHERE phone = ?', a.phone);
      if (!c) return this.tgOwner('العميل غير موجود.');
      const salt = randHex(16);
      this.run('UPDATE customers SET pin_hash = ?, pin_salt = ?, pin_reset = 0, fails = 0, locked_until = 0 WHERE phone = ?', await hashPin(pin, salt), salt, a.phone);
      this.run('DELETE FROM sessions WHERE phone = ?', a.phone);
      const wa = `https://wa.me/${a.phone}?text=${encodeURIComponent(`أهلاً ${c.name}، رمزك السري الجديد في خلاصة الفكرة: ${pin}\nادخل برقم جوالك وهذا الرمز.`)}`;
      return this.tgOwner(`🔑 صار رمز ${escHtml(c.name)} الجديد: <code>${pin}</code>\nخرج من كل أجهزته، ويدخل بهذا الرمز. أرسله له 👇`,
        { reply_markup: { inline_keyboard: [[{ text: '📤 أرسل له الرمز في واتساب', url: wa }]] } });
    }
    if (a.t === 'add' || a.t === 'sub') {
      if (!(Number.isInteger(num) && num > 0 && num <= 100000)) return this.tgOwner('اكتب عدد النقاط بالأرقام فقط، مثل 100.');
      this.delKv('await');
      const c = this.row('SELECT name FROM customers WHERE phone = ?', a.phone);
      if (!c) return this.tgOwner('العميل غير موجود.');
      const pts = a.t === 'add' ? num : -num;
      if (pts < 0 && this.balance(a.phone).confirmed + pts < 0) return this.tgOwner('رصيد العميل لا يكفي لهذا الخصم.');
      this.run(`INSERT INTO ledger (phone, points, status, type, label, created) VALUES (?, ?, 'confirmed', 'manual', ?, ?)`,
        a.phone, pts, pts > 0 ? 'نقاط من صاحب المتجر' : 'تصحيح من صاحب المتجر', Date.now());
      await this.tgOwner(`${pts > 0 ? '➕' : '➖'} ${ptsTxt(Math.abs(pts))} ${pts > 0 ? 'أُضيفت إلى' : 'خُصمت من'} ${escHtml(c.name)}. رصيده الآن ${this.balance(a.phone).confirmed}.`);
      return;
    }
    this.delKv('await');
  }

  orderText(o) {
    const d = JSON.parse(o.data);
    const u = URGENCY[o.urgency] || URGENCY.normal;
    const L = [];
    L.push(`${STAGE_ICON[o.status]} <b>طلب ${o.code}</b> · ${STAGES[o.status]}`);
    L.push(`👤 ${escHtml(o.name)} · <code>${showPhone(o.phone)}</code>`);
    L.push(`${u.ico} ${u.label}${u.pct ? ` (+${u.pct}%)` : ''}: ${u.time}`);
    d.items.forEach((it, i) => L.push(`${i + 1}) ${escHtml(it.service)}${it.desc ? ': ' + escHtml(it.desc) : ''}`));
    if (d.notes) L.push(`📝 ${escHtml(d.notes)}`);
    if (d.pdf) L.push(`📎 ملف PDF: ${escHtml(d.pdf.name)} (يرسله في واتساب)`);
    if (o.coupon) L.push(`🎟 كوبون ${o.coupon}: خصم ${money(o.discount)} من السعر (مدفوع بالنقاط)`);
    if (o.paid != null) L.push(`💰 دفع ${money(o.paid)}${o.points ? `، وأُضيفت ${ptsTxt(o.points)}` : ''}`);
    else L.push(`💰 يبدأ من ${money(startPrice(o.urgency))}`);
    return L.join('\n');
  }

  orderButtons(o) {
    if (o.status >= 3) return { inline_keyboard: [] };
    const row = [];
    for (let s = o.status + 1; s <= 2; s++) row.push({ text: `${STAGE_ICON[s]} ${STAGES[s]}`, callback_data: `st:${o.code}:${s}` });
    return { inline_keyboard: [row, [{ text: '✅ تم التسليم والدفع', callback_data: `dl:${o.code}` }]].filter(r => r.length) };
  }

  payButtons(o) {
    const amounts = [...new Set([startPrice(o.urgency), ...PAY_AMOUNTS])].sort((a, b) => a - b).slice(0, 8);
    const rows = [];
    for (let i = 0; i < amounts.length; i += 4) rows.push(amounts.slice(i, i + 4).map(a => ({ text: nf.format(a), callback_data: `pay:${o.code}:${a}` })));
    rows.push([{ text: '✍️ مبلغ آخر', callback_data: `px:${o.code}` }, { text: '↩️ رجوع', callback_data: `bk:${o.code}` }]);
    return { inline_keyboard: rows };
  }

  async notifyNewOrder(code) {
    const o = this.row('SELECT * FROM orders WHERE code = ?', code);
    if (!o) return;
    await this.tgOwner('🆕 طلب جديد\n' + this.orderText(o), { reply_markup: this.orderButtons(o) });
  }

  async sendOrderCard(code) {
    const o = this.row('SELECT * FROM orders WHERE code = ?', code);
    if (!o) return this.tgOwner(`لا يوجد طلب بالكود ${escHtml(code)}.`);
    return this.tgOwner(this.orderText(o), { reply_markup: this.orderButtons(o) });
  }

  async editCard(msg, o, markup) {
    await this.tg('editMessageText', {
      chat_id: msg.chat.id, message_id: msg.message_id, text: this.orderText(o), parse_mode: 'HTML',
      disable_web_page_preview: true, reply_markup: markup || this.orderButtons(o)
    });
  }

  async onCallback(q) {
    const answer = text => this.tg('answerCallbackQuery', { callback_query_id: q.id, text: text || '' });
    if (!this.isOwner(q.from)) return answer('غير مسموح');
    const [act, code, arg] = String(q.data || '').split(':');
    const msg = q.message;

    if (act === 'open') { await answer(); return this.sendOrderCard(code); }
    if (act === 'cust') { await answer(); return this.sendCustomer(code); }
    if (act === 'add' || act === 'sub') {
      this.setKv('await', JSON.stringify({ t: act, phone: code }));
      await answer();
      return this.tgOwner(act === 'add' ? 'كم نقطة تضيف؟ اكتب الرقم:' : 'كم نقطة تخصم؟ اكتب الرقم:');
    }
    if (act === 'pin') {
      this.setKv('await', JSON.stringify({ t: 'pin', phone: code }));
      await answer();
      return this.tgOwner(`اكتب الرمز السري الجديد للعميل ${showPhone(code)} (4 أرقام):`);
    }
    if (act === 'rs') {
      await answer();
      return this.tgOwner(`متأكد تعيد الرمز السري للعميل ${showPhone(code)}؟ سيُطلب منه اختيار رمز جديد عند دخوله القادم.`,
        { reply_markup: { inline_keyboard: [[{ text: '🔑 نعم، أعد الرمز', callback_data: `rs2:${code}` }]] } });
    }
    if (act === 'rs2') {
      const c = this.row('SELECT name FROM customers WHERE phone = ?', code);
      if (!c) return answer('العميل غير موجود');
      this.run('UPDATE customers SET pin_reset = 1, fails = 0, locked_until = 0 WHERE phone = ?', code);
      this.run('DELETE FROM sessions WHERE phone = ?', code);
      await answer('تمت إعادة الرمز');
      return this.tg('editMessageText', { chat_id: msg.chat.id, message_id: msg.message_id,
        text: `🔑 أُعيد الرمز السري لـ ${c.name}. عند دخوله القادم برقمه يختار رمزاً جديداً.` });
    }

    const o = this.row('SELECT * FROM orders WHERE code = ?', code);
    if (!o) return answer('الطلب غير موجود');
    if (act === 'st') {
      const s = Number(arg);
      if (!(s > o.status && s <= 2)) { await answer('الحالة محدثة مسبقاً'); return this.editCard(msg, o); }
      this.run('UPDATE orders SET status = ?, updated = ? WHERE code = ?', s, Date.now(), code);
      await answer(`صار الطلب: ${STAGES[s]}`);
      return this.editCard(msg, this.row('SELECT * FROM orders WHERE code = ?', code));
    }
    if (act === 'dl') {
      if (o.status >= 3) { await answer('الطلب مسلَّم مسبقاً'); return this.editCard(msg, o); }
      await answer('كم دفع العميل؟');
      return this.tg('editMessageText', { chat_id: msg.chat.id, message_id: msg.message_id, parse_mode: 'HTML',
        text: this.orderText(o) + '\n\n<b>كم دفع العميل (بالريال)؟</b>', reply_markup: this.payButtons(o) });
    }
    if (act === 'bk') { await answer(); return this.editCard(msg, o); }
    if (act === 'px') {
      this.setKv('await', JSON.stringify({ t: 'pay', code }));
      await answer();
      return this.tgOwner(`اكتب المبلغ الذي دفعه العميل للطلب ${code} بالأرقام:`);
    }
    if (act === 'pay') { await answer(); return this.deliver(code, Number(arg), msg); }
    return answer();
  }

  /* التسليم: الحالة «تسليم»، النقاط = المبلغ ÷ 4 (كاملة فقط)، وتُفعَّل الترحيبية مع أول طلب مكتمل */
  async deliver(code, amount, msg) {
    const o = this.row('SELECT * FROM orders WHERE code = ?', code);
    if (!o) return this.tgOwner('الطلب غير موجود.');
    if (o.status >= 3) return this.tgOwner(`الطلب ${code} مسلَّم مسبقاً.`);
    if (!(amount > 0 && amount <= 100000)) return this.tgOwner('المبلغ غير صحيح.');
    const now = Date.now();
    const pts = pointsFor(amount);
    this.run('UPDATE orders SET status = 3, paid = ?, points = ?, updated = ? WHERE code = ?', amount, pts, now, code);
    if (pts > 0) this.run(`INSERT INTO ledger (phone, points, status, type, label, order_code, created) VALUES (?, ?, 'confirmed', 'order', ?, ?, ?)`,
      o.phone, pts, `نقاط الطلب ${code} (${money(amount)})`, code, now);
    const welcome = this.row(`SELECT id FROM ledger WHERE phone = ? AND type = 'welcome' AND status = 'pending'`, o.phone);
    if (welcome) this.run(`UPDATE ledger SET status = 'confirmed', label = 'نقاط ترحيبية', created = ? WHERE id = ?`, now, welcome.id);
    const fresh = this.row('SELECT * FROM orders WHERE code = ?', code);
    const tail = `\n\n✅ سُلّم. أُضيفت ${ptsTxt(pts)}${welcome ? ` و${WELCOME_POINTS} ترحيبية` : ''}. رصيد العميل الآن ${ptsTxt(this.balance(o.phone).confirmed)}.`;
    if (msg) {
      await this.tg('editMessageText', { chat_id: msg.chat.id, message_id: msg.message_id, parse_mode: 'HTML',
        text: this.orderText(fresh) + tail, reply_markup: { inline_keyboard: [] } });
    } else {
      await this.tgOwner(this.orderText(fresh) + tail);
    }
  }

  async sendOpenOrders() {
    const rows = this.all('SELECT * FROM orders WHERE status < 3 ORDER BY created DESC LIMIT 20');
    if (!rows.length) return this.tgOwner('لا توجد طلبات مفتوحة 👌');
    const kb = rows.map(o => [{ text: `${STAGE_ICON[o.status]} ${o.code} · ${o.name} · ${(URGENCY[o.urgency] || URGENCY.normal).label}`, callback_data: `open:${o.code}` }]);
    return this.tgOwner(`📋 الطلبات المفتوحة (${rows.length}). اضغط أي طلب لتحديثه:`, { reply_markup: { inline_keyboard: kb } });
  }

  async sendToday() {
    const day = dayKey();
    const n = this.todayCount();
    const done = this.row('SELECT COUNT(*) AS n, COALESCE(SUM(paid), 0) AS s FROM orders WHERE status = 3 AND paid IS NOT NULL AND updated >= ?', Date.parse(day + 'T00:00:00+03:00'));
    const open = this.row('SELECT COUNT(*) AS n FROM orders WHERE status < 3').n;
    return this.tgOwner(`📊 اليوم ${day}\n\n🧾 طلبات اليوم: ${n} من ${DAILY_LIMIT}\n✅ سُلّم اليوم: ${done.n} (${money(done.s)})\n📋 مفتوحة الآن: ${open}`);
  }

  async sendCustomer(phone) {
    const c = this.row('SELECT * FROM customers WHERE phone = ?', phone);
    if (!c) return this.tgOwner(`لا يوجد عميل مسجّل بالرقم ${showPhone(phone)}.`);
    const b = this.balance(phone);
    const stats = this.row(`SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN status = 3 THEN 1 END), 0) AS done,
      COALESCE(SUM(paid), 0) AS paid FROM orders WHERE phone = ?`, phone);
    const seen = this.row('SELECT MAX(seen) AS t FROM sessions WHERE phone = ?', phone).t;
    const coupons = this.all('SELECT code, value FROM coupons WHERE phone = ? AND used_at IS NULL ORDER BY created DESC', phone);
    const orders = this.all('SELECT code, status, urgency, paid, created FROM orders WHERE phone = ? ORDER BY created DESC LIMIT 5', phone);
    const L = [
      `👤 <b>${escHtml(c.name)}</b> · <code>${showPhone(phone)}</code>`,
      `📅 مسجّل من ${fmtDay(c.created)}${seen ? ` · آخر نشاط ${ago(seen)}` : ''}`,
      `⭐ الرصيد: ${ptsTxt(b.confirmed)}${b.pending ? ` (و${b.pending} بانتظار أول طلب مكتمل)` : ''}`,
      `🧾 الطلبات: ${stats.n}${stats.n ? ` (${stats.done} مسلّمة) · مجموع المدفوع ${money(stats.paid)}` : ''}`
    ];
    if (coupons.length) L.push('🎟 كوبونات لم تُستخدم: ' + coupons.map(x => `${x.code} (${money(x.value)})`).join('، '));
    if (c.locked_until > Date.now()) L.push('🔒 الدخول موقوف مؤقتاً بسبب محاولات رمز خاطئة.');
    else if (c.fails) L.push(`⚠️ محاولات رمز خاطئة: ${c.fails}`);
    if (c.pin_reset) L.push('🔄 بانتظار أن يختار رمزاً جديداً.');
    L.push('🔐 الرمز السري محفوظ مشفّراً ولا يظهر لأحد، لكن تقدر تعطيه رمزاً جديداً.');
    if (orders.length) {
      L.push('', '<b>آخر الطلبات</b>');
      orders.forEach(o => L.push(`${STAGE_ICON[o.status]} ${o.code} · ${fmtDay(o.created)} · ${(URGENCY[o.urgency] || URGENCY.normal).label}${o.paid != null ? ` · دفع ${money(o.paid)}` : ''}`));
    }
    const kb = [
      [{ text: '💬 واتساب', url: `https://wa.me/${phone}` }],
      [{ text: '➕ إضافة نقاط', callback_data: `add:${phone}` }, { text: '➖ خصم نقاط', callback_data: `sub:${phone}` }],
      [{ text: '🔑 أعطه رمزاً جديداً', callback_data: `pin:${phone}` }, { text: '🔄 يختار رمزه بنفسه', callback_data: `rs:${phone}` }]
    ];
    orders.filter(o => o.status < 3).forEach(o => kb.push([{ text: `فتح ${o.code}`, callback_data: `open:${o.code}` }]));
    return this.tgOwner(L.join('\n'), { reply_markup: { inline_keyboard: kb } });
  }

}
