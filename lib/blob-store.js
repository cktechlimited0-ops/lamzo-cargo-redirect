"use strict";

const crypto = require("crypto");
const { HttpError, makePhotoPath, validateContent } = require("./lemzo-admin");

const CONTENT_PREFIX = "content/";
const KEEP_CONTENT_VERSIONS = 20;

function getBlobClient(injected) {
  if (injected) return injected;
  // Loaded lazily so local unit tests can inject a fake Blob client.
  return require("@vercel/blob");
}

function contentVersionPath(now = new Date(), random = crypto.randomBytes(6).toString("hex")) {
  // Milliseconds are part of the name so rapid publish/delete actions sort in time order.
  const stamp = now.toISOString().replace(/[-:.]/g, "").replace("T", "-").replace("Z", "");
  return `${CONTENT_PREFIX}${stamp}-${random}.json`;
}

async function listContentVersions(blob, token) {
  const result = await blob.list({ prefix: CONTENT_PREFIX, limit: 1000, token });
  const blobs = Array.isArray(result && result.blobs) ? result.blobs : [];
  return blobs
    .filter((item) => item && typeof item.pathname === "string" && /^content\/[A-Za-z0-9._-]+\.json$/.test(item.pathname))
    .sort((a, b) => b.pathname.localeCompare(a.pathname));
}

async function loadContent({ blob, token, seedContent, fetchImpl = fetch }) {
  const versions = await listContentVersions(blob, token);
  if (!versions.length) {
    return { content: validateContent(seedContent), version: "seed", source: "seed", url: "" };
  }
  const latest = versions[0];
  const separator = latest.url.includes("?") ? "&" : "?";
  const response = await fetchImpl(`${latest.url}${separator}v=${encodeURIComponent(latest.pathname)}`, {
    cache: "no-store",
    headers: { "Cache-Control": "no-store" },
  });
  if (!response.ok) {
    throw new HttpError(502, "Could not load the latest website content. Please try again.");
  }
  let parsed;
  try {
    parsed = await response.json();
  } catch {
    throw new HttpError(502, "Latest website content is not valid JSON.");
  }
  return { content: validateContent(parsed), version: latest.pathname, source: "blob", url: latest.url };
}

async function saveContent({ blob, token, content, baseVersion, now = new Date(), random }) {
  const clean = validateContent(content);
  const versions = await listContentVersions(blob, token);
  const currentVersion = versions.length ? versions[0].pathname : "seed";
  if (baseVersion && baseVersion !== currentVersion) {
    throw new HttpError(
      409,
      "The website changed since you opened the dashboard. Please reload the dashboard, check the latest version, and publish again."
    );
  }
  const pathname = contentVersionPath(now, random);
  const result = await blob.put(pathname, `${JSON.stringify(clean, null, 2)}\n`, {
    access: "public",
    addRandomSuffix: false,
    allowOverwrite: false,
    contentType: "application/json",
    cacheControlMaxAge: 31536000,
    token,
  });

  // Keep a short history for recovery, but do not let cleanup block publishing.
  const oldVersions = versions.slice(KEEP_CONTENT_VERSIONS - 1);
  if (oldVersions.length && typeof blob.del === "function") {
    try {
      await blob.del(oldVersions.map((item) => item.url), { token });
    } catch (error) {
      console.error("Could not clean old content versions", error);
    }
  }

  return { content: clean, version: pathname, url: result && result.url ? result.url : "" };
}

async function uploadPhoto({ blob, token, image, kind = "images" }) {
  const pathname = makePhotoPath(kind, image.ext);
  const result = await blob.put(pathname, image.buffer, {
    access: "public",
    addRandomSuffix: false,
    allowOverwrite: false,
    contentType: image.contentType,
    cacheControlMaxAge: 31536000,
    token,
  });
  if (!result || !result.url) throw new HttpError(502, "Photo upload did not return a link. Please try again.");
  return { path: result.url, url: result.url, pathname: result.pathname || pathname };
}

module.exports = {
  CONTENT_PREFIX,
  getBlobClient,
  contentVersionPath,
  listContentVersions,
  loadContent,
  saveContent,
  uploadPhoto,
};
