"use strict";

const crypto = require("crypto");

const SESSION_COOKIE = "lemzo_admin";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
    this.statusCode = 400;
  }
}

class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "ConfigError";
    this.statusCode = 500;
  }
}

class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = "HttpError";
    this.statusCode = statusCode;
  }
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function requireObject(value, field) {
  if (!isPlainObject(value)) throw new ValidationError(`${field} is missing or invalid.`);
  return value;
}

function cleanText(value, field, maxLength, options = {}) {
  if (value === undefined || value === null) value = "";
  if (typeof value !== "string") throw new ValidationError(`${field} must be text.`);
  const cleaned = value
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (options.required && !cleaned) throw new ValidationError(`${field} is required.`);
  if (cleaned.length > maxLength) {
    throw new ValidationError(`${field} is too long. Keep it under ${maxLength} characters.`);
  }
  return cleaned;
}

function cleanMultiline(value, field, maxLength, options = {}) {
  if (value === undefined || value === null) value = "";
  if (typeof value !== "string") throw new ValidationError(`${field} must be text.`);
  const cleaned = value
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (options.required && !cleaned) throw new ValidationError(`${field} is required.`);
  if (cleaned.length > maxLength) {
    throw new ValidationError(`${field} is too long. Keep it under ${maxLength} characters.`);
  }
  return cleaned;
}

function cleanDate(value, field, options = {}) {
  if (options.optional && (value === undefined || value === null || value === "")) return "";
  const date = cleanText(value, field, 10, { required: true });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ValidationError(`${field} must be a valid date.`);
  const parsed = new Date(`${date}T12:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new ValidationError(`${field} must be a valid date.`);
  }
  return date;
}

function cleanMentionLink(value, field) {
  const link = cleanText(value, field, 300);
  if (!link) return "";
  if (/^[+()\-.\s\d]+$/.test(link)) return cleanPhone(link, field);
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(link)) return link.toLowerCase();
  const candidate = /^https?:\/\//i.test(link) ? link : `https://${link}`;
  let url;
  try {
    url = new URL(candidate);
  } catch {
    throw new ValidationError(`${field} must be a website, phone number, or email.`);
  }
  if (url.protocol !== "https:" || url.username || url.password || !url.hostname.includes(".")) {
    throw new ValidationError(`${field} must be a website, phone number, or email.`);
  }
  return url.toString();
}

function cleanTimestamp(value, field, fallbackDate) {
  if (!value) return `${fallbackDate}T12:00:00.000Z`;
  const text = cleanText(value, field, 40, { required: true });
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) throw new ValidationError(`${field} must be a valid time.`);
  return parsed.toISOString();
}

function cleanBool(value, field) {
  if (typeof value !== "boolean") throw new ValidationError(`${field} must be true or false.`);
  return value;
}

function cleanArray(value, field, maxItems, minItems = 0) {
  if (!Array.isArray(value)) throw new ValidationError(`${field} must be a list.`);
  if (value.length < minItems) throw new ValidationError(`${field} needs at least ${minItems} item(s).`);
  if (value.length > maxItems) throw new ValidationError(`${field} has too many items. Keep it to ${maxItems} or fewer.`);
  return value;
}

function cleanPhone(value, field, options = {}) {
  const phone = cleanText(value, field, 32, options);
  if (!phone) return "";
  if (!/^[+()\-.\s\d]+$/.test(phone)) {
    throw new ValidationError(`${field} should be a phone number only.`);
  }
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) {
    throw new ValidationError(`${field} does not look like a valid phone number.`);
  }
  return phone;
}

function slugify(value, fallback) {
  const slug = String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || fallback;
}

function cleanImagePath(value, field = "Photo") {
  const image = cleanText(value, field, 500);
  if (!image) return "";
  if (/^\/images\/[A-Za-z0-9][A-Za-z0-9._-]*\.(jpg|jpeg|png|webp)$/i.test(image)) return image;
  let url;
  try {
    url = new URL(image);
  } catch {
    throw new ValidationError(`${field} must be an uploaded photo or a secure https image link.`);
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new ValidationError(`${field} must be an uploaded photo or a secure https image link.`);
  }
  return url.toString();
}

function validateContent(input) {
  const root = requireObject(input, "Content");
  if (root.version !== undefined && root.version !== 1) {
    throw new ValidationError("Content version is not supported.");
  }

  const announcementIn = requireObject(root.announcement, "Announcement");
  const announcement = {
    enabled: cleanBool(announcementIn.enabled, "Announcement on/off"),
    label: cleanText(announcementIn.label, "Announcement label", 40, { required: true }),
    text: cleanText(announcementIn.text, "Announcement text", 240, { required: announcementIn.enabled }),
    phone: cleanPhone(announcementIn.phone, "Announcement phone"),
  };

  const usedTripIds = new Set();
  const trips = cleanArray(root.trips, "Trips", 30).map((tripIn, index) => {
    const trip = requireObject(tripIn, `Trip ${index + 1}`);
    const from = cleanText(trip.from, `Trip ${index + 1} from`, 80, { required: true });
    const to = cleanText(trip.to, `Trip ${index + 1} to`, 80, { required: true });
    const date = cleanDate(trip.date, `Trip ${index + 1} date`);
    const returnDate = cleanDate(trip.returnDate, `Trip ${index + 1} return date`, { optional: true });
    if (returnDate && returnDate < date) {
      throw new ValidationError(`Trip ${index + 1} return date must be on or after the trip date.`);
    }
    let id = slugify(trip.id || `${from}-${to}-${date}`, `trip-${index + 1}`);
    if (usedTripIds.has(id)) id = `${id}-${index + 1}`;
    usedTripIds.add(id);
    return {
      id,
      from,
      to,
      date,
      returnDate,
      note: cleanText(trip.note, `Trip ${index + 1} note`, 240),
      contact: cleanPhone(trip.contact, `Trip ${index + 1} contact`),
      active: cleanBool(trip.active, `Trip ${index + 1} show on website`),
    };
  });

  const usedPostIds = new Set();
  const posts = cleanArray(root.posts || [], "Posts", 100).map((postIn, index) => {
    const post = requireObject(postIn, `Post ${index + 1}`);
    const text = cleanMultiline(post.text, `Post ${index + 1} text`, 1000);
    const photo = cleanImagePath(post.photo, `Post ${index + 1} photo`);
    if (!text && !photo) throw new ValidationError(`Post ${index + 1} needs text, a photo, or both.`);
    const date = cleanDate(post.date, `Post ${index + 1} date`);
    const createdAt = cleanTimestamp(post.createdAt, `Post ${index + 1} created time`, date);
    let id = slugify(post.id || `post-${createdAt}-${text.slice(0, 40)}`, `post-${index + 1}`);
    if (usedPostIds.has(id)) id = `${id}-${index + 1}`;
    usedPostIds.add(id);
    const mentionName = cleanText(post.mentionName, `Post ${index + 1} mentioned business`, 80);
    const mentionLink = cleanMentionLink(post.mentionLink, `Post ${index + 1} business website, phone, or email`);
    return { id, text, photo, date, createdAt, mentionName, mentionLink };
  }).sort((a, b) => {
    const byCreated = Date.parse(b.createdAt) - Date.parse(a.createdAt);
    return byCreated || b.date.localeCompare(a.date);
  });

  const heroIn = requireObject(root.hero, "Hero");
  const hero = {
    title: cleanText(heroIn.title, "Main title", 140, { required: true }),
    taglineFrench: cleanText(heroIn.taglineFrench, "French tagline", 140),
    taglineEnglish: cleanText(heroIn.taglineEnglish, "English tagline", 140),
    lede: cleanText(heroIn.lede, "Intro text", 300),
    routes: cleanArray(heroIn.routes, "Hero routes", 8).map((routeIn, index) => {
      const route = requireObject(routeIn, `Hero route ${index + 1}`);
      return {
        from: cleanText(route.from, `Hero route ${index + 1} from`, 80, { required: true }),
        to: cleanText(route.to, `Hero route ${index + 1} to`, 120, { required: true }),
      };
    }),
    facts: cleanArray(heroIn.facts, "Hero facts", 8).map((factIn, index) => {
      const fact = requireObject(factIn, `Hero fact ${index + 1}`);
      return {
        label: cleanText(fact.label, `Hero fact ${index + 1} label`, 80, { required: true }),
        value: cleanText(fact.value, `Hero fact ${index + 1} value`, 120, { required: true }),
      };
    }),
    image: cleanImagePath(heroIn.image, "Hero image"),
    imageAlt: cleanText(heroIn.imageAlt, "Photo description", 180),
    imageCaption: cleanText(heroIn.imageCaption, "Photo caption", 180),
  };

  const servicesIn = requireObject(root.services, "Services");
  const services = {
    heading: cleanText(servicesIn.heading, "Services heading", 80, { required: true }),
    items: cleanArray(servicesIn.items, "Services list", 12, 1).map((itemIn, index) => {
      const item = requireObject(itemIn, `Service ${index + 1}`);
      return {
        title: cleanText(item.title, `Service ${index + 1} title`, 100, { required: true }),
        description: cleanText(item.description, `Service ${index + 1} description`, 300),
        note: cleanText(item.note, `Service ${index + 1} note or price`, 160),
      };
    }),
    noteLabel: cleanText(servicesIn.noteLabel, "Services note label", 80),
    noteText: cleanText(servicesIn.noteText, "Services note text", 160),
  };

  const departuresIn = requireObject(root.departures, "Weekly departures");
  const departures = {
    heading: cleanText(departuresIn.heading, "Departures heading", 80, { required: true }),
    intro: cleanText(departuresIn.intro, "Departures intro", 200),
    rows: cleanArray(departuresIn.rows, "Departure rows", 12, 1).map((rowIn, index) => {
      const row = requireObject(rowIn, `Departure ${index + 1}`);
      return {
        day: cleanText(row.day, `Departure ${index + 1} day`, 60, { required: true }),
        route: cleanText(row.route, `Departure ${index + 1} route`, 180, { required: true }),
        departure: cleanText(row.departure, `Departure ${index + 1} time`, 60, { required: true }),
      };
    }),
  };

  const howIn = requireObject(root.how, "How it works");
  const how = {
    heading: cleanText(howIn.heading, "How it works heading", 80, { required: true }),
    steps: cleanArray(howIn.steps, "How it works steps", 6, 1).map((stepIn, index) => {
      const step = requireObject(stepIn, `Step ${index + 1}`);
      return {
        title: cleanText(step.title, `Step ${index + 1} title`, 100, { required: true }),
        text: cleanText(step.text, `Step ${index + 1} text`, 260),
      };
    }),
  };

  const quoteIn = requireObject(root.quote, "Quote section");
  const quote = {
    heading: cleanText(quoteIn.heading, "Quote heading", 80, { required: true }),
    text: cleanText(quoteIn.text, "Quote text", 260),
  };

  const contactIn = requireObject(root.contact, "Contact");
  const contact = {
    shopName: cleanText(contactIn.shopName, "Shop name", 120, { required: true }),
    addressLine1: cleanText(contactIn.addressLine1, "Address line 1", 140, { required: true }),
    addressLine2: cleanText(contactIn.addressLine2, "Address line 2", 140, { required: true }),
    hours: cleanText(contactIn.hours, "Hours", 120, { required: true }),
    phones: cleanArray(contactIn.phones, "Phone numbers", 6, 1).map((phoneIn, index) => {
      const phone = requireObject(phoneIn, `Phone ${index + 1}`);
      return {
        label: cleanText(phone.label, `Phone ${index + 1} label`, 80, { required: true }),
        number: cleanPhone(phone.number, `Phone ${index + 1} number`, { required: true }),
        whatsapp: cleanBool(phone.whatsapp, `Phone ${index + 1} WhatsApp`),
      };
    }),
    tripNote: cleanText(contactIn.tripNote, "Trip note", 240),
  };

  const footerIn = requireObject(root.footer, "Footer");
  const footer = {
    name: cleanText(footerIn.name, "Footer name", 100, { required: true }),
    taglineFrench: cleanText(footerIn.taglineFrench, "Footer French tagline", 140),
    taglineEnglish: cleanText(footerIn.taglineEnglish, "Footer English tagline", 140),
  };

  return { version: 1, announcement, trips, posts, hero, services, departures, how, quote, contact, footer };
}

function hashPassword(password, salt = crypto.randomBytes(16)) {
  if (typeof password !== "string" || password.length < 8) {
    throw new ValidationError("Password must be at least 8 characters.");
  }
  const params = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
  const hash = crypto.scryptSync(password, salt, 64, params);
  return ["scrypt", params.N, params.r, params.p, salt.toString("base64"), hash.toString("base64")].join("$");
}

function verifyPassword(password, stored) {
  if (typeof password !== "string" || typeof stored !== "string") return false;
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  if (N < 1024 || N > 131072 || r < 1 || r > 32 || p < 1 || p > 16) return false;
  let salt;
  let expected;
  try {
    salt = Buffer.from(parts[4], "base64");
    expected = Buffer.from(parts[5], "base64");
  } catch {
    return false;
  }
  if (!salt.length || !expected.length || expected.length > 128) return false;
  const actual = crypto.scryptSync(password, salt, expected.length, {
    N,
    r,
    p,
    maxmem: 128 * 1024 * 1024,
  });
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function base64UrlEncode(input) {
  return Buffer.from(input).toString("base64url");
}

function createSessionToken(email, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!secret || secret.length < 32) throw new ConfigError("SESSION_SECRET must be at least 32 characters.");
  const payload = base64UrlEncode(JSON.stringify({ email, exp: nowSeconds + SESSION_TTL_SECONDS }));
  const signature = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function verifySessionToken(token, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!token || !secret || secret.length < 32) return null;
  const [payload, signature, extra] = String(token).split(".");
  if (!payload || !signature || extra) return null;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest();
  let actual;
  try {
    actual = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data.email || !Number.isFinite(data.exp) || data.exp <= nowSeconds) return null;
    return data;
  } catch {
    return null;
  }
}

function parseCookies(header) {
  const cookies = {};
  if (!header) return cookies;
  for (const part of String(header).split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (name) {
      try {
        cookies[name] = decodeURIComponent(value);
      } catch {
        cookies[name] = value;
      }
    }
  }
  return cookies;
}

function isSecureRequest(req) {
  const proto = req && req.headers && (req.headers["x-forwarded-proto"] || req.headers["X-Forwarded-Proto"]);
  return proto === "https" || process.env.NODE_ENV === "production";
}

function sessionCookie(token, req) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    `Max-Age=${SESSION_TTL_SECONDS}`,
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (isSecureRequest(req)) parts.push("Secure");
  return parts.join("; ");
}

function clearSessionCookie(req) {
  const parts = [`${SESSION_COOKIE}=`, "Path=/", "Max-Age=0", "HttpOnly", "SameSite=Lax"];
  if (isSecureRequest(req)) parts.push("Secure");
  return parts.join("; ");
}

function getAdminUsers(env = process.env) {
  const users = [];
  const pairs = [
    ["CLIENT_ADMIN_EMAIL", "CLIENT_ADMIN_PASSWORD_HASH"],
    ["CK_ADMIN_EMAIL", "CK_ADMIN_PASSWORD_HASH"],
    // Backwards-compatible single-user names, if CK ever uses them.
    ["ADMIN_EMAIL", "ADMIN_PASSWORD_HASH"],
  ];
  for (const [emailKey, hashKey] of pairs) {
    if (env[emailKey] && env[hashKey]) {
      users.push({ email: String(env[emailKey]).trim(), passwordHash: String(env[hashKey]).trim() });
    }
  }
  return users;
}

function findAdminUser(env, email) {
  const normalized = String(email || "").trim().toLowerCase();
  return getAdminUsers(env).find((user) => user.email.toLowerCase() === normalized) || null;
}

function getSession(req, env = process.env) {
  const cookies = parseCookies(req && req.headers && req.headers.cookie);
  const session = verifySessionToken(cookies[SESSION_COOKIE], env.SESSION_SECRET || "");
  if (!session) return null;
  const users = getAdminUsers(env);
  if (users.length && !users.some((user) => user.email.toLowerCase() === session.email.toLowerCase())) return null;
  return session;
}

function requireAuth(req, env = process.env) {
  const session = getSession(req, env);
  if (!session) throw new HttpError(401, "Please log in first.");
  return session;
}

function createRateLimiter({ windowMs = 15 * 60 * 1000, maxFailures = 8 } = {}) {
  const attempts = new Map();
  function prune(now) {
    for (const [key, value] of attempts) {
      if (value.resetAt <= now) attempts.delete(key);
    }
  }
  return {
    check(key, now = Date.now()) {
      prune(now);
      const value = attempts.get(key);
      if (!value || value.count < maxFailures) return { allowed: true, retryAfterSeconds: 0 };
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((value.resetAt - now) / 1000)) };
    },
    recordFailure(key, now = Date.now()) {
      prune(now);
      const value = attempts.get(key);
      if (!value) attempts.set(key, { count: 1, resetAt: now + windowMs });
      else value.count += 1;
    },
    clear(key) {
      attempts.delete(key);
    },
    reset() {
      attempts.clear();
    },
  };
}

async function readJsonBody(req, limitBytes = 256 * 1024) {
  if (req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body)) {
      if (req.body.length > limitBytes) throw new HttpError(413, "Request is too large.");
      if (!req.body.length) return {};
      try { return JSON.parse(req.body.toString("utf8")); } catch { throw new HttpError(400, "Request must be valid JSON."); }
    }
    if (typeof req.body === "string") {
      if (Buffer.byteLength(req.body) > limitBytes) throw new HttpError(413, "Request is too large.");
      if (!req.body.trim()) return {};
      try { return JSON.parse(req.body); } catch { throw new HttpError(400, "Request must be valid JSON."); }
    }
    if (typeof req.body === "object") return req.body;
  }

  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > limitBytes) throw new HttpError(413, "Request is too large.");
    chunks.push(buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "Request must be valid JSON.");
  }
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  for (const [name, value] of Object.entries(extraHeaders)) res.setHeader(name, value);
  res.end(JSON.stringify(payload));
}

function handleError(res, error) {
  const statusCode = error.statusCode || 500;
  const message = statusCode >= 500 && !(error instanceof ConfigError)
    ? "Something went wrong. Please try again."
    : error.message;
  if (statusCode >= 500) console.error(error);
  sendJson(res, statusCode, { ok: false, error: message });
}

function requireEnv(env, names) {
  const missing = names.filter((name) => !env[name]);
  if (missing.length) {
    throw new ConfigError(`Admin is not set up yet. Missing Vercel setting(s): ${missing.join(", ")}.`);
  }
  return Object.fromEntries(names.map((name) => [name, env[name]]));
}

function detectImageType(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { contentType: "image/jpeg", ext: "jpg" };
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) {
    return { contentType: "image/png", ext: "png" };
  }
  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return { contentType: "image/webp", ext: "webp" };
  }
  return null;
}

function validateImageUpload(input) {
  const body = requireObject(input, "Photo upload");
  let dataBase64 = typeof body.dataBase64 === "string" ? body.dataBase64.trim() : "";
  const dataUriMatch = dataBase64.match(/^data:([^;]+);base64,(.*)$/s);
  if (dataUriMatch) dataBase64 = dataUriMatch[2].replace(/\s/g, "");
  if (!dataBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(dataBase64)) {
    throw new ValidationError("Photo data is missing or invalid.");
  }
  const buffer = Buffer.from(dataBase64, "base64");
  if (!buffer.length) throw new ValidationError("Photo is empty.");
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new ValidationError("Photo is too large. Please use a photo under 3 MB.");
  }
  const detected = detectImageType(buffer);
  if (!detected) throw new ValidationError("Please upload a JPG, PNG, or WebP photo.");
  if (body.contentType && body.contentType !== detected.contentType) {
    throw new ValidationError("Photo type does not match the file. Please upload a JPG, PNG, or WebP photo.");
  }
  return { buffer, contentBase64: buffer.toString("base64"), ...detected };
}

function makePhotoPath(kind, ext, now = new Date(), random = crypto.randomBytes(6).toString("hex")) {
  const safeKind = kind === "posts" ? "posts" : "images";
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\..+$/, "").replace("T", "-");
  return `${safeKind}/${safeKind === "posts" ? "post" : "hero"}-${stamp}-${random}.${ext}`;
}

module.exports = {
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  MAX_IMAGE_BYTES,
  ValidationError,
  ConfigError,
  HttpError,
  validateContent,
  hashPassword,
  verifyPassword,
  createSessionToken,
  verifySessionToken,
  parseCookies,
  sessionCookie,
  clearSessionCookie,
  getSession,
  requireAuth,
  createRateLimiter,
  readJsonBody,
  sendJson,
  handleError,
  requireEnv,
  getAdminUsers,
  findAdminUser,
  detectImageType,
  validateImageUpload,
  makePhotoPath,
};
