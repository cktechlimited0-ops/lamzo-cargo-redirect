"use strict";

const { HttpError, clearSessionCookie, handleError, sendJson } = require("../lib/lemzo-admin");

async function handler(req, res) {
  try {
    if (req.method !== "POST") throw new HttpError(405, "Method not allowed.");
    sendJson(res, 200, { ok: true }, { "Set-Cookie": clearSessionCookie(req) });
  } catch (error) {
    handleError(res, error);
  }
}

module.exports = handler;
