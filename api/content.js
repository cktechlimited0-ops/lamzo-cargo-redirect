"use strict";

const seedContent = require("../content.json");
const { getBlobClient, loadContent, saveContent } = require("../lib/blob-store");
const {
  HttpError,
  getSession,
  handleError,
  readJsonBody,
  requireAuth,
  requireEnv,
  sendJson,
} = require("../lib/lemzo-admin");

let injectedBlobClient = null;

async function handler(req, res) {
  try {
    const env = requireEnv(process.env, ["SESSION_SECRET", "BLOB_READ_WRITE_TOKEN"]);
    const blob = getBlobClient(injectedBlobClient);
    const token = env.BLOB_READ_WRITE_TOKEN;

    if (req.method === "GET") {
      const loaded = await loadContent({ blob, token, seedContent });
      const session = getSession(req, env);
      sendJson(
        res,
        200,
        {
          ok: true,
          content: loaded.content,
          version: loaded.version,
          authenticated: Boolean(session),
          email: session ? session.email : "",
        },
        { "CDN-Cache-Control": "no-store", "Vercel-CDN-Cache-Control": "no-store" }
      );
      return;
    }

    if (req.method === "PUT") {
      requireAuth(req, env);
      const body = await readJsonBody(req, 512 * 1024);
      const saved = await saveContent({
        blob,
        token,
        content: body.content,
        baseVersion: body.baseVersion,
      });
      sendJson(res, 200, {
        ok: true,
        content: saved.content,
        version: saved.version,
        message: "Published. It is live now.",
      });
      return;
    }

    throw new HttpError(405, "Method not allowed.");
  } catch (error) {
    handleError(res, error);
  }
}

handler._setBlobClient = (client) => {
  injectedBlobClient = client;
};
module.exports = handler;
