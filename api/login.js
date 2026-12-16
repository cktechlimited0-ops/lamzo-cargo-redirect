"use strict";

const {
  ConfigError,
  HttpError,
  createRateLimiter,
  createSessionToken,
  findAdminUser,
  getAdminUsers,
  handleError,
  readJsonBody,
  sendJson,
  sessionCookie,
  verifyPassword,
} = require("../lib/lemzo-admin");

const rateLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, maxFailures: 8 });

function clientIp(req) {
  const forwarded = req.headers && req.headers["x-forwarded-for"];
  if (forwarded) return String(forwarded).split(",")[0].trim();
  return (req.socket && req.socket.remoteAddress) || "unknown";
}

async function handler(req, res) {
  try {
    if (req.method !== "POST") throw new HttpError(405, "Method not allowed.");
    if (!process.env.SESSION_SECRET) {
      throw new ConfigError("Admin is not set up yet. Missing Vercel setting(s): SESSION_SECRET.");
    }
    const users = getAdminUsers(process.env);
    if (!users.length) {
      throw new ConfigError(
        "Admin is not set up yet. Missing Vercel setting(s): CLIENT_ADMIN_EMAIL, CLIENT_ADMIN_PASSWORD_HASH, CK_ADMIN_EMAIL, CK_ADMIN_PASSWORD_HASH."
      );
    }
    const body = await readJsonBody(req, 16 * 1024);
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const key = `${clientIp(req)}:${email || "missing-email"}`;
    const limit = rateLimiter.check(key);
    if (!limit.allowed) {
      res.setHeader("Retry-After", String(limit.retryAfterSeconds));
      throw new HttpError(429, "Too many login tries. Please wait a few minutes and try again.");
    }

    const user = findAdminUser(process.env, email);
    // Verify against a real hash even for an unknown email to avoid a fast-path tell.
    const passwordMatches = verifyPassword(password, user ? user.passwordHash : users[0].passwordHash);
    if (!user || !passwordMatches) {
      rateLimiter.recordFailure(key);
      throw new HttpError(401, "Email or password is not correct.");
    }

    rateLimiter.clear(key);
    const token = createSessionToken(user.email, process.env.SESSION_SECRET);
    sendJson(res, 200, { ok: true, email: user.email }, { "Set-Cookie": sessionCookie(token, req) });
  } catch (error) {
    handleError(res, error);
  }
}

handler._resetRateLimit = () => rateLimiter.reset();
module.exports = handler;
