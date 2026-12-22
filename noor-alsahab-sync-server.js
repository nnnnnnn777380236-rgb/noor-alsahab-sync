#!/usr/bin/env node
/*
 * مغاسل نور السحاب — سيرفر المزامنة والتحكم الكامل
 * Noor Al Sahab sync server (single file, no external dependencies, Node >= 16)
 *
 * Run:  ADMIN_KEY=ضع_مفتاحاً_سرياً_طويلاً node noor-alsahab-sync-server.js
 * Env:  PORT (default 3000)
 *       ADMIN_KEY (required for manager endpoints; keep it secret, main app only)
 *       DATA_FILE (default ./noor-alsahab-data.json)
 *       WA_VERIFY_TOKEN (optional, for WhatsApp webhook verification)
 *       SHOP_NAME (optional display name)
 *
 * The main laundry app is the manager: it publishes config/prices/loyalty,
 * pulls customer orders, updates statuses and adjusts points.
 * The customer app pulls config, submits orders and reads its points/orders
 * using phone + PIN (set by the customer on first registration).
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

const PORT = +(process.env.PORT || 3000);
const ADMIN_KEY = String(process.env.ADMIN_KEY || '').trim();
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'noor-alsahab-data.json');
const WA_VERIFY_TOKEN = String(process.env.WA_VERIFY_TOKEN || '').trim();
const SHOP_NAME = process.env.SHOP_NAME || 'مغاسل نور السحاب';
const MAX_BODY = 512 * 1024;

let db = load();
function load() {
  try {
    const d = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (d && typeof d === 'object') {
      d.config = d.config || null;
      d.configVersion = d.configVersion || 0;
      d.customers = d.customers || {};
      d.orders = Array.isArray(d.orders) ? d.orders : [];
      d.messages = Array.isArray(d.messages) ? d.messages : [];
      d.seq = d.seq || 1;
      return d;
    }
  } catch (e) { /* first run */ }
  return { config: null, configVersion: 0, customers: {}, orders: [], messages: [], seq: 1 };
}
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const tmp = DATA_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
      fs.renameSync(tmp, DATA_FILE);
    } catch (e) { console.error('save failed:', e.message); }
  }, 50);
}
function saveNow() {
  try {
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
    fs.renameSync(tmp, DATA_FILE);
  } catch (e) { console.error('save failed:', e.message); }
}

/* ---------- helpers ---------- */
function normPhone(p) {
  let n = String(p || '').replace(/[^0-9]/g, '');
  if (n.startsWith('00')) n = n.slice(2);
  if (/^05\d{8}$/.test(n)) n = '966' + n.slice(1);
  else if (/^5\d{8}$/.test(n)) n = '966' + n;
  return n;
}
function validPhone(n) { return /^9665\d{8}$/.test(n) || /^[1-9]\d{9,14}$/.test(n); }
function hashPin(pin, salt) {
  return crypto.createHash('sha256').update(salt + ':' + String(pin)).digest('hex');
}
function timingEq(a, b) {
  const ba = Buffer.from(String(a || '')), bb = Buffer.from(String(b || ''));
  if (ba.length !== bb.length || ba.length === 0) return false;
  return crypto.timingSafeEqual(ba, bb);
}
function id(prefix) { return prefix + Date.now().toString(36) + crypto.randomBytes(4).toString('hex'); }
function num(v, def) { const n = +v; return Number.isFinite(n) ? n : (def || 0); }
function str(v, max) { return String(v == null ? '' : v).slice(0, max || 500); }
function loyaltyCfg() {
  const c = (db.config && db.config.loyalty) || {};
  return {
    enabled: c.enabled !== false,
    earnRate: num(c.earnRate, 1),
    redeemPoints: Math.max(1, Math.round(num(c.redeemPoints, 100))),
    redeemSar: Math.max(0, num(c.redeemSar, 10)),
    firstBonus: Math.max(0, Math.round(num(c.firstBonus, 50)))
  };
}
function publicCustomer(c) {
  return {
    phone: c.phone, name: c.name || '', code: c.code || '',
    points: c.points || 0, lifetimePoints: c.lifetimePoints || 0,
    bonusGiven: !!c.bonusGiven,
    pointsHistory: (c.pointsHistory || []).slice(-50).reverse(),
    createdAt: c.createdAt, updatedAt: c.updatedAt
  };
}
function addPoints(c, delta, kind, reason, orderId) {
  delta = Math.round(num(delta));
  if (!delta) return 0;
  c.points = Math.max(0, (c.points || 0) + delta);
  if (delta > 0 && (kind === 'earn' || kind === 'bonus')) c.lifetimePoints = (c.lifetimePoints || 0) + delta;
  c.pointsHistory = c.pointsHistory || [];
  c.pointsHistory.push({ id: id('p'), ts: new Date().toISOString(), delta, kind: kind || 'manual', reason: str(reason, 200), orderId: orderId || '', balanceAfter: c.points });
  if (c.pointsHistory.length > 500) c.pointsHistory = c.pointsHistory.slice(-500);
  c.updatedAt = new Date().toISOString();
  return delta;
}

/* ---------- rate limit (simple, per IP) ---------- */
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < 60000);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 240; // 240 req/min/IP
}

/* ---------- http plumbing ---------- */
function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Admin-Key,X-Phone,X-Pin',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', ch => {
      size += ch.length;
      if (size > MAX_BODY) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(ch);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error('invalid json')); }
    });
    req.on('error', reject);
  });
}
function isAdmin(req) {
  if (!ADMIN_KEY) return false;
  const auth = String(req.headers.authorization || '');
  const key = auth.startsWith('Bearer ') ? auth.slice(7) : String(req.headers['x-admin-key'] || '');
  return timingEq(key, ADMIN_KEY);
}
function customerAuth(req, body) {
  const phone = normPhone(req.headers['x-phone'] || (body && body.phone) || '');
  const pin = String(req.headers['x-pin'] || (body && body.pin) || '');
  if (!validPhone(phone) || !pin) return null;
  const c = db.customers[phone];
  if (!c || !c.pinHash) return null;
  if (!timingEq(hashPin(pin, c.pinSalt), c.pinHash)) return null;
  return c;
}

const ORDER_STATUSES = ['بانتظار تأكيد المغسلة', 'جديد', 'قيد الغسيل', 'انتهى الغسيل', 'انتهى الكوي', 'جاهز', 'تم التسليم', 'ملغي'];

function creditEarnOnDelivered(order) {
  if (order.pointsCredited) return;
  const c = db.customers[order.phone];
  if (!c) return;
  const cfg = loyaltyCfg();
  if (!cfg.enabled) { order.pointsCredited = true; return; }
  const earn = Math.max(0, Math.floor(num(order.total) * cfg.earnRate));
  let bonus = 0;
  if (!c.bonusGiven && cfg.firstBonus > 0) { bonus = cfg.firstBonus; c.bonusGiven = true; }
  order.pointsEarned = earn; order.pointsBonus = bonus; order.pointsCredited = true;
  if (earn > 0) addPoints(c, earn, 'earn', 'نقاط طلب ' + order.no, order.id);
  if (bonus > 0) addPoints(c, bonus, 'bonus', 'مكافأة أول طلب ' + order.no, order.id);
}
function refundRedeemOnCancel(order) {
  if (!order.redeemPoints || order.redeemRefunded) return;
  const c = db.customers[order.phone];
  if (c) addPoints(c, order.redeemPoints, 'redeem_refund', 'إرجاع نقاط طلب ملغي ' + order.no, order.id);
  order.redeemRefunded = true;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname.replace(/\/+$/, '') || '/';
    const ip = req.socket.remoteAddress || 'unknown';
    if (req.method === 'OPTIONS') return send(res, 204, {});
    if (rateLimited(ip)) return send(res, 429, { ok: false, error: 'طلبات كثيرة، حاول بعد قليل' });

    /* health / root */
    if (p === '/' || p === '/api/health') {
      return send(res, 200, {
        ok: true, service: 'noor-alsahab-sync', shop: SHOP_NAME,
        adminConfigured: !!ADMIN_KEY, configVersion: db.configVersion,
        orders: db.orders.length, customers: Object.keys(db.customers).length,
        time: new Date().toISOString()
      });
    }

    /* public shop config (published by main app) */
    if (p === '/api/config' && req.method === 'GET') {
      if (!db.config) return send(res, 404, { ok: false, error: 'لم تُنشر إعدادات المغسلة بعد من البرنامج الرئيسي' });
      return send(res, 200, { ok: true, version: db.configVersion, config: db.config });
    }

    /* WhatsApp webhook (optional): verification + incoming messages */
    if (p === '/webhook/whatsapp' && req.method === 'GET') {
      const mode = url.searchParams.get('hub.mode');
      const token = url.searchParams.get('hub.verify_token');
      const challenge = url.searchParams.get('hub.challenge');
      if (mode === 'subscribe' && WA_VERIFY_TOKEN && token === WA_VERIFY_TOKEN) {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        return res.end(challenge || '');
      }
      return send(res, 403, { ok: false, error: 'verify failed' });
    }
    if (p === '/webhook/whatsapp' && req.method === 'POST') {
      const body = await readBody(req);
      try {
        const entries = body.entry || [];
        entries.forEach(en => (en.changes || []).forEach(ch => {
          const v = ch.value || {};
          const contacts = {};
          (v.contacts || []).forEach(ct => { contacts[ct.wa_id] = (ct.profile && ct.profile.name) || ''; });
          (v.messages || []).forEach(m => {
            const text = (m.text && m.text.body) || m.type || '';
            db.messages.push({
              id: String(m.id || id('w')), from: normPhone(m.from), name: contacts[m.from] || '',
              text: str(text, 2000), ts: m.timestamp ? new Date(+m.timestamp * 1000).toISOString() : new Date().toISOString()
            });
          });
        }));
        if (db.messages.length > 1000) db.messages = db.messages.slice(-1000);
        save();
      } catch (e) { /* ack anyway so Meta does not retry forever */ }
      return send(res, 200, { ok: true });
    }

    const body = (req.method === 'GET') ? {} : await readBody(req);

    /* ---------- customer auth / register ---------- */
    if (p === '/api/customer/auth' && req.method === 'POST') {
      const phone = normPhone(body.phone);
      const pin = String(body.pin || '');
      if (!validPhone(phone)) return send(res, 400, { ok: false, error: 'رقم جوال غير صحيح' });
      if (!/^\d{4,8}$/.test(pin)) return send(res, 400, { ok: false, error: 'رمز التحقق لازم يكون من 4 إلى 8 أرقام' });
      let c = db.customers[phone];
      if (!c) {
        c = db.customers[phone] = {
          phone, name: str(body.name, 80), code: str(body.code, 30),
          points: 0, lifetimePoints: 0, bonusGiven: false, pointsHistory: [],
          pinSalt: crypto.randomBytes(8).toString('hex'),
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
        };
        c.pinHash = hashPin(pin, c.pinSalt);
        save();
        return send(res, 201, { ok: true, created: true, customer: publicCustomer(c) });
      }
      if (!c.pinHash) { // manager pre-created without PIN: first customer login sets it
        c.pinSalt = crypto.randomBytes(8).toString('hex');
        c.pinHash = hashPin(pin, c.pinSalt);
        if (body.name) c.name = str(body.name, 80);
        save();
        return send(res, 200, { ok: true, created: false, customer: publicCustomer(c) });
      }
      if (!timingEq(hashPin(pin, c.pinSalt), c.pinHash)) {
        return send(res, 401, { ok: false, error: 'رمز التحقق غير صحيح لهذا الرقم — إذا نسيته اطلب من المغسلة تصفيره' });
      }
      if (body.name && !c.name) c.name = str(body.name, 80);
      if (body.code && !c.code) c.code = str(body.code, 30);
      save();
      return send(res, 200, { ok: true, created: false, customer: publicCustomer(c) });
    }

    /* ---------- customer endpoints ---------- */
    if (p.startsWith('/api/customer/')) {
      const c = customerAuth(req, body);
      if (!c) return send(res, 401, { ok: false, error: 'سجّل دخولك برقم الجوال ورمز التحقق أولاً' });

      if (p === '/api/customer/me' && req.method === 'GET') {
        const orders = db.orders.filter(o => o.phone === c.phone).slice(-50).reverse();
        return send(res, 200, { ok: true, customer: publicCustomer(c), orders });
      }
      if (p === '/api/customer/orders' && req.method === 'GET') {
        const orders = db.orders.filter(o => o.phone === c.phone).slice(-50).reverse();
        return send(res, 200, { ok: true, orders });
      }
      if (p === '/api/customer/orders' && req.method === 'POST') {
        const lines = Array.isArray(body.lines) ? body.lines.slice(0, 100) : [];
        if (!lines.length) return send(res, 400, { ok: false, error: 'الطلب بدون قطع' });
        const cleanLines = lines.map(l => ({
          piece: str(l.piece || l.type, 80), img: str(l.img, 40),
          service: str(l.service || 'normal', 30),
          qty: Math.max(1, Math.min(999, Math.round(num(l.qty, 1)))),
          price: Math.max(0, num(l.price))
        })).filter(l => l.piece);
        if (!cleanLines.length) return send(res, 400, { ok: false, error: 'الطلب بدون قطع' });
        const subtotal = Math.round(cleanLines.reduce((s, l) => s + l.qty * l.price, 0) * 100) / 100;
        const fee = Math.max(0, num(body.fee));
        const before = Math.round((subtotal + fee) * 100) / 100;
        const cfg = loyaltyCfg();
        let redeemPoints = Math.max(0, Math.floor(num(body.redeemPoints)));
        let discount = 0;
        if (redeemPoints > 0) {
          if (!cfg.enabled) return send(res, 400, { ok: false, error: 'خدمة الولاء موقوفة حالياً' });
          redeemPoints = Math.floor(redeemPoints / cfg.redeemPoints) * cfg.redeemPoints;
          if (redeemPoints > (c.points || 0)) return send(res, 400, { ok: false, error: 'رصيد نقاطك ما يكفي — رصيدك ' + (c.points || 0) + ' نقطة' });
          discount = Math.min(before, Math.round(redeemPoints / cfg.redeemPoints * cfg.redeemSar * 100) / 100);
          if (discount < before || redeemPoints === 0) { /* ok */ }
        }
        const total = Math.max(0, Math.round((before - discount) * 100) / 100);
        if (body.name) c.name = str(body.name, 80);
        if (body.code) c.code = str(body.code, 30);
        const order = {
          id: id('ord'), no: 'S' + (db.seq++), source: 'customer-app',
          phone: c.phone, name: str(body.name || c.name, 80), code: str(body.code || c.code, 30),
          lines: cleanLines, subtotal, fee, totalBeforeDiscount: before,
          redeemPoints, discount, total,
          pickup: !!body.pickup, delivery: !!body.delivery, expressDelivery: !!body.expressDelivery,
          area: str(body.area, 60), address: str(body.address, 300),
          coords: str(body.coords, 60), locLink: str(body.locLink, 500),
          appt: str(body.appt, 40), notes: str(body.notes, 500),
          status: 'بانتظار تأكيد المغسلة', managerNote: '',
          pointsEarned: 0, pointsBonus: 0, pointsCredited: false, redeemRefunded: false,
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
          statusHistory: [{ status: 'بانتظار تأكيد المغسلة', ts: new Date().toISOString() }]
        };
        if (redeemPoints > 0) addPoints(c, -redeemPoints, 'redeem', 'استبدال نقاط في طلب ' + order.no, order.id);
        db.orders.push(order);
        if (db.orders.length > 5000) db.orders = db.orders.slice(-5000);
        saveNow();
        return send(res, 201, { ok: true, order, customer: publicCustomer(c) });
      }
      return send(res, 404, { ok: false, error: 'مسار غير معروف' });
    }

    /* ---------- admin / manager endpoints ---------- */
    if (p.startsWith('/api/admin/') || p === '/api/messages') {
      if (!ADMIN_KEY) return send(res, 503, { ok: false, error: 'السيرفر بدون ADMIN_KEY — اضبطه في متغيرات البيئة وأعد التشغيل' });
      if (!isAdmin(req)) return send(res, 401, { ok: false, error: 'مفتاح المدير غير صحيح' });

      if (p === '/api/admin/config' && (req.method === 'PUT' || req.method === 'POST')) {
        if (!body.config || typeof body.config !== 'object') return send(res, 400, { ok: false, error: 'أرسل config' });
        db.config = body.config;
        db.configVersion++;
        db.config.publishedAt = new Date().toISOString();
        saveNow();
        return send(res, 200, { ok: true, version: db.configVersion, publishedAt: db.config.publishedAt });
      }
      if (p === '/api/admin/config' && req.method === 'GET') {
        return send(res, 200, { ok: true, version: db.configVersion, config: db.config });
      }
      if (p === '/api/admin/orders' && req.method === 'GET') {
        const since = url.searchParams.get('since') || '';
        const status = url.searchParams.get('status') || '';
        let orders = db.orders.slice();
        if (since) orders = orders.filter(o => o.updatedAt > since || o.createdAt > since);
        if (status) orders = orders.filter(o => o.status === status);
        return send(res, 200, { ok: true, orders: orders.slice(-200).reverse() });
      }
      const orderMatch = p.match(/^\/api\/admin\/orders\/([\w-]+)$/);
      if (orderMatch && (req.method === 'PATCH' || req.method === 'POST')) {
        const order = db.orders.find(o => o.id === orderMatch[1]);
        if (!order) return send(res, 404, { ok: false, error: 'الطلب غير موجود' });
        if (body.status) {
          if (!ORDER_STATUSES.includes(body.status)) return send(res, 400, { ok: false, error: 'حالة غير معروفة: ' + body.status });
          if (order.status !== body.status) {
            order.status = body.status;
            order.statusHistory = order.statusHistory || [];
            order.statusHistory.push({ status: body.status, ts: new Date().toISOString() });
            if (body.status === 'تم التسليم') creditEarnOnDelivered(order);
            if (body.status === 'ملغي') refundRedeemOnCancel(order);
          }
        }
        if (body.managerNote != null) order.managerNote = str(body.managerNote, 300);
        if (body.paid != null) order.paid = Math.max(0, num(body.paid));
        if (body.mainOrderNum != null) order.mainOrderNum = str(body.mainOrderNum, 30);
        order.updatedAt = new Date().toISOString();
        saveNow();
        const c = db.customers[order.phone];
        return send(res, 200, { ok: true, order, customer: c ? publicCustomer(c) : null });
      }
      if (p === '/api/admin/customers' && req.method === 'GET') {
        const list = Object.values(db.customers).map(publicCustomer)
          .sort((a, b) => (b.points || 0) - (a.points || 0));
        return send(res, 200, { ok: true, customers: list });
      }
      if (p === '/api/admin/customers' && req.method === 'POST') {
        const phone = normPhone(body.phone);
        if (!validPhone(phone)) return send(res, 400, { ok: false, error: 'رقم جوال غير صحيح' });
        let c = db.customers[phone];
        if (!c) {
          c = db.customers[phone] = {
            phone, name: '', code: '', points: 0, lifetimePoints: 0, bonusGiven: false,
            pointsHistory: [], pinSalt: '', pinHash: '',
            createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
          };
        }
        if (body.name != null) c.name = str(body.name, 80);
        if (body.code != null) c.code = str(body.code, 30);
        if (body.resetPin) { c.pinSalt = ''; c.pinHash = ''; }
        c.updatedAt = new Date().toISOString();
        saveNow();
        return send(res, 200, { ok: true, customer: publicCustomer(c) });
      }
      if (p === '/api/admin/points/adjust' && req.method === 'POST') {
        const phone = normPhone(body.phone);
        if (!validPhone(phone)) return send(res, 400, { ok: false, error: 'رقم جوال غير صحيح' });
        let c = db.customers[phone];
        if (!c) {
          c = db.customers[phone] = {
            phone, name: str(body.name, 80), code: str(body.code, 30), points: 0, lifetimePoints: 0,
            bonusGiven: false, pointsHistory: [], pinSalt: '', pinHash: '',
            createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
          };
        }
        if (body.name && !c.name) c.name = str(body.name, 80);
        let delta;
        if (body.setBalance != null) delta = Math.round(num(body.setBalance)) - (c.points || 0);
        else delta = Math.round(num(body.delta));
        if (!delta && body.setBalance == null) return send(res, 400, { ok: false, error: 'اكتب عدد النقاط' });
        if (delta) addPoints(c, delta, 'manual', str(body.reason || 'تعديل المدير من البرنامج الرئيسي', 200), '');
        saveNow();
        return send(res, 200, { ok: true, customer: publicCustomer(c) });
      }
      if (p === '/api/messages' && req.method === 'GET') {
        const since = url.searchParams.get('since') || '';
        let msgs = db.messages.slice();
        if (since) msgs = msgs.filter(m => m.ts > since);
        return send(res, 200, { ok: true, messages: msgs.slice(-200) });
      }
      return send(res, 404, { ok: false, error: 'مسار غير معروف' });
    }

    return send(res, 404, { ok: false, error: 'مسار غير معروف' });
  } catch (e) {
    if (e.message === 'body too large') return send(res, 413, { ok: false, error: 'الطلب كبير جداً' });
    if (e.message === 'invalid json') return send(res, 400, { ok: false, error: 'JSON غير صحيح' });
    console.error(e);
    return send(res, 500, { ok: false, error: 'خطأ في السيرفر' });
  }
});

server.listen(PORT, () => {
  console.log(SHOP_NAME + ' sync server listening on port ' + PORT);
  console.log('Data file: ' + DATA_FILE);
  if (!ADMIN_KEY) console.warn('WARNING: ADMIN_KEY is not set — manager endpoints are disabled.');
});
