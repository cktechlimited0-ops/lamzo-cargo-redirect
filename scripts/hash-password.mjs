#!/usr/bin/env node
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { hashPassword } = require("../lib/lemzo-admin.js");

const users = [
  {
    key: "client",
    label: "Client (Lemzo Cargo)",
    email: process.env.CLIENT_ADMIN_EMAIL || "Lemzo041460@gmail.com",
    emailEnv: "CLIENT_ADMIN_EMAIL",
    hashEnv: "CLIENT_ADMIN_PASSWORD_HASH",
  },
  {
    key: "ck",
    label: "CK",
    email: process.env.CK_ADMIN_EMAIL || "cktechlimited0@gmail.com",
    emailEnv: "CK_ADMIN_EMAIL",
    hashEnv: "CK_ADMIN_PASSWORD_HASH",
  },
];

const arg = process.argv[2] || "--both";
const selected = arg === "--client"
  ? users.filter((user) => user.key === "client")
  : arg === "--ck"
    ? users.filter((user) => user.key === "ck")
    : arg === "--both"
      ? users
      : null;

if (!selected) {
  console.error("Usage: node scripts/hash-password.mjs [--both|--client|--ck]");
  process.exit(1);
}

let pipedLines = null;
async function nextPipedLine(prompt) {
  process.stderr.write(prompt);
  if (!pipedLines) {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    pipedLines = Buffer.concat(chunks).toString("utf8").split(/\r?\n/);
  }
  return pipedLines.shift() || "";
}

function promptHidden(prompt) {
  if (!process.stdin.isTTY) return nextPipedLine(prompt);
  return new Promise((resolve, reject) => {

    process.stderr.write(prompt);
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";

    function cleanup() {
      stdin.off("data", onData);
      stdin.setRawMode(Boolean(wasRaw));
      stdin.pause();
    }
    function onData(chunk) {
      for (const char of chunk) {
        if (char === "\u0003") {
          cleanup();
          process.stderr.write("\nCancelled.\n");
          process.exit(130);
        }
        if (char === "\r" || char === "\n") {
          cleanup();
          process.stderr.write("\n");
          resolve(value);
          return;
        }
        if (char === "\u007f" || char === "\b") {
          value = value.slice(0, -1);
        } else if (char >= " ") {
          value += char;
        }
      }
    }
    stdin.on("data", onData);
  });
}

console.error("Choose a password for each admin login. Passwords are not printed or saved by this script.");
console.error("Paste only the generated lines into Vercel Environment Variables.\n");

for (const user of selected) {
  const password = await promptHidden(`${user.label} password for ${user.email}: `);
  const confirm = await promptHidden(`Repeat ${user.label} password: `);
  if (password !== confirm) {
    console.error(`\n${user.label} passwords do not match. Nothing was generated for this user.`);
    process.exit(1);
  }
  const hash = hashPassword(password);
  console.log(`${user.emailEnv}=${user.email}`);
  console.log(`${user.hashEnv}=${hash}`);
}

console.error("\nAlso set SESSION_SECRET in Vercel to a long random value, for example from: openssl rand -hex 32");
