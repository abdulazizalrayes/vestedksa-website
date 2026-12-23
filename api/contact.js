"use strict";

const { assessFit, detectLanguage } = require("../lib/agent-concierge.cjs");
const { scheduleDemandCapture } = require("../lib/demand-capture.cjs");
const { isQaRequest } = require("../lib/qa-traffic.cjs");

const ALLOWED_ORIGINS = new Set([
  "https://vestedksa.com",
  "https://www.vestedksa.com",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  ...String(process.env.VESTED_ALLOWED_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
]);

const DEFAULT_BUSINESS_MAILBOX = "hello@vestedksa.com";
// Native URL-encoded Chinese text needs up to nine bytes per character.
const MAX_BODY_BYTES = 48 * 1024;
const FIELD_LIMITS = { name: 120, email: 254, company: 160, country: 120, service: 80, message: 4000 };
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 8;
const RATE_LIMIT_MAX_KEYS = 1000;
const CONTACT_SERVICE_IDS = {
  vendor: "vendor-registration-procurement-readiness",
  launch: "market-entry-planning",
  formation: "company-formation-setup",
  operations: "managed-local-operations",
  hr: "hr-payroll-saudization",
  finance: "finance-vat-zakat-controls",
  legal: "legal-compliance-coordination",
  workspace: "workspace-facilities",
  outsourcing: "managed-local-operations",
};

function setCorsHeaders(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Idempotency-Key");
}

// Native form navigation should not strand a buyer on an API response.
function formResult(locale, accepted) {
  const lang = ["ar", "zh-Hans"].includes(locale) ? locale : "en";
  const [path, label, success, failure] = {
    en: ["/contact", "Back to contact", "Thank you. We aim to send an initial reply within 24 hours.", "We couldn’t confirm delivery. Please go back to review your request or email us."],
    ar: ["/ar/contact", "العودة إلى صفحة التواصل", "شكرًا لكم. نسعى إلى إرسال ردّ أولي خلال ٢٤ ساعة.", "تعذّر تأكيد استلام الطلب. يرجى الرجوع ومراجعة الطلب أو مراسلتنا بالبريد الإلكتروني."],
    "zh-Hans": ["/zh/contact", "返回联系页面", "谢谢。我们争取在24小时内给予初步回复。", "未能确认收到您的需求。请返回检查填写的内容，或直接发邮件给我们。"],
  }[lang];
  const title = accepted ? success : failure;
  return [
    '<!doctype html><html lang="' + lang + '" dir="' + (lang === "ar" ? "rtl" : "ltr") + '">',
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    '<title>Vested KSA</title><link rel="stylesheet" href="/assets/business.css">',
    '<main class="wrap contact"><h1>Vested KSA</h1><p>' + title + '</p>',
    '<p><a dir="ltr" href="mailto:hello@vestedksa.com">hello@vestedksa.com</a></p>',
    '<a href="' + path + '">' + label + '</a></main></html>',
  ].join("");
}

function sanitizeText(value, maxLength) {
  const text = String(value || "").trim();
  const unwrapped =
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
      ? text.slice(1, -1)
      : text;
  return unwrapped.replace(/\\n/g, "").replace(/\\r/g, "").trim().slice(0, maxLength);
}

function sanitizeEmail(value) {
  return sanitizeText(value, 254).toLowerCase();
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isAllowedOrigin(req) {
  const origin = sanitizeText(req.headers.origin, 255);
  return !origin || ALLOWED_ORIGINS.has(origin);
}

function getClientIp(req) {
  const forwarded = sanitizeText(req.headers["x-forwarded-for"], 500).split(",")[0].trim();
  return forwarded || sanitizeText(req.socket && req.socket.remoteAddress, 64) || "unknown";
}

function applyRateLimit(req) {
  const key = getClientIp(req);
  const now = Date.now();
  if (!global.__vestedContactRateLimit) global.__vestedContactRateLimit = new Map();
  const limits = global.__vestedContactRateLimit;

  if (limits.size > RATE_LIMIT_MAX_KEYS) {
    for (const [storedKey, value] of limits.entries()) {
      if (now - value.start >= RATE_LIMIT_WINDOW_MS) limits.delete(storedKey);
    }
    if (limits.size > RATE_LIMIT_MAX_KEYS) limits.clear();
  }

  const current = limits.get(key);
  if (!current || now - current.start >= RATE_LIMIT_WINDOW_MS) {
    limits.set(key, { count: 1, start: now });
    return true;
  }
  current.count += 1;
  return current.count <= RATE_LIMIT_MAX_REQUESTS;
}

function normalizePhone(value) {
  return String(value || "").replace(/[^\d+]/g, "").slice(0, 20);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += Buffer.byteLength(chunk);
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Request body too large"));
        return;
      }
      chunks.push(Buffer.from(chunk));
    });
    // Multibyte characters may straddle network chunks.
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function parseBody(raw, contentType) {
  if (!raw) return {};
  if (contentType.includes("application/json")) {
    return JSON.parse(raw);
  }
  if (contentType.includes("application/x-www-form-urlencoded")) {
    return Object.fromEntries(new URLSearchParams(raw));
  }
  return {};
}

function campaignLabel(value) {
  return typeof value === "string" && /^[a-zA-Z][a-zA-Z0-9_-]{0,99}$/.test(value) && !/\d{9,}/.test(value) ? value : "";
}

function cleanLead(fields) {
  // Preserve quotes, line endings and literal backslashes in the buyer's brief.
  const required = {};
  for (const key of Object.keys(FIELD_LIMITS)) {
    required[key] = typeof fields[key] === "string" ? fields[key].replace(/\r\n?/g, "\n") : "";
  }
  return {
    ...required,
    email: required.email.toLowerCase(),
    qaTest: isQaRequest(fields),
    campaignSource: campaignLabel(fields.campaign_source),
    campaignMedium: campaignLabel(fields.campaign_medium),
    campaignName: campaignLabel(fields.campaign_name),
    landingPath: typeof fields.first_landing_path === "string" && /^\/[a-z0-9/-]{0,99}$/.test(fields.first_landing_path) && !/\d{9,}/.test(fields.first_landing_path) ? fields.first_landing_path : "",
    phone: normalizePhone(fields.phone || ""),
    website: sanitizeText(fields.website || fields.url || fields.companyWebsite || fields.company_website, 500),
    pageUrl: sanitizeText(fields.pageUrl || fields.page_url, 500),
    referrer: sanitizeText(fields.referrer, 500),
    userAgent: sanitizeText(fields.userAgent || fields.user_agent, 500),
  };
}

function formatValue(value) {
  return value ? String(value) : "-";
}

function escapeHeader(value) {
  return String(value || "").replace(/[\r\n]+/g, " ").trim();
}

function toBase64(value) {
  return Buffer.from(String(value || ""), "utf8").toString("base64");
}

function formatSmtpDataBlock(message) {
  return String(message || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) => (line.startsWith(".") ? `.${line}` : line))
    .join("\r\n");
}

async function readSmtpResponse(socket) {
  const chunks = [];
  while (true) {
    const [chunk] = await require("node:events").once(socket, "data");
    const text = chunk.toString("utf8");
    chunks.push(text);
    const lines = text.split(/\r?\n/).filter(Boolean);
    const lastLine = lines[lines.length - 1] || "";
    if (/^\d{3} /.test(lastLine)) {
      return chunks.join("");
    }
  }
}

async function sendSmtpCommand(socket, command, expectedCodes) {
  if (command) {
    socket.write(`${command}\r\n`);
  }
  const response = await readSmtpResponse(socket);
  const code = Number(response.slice(0, 3));
  if (!expectedCodes.includes(code)) {
    throw new Error(`SMTP command failed: ${command || "greeting"} -> ${response.trim()}`);
  }
  return response;
}

async function sendLeadAlertEmail(record) {
  const smtpUser = sanitizeEmail(
    process.env.VESTED_SMTP_USER ||
    process.env.SMTP_USER ||
    process.env.PRIVATE_EMAIL_USERNAME
  );
  const smtpPass = sanitizeText(
    process.env.VESTED_SMTP_PASS ||
    process.env.SMTP_PASS ||
    process.env.PRIVATE_EMAIL_PASSWORD,
    255
  );
  const smtpHost = sanitizeText(
    process.env.VESTED_SMTP_HOST ||
    process.env.SMTP_HOST ||
    process.env.PRIVATE_EMAIL_SMTP_HOST ||
    "mail.privateemail.com",
    255
  );
  const smtpPort = Number(
    sanitizeText(
      process.env.VESTED_SMTP_PORT ||
      process.env.SMTP_PORT ||
      process.env.PRIVATE_EMAIL_SMTP_PORT ||
      465,
      16
    )
  );
  const fromEmail = sanitizeEmail(
    process.env.VESTED_BUSINESS_MAILBOX ||
    process.env.CONTACT_FROM ||
    DEFAULT_BUSINESS_MAILBOX
  );
  const alertRecipients = String(
    process.env.VESTED_LEAD_ALERT_TO ||
    process.env.CONTACT_DESTINATION ||
    fromEmail
  )
    .split(",")
    .map((item) => sanitizeEmail(item))
    .filter(Boolean)
    .slice(0, 5);

  if (!smtpUser || !smtpPass || !smtpHost || !smtpPort || alertRecipients.length === 0) {
    throw new Error("smtp_not_configured");
  }

  if (smtpUser !== fromEmail) {
    throw new Error("smtp_sender_mismatch");
  }

  const tls = await import("node:tls");
  const socket = tls.connect({
    host: smtpHost,
    port: smtpPort,
    servername: smtpHost,
    rejectUnauthorized: true,
  });
  socket.setTimeout(10000);
  socket.on("timeout", () => {
    socket.destroy(new Error("SMTP timeout"));
  });

  await new Promise((resolve, reject) => {
    socket.once("secureConnect", resolve);
    socket.once("error", reject);
  });

  const subject = `${record.qaTest ? "[QA TEST - NOT A LEAD] " : ""}New Vested KSA inquiry: ${record.company || record.name}`;
  const bodyLines = [
    record.qaTest ? "Synthetic QA test. Exclude from genuine leads; no sales follow-up." : "New Vested KSA inquiry received.",
    "",
    "Lead",
    `- Name: ${formatValue(record.name)}`,
    `- Email: ${formatValue(record.email)}`,
    `- Company: ${formatValue(record.company)}`,
    `- Country: ${formatValue(record.country)}`,
    `- Service interest: ${formatValue(record.service)}`,
    `- Phone: ${formatValue(record.phone)}`,
    "",
    "Message",
    record.message || "-",
    "",
    "Attribution",
    `- First landing: ${formatValue(record.landingPath)}`,
    `- Campaign source: ${formatValue(record.campaignSource)}`,
    `- Campaign medium: ${formatValue(record.campaignMedium)}`,
    `- Campaign name: ${formatValue(record.campaignName)}`,
    `- Page URL: ${formatValue(record.pageUrl)}`,
    `- Referrer: ${formatValue(record.referrer)}`,
    `- User Agent: ${formatValue(record.userAgent)}`,
  ];

  const message = [
    `From: Vested KSA <${fromEmail}>`,
    `To: ${alertRecipients.join(", ")}`,
    `Reply-To: ${escapeHeader(record.email)}`,
    `Subject: ${escapeHeader(subject)}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
    "",
    bodyLines.join("\n"),
    "",
  ].join("\r\n");

  try {
    await sendSmtpCommand(socket, null, [220]);
    await sendSmtpCommand(socket, "EHLO vestedksa.com", [250]);
    await sendSmtpCommand(socket, "AUTH LOGIN", [334]);
    await sendSmtpCommand(socket, toBase64(smtpUser), [334]);
    await sendSmtpCommand(socket, toBase64(smtpPass), [235]);
    await sendSmtpCommand(socket, `MAIL FROM:<${fromEmail}>`, [250]);
    for (const recipient of alertRecipients) {
      await sendSmtpCommand(socket, `RCPT TO:<${recipient}>`, [250, 251]);
    }
    await sendSmtpCommand(socket, "DATA", [354]);
    socket.write(`${formatSmtpDataBlock(message)}\r\n.\r\n`);
    await sendSmtpCommand(socket, null, [250]);
    await sendSmtpCommand(socket, "QUIT", [221]);
  } finally {
    socket.end();
  }
}

module.exports = async function handler(req, res) {
  res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
  setCorsHeaders(req, res);
  const native = req.method === "POST" && (req.headers["content-type"] || "").includes("application/x-www-form-urlencoded")
    && (req.headers.accept || "").includes("text/html");
  let locale;
  function reply(status, payload) {
    res.statusCode = status;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", native ? "text/html; charset=utf-8" : "application/json; charset=utf-8");
    res.end(native ? formResult(locale, payload.mailAccepted === true) : JSON.stringify(payload));
  }

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "POST") {
    reply(405, {
      ok: false,
      error: "Method not allowed.",
    });
    return;
  }

  try {
    if (!isAllowedOrigin(req)) {
      reply(403, {
        ok: false,
        error: "Origin not allowed.",
      });
      return;
    }

    const contentLength = Number(req.headers["content-length"] || 0);
    if (contentLength > MAX_BODY_BYTES) {
      reply(413, {
        ok: false,
        error: "Request body too large.",
      });
      return;
    }

    if (!applyRateLimit(req)) {
      reply(429, {
        ok: false,
        error: "Too many requests. Please try again later.",
      });
      return;
    }

    const raw = await readBody(req);
    let fields;
    try {
      fields = parseBody(raw, req.headers["content-type"] || "");
    } catch (_err) {
      reply(400, {
        ok: false,
        error: "Invalid request body.",
      });
      return;
    }
    locale = fields?.locale;
    const lead = cleanLead(fields || {});

    if (lead.website) {
      reply(200, {
        ok: true,
        message: "Thank you for reaching out. We aim to send an initial reply within 24 hours.",
      });
      return;
    }

    if (Object.entries(FIELD_LIMITS).some(([field, max]) => lead[field].length > max)) {
      reply(413, { ok: false, code: "field_too_long", error: "A field exceeds the character limit." });
      return;
    }
    if (Object.keys(FIELD_LIMITS).some((key) => !lead[key].trim())) {
      reply(400, {
        ok: false,
        error: "Please complete all required fields.",
      });
      return;
    }

    if (!isValidEmail(lead.email)) {
      reply(400, {
        ok: false,
        error: "Please provide a valid email address.",
      });
      return;
    }

    await sendLeadAlertEmail(lead);

    const demandText = `${lead.service} ${lead.message}`.toLowerCase();
    const demandContext = `${lead.service} ${lead.country} ${lead.message}`.toLowerCase();
    const language = detectLanguage(lead.message);
    const fit = assessFit(demandText, language, { selectedService: Boolean(CONTACT_SERVICE_IDS[lead.service]) });
    scheduleDemandCapture(req, {
      synthetic: lead.qaTest,
      source: "contact_inquiry",
      messageKey: String(req.headers["idempotency-key"] || `${lead.service}:${lead.country}:${lead.message}`),
      question: demandText,
      demandContext,
      agentReply: "",
      language,
      fit,
      skillId: "contact_inquiry",
      matchedServices: CONTACT_SERVICE_IDS[lead.service] ? [CONTACT_SERVICE_IDS[lead.service]] : [],
      answerAdequacy: "unanswered",
      promptInjectionDetected: false,
    });

    reply(200, {
      ok: true,
      mailAccepted: true,
      message: "Thank you for reaching out. We aim to send an initial reply within 24 hours.",
    });
  } catch (error) {
    if (error.message === "Request body too large") {
      reply(413, { ok: false, error: error.message });
      return;
    }
    reply(500, {
      ok: false,
      error: "Vested contact delivery is temporarily unavailable.",
      reason: process.env.NODE_ENV === "development" ? String(error && error.message ? error.message : error) : undefined,
    });
  }
};
