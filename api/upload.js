"use strict";

const { getBlobClient, uploadPhoto } = require("../lib/blob-store");
const {
  HttpError,
  handleError,
  readJsonBody,
  requireAuth,
  requireEnv,
  sendJson,
  validateImageUpload,
} = require("../lib/lemzo-admin");

let injectedBlobClient = null;

async function handler(req, res) {
  try {
    if (req.method !== "POST") throw new HttpError(405, "Method not allowed.");
    const env = requireEnv(process.env, ["SESSION_SECRET", "BLOB_READ_WRITE_TOKEN"]);
    requireAuth(req, env);
    const body = await readJsonBody(req, 4.5 * 1024 * 1024);
    const image = validateImageUpload(body);
    const kind = body.kind === "posts" ? "posts" : "images";
    const result = await uploadPhoto({
      blob: getBlobClient(injectedBlobClient),
      token: env.BLOB_READ_WRITE_TOKEN,
      image,
      kind,
    });
    sendJson(res, 200, {
      ok: true,
      path: result.path,
      url: result.url,
      pathname: result.pathname,
      message: "Photo uploaded.",
    });
  } catch (error) {
    handleError(res, error);
  }
}

handler._setBlobClient = (client) => {
  injectedBlobClient = client;
};
module.exports = handler;
