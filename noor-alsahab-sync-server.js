#!/usr/bin/env node
/*
 * مغاسل نور السحاب — سيرفر المزامنة والتحكم الكامل
 * Noor Al Sahab sync server (single file, no external dependencies, Node >= 16)
 *
 * Run:  ADMIN_KEY=ضع_مفتاحاً_سرياً_طويلاً node noor-alsahab-sync-server.js
 * Env:  PORT (default 3000)
 *       ADMIN_KEY (required for manager endpoints; keep it secret, main app only)
 *       DATA_FILE (default ./noor-alsahab-data.json)
 *       UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN (optional but
 *         recommended on Render Free: keeps config/orders/customers in
 *         persistent external storage, so a restart does not wipe them)
 *       DATA_KEY (optional remote key, default noor-alsahab:db:v1)
 *       WA_VERIFY_TOKEN (optional, for WhatsApp webhook verification)
 *       SHOP_NAME (optional display name)
 *
 * The main laundry app is the manager: it publishes config/prices/loyalty,
 * pulls customer orders, updates statuses and adjusts points.
 * The customer app pulls config, submits orders and reads its points/orders
 * using phone number only. One-time free reverse WhatsApp verification:
 * server issues a 6-digit code, the customer sends it from their own
 * WhatsApp to the laundry number, and the owner approves it in the main
 * app after matching the code + sender number. No WhatsApp API / SMS.
 * Manager endpoints still require the secret ADMIN_KEY.
 */
'use strict';
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

const PORT = +(process.env.PORT || 3000);
const ADMIN_KEY = String(process.env.ADMIN_KEY || '').trim();
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'noor-alsahab-data.json');

/* Env values are often pasted by hand from the Upstash console, so accept
 * every shape that paste can take instead of failing on it:
 *   https://host.upstash.io            "https://host.upstash.io"
 *   UPSTASH_REDIS_REST_URL="https://…"  (whole line in the VALUE box)
 *   both KEY="…" lines pasted into one box, values split over lines,
 *   stray spaces/quotes, a leading "Bearer " on the token, or the URL
 *   and token swapped between the two boxes.
 * URLs and tokens never contain whitespace or quotes, so stripping both
 * is always safe. Anything still unusable disables remote storage
 * (local fallback) instead of crashing the server. */
function squashPaste(raw) {
  // Remove whitespace (incl. line wraps inside https://, the host and the
  // token from a translated console paste) and invisible bidi/zero-width
  // marks, but keep quotes: they are the delimiters that stop extraction
  // from running into the next assignment. Never concatenate values.
  return String(raw == null ? '' : raw)
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, '')
    .replace(/\s+/g, '');
}
function extractUpstashUrl(combined) {
  const squashed = squashPaste(combined);
  // Stop exactly at ".upstash.io" so a following TOKEN=... assignment
  // can never be glued onto the host.
  // The dot before "upstash" may be lost when the console wraps the
  // host over lines, so it is optional and the host is rebuilt.
  let m = squashed.match(/(?:https?|htps):\/\/([A-Za-z0-9-]+)\.?upstash\.io/i)
    || squashed.match(/UPSTASH_REDIS_REST_URL="?(?:https?:\/\/)?([A-Za-z0-9-]+)\.?upstash\.io/i);
  if (!m) return '';
  const v = 'https://' + m[1].replace(/-+$/, '') + '.upstash.io';
  try { return new URL(v).origin; } catch (e) { return ''; }
}
function extractUpstashToken(combined) {
  const squashed = squashPaste(combined);
  // Token after TOKEN=, stopping at the closing quote or the next
  // assignment, even if the paste wrapped it over lines/spaces.
  let m = squashed.match(/UPSTASH_REDIS_REST_TOKEN="?([A-Za-z0-9._\-+/=]+?)(?:"|UPSTASH_REDIS_REST_|$)/i);
  let v = m ? m[1] : '';
  if (!v) {
    m = squashed.match(/Bearer([A-Za-z0-9._\-+/=]{20,})/i);
    v = m ? m[1] : '';
  }
  v = v.replace(/^["'`]+/, '').replace(/["'`,;]+$/, '');
  return /^[A-Za-z0-9._\-+/=]{20,}$/.test(v) ? v : '';
}
function cleanBareToken(raw) {
  const v = squashPaste(raw).replace(/^Bearer/i, '')
    .replace(/^["'`]+/, '').replace(/["'`,;]+$/, '');
  if (/UPSTASH_REDIS_REST_|https?:\/\//i.test(v)) return '';
  return /^[A-Za-z0-9._\-+/=]{20,}$/.test(v) ? v : '';
}
const rawUpstashUrl = process.env.UPSTASH_REDIS_REST_URL || '';
const rawUpstashToken = process.env.UPSTASH_REDIS_REST_TOKEN || '';
const combinedUpstashPaste = rawUpstashUrl + '\n' + rawUpstashToken;
let UPSTASH_URL = extractUpstashUrl(combinedUpstashPaste);
let UPSTASH_TOKEN = extractUpstashToken(combinedUpstashPaste)
  || cleanBareToken(rawUpstashToken) || cleanBareToken(rawUpstashUrl);
function redactSecrets(text) {
  let t = String(text == null ? '' : text);
  if (UPSTASH_TOKEN) t = t.split(UPSTASH_TOKEN).join('[redacted]');
  // Any long token-like run (e.g. glued into a hostname in a DNS error).
  t = t.replace(/[A-Za-z0-9._\-+/=]{32,}/g, '[redacted]');
  return t;
}
const DATA_KEY = String(process.env.DATA_KEY || 'noor-alsahab:db:v1').trim();
/* Mutable: a failed remote load turns this off for the life of the
 * process, so local fallback data can never overwrite the remote DB. */
let REMOTE_STORAGE = !!(UPSTASH_URL && UPSTASH_TOKEN);
const WA_VERIFY_TOKEN = String(process.env.WA_VERIFY_TOKEN || '').trim();
const SHOP_NAME = process.env.SHOP_NAME || 'مغاسل نور السحاب';
const MAX_BODY = 10 * 1024 * 1024; // full main-app backup incl. images // photo + voice notes (base64, size-checked per field)

function normalizeDb(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  d.config = d.config || null;
  d.configVersion = d.configVersion || 0;
  d.customers = (d.customers && typeof d.customers === 'object' && !Array.isArray(d.customers)) ? d.customers : {};
  d.orders = Array.isArray(d.orders) ? d.orders : [];
  d.messages = Array.isArray(d.messages) ? d.messages : [];
  d.chatMessages = Array.isArray(d.chatMessages) ? d.chatMessages : [];
  d.driverLocations = (d.driverLocations && typeof d.driverLocations === 'object') ? d.driverLocations : {};
  d.verifications = Array.isArray(d.verifications) ? d.verifications : [];
  d.seq = d.seq || 1; d.bagSeq = d.bagSeq || 25;
  d.mainBackup = (d.mainBackup && typeof d.mainBackup === 'object') ? d.mainBackup : null;
  d.mainBackupArchive = Array.isArray(d.mainBackupArchive) ? d.mainBackupArchive : [];
  return d;
}
function emptyDb() {
  return { config: null, configVersion: 0, customers: {}, orders: [], messages: [], chatMessages: [], driverLocations: {}, verifications: [], seq: 1, bagSeq: 25, mainBackup: null, mainBackupArchive: [] };
}
function load() {
  try {
    const d = normalizeDb(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')));
    if (d) return d;
  } catch (e) { /* first run */ }
  return emptyDb();
}
let db = load();
let remoteReady = !REMOTE_STORAGE;
let remoteLastOkAt = '';
let remoteLastError = '';

function upstashCommand(command) {
  return new Promise((resolve, reject) => {
    let target;
    try { target = new URL(UPSTASH_URL); } catch (e) { return reject(e); }
    const body = JSON.stringify(command);
    const lib = target.protocol === 'http:' ? http : https;
    const req = lib.request({
      protocol: target.protocol, hostname: target.hostname,
      port: target.port || (target.protocol === 'http:' ? 80 : 443),
      path: target.pathname === '/' ? '/' : target.pathname,
      method: 'POST', timeout: 15000,
      headers: {
        Authorization: 'Bearer ' + UPSTASH_TOKEN,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body)
      }
    }, res => {
      const chunks = [];
      res.on('data', ch => chunks.push(ch));
      res.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { /* handled below */ }
        if (res.statusCode < 200 || res.statusCode >= 300 || !parsed || parsed.error) {
          return reject(new Error('remote storage HTTP ' + res.statusCode + (parsed && parsed.error ? ': ' + parsed.error : '')));
        }
        resolve(parsed.result);
      });
    });
    req.on('timeout', () => req.destroy(new Error('remote storage timeout')));
    req.on('error', reject);
    req.end(body);
  });
}

let remoteWriteInFlight = false;
let remoteWriteQueued = false;
async function flushRemote() {
  if (!REMOTE_STORAGE || remoteWriteInFlight) return;
  remoteWriteInFlight = true;
  remoteWriteQueued = false;
  try {
    await upstashCommand(['SET', DATA_KEY, JSON.stringify(db)]);
    remoteReady = true;
    remoteLastOkAt = new Date().toISOString();
    remoteLastError = '';
  } catch (e) {
    remoteReady = false;
    remoteLastError = redactSecrets(e.message);
    console.error('remote save failed:', e.message);
  } finally {
    remoteWriteInFlight = false;
    if (remoteWriteQueued) setTimeout(flushRemote, 250);
  }
}
function queueRemoteSave() {
  if (!REMOTE_STORAGE) return;
  if (remoteWriteInFlight) { remoteWriteQueued = true; return; }
  flushRemote();
}
async function loadRemote() {
  if (!REMOTE_STORAGE) return;
  const raw = await upstashCommand(['GET', DATA_KEY]);
  if (raw) {
    const remoteDb = normalizeDb(JSON.parse(raw));
    if (!remoteDb) throw new Error('remote storage contains invalid database JSON');
    db = remoteDb;
    remoteReady = true;
    remoteLastOkAt = new Date().toISOString();
    console.log('Loaded persistent database from remote storage.');
    return;
  }
  // First run with remote storage: seed it from the local file if one exists.
  await upstashCommand(['SET', DATA_KEY, JSON.stringify(db)]);
  remoteReady = true;
  remoteLastOkAt = new Date().toISOString();
  console.log('Initialized persistent remote storage.');
}

function writeLocal() {
  try {
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
    fs.renameSync(tmp, DATA_FILE);
  } catch (e) { console.error('local save failed:', e.message); }
}
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { writeLocal(); queueRemoteSave(); }, 1000);
}
function saveNow() {
  clearTimeout(saveTimer);
  writeLocal();
  queueRemoteSave();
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
function freshDriverLocation(){ const list=Object.values(db.driverLocations||{}).filter(l=>l&&l.sharing&&l.lat&&l.lng); list.sort((a,b)=>String(b.ts).localeCompare(String(a.ts))); const l=list[0]; if(!l) return null; if(Date.now()-Date.parse(l.ts)>10*60*1000) return null; return {lat:l.lat,lng:l.lng,ts:l.ts,driverName:l.driverName||'',sharing:true}; }
function withDriverLocation(orders){ const fresh=freshDriverLocation(); return orders.map(o=>{ const c=Object.assign({},o); const active=!['تم التسليم','ملغي'].includes(c.status)&&c.trackingStage!=='تم التسليم'; if(active&&fresh&&(!c.driverLocation||!c.driverLocation.sharing||String(fresh.ts)>String(c.driverLocation.ts||''))) c.driverLocation=fresh; return c; }); }

/* ---------- customer <-> driver chat (tied to an order) ---------- */
function chatOrderFor(phone, orderId) {
  if (orderId) return db.orders.find(o => o.id === orderId && o.phone === phone) || null;
  const mine = db.orders.filter(o => o.phone === phone);
  const active = mine.filter(o => !['تم التسليم','ملغي'].includes(o.status) && o.trackingStage !== 'تم التسليم');
  return active[active.length - 1] || mine[mine.length - 1] || null;
}
function addChatMessage(phone, customerName, order, from, senderName, text) {
  const m = { id: id('chat'), phone, customerName: str(customerName, 80),
    orderId: order ? order.id : '', orderNo: order ? (order.no || '') : '',
    from, senderName: str(senderName, 80), text: str(text, 1000).trim(),
    ts: new Date().toISOString(), readByCustomer: from === 'customer', readByAdmin: from === 'driver' };
  db.chatMessages.push(m);
  if (db.chatMessages.length > 5000) db.chatMessages = db.chatMessages.slice(-5000);
  saveNow();
  return m;
}
function chatThreads() {
  const map = {};
  (db.chatMessages || []).forEach(m => {
    const k = m.phone + '|' + (m.orderId || '');
    if (!map[k]) map[k] = { phone: m.phone, customerName: m.customerName || '', orderId: m.orderId || '',
      orderNo: m.orderNo || '', unread: 0, lastTs: m.ts, lastText: m.text };
    const t = map[k];
    if (m.customerName) t.customerName = m.customerName;
    if (m.from === 'customer' && !m.readByAdmin) t.unread++;
    t.lastTs = m.ts; t.lastText = m.text;
  });
  return Object.values(map).sort((a, b) => String(b.lastTs).localeCompare(String(a.lastTs)));
}

function publicCustomer(c) {
  return {
    phone: c.phone, name: c.name || '', code: c.code || '',
    verified: !!c.verified, verifiedAt: c.verifiedAt || null,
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


/* ---------- one-time reverse WhatsApp verification (free, manual) ---------- */
const VERIFY_TTL_MS = 30 * 60 * 1000;
function pruneVerifications() {
  const now = Date.now();
  (db.verifications || []).forEach(v => {
    if (v.status === 'pending' && v.expiresAt && new Date(v.expiresAt).getTime() <= now) {
      v.status = 'expired'; v.updatedAt = new Date(now).toISOString();
    }
  });
  if ((db.verifications || []).length > 1000) db.verifications = db.verifications.slice(-1000);
}
function publicVerification(v, withToken) {
  if (!v) return null;
  const out = {
    id: v.id, phone: v.phone, name: v.name || '', code: v.code,
    status: v.status, sent: !!v.sentAt, sentAt: v.sentAt || null,
    createdAt: v.createdAt, expiresAt: v.expiresAt, updatedAt: v.updatedAt || v.createdAt,
    approvedAt: v.approvedAt || null, rejectedAt: v.rejectedAt || null
  };
  if (withToken) out.token = v.token;
  return out;
}
function latestVerification(phone) {
  pruneVerifications();
  const list = (db.verifications || []).filter(v => v.phone === phone);
  return list.length ? list[list.length - 1] : null;
}
function verificationStatusPayload(phone, token, code) {
  const c = db.customers[phone];
  if (c && c.verified) return { ok: true, verified: true, status: 'approved', customer: publicCustomer(c) };
  const v = latestVerification(phone);
  if (!v) return { ok: true, verified: false, status: 'none' };
  // Status needs the per-request token (or the 6-digit code) so a bare
  // phone number cannot be used to probe someone else's request.
  const tokenOk = token && v.token && timingEq(token, v.token);
  const codeOk = code && String(code) === String(v.code);
  if (!tokenOk && !codeOk) return { ok: true, verified: false, status: 'unverified' };
  return { ok: true, verified: false, status: v.status, verification: publicVerification(v, false) };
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
    'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Admin-Key,X-Phone',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}
function sendVersion(req, res, obj) {
  const body = JSON.stringify(obj);
  const etag = '"' + require('crypto').createHash('sha1').update(body).digest('hex') + '"';
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Admin-Key,X-Phone',
    'Cache-Control': 'public, max-age=30, stale-while-revalidate=120',
    'ETag': etag
  };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
  res.writeHead(200, headers);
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
function getOrCreateCustomer(phone, name, code) {
  let c = db.customers[phone];
  if (!c) {
    c = db.customers[phone] = {
      phone, name: str(name, 80), code: str(code, 30),
      verified: false, verifiedAt: null, points: 0, lifetimePoints: 0, bonusGiven: false, pointsHistory: [],
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
  }
  return c;
}
function customerAuth(req, body) {
  // Phone number only — no PIN / verification code (removed at owner request).
  // Any pin sent by old app versions is ignored.
  const phone = normPhone(req.headers['x-phone'] || (body && body.phone) || '');
  if (!validPhone(phone)) return null;
  return getOrCreateCustomer(phone, body && body.name, body && body.code);
}

const ORDER_STATUSES = ['بانتظار تأكيد المغسلة', 'استلم السائق', 'بانتظار تأكيد العدد', 'تم التعديل من الزبون', 'جديد', 'قيد الغسيل', 'انتهى الغسيل', 'قيد الكوي', 'انتهى الكوي', 'جاهز', 'في الطريق للتوصيل', 'تم التسليم', 'ملغي'];
/* Tracking accuracy: each stage is recorded only when that actual action
 * happens in the main/driver app, with its own timestamp. Accepting an
 * order is 'تم تأكيد الطلب' only — never driver-on-the-way / received /
 * arrived-at-laundry. Legacy 'استلمت المغسلة' from old main versions is
 * normalised in the PATCH handler below. */
const TRACKING_STAGES = ['تم استلام طلبك', 'تم تأكيد الطلب', 'المندوب في الطريق إليك',
  'استلمنا قطعك', 'وصلت للمغسلة', 'قيد الغسيل', 'انتهى الغسيل', 'قيد الكوي', 'انتهى الكوي',
  'جاهز', 'في الطريق للتوصيل', 'تم التسليم', 'استلمت المغسلة'];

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


/* ---------- fast photo + QR bag system ---------- */
function cleanLines(lines) {
  return (Array.isArray(lines) ? lines.slice(0, 100) : []).map(l => ({
    piece: str(l.piece || l.type, 80), img: str(l.img, 40),
    service: str(l.service || 'normal', 30),
    qty: Math.max(0, Math.min(999, Math.round(num(l.qty, 1)))),
    price: Math.max(0, num(l.price))
  })).filter(l => l.piece && l.qty > 0);
}
function linesTotal(lines) { return Math.round(lines.reduce((s, l) => s + l.qty * l.price, 0) * 100) / 100; }
function validPhoto(v) {
  if (!v) return '';
  const s = String(v);
  if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) return null;
  if (s.length > 1600000) return null;
  return s;
}
function validVoice(v) {
  if (!v) return '';
  const s = String(v);
  if (!/^data:audio\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(s)) return null;
  if (s.length > 1200000) return null;
  return s;
}
function escHtml(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
function confirmUrl(req, order) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  const proto = req.headers['x-forwarded-proto'] || 'https';
  return (host ? proto + '://' + host : '') + '/confirm/' + order.confirmToken;
}
function applyConfirmation(order, action, linesIn, voiceIn) {
  const voice = validVoice(voiceIn);
  if (voice === null) return { error: 'الملف الصوتي كبير أو غير صالح' };
  order.confirmation = order.confirmation || {};
  if (voice) { order.confirmation.voiceNote = voice; order.confirmation.voiceAt = new Date().toISOString(); }
  if (action === 'voice') {
    order.confirmation.voiceOnly = true;
    order.updatedAt = new Date().toISOString();
    return { ok: true };
  }
  if (action === 'edit') {
    const lines = cleanLines(linesIn);
    if (!lines.length) return { error: 'التعديل بدون قطع' };
    order.lines = lines;
    order.subtotal = linesTotal(lines);
    order.total = Math.max(0, Math.round((order.subtotal + num(order.fee) - num(order.discount)) * 100) / 100);
    order.confirmation.status = 'edited';
    order.confirmation.editedLines = lines;
    order.confirmation.pieces = lines.reduce((x, l) => x + l.qty, 0);
    if (order.status === 'بانتظار تأكيد العدد' || order.source === 'driver-pickup') {
      order.status = 'تم التعديل من الزبون'; // tracking stage unchanged: confirmation is not a movement
    }
  } else {
    order.confirmation.status = 'confirmed';
    if (order.status === 'بانتظار تأكيد العدد' || order.source === 'driver-pickup') {
      order.status = 'جديد'; // tracking stage unchanged: confirmation is not a movement
    }
  }
  order.confirmation.respondedAt = new Date().toISOString();
  order.statusHistory = order.statusHistory || [];
  order.statusHistory.push({ status: order.status, trackingStage: order.trackingStage, ts: order.confirmation.respondedAt });
  order.updatedAt = order.confirmation.respondedAt;
  return { ok: true };
}
function confirmPageHtml(order) {
  const conf = order.confirmation || {};
  const lines = order.lines || [];
  const pieces = lines.reduce((s, l) => s + (+l.qty || 0), 0);
  const done = conf.status === 'confirmed' || conf.status === 'edited';
  const rows = lines.map((l, i) =>
    '<div class="row"><span>' + escHtml(l.piece) + '</span>' +
    '<span class="qty"><button onclick="chg(' + i + ',-1)">−</button><b id="q' + i + '">' + (+l.qty || 0) + '</b>' +
    '<button onclick="chg(' + i + ',1)">+</button></span>' +
    '<span>' + ((+l.qty || 0) * (+l.price || 0)) + ' ر.س</span></div>').join('');
  return '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>تأكيد طلبك — ' + escHtml(SHOP_NAME) + '</title><style>' +
    'body{font-family:system-ui,Tahoma,sans-serif;background:#eef6ff;margin:0;padding:16px;color:#123}' +
    '.card{max-width:520px;margin:auto;background:#fff;border-radius:20px;padding:18px;box-shadow:0 8px 30px rgba(0,60,120,.15)}' +
    'h1{font-size:22px;margin:4px 0}img{width:100%;border-radius:16px;margin:10px 0}' +
    '.row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 0;border-bottom:1px solid #e5edf5;font-size:17px}' +
    '.qty button{width:38px;height:38px;font-size:20px;border-radius:10px;border:1px solid #bcd;background:#f2f8ff}' +
    '.qty b{display:inline-block;min-width:30px;text-align:center}' +
    '.big{display:flex;gap:10px;margin-top:16px}.big button{flex:1;padding:16px;font-size:19px;font-weight:800;border:0;border-radius:14px}' +
    '.ok{background:#16a34a;color:#fff}.edit{background:#f59e0b;color:#fff}' +
    '.total{font-size:20px;font-weight:900;text-align:center;margin:14px 0}.msg{text-align:center;font-weight:700;margin-top:12px}' +
    '</style></head><body><div class="card"><h1>🧺 ' + escHtml(SHOP_NAME) + '</h1>' +
    '<div>طلبك <b>#' + escHtml(order.no) + '</b>' + (order.bagCode ? ' • كيس <b>' + escHtml(order.bagCode) + '</b>' : '') + '</div>' +
    (order.photo ? '<img src="' + order.photo + '" alt="صورة ملابسك">' : '') +
    (lines.length
      ? '<div class="total">' + pieces + ' قطعة = ' + escHtml(order.total) + ' ر.س</div>' + rows +
        (done
          ? '<div class="msg">✅ تم استلام ' + (conf.status === 'edited' ? 'تعديلك' : 'تأكيدك') + '، شكراً لك</div>'
          : '<div class="big"><button class="ok" onclick="send(\'confirm\')">تأكيد ✅</button>' +
            '<button class="edit" onclick="send(\'edit\')">تعديل ✏️</button></div>' +
            '<div class="msg" id="msg">إذا العدد صحيح اضغط تأكيد، وإذا فيه غلط عدّل الأعداد ثم اضغط تعديل</div>')
      : '<div class="msg">📦 استلمنا كيسك، بنعدّ الملابس في المغسلة ونرسل لك العدد بعد قليل</div>') +
    '</div><script>var lines=' + JSON.stringify(lines).replace(/</g, '\\u003c') + ';' +
    'function chg(i,d){lines[i].qty=Math.max(0,(+lines[i].qty||0)+d);document.getElementById("q"+i).textContent=lines[i].qty}' +
    'function send(a){document.getElementById("msg").textContent="جارٍ الإرسال…";' +
    'fetch(location.pathname.replace("/confirm/","/api/confirm/"),{method:"POST",headers:{"Content-Type":"application/json"},' +
    'body:JSON.stringify({action:a,lines:lines})}).then(function(r){return r.json()}).then(function(d){' +
    'document.getElementById("msg").textContent=d.ok?(a==="edit"?"✅ وصل تعديلك للمغسلة":"✅ تم تأكيد طلبك، شكراً لك"):(d.error||"صار خطأ، حاول مرة ثانية");' +
    'if(d.ok)setTimeout(function(){location.reload()},1200)}).catch(function(){' +
    'document.getElementById("msg").textContent="تعذر الاتصال، تأكد من الإنترنت وحاول مرة ثانية"})}' +
    '</' + 'script></body></html>';
}


/* ---------- public download page + customer app ---------- */
let APP_DATA=null; try{ APP_DATA=require('./app-data.js'); }catch(e){}
let MAIN_DATA=null; try{ MAIN_DATA=require('./main-data.js'); }catch(e){}
let OTA_DATA=null; try{ OTA_DATA=require('./ota-data.js'); }catch(e){}
function mainPageHtml(){
  const v=MAIN_DATA?MAIN_DATA.version:'3.37';
  const mb=MAIN_DATA?(MAIN_DATA.size/1048576).toFixed(1):'1.1';
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>مغاسل نور السحاب — تحميل البرنامج الرئيسي</title>
<style>body{margin:0;font-family:system-ui,Tahoma,sans-serif;background:linear-gradient(180deg,#0B6FB8,#073B63);color:#123;min-height:100vh}
.wrap{max-width:520px;margin:0 auto;padding:28px 18px 40px}.card{background:#fff;border-radius:24px;padding:28px 22px;text-align:center;box-shadow:0 12px 40px rgba(0,0,0,.35)}
h1{margin:6px 0 2px;font-size:30px;color:#0B6FB8}.sub{color:#567;margin:0 0 14px}
.logo{font-size:64px}.btn{display:block;background:#16a34a;color:#fff;font-size:24px;font-weight:800;text-decoration:none;padding:18px;border-radius:16px;margin:18px 0 8px}
.meta{color:#789;font-size:14px}.feat{text-align:right;line-height:2;font-size:17px;margin:16px 4px}
.steps{text-align:right;background:#f0f7ff;border-radius:14px;padding:14px 18px;line-height:1.9;font-size:15px}</style></head>
<body><div class="wrap"><div class="card">
<div class="logo">🧺</div><h1>مغاسل نور السحاب</h1>
<p class="sub">البرنامج الرئيسي — للمدير والموظفين والسائقين</p>
<a class="btn" href="/download/main.apk">⬇️ تحميل البرنامج الرئيسي مجاناً</a>
<div class="meta">نسخة ${v} • الحجم ${mb} ميجا • أندرويد</div>
<div class="feat">
🧾 فواتير وعمليات وحسابات واشتراكات<br>
🧺 تعديل وإضافة الأصناف والأسعار<br>
🗺️ تتبع مباشر لايف للموصلين<br>
🤖 ذكاء اصطناعي وصوت وعدّ ملابس بالصورة<br>
👥 اسم مستخدم وكلمة سر للموظفين والسائقين<br>
✅ اعتماد تأكيد أرقام الزباين الجدد من الطلبات الواردة
</div>
<div class="steps"><b>طريقة التثبيت:</b><br>
1) اضغط زر التحميل فوق<br>
2) افتح الملف بعد ما ينزل واضغط «تثبيت»<br>
3) إذا طلع تحذير: اضغط «مزيد من التفاصيل» ثم «التثبيت على أي حال»<br>
4) يتثبّت تحديثاً على النسخة الحالية وبياناتك تبقى</div>
</div></div></body></html>`;
}
let PWA=null,PWA_ASSETS=null; try{ PWA=require('./pwa-app.js'); PWA_ASSETS=require('./pwa-assets.js'); }catch(e){}
let CALL=null; try{ CALL=require('./call-app.js'); }catch(e){ console.error('call-app load failed', e.message); }
let RESTAURANT=null; try{ RESTAURANT=require('./restaurant-app.js'); }catch(e){ console.error('restaurant-app load failed', e.message); }
let GAME=null; try{ GAME=require('./game-app.js'); }catch(e){ console.error('game-app load failed', e.message); }
function downloadPageHtml(){
  const v=APP_DATA?APP_DATA.version:'1.29';
  const mb=APP_DATA?(APP_DATA.size/1048576).toFixed(1):'1.0';
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>مغاسل نور السحاب — تحميل برنامج الزباين</title>
<style>body{margin:0;font-family:system-ui,Tahoma,sans-serif;background:linear-gradient(180deg,#0B6FB8,#073B63);color:#123;min-height:100vh}
.wrap{max-width:520px;margin:0 auto;padding:28px 18px 40px}.card{background:#fff;border-radius:24px;padding:28px 22px;text-align:center;box-shadow:0 12px 40px rgba(0,0,0,.35)}
h1{margin:6px 0 2px;font-size:30px;color:#0B6FB8}.sub{color:#567;margin:0 0 14px}
.logo{font-size:64px}.btn{display:block;background:#16a34a;color:#fff;font-size:24px;font-weight:800;text-decoration:none;padding:18px;border-radius:16px;margin:18px 0 8px}
.meta{color:#789;font-size:14px}.feat{text-align:right;line-height:2;font-size:17px;margin:16px 4px}
.steps{text-align:right;background:#f0f7ff;border-radius:14px;padding:14px 18px;line-height:1.9;font-size:15px}
.wa{display:block;margin-top:14px;background:#25D366;color:#fff;font-weight:700;text-decoration:none;padding:13px;border-radius:14px;font-size:18px}</style></head>
<body><div class="wrap"><div class="card">
<div class="logo">🧺</div><h1>مغاسل نور السحاب</h1>
<p class="sub">برنامج الزباين — اطلب غسيلك من جوالك</p>
<a class="btn" href="/download/noor-alsahab-customer.apk">🤖 تحميل للأندرويد مجاناً</a>
<a class="btn" style="background:#111827" href="/app">🍎 فتح برنامج الآيفون</a>
<div class="meta">نسخة ${v} • الحجم ${mb} ميجا • أندرويد — والآيفون يفتح من المتصفح ويثبّت على الشاشة الرئيسية ويتحدث تلقائياً لأحدث نسخة بدون تحميل</div>
<div class="feat">
🚚 استلام وتوصيل من باب البيت<br>
🎙️ اطلب بصوتك والذكاء يرد عليك صوت<br>
👕 تتبع ملابسك مرحلة مرحلة ووين وصل الموصل<br>
⭐ نقاط ولاء: غسيل بـ100 ريال يجمع رصيد 10 ريال<br>
📍 موقع بيتك يتحدد تلقائياً أول ما تدخل<br>
✅ تأكيد رقمك واتساب مرة واحدة بس، وبعدها تطلب على طول
</div>
<div class="steps"><b>طريقة التثبيت:</b><br>
1) اضغط زر التحميل فوق<br>
2) افتح الملف بعد ما ينزل واضغط «تثبيت»<br>
3) إذا طلع تحذير: اضغط «مزيد من التفاصيل» ثم «التثبيت على أي حال»<br>
4) افتح البرنامج واكتب اسمك ورقم جوالك، وأكّد رقمك برسالة واتساب مرة واحدة بس — وبعد اعتماد المغسلة تطلب على طول</div>
<a class="wa" href="https://wa.me/966509443390">💬 تواصل واتساب مع المغسلة</a>
</div></div></body></html>`;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = url.pathname.replace(/\/+$/, '') || '/';
    const ip = req.socket.remoteAddress || 'unknown';
    if (req.method === 'OPTIONS') return send(res, 204, {});
    if (CALL && (p === '/call' || p.startsWith('/call/'))) return CALL.handle(req, res, url);
    if (RESTAURANT && (p === '/restaurant' || p.startsWith('/restaurant/'))) return RESTAURANT.handle(req, res, url);
    if (GAME && (p === '/game' || p.startsWith('/game/'))) return GAME.handle(req, res, url);
    if (rateLimited(ip)) return send(res, 429, { ok: false, error: 'طلبات كثيرة، حاول بعد قليل' });


    /* public download page + APK (free, no store) */
    if (p === '/download' && (req.method === 'GET' || req.method === 'HEAD')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' });
      return res.end(req.method === 'HEAD' ? '' : downloadPageHtml());
    }
    if (p === '/api/customer-version' && req.method === 'GET') {
      return sendVersion(req, res, { ok: true, app: 'customer', version: APP_DATA ? APP_DATA.version : null,
        versionCode: APP_DATA ? (APP_DATA.versionCode || null) : null,
        size: APP_DATA ? APP_DATA.size : null, sha256: APP_DATA ? APP_DATA.sha256 : null,
        downloadUrl: '/download/noor-alsahab-customer.apk', pageUrl: '/download',
        notes: APP_DATA ? (APP_DATA.notes || '') : '' });
    }
    if ((p === '/api/version' || p === '/api/main-version') && req.method === 'GET') {
      return sendVersion(req, res, { ok: true, app: 'main', version: MAIN_DATA ? MAIN_DATA.version : null,
        versionCode: MAIN_DATA ? (MAIN_DATA.versionCode || null) : null,
        size: MAIN_DATA ? MAIN_DATA.size : null, sha256: MAIN_DATA ? MAIN_DATA.sha256 : null,
        downloadUrl: '/download/main.apk', pageUrl: '/main',
        notes: MAIN_DATA ? (MAIN_DATA.notes || '') : '' });
    }
    /* OTA UI bundles: apps load latest interface on entry, cache offline */
    const otaMatch = p.match(/^\/ota\/(main|customer|restaurant-main|restaurant-menu|buffet-main|buffet-customer|yemen-game)\.(json|html)$/);
    if (otaMatch && (req.method === 'GET' || req.method === 'HEAD')) {
      const b = OTA_DATA && OTA_DATA[otaMatch[1]];
      if (!b) return send(res, 404, { ok: false, error: 'OTA غير متوفر' });
      if (otaMatch[2] === 'json') {
        return send(res, 200, { ok: true, app: otaMatch[1], otaVersion: b.otaVersion,
          size: b.size, sha256: b.sha256, notes: b.notes || '',
          bundleUrl: '/ota/' + otaMatch[1] + '.html' });
      }
      const buf = Buffer.from(b.parts.join(''), 'base64');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': buf.length, 'Cache-Control': 'no-cache' });
      return res.end(req.method === 'HEAD' ? '' : buf);
    }
    if ((p === '/main' || p === '/download/main') && (req.method === 'GET' || req.method === 'HEAD')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' });
      return res.end(req.method === 'HEAD' ? '' : mainPageHtml());
    }
    if ((p === '/download/main.apk' || p === '/main.apk') && (req.method === 'GET' || req.method === 'HEAD')) {
      if (!MAIN_DATA) return send(res, 404, { ok: false, error: 'البرنامج الرئيسي غير متوفر حالياً' });
      const buf = Buffer.from(MAIN_DATA.parts.join(''), 'base64');
      res.writeHead(200, { 'Content-Type': 'application/vnd.android.package-archive',
        'Content-Disposition': 'attachment; filename="noor-alsahab-main-v' + MAIN_DATA.version + '.apk"',
        'Content-Length': buf.length, 'Cache-Control': 'public, max-age=3600' });
      return res.end(req.method === 'HEAD' ? '' : buf);
    }
    /* iPhone PWA customer app */
    if (PWA && (req.method === 'GET' || req.method === 'HEAD')) {
      const head = req.method === 'HEAD';
      if (p === '/app') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
        return res.end(head ? '' : PWA.pwaHtml());
      }
      if (p === '/app/manifest.webmanifest') {
        res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
        return res.end(head ? '' : JSON.stringify(PWA.manifest));
      }
      if (p === '/app/sw.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/app' });
        return res.end(head ? '' : PWA.sw);
      }
      const iconMatch = p.match(/^\/app\/icon-(192|512)\.png$/);
      if (iconMatch && PWA_ASSETS && PWA_ASSETS.icons[iconMatch[1]]) {
        const buf = Buffer.from(PWA_ASSETS.icons[iconMatch[1]], 'base64');
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=86400' });
        return res.end(head ? '' : buf);
      }
      if (p === '/app/hero.jpg' && PWA_ASSETS) {
        const buf = Buffer.from(PWA_ASSETS.hero, 'base64');
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=86400' });
        return res.end(head ? '' : buf);
      }
      const imgMatch = p.match(/^\/app\/img\/([A-Za-z0-9_-]+)\.jpg$/);
      if (imgMatch && PWA_ASSETS) {
        const b64 = PWA_ASSETS.items[imgMatch[1]] || PWA_ASSETS.items.other;
        if (b64) {
          const buf = Buffer.from(b64, 'base64');
          res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=86400' });
          return res.end(head ? '' : buf);
        }
      }
    }
    if ((p === '/download/noor-alsahab-customer.apk' || p === '/download/app.apk') && (req.method === 'GET' || req.method === 'HEAD')) {
      if (!APP_DATA) return send(res, 404, { ok: false, error: 'البرنامج غير متوفر حالياً' });
      const buf = Buffer.from(APP_DATA.parts.join(''), 'base64');
      res.writeHead(200, { 'Content-Type': 'application/vnd.android.package-archive',
        'Content-Disposition': 'attachment; filename="noor-alsahab-customer-v' + APP_DATA.version + '.apk"',
        'Content-Length': buf.length, 'Cache-Control': 'public, max-age=3600' });
      return res.end(req.method === 'HEAD' ? '' : buf);
    }

    /* health / root */
    if (p === '/' || p === '/api/health') {
      return send(res, 200, {
        ok: true, service: 'noor-alsahab-sync', shop: SHOP_NAME,
        adminConfigured: !!ADMIN_KEY, configVersion: db.configVersion,
        persistentStorage: REMOTE_STORAGE, persistentReady: remoteReady,
        persistentLastOkAt: remoteLastOkAt || null,
        persistentError: remoteLastError || null,
        orders: db.orders.length, customers: Object.keys(db.customers).length,
        backupUpdatedAt: db.mainBackup ? db.mainBackup.updatedAt : null,
        backupOrders: db.mainBackup ? db.mainBackup.orders : 0,
        backupArchive: (db.mainBackupArchive || []).length,
        pendingVerifications: (db.verifications || []).filter(v => v.status === 'pending' && new Date(v.expiresAt).getTime() > Date.now()).length,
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


    /* customer confirmation link (no login, token per order) */
    const confirmPageMatch = p.match(/^\/confirm\/([A-Za-z0-9_-]{16,80})$/);
    if (confirmPageMatch && req.method === 'GET') {
      const order = db.orders.find(o => o.confirmToken && o.confirmToken === confirmPageMatch[1]);
      res.writeHead(order ? 200 : 404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(order ? confirmPageHtml(order)
        : '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><body style="font-family:system-ui;text-align:center;padding:40px"><h2>الرابط غير صالح أو انتهى</h2><p>تواصل مع المغسلة واتساب</p></body></html>');
    }

    const body = (req.method === 'GET') ? {} : await readBody(req);


    const confirmApiMatch = p.match(/^\/api\/confirm\/([A-Za-z0-9_-]{16,80})$/);
    if (confirmApiMatch && req.method === 'POST') {
      const order = db.orders.find(o => o.confirmToken && o.confirmToken === confirmApiMatch[1]);
      if (!order) return send(res, 404, { ok: false, error: 'الرابط غير صالح' });
      const r = applyConfirmation(order, body.action === 'edit' ? 'edit' : 'confirm', body.lines, body.voiceNote);
      if (r.error) return send(res, 400, { ok: false, error: r.error });
      saveNow();
      return send(res, 200, { ok: true, order });
    }


    /* ---------- one-time reverse WhatsApp verification ---------- */
    if (p === '/api/customer/verify/start' && req.method === 'POST') {
      const phone = normPhone(body.phone);
      const name = str(body.name, 80).trim();
      if (!validPhone(phone)) return send(res, 400, { ok: false, error: 'رقم جوال غير صحيح' });
      if (!name) return send(res, 400, { ok: false, error: 'اكتب اسمك أولاً' });
      const existing = db.customers[phone];
      if (existing && existing.verified) {
        return send(res, 200, { ok: true, verified: true, alreadyVerified: true, status: 'approved', customer: publicCustomer(existing) });
      }
      pruneVerifications();
      const now = Date.now();
      const pending = (db.verifications || []).filter(v => v.phone === phone && v.status === 'pending').pop();
      if (pending) {
        pending.name = name; pending.updatedAt = new Date(now).toISOString();
        const c0 = getOrCreateCustomer(phone, name, body.code);
        if (name) c0.name = name;
        saveNow();
        return send(res, 200, { ok: true, verified: false, reused: true, status: 'pending',
          code: pending.code, token: pending.token, expiresAt: pending.expiresAt,
          whatsapp: '966509443390', verification: publicVerification(pending, true) });
      }
      const recent = (db.verifications || []).filter(v => v.phone === phone && now - new Date(v.createdAt).getTime() < 3600000);
      if (recent.length >= 5) return send(res, 429, { ok: false, error: 'طلبت التأكيد مرات كثيرة — انتظر ساعة وحاول مرة ثانية، أو كلّم المغسلة واتساب' });
      const c = getOrCreateCustomer(phone, name, body.code);
      c.name = name;
      const v = {
        id: id('ver'), phone, name,
        code: String(crypto.randomInt(100000, 1000000)),
        token: crypto.randomBytes(24).toString('hex'),
        status: 'pending', sentAt: null,
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + VERIFY_TTL_MS).toISOString(),
        updatedAt: new Date(now).toISOString(), approvedAt: null, rejectedAt: null
      };
      db.verifications.push(v);
      pruneVerifications();
      saveNow();
      return send(res, 201, { ok: true, verified: false, status: 'pending',
        code: v.code, token: v.token, expiresAt: v.expiresAt,
        whatsapp: '966509443390', verification: publicVerification(v, true), customer: publicCustomer(c) });
    }
    if (p === '/api/customer/verify/status' && (req.method === 'GET' || req.method === 'POST')) {
      const phone = normPhone(url.searchParams.get('phone') || body.phone || req.headers['x-phone'] || '');
      if (!validPhone(phone)) return send(res, 400, { ok: false, error: 'رقم جوال غير صحيح' });
      const token = String(url.searchParams.get('token') || body.token || '');
      const code = String(url.searchParams.get('code') || body.code || '');
      return send(res, 200, verificationStatusPayload(phone, token, code));
    }
    if (p === '/api/customer/verify/sent' && req.method === 'POST') {
      const phone = normPhone(body.phone);
      if (!validPhone(phone)) return send(res, 400, { ok: false, error: 'رقم جوال غير صحيح' });
      const c = db.customers[phone];
      if (c && c.verified) return send(res, 200, { ok: true, verified: true, status: 'approved', customer: publicCustomer(c) });
      const v = latestVerification(phone);
      if (!v || v.status !== 'pending' || !timingEq(String(body.token || ''), v.token || '')) {
        return send(res, 404, { ok: false, error: 'طلب التأكيد غير موجود أو انتهى — اطلب كوداً جديداً' });
      }
      if (!v.sentAt) v.sentAt = new Date().toISOString();
      v.updatedAt = new Date().toISOString();
      saveNow();
      return send(res, 200, { ok: true, verified: false, status: 'pending', verification: publicVerification(v, false) });
    }

    /* ---------- customer register / identify (phone only, no PIN) ---------- */
    if (p === '/api/customer/auth' && req.method === 'POST') {
      const phone = normPhone(body.phone);
      if (!validPhone(phone)) return send(res, 400, { ok: false, error: 'رقم جوال غير صحيح' });
      const existed = !!db.customers[phone];
      const c = getOrCreateCustomer(phone, body.name, body.code);
      if (body.name && !c.name) c.name = str(body.name, 80);
      if (body.code && !c.code) c.code = str(body.code, 30);
      c.updatedAt = new Date().toISOString();
      save();
      return send(res, existed ? 200 : 201, { ok: true, created: !existed, customer: publicCustomer(c) });
    }

    /* ---------- customer endpoints ---------- */
    if (p.startsWith('/api/customer/')) {
      const c = customerAuth(req, body);
      if (!c) return send(res, 401, { ok: false, error: 'اكتب رقم جوالك أولاً' });

      if (p === '/api/customer/me' && req.method === 'GET') {
        const orders = withDriverLocation(db.orders.filter(o => o.phone === c.phone).slice(-50).reverse());
        return send(res, 200, { ok: true, customer: publicCustomer(c), orders });
      }
      if (p === '/api/customer/orders' && req.method === 'GET') {
        const orders = withDriverLocation(db.orders.filter(o => o.phone === c.phone).slice(-50).reverse());
        return send(res, 200, { ok: true, orders });
      }
      if (p === '/api/customer/orders' && req.method === 'POST') {
        if (!c.verified) return send(res, 403, { ok: false, verified: false, code: 'verification_required',
          error: 'أكّد رقم جوالك واتساب مرة واحدة أولاً، وبعد اعتماد المغسلة تقدر ترسل طلبك على طول' });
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
          status: 'بانتظار تأكيد المغسلة', trackingStage: '', estimatedReadyAt: '', managerNote: '',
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


      /* ---- مراسلة السائق: محادثة الزبون مع السائق على طلبه ---- */
      if (p === '/api/customer/chat' && req.method === 'GET') {
        const order = chatOrderFor(c.phone, str(url.searchParams.get('orderId'), 80));
        const msgs = (db.chatMessages || []).filter(m => m.phone === c.phone &&
          (!order || (m.orderId || '') === order.id)).slice(-200);
        return send(res, 200, { ok: true, orderId: order ? order.id : '', orderNo: order ? order.no : '',
          messages: msgs, unread: msgs.filter(m => m.from === 'driver' && !m.readByCustomer).length });
      }
      if (p === '/api/customer/chat' && req.method === 'POST') {
        const text = str(body.text, 1000).trim();
        if (!text) return send(res, 400, { ok: false, error: 'اكتب رسالة أولاً' });
        const order = chatOrderFor(c.phone, str(body.orderId, 80));
        if (!order) return send(res, 400, { ok: false, error: 'المراسلة تفتح بعد ما ترسل طلبك' });
        const recent = (db.chatMessages || []).filter(m => m.phone === c.phone && m.from === 'customer' &&
          Date.now() - Date.parse(m.ts) < 60000);
        if (recent.length >= 20) return send(res, 429, { ok: false, error: 'رسائل كثيرة بسرعة — انتظر دقيقة' });
        const m = addChatMessage(c.phone, c.name || body.name, order, 'customer', c.name || '', text);
        return send(res, 201, { ok: true, message: m });
      }
      if (p === '/api/customer/chat/read' && req.method === 'POST') {
        const oid = str(body.orderId, 80);
        (db.chatMessages || []).forEach(m => { if (m.phone === c.phone && m.from === 'driver' &&
          (!oid || (m.orderId || '') === oid)) m.readByCustomer = true; });
        saveNow();
        return send(res, 200, { ok: true });
      }

      const custConfirmMatch = p.match(/^\/api\/customer\/orders\/([\w-]+)\/confirm$/);
      if (custConfirmMatch && req.method === 'POST') {
        const order = db.orders.find(o => o.id === custConfirmMatch[1] && o.phone === c.phone);
        if (!order) return send(res, 404, { ok: false, error: 'الطلب غير موجود' });
        const action = ['confirm', 'edit', 'voice'].includes(body.action) ? body.action : 'confirm';
        const r = applyConfirmation(order, action, body.lines, body.voiceNote);
        if (r.error) return send(res, 400, { ok: false, error: r.error });
        saveNow();
        return send(res, 200, { ok: true, order });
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

      /* ---- lifetime backup of the whole main-app data (never deleted) ----
       * The main app auto-uploads its full local data after changes.
       * Latest backup + daily archive snapshots live in the persistent
       * (Upstash) database. An empty/shrunk upload never overwrites a
       * fuller backup, so a fresh/reset phone cannot wipe the lifetime
       * copy. Secrets are stripped by the app before upload. */
      if (p === '/api/admin/backup' && req.method === 'POST') {
        const data = body.data;
        if (!data || typeof data !== 'object' || !Array.isArray(data.orders)) {
          return send(res, 400, { ok: false, error: 'بيانات النسخة الاحتياطية غير صحيحة' });
        }
        const prev = db.mainBackup;
        const prevOrders = prev ? (prev.orders || 0) : 0;
        // Block a fresh/reset phone wiping the lifetime copy, but allow a
        // normal small shrink (deleting a test order) when numbering has
        // clearly progressed or a new invoice epoch started.
        const progressed = (+data.seq || 1) >= ((prev && prev.seq) || 1)
          || (+data.invoiceEpoch || 1) > ((prev && prev.epoch) || 1);
        if (prev && data.orders.length < prevOrders && !progressed && !body.force) {
          return send(res, 409, { ok: false, error: 'النسخة الجديدة أصغر من المحفوظة — ما استبدلتها حمايةً لبياناتك', backupOrders: prevOrders, updatedAt: prev.updatedAt });
        }
        const raw = JSON.stringify(data);
        const hash = crypto.createHash('sha256').update(raw).digest('hex');
        if (prev && prev.hash === hash) {
          return send(res, 200, { ok: true, unchanged: true, updatedAt: prev.updatedAt, orders: prev.orders, archive: db.mainBackupArchive.length });
        }
        const now = new Date();
        if (prev && prev.data) {
          const lastArch = db.mainBackupArchive[db.mainBackupArchive.length - 1];
          const dayChanged = String(prev.updatedAt || '').slice(0, 10) !== now.toISOString().slice(0, 10);
          if (body.archiveNow || dayChanged || !lastArch) {
            db.mainBackupArchive.push({ archivedAt: now.toISOString(), updatedAt: prev.updatedAt, hash: prev.hash, size: prev.size, orders: prev.orders, data: prev.data });
            if (db.mainBackupArchive.length > 90) db.mainBackupArchive = db.mainBackupArchive.slice(-90);
          }
        }
        db.mainBackup = { updatedAt: now.toISOString(), hash, size: Buffer.byteLength(raw), orders: data.orders.length, seq: +data.seq || 1, epoch: +data.invoiceEpoch || 1, device: str(body.device, 80), data };
        saveNow();
        return send(res, 200, { ok: true, updatedAt: db.mainBackup.updatedAt, orders: db.mainBackup.orders, size: db.mainBackup.size, archive: db.mainBackupArchive.length, persistentStorage: REMOTE_STORAGE });
      }
      if (p === '/api/admin/backup' && req.method === 'GET') {
        const meta = b => b ? { updatedAt: b.updatedAt, hash: b.hash, size: b.size, orders: b.orders, archivedAt: b.archivedAt || null } : null;
        if (url.searchParams.get('meta') === '1') {
          return send(res, 200, { ok: true, backup: meta(db.mainBackup), archive: db.mainBackupArchive.map(meta), persistentStorage: REMOTE_STORAGE });
        }
        const ai = url.searchParams.get('archive');
        const src = ai != null ? db.mainBackupArchive[+ai] : db.mainBackup;
        if (!src || !src.data) return send(res, 404, { ok: false, error: 'ما فيه نسخة احتياطية محفوظة على السيرفر بعد' });
        return send(res, 200, { ok: true, backup: meta(src), data: src.data });
      }

      if (p === '/api/admin/pickups' && req.method === 'GET') {
        const list = db.orders.filter(o => o.bagCode || o.source === 'driver-pickup' || o.source === 'order-confirm' || (o.confirmation && o.confirmation.status))
          .slice(-200).reverse();
        return send(res, 200, { ok: true, pickups: list });
      }
      if (p === '/api/admin/pickups' && req.method === 'POST') {
        const phone = normPhone(body.phone);
        if (!validPhone(phone)) return send(res, 400, { ok: false, error: 'رقم جوال العميل غير صحيح' });
        const photo = validPhoto(body.photo);
        if (photo === null) return send(res, 400, { ok: false, error: 'الصورة كبيرة أو غير صالحة — صوّر من جديد' });
        let bagCode = str(body.bagCode, 30).trim().toUpperCase();
        if (!bagCode) { do { bagCode = 'A-' + (db.bagSeq++); } while (db.orders.some(o => o.bagCode === bagCode && o.status !== 'تم التسليم' && o.status !== 'ملغي')); }
        const dup = db.orders.find(o => o.bagCode === bagCode && o.status !== 'تم التسليم' && o.status !== 'ملغي');
        if (dup && dup.id !== body.existingOrderId) return send(res, 409, { ok: false, error: 'الكيس ' + bagCode + ' مستخدم في طلب شغال — تأكد من الرقم', order: dup });
        const c = getOrCreateCustomer(phone, body.name, body.code);
        if (body.name) c.name = str(body.name, 80);
        let order = body.existingOrderId ? db.orders.find(o => o.id === body.existingOrderId) : null;
        if (!order) {
          order = {
            id: id('ord'), no: 'S' + (db.seq++), source: 'driver-pickup',
            phone, name: str(body.name || c.name, 80), code: str(body.code || c.code, 30),
            lines: [], subtotal: 0, fee: Math.max(0, num(body.fee)), totalBeforeDiscount: 0,
            redeemPoints: 0, discount: 0, total: 0,
            pickup: true, delivery: body.delivery !== false, expressDelivery: false,
            area: str(body.area, 60), address: str(body.address, 300),
            coords: str(body.coords, 60), locLink: str(body.locLink, 500),
            appt: '', notes: str(body.notes, 500),
            pointsEarned: 0, pointsBonus: 0, pointsCredited: false, redeemRefunded: false,
            createdAt: new Date().toISOString(), statusHistory: []
          };
          db.orders.push(order);
        }
        order.bagCode = bagCode;
        if (photo) order.photo = photo;
        order.driverName = str(body.driverName, 80);
        order.pickupAt = new Date().toISOString();
        order.status = 'استلم السائق';
        order.trackingStage = 'استلمنا قطعك'; // driver received at the door; not at the laundry yet
        if (!order.confirmToken) order.confirmToken = crypto.randomBytes(18).toString('hex');
        order.confirmation = order.confirmation || { status: 'waiting_count' };
        if (!order.confirmation.status) order.confirmation.status = 'waiting_count';
        order.statusHistory = order.statusHistory || [];
        order.statusHistory.push({ status: 'استلم السائق', trackingStage: 'استلمنا قطعك', ts: order.pickupAt });
        order.updatedAt = order.pickupAt;
        if (db.orders.length > 5000) db.orders = db.orders.slice(-5000);
        saveNow();
        return send(res, 201, { ok: true, order, confirmUrl: confirmUrl(req, order) });
      }
      if (p === '/api/admin/orders/confirm-count' && req.method === 'POST') {
        const phone = normPhone(body.phone);
        if (!validPhone(phone)) return send(res, 400, { ok: false, error: 'رقم جوال العميل غير صحيح' });
        const lines = cleanLines(body.lines);
        if (!lines.length) return send(res, 400, { ok: false, error: 'عدّ القطع أولاً' });
        const c = getOrCreateCustomer(phone, body.name, body.code);
        if (body.name) c.name = str(body.name, 80);
        let order = (body.existingOrderId && db.orders.find(o => o.id === body.existingOrderId)) ||
          (body.localOrderId && db.orders.find(o => o.localOrderId === str(body.localOrderId, 80))) || null;
        if (!order) {
          order = { id: id('ord'), no: str(body.orderNo, 30) || ('S' + (db.seq++)), source: 'order-confirm',
            phone, name: str(body.name || c.name, 80), code: str(body.code || c.code, 30),
            lines: [], fee: 0, redeemPoints: 0, discount: 0,
            pickup: false, delivery: false, expressDelivery: false, area: '', address: '', coords: '', locLink: '', appt: '', notes: '',
            status: str(body.status, 60) || 'جديد', trackingStage: str(body.trackingStage, 60) || 'تم تأكيد الطلب',
            pointsEarned: 0, pointsBonus: 0, pointsCredited: false, redeemRefunded: false,
            createdAt: new Date().toISOString(), statusHistory: [] };
          db.orders.push(order);
        }
        order.localOrderId = str(body.localOrderId, 80) || order.localOrderId || '';
        order.phone = phone; if (body.name) order.name = str(body.name, 80);
        order.lines = lines;
        order.subtotal = linesTotal(lines);
        if (body.fee != null) order.fee = Math.max(0, num(body.fee));
        order.totalBeforeDiscount = Math.round((order.subtotal + num(order.fee)) * 100) / 100;
        order.total = Math.max(0, Math.round((order.totalBeforeDiscount - num(order.discount)) * 100) / 100);
        if (!order.confirmToken) order.confirmToken = crypto.randomBytes(18).toString('hex');
        order.confirmation = Object.assign({}, order.confirmation, { status: 'pending',
          pieces: lines.reduce((x, l) => x + l.qty, 0), sentAt: new Date().toISOString(), respondedAt: '' });
        order.statusHistory = order.statusHistory || [];
        order.statusHistory.push({ status: order.status, trackingStage: order.trackingStage, ts: order.confirmation.sentAt, note: 'أُرسل تأكيد عدد القطع' });
        order.updatedAt = order.confirmation.sentAt;
        if (db.orders.length > 5000) db.orders = db.orders.slice(-5000);
        saveNow();
        return send(res, 200, { ok: true, order, confirmUrl: confirmUrl(req, order) });
      }
      const countMatch = p.match(/^\/api\/admin\/pickups\/([\w-]+)\/count$/);
      if (countMatch && req.method === 'POST') {
        const order = db.orders.find(o => o.id === countMatch[1] ||
          (o.bagCode && o.bagCode === String(countMatch[1]).toUpperCase() && o.status !== 'تم التسليم' && o.status !== 'ملغي'));
        if (!order) return send(res, 404, { ok: false, error: 'الكيس غير موجود — تأكد من رقم الكيس' });
        const lines = cleanLines(body.lines);
        if (!lines.length) return send(res, 400, { ok: false, error: 'عدّ القطع أولاً' });
        order.lines = lines;
        order.subtotal = linesTotal(lines);
        if (body.fee != null) order.fee = Math.max(0, num(body.fee));
        order.totalBeforeDiscount = Math.round((order.subtotal + num(order.fee)) * 100) / 100;
        order.total = Math.max(0, Math.round((order.totalBeforeDiscount - num(order.discount)) * 100) / 100);
        if (!order.confirmToken) order.confirmToken = crypto.randomBytes(18).toString('hex');
        order.confirmation = Object.assign({}, order.confirmation, {
          status: 'pending', pieces: lines.reduce((s, l) => s + l.qty, 0),
          sentAt: new Date().toISOString(), respondedAt: ''
        });
        order.status = 'بانتظار تأكيد العدد';
        order.trackingStage = 'وصلت للمغسلة'; // counted in the laundry just now
        order.statusHistory = order.statusHistory || [];
        order.statusHistory.push({ status: order.status, trackingStage: order.trackingStage, ts: order.confirmation.sentAt });
        order.updatedAt = order.confirmation.sentAt;
        saveNow();
        return send(res, 200, { ok: true, order, confirmUrl: confirmUrl(req, order) });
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
        {
          const prevStatus = order.status;
          let nextStatus = order.status;
          let nextTracking = order.trackingStage || '';
          if (body.status) {
            if (!ORDER_STATUSES.includes(body.status)) return send(res, 400, { ok: false, error: 'حالة غير معروفة: ' + body.status });
            nextStatus = body.status;
          }
          if (body.trackingStage != null && TRACKING_STAGES.includes(body.trackingStage)) {
            nextTracking = body.trackingStage;
          }
          /* Accept guard (incl. old main versions): accepting a waiting
           * order confirms it only. It must not mark the driver on the
           * way, pieces received, or arrived at the laundry. */
          if (prevStatus === 'بانتظار تأكيد المغسلة' && nextStatus === 'جديد') {
            nextTracking = 'تم تأكيد الطلب';
          } else if (nextTracking === 'استلمت المغسلة') {
            nextTracking = 'وصلت للمغسلة';
          }
          if (nextStatus !== order.status || nextTracking !== (order.trackingStage || '')) {
            order.status = nextStatus;
            order.trackingStage = nextTracking;
            order.statusHistory = order.statusHistory || [];
            // One entry, timestamped at this actual action. Skipped
            // stages get no entry and no backfilled timestamp.
            order.statusHistory.push({ status: order.status, trackingStage: order.trackingStage, ts: new Date().toISOString() });
            if (order.status === 'تم التسليم') creditEarnOnDelivered(order);
            if (order.status === 'ملغي') refundRedeemOnCancel(order);
          }
        }
        if (body.estimatedReadyAt != null) order.estimatedReadyAt = str(body.estimatedReadyAt, 40);
        if (body.driverLocation && typeof body.driverLocation === 'object') {
          const dl = body.driverLocation;
          order.driverLocation = { lat: num(dl.lat), lng: num(dl.lng), ts: str(dl.ts, 40) || new Date().toISOString(),
            driverName: str(dl.driverName, 80), sharing: !!dl.sharing };
        }
        if (body.managerNote != null) order.managerNote = str(body.managerNote, 300);
        if (body.paid != null) order.paid = Math.max(0, num(body.paid));
        if (body.mainOrderNum != null) order.mainOrderNum = str(body.mainOrderNum, 30);
        order.updatedAt = new Date().toISOString();
        saveNow();
        const c = db.customers[order.phone];
        return send(res, 200, { ok: true, order, customer: c ? publicCustomer(c) : null });
      }
      if (p === '/api/admin/driver-location' && req.method === 'POST') {
        const loc = { driverId: str(body.driverId, 60), driverName: str(body.driverName, 80),
          lat: num(body.lat), lng: num(body.lng), sharing: !!body.sharing,
          orderId: str(body.orderId, 60), ts: new Date().toISOString() };
        if (loc.driverId) db.driverLocations[loc.driverId] = loc;
        // Attach to every active order: assignment may be missing/mismatched,
        // but a sharing driver must reach the customer live map.
        db.orders.forEach(ord=>{ const active=!['تم التسليم','ملغي'].includes(ord.status)&&ord.trackingStage!=='تم التسليم';
          if(active&&(loc.sharing||loc.orderId===ord.id)){ ord.driverLocation={lat:loc.lat,lng:loc.lng,ts:loc.ts,driverName:loc.driverName,sharing:loc.sharing}; ord.updatedAt=loc.ts; } });
        save(); // coalesce frequent GPS updates before writing persistent storage
        return send(res, 200, { ok: true, location: loc });
      }
      if (p === '/api/admin/driver-locations' && req.method === 'GET') {
        return send(res, 200, { ok: true, locations: Object.values(db.driverLocations || {}) });
      }

      if (p === '/api/admin/verifications' && req.method === 'GET') {
        pruneVerifications();
        const all = url.searchParams.get('all') === '1';
        const list = (db.verifications || [])
          .filter(v => all || v.status === 'pending')
          .slice(-200).reverse().map(v => publicVerification(v, false));
        return send(res, 200, { ok: true, verifications: list, pending: list.filter(v => v.status === 'pending').length });
      }
      const verMatch = p.match(/^\/api\/admin\/verifications\/([\w-]+)\/(approve|reject)$/);
      if ((verMatch && req.method === 'POST') ||
          ((p === '/api/admin/verifications/approve' || p === '/api/admin/verifications/reject') && req.method === 'POST')) {
        pruneVerifications();
        const action = verMatch ? verMatch[2] : (p.endsWith('/approve') ? 'approve' : 'reject');
        const vid = verMatch ? verMatch[1] : str(body.id, 80);
        const vphone = normPhone(body.phone);
        const v = (db.verifications || []).find(x => (vid && x.id === vid) ||
          (!vid && vphone && x.phone === vphone && x.status === 'pending'));
        if (!v) return send(res, 404, { ok: false, error: 'طلب التأكيد غير موجود' });
        if (v.status === 'expired') return send(res, 410, { ok: false, error: 'انتهى كود التأكيد — اطلب من الزبون يطلب كوداً جديداً من البرنامج' });
        const c = getOrCreateCustomer(v.phone, v.name, '');
        const nowIso = new Date().toISOString();
        if (action === 'approve') {
          if (v.name) c.name = v.name;
          c.verified = true; c.verifiedAt = nowIso; c.updatedAt = nowIso;
          v.status = 'approved'; v.approvedAt = nowIso;
          // Any other pending request for this phone is now moot.
          (db.verifications || []).forEach(x => { if (x.phone === v.phone && x.id !== v.id && x.status === 'pending') x.status = 'approved'; });
        } else {
          v.status = 'rejected'; v.rejectedAt = nowIso;
        }
        v.updatedAt = nowIso;
        saveNow();
        return send(res, 200, { ok: true, verification: publicVerification(v, false), customer: publicCustomer(c) });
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
            phone, name: '', code: '', verified: false, verifiedAt: null, points: 0, lifetimePoints: 0, bonusGiven: false,
            pointsHistory: [],
            createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
          };
        }
        if (body.name != null) c.name = str(body.name, 80);
        if (body.code != null) c.code = str(body.code, 30);
        if (body.verified != null) { c.verified = !!body.verified; c.verifiedAt = c.verified ? new Date().toISOString() : null; }
        // body.resetPin from old main-app versions: no-op, PIN service removed.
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
            phone, name: str(body.name, 80), code: str(body.code, 30), verified: false, verifiedAt: null, points: 0, lifetimePoints: 0,
            bonusGiven: false, pointsHistory: [],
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

      /* ---- مراسلة السائق: رد الرئيسي/السائق على الزباين ---- */
      if (p === '/api/admin/chat' && req.method === 'GET') {
        const msgs = (db.chatMessages || []).slice(-500);
        return send(res, 200, { ok: true, messages: msgs, threads: chatThreads(),
          unread: msgs.filter(m => m.from === 'customer' && !m.readByAdmin).length });
      }
      if (p === '/api/admin/chat' && req.method === 'POST') {
        const phone = normPhone(body.phone);
        if (!validPhone(phone)) return send(res, 400, { ok: false, error: 'رقم الزبون غير صحيح' });
        const text = str(body.text, 1000).trim();
        if (!text) return send(res, 400, { ok: false, error: 'اكتب رسالة أولاً' });
        const order = chatOrderFor(phone, str(body.orderId, 80));
        const cust = db.customers[phone];
        const m = addChatMessage(phone, (cust && cust.name) || (order && order.name) || '', order,
          'driver', str(body.senderName, 80) || 'السائق', text);
        return send(res, 201, { ok: true, message: m });
      }
      if (p === '/api/admin/chat/read' && req.method === 'POST') {
        const phone = normPhone(body.phone); const oid = str(body.orderId, 80);
        (db.chatMessages || []).forEach(m => { if (m.phone === phone && m.from === 'customer' &&
          (!oid || (m.orderId || '') === oid)) m.readByAdmin = true; });
        saveNow();
        return send(res, 200, { ok: true });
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

async function start() {
  if (REMOTE_STORAGE) {
    let lastError = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try { await loadRemote(); lastError = null; break; }
      catch (e) {
        lastError = e;
        console.error('remote load attempt ' + attempt + ' failed:', e.message);
        if (attempt < 3) await new Promise(resolve => setTimeout(resolve, attempt * 1500));
      }
    }
    if (lastError) {
      /* Never exit over remote storage: a bad paste or an Upstash outage
       * must not take the whole sync server (and download page) down.
       * Fall back to the local file, and disable remote writes for this
       * process so fallback data can never overwrite the remote DB.
       * Fixing the env values and redeploying re-enables it. */
      REMOTE_STORAGE = false;
      remoteReady = false;
      remoteLastError = redactSecrets(lastError.message);
      console.error('Persistent storage could not be loaded (' + lastError.message +
        '); starting with local storage only, persistentStorage=false.');
    }
  }
  server.listen(PORT, () => {
    console.log(SHOP_NAME + ' sync server listening on port ' + PORT);
    console.log('Data file: ' + DATA_FILE);
    console.log('Persistent remote storage: ' + (REMOTE_STORAGE ? 'enabled' : 'disabled'));
    if (!ADMIN_KEY) console.warn('WARNING: ADMIN_KEY is not set — manager endpoints are disabled.');
  });
}
start();
