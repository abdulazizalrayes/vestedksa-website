#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { XMLParser } from "fast-xml-parser";
import * as parse5 from "parse5";

const ROOT = process.cwd();
const BASE_URL = "https://vestedksa.com";
const ANALYTICS_LOADER_SRC = "/analytics-loader.js?v=20261223-1";
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "markdown/manifest.json"), "utf8"));
const company = JSON.parse(fs.readFileSync(path.join(ROOT, "data/company.json"), "utf8"));
const RETIRED_LINKS = [
  { hostname: "twitter.com", pathname: "/vestedksa" },
  { hostname: "misa.gov.sa", pathname: "/faq/" },
];

function read(file) {
  return fs.readFileSync(path.join(ROOT, file), "utf8");
}

function htmlFileForPath(route) {
  if (route === "/") return "index.html";
  if (route === "/ar") return "ar/index.html";
  if (route === "/zh") return "zh/index.html";
  return `${route.replace(/^\//, "")}.html`;
}

function attr(node, name) {
  return (node.attrs || []).find((item) => item.name === name)?.value || "";
}

function textContent(node) {
  if (node.nodeName === "#text") return node.value || "";
  return (node.childNodes || []).map(textContent).join("");
}

function walk(node, callback) {
  callback(node);
  (node.childNodes || []).forEach((child) => walk(child, callback));
}

function walkJson(value, callback) {
  if (!value || typeof value !== "object") return;
  callback(value);
  if (Array.isArray(value)) {
    value.forEach((item) => walkJson(item, callback));
    return;
  }
  Object.values(value).forEach((item) => walkJson(item, callback));
}

const sitemap = new XMLParser({ ignoreAttributes: false }).parse(read("sitemap.xml"));
const sitemapEntries = Array.isArray(sitemap.urlset.url) ? sitemap.urlset.url : [sitemap.urlset.url];
const sitemapUrls = sitemapEntries.map((entry) => entry.loc).sort();
const canonicalUrls = manifest.entries.map((entry) => entry.canonical).sort();
assert.deepEqual(sitemapUrls, canonicalUrls, "sitemap must exactly match the canonical Markdown/HTML manifest");
assert.equal(new Set(sitemapUrls).size, sitemapUrls.length, "sitemap contains duplicate URLs");
assert.ok(sitemapEntries.every((entry) => /^\d{4}-\d{2}-\d{2}$/.test(String(entry.lastmod))), "every sitemap page needs a valid lastmod date");

const entityFacts = [];
for (const entry of manifest.entries) {
  const file = htmlFileForPath(entry.path);
  const html = read(file);
  const document = parse5.parse(html);
  const canonicals = [];
  const analyticsLoaders = [];
  const phoneLinks = [];
  const whatsAppLinks = [];
  const publicLinks = [];
  const jsonLd = [];

  walk(document, (node) => {
    if (node.tagName === "link" && attr(node, "rel") === "canonical") canonicals.push(attr(node, "href"));
    if (node.tagName === "a") {
      const href = attr(node, "href");
      publicLinks.push(href);
      if (href === "tel:+966500067865") phoneLinks.push(href);
      if (href.startsWith("https://wa.me/966500067865")) whatsAppLinks.push(href);
    }
    if (node.tagName !== "script") return;
    const src = attr(node, "src");
    if (src === ANALYTICS_LOADER_SRC) {
      analyticsLoaders.push(src);
      assert.ok(!(node.attrs || []).some((item) => item.name === "defer"), `${file} must initialize consent before inline page scripts`);
    }
    if (src) {
      const scriptUrl = new URL(src, BASE_URL);
      if (scriptUrl.hostname === "googletagmanager.com" || scriptUrl.hostname.endsWith(".googletagmanager.com")) {
        assert.fail(`${file} directly loads Google analytics outside the consent gate`);
      }
    }
    const scriptText = textContent(node);
    if (scriptText.includes("googletagmanager.com/gtag") || scriptText.includes("googletagmanager.com/gtm")) {
      assert.fail(`${file} contains an inline analytics consent bypass`);
    }
    if (attr(node, "type") === "application/ld+json") {
      assert.doesNotThrow(() => JSON.parse(scriptText), `${file} contains invalid JSON-LD`);
      jsonLd.push(JSON.parse(scriptText));
    }
  });

  assert.deepEqual(canonicals, [entry.canonical], `${file} must have one exact canonical URL`);
  assert.deepEqual(analyticsLoaders, [ANALYTICS_LOADER_SRC], `${file} must have one current consent-aware analytics loader`);
  assert.ok(phoneLinks.length > 0, `${file} must expose the verified Vested KSA phone link`);
  assert.ok(whatsAppLinks.length > 0, `${file} must expose the verified Vested KSA WhatsApp link`);
  for (const href of whatsAppLinks) {
    const message = new URL(href).searchParams.get("text") || "";
    assert.match(message, /Vested KSA/i, `${file} WhatsApp message must identify Vested KSA`);
  }
  for (const href of publicLinks) {
    let link;
    try {
      link = new URL(href, BASE_URL);
    } catch {
      continue;
    }
    assert.ok(
      !RETIRED_LINKS.some((retired) => link.hostname === retired.hostname && link.pathname === retired.pathname),
      `${file} contains a retired public link`,
    );
  }

  jsonLd.forEach((block) => {
    walkJson(block, (node) => {
      if (node["@id"] !== `${BASE_URL}/#organization` || Object.keys(node).length === 1) return;
      assert.ok([node["@type"]].flat().includes("Organization"), `${file} organization node must include Organization type`);
      entityFacts.push({ file, node });
    });
  });
}

assert.ok(entityFacts.length >= 4, "authoritative organization node is missing from key pages");
const expectedEntity = {
  name: company.name,
  legalName: company.legalName,
  alternateName: company.alternateNames,
  description: company.description,
  url: company.url,
  image: `${BASE_URL}/og-image.png`,
  logo: `${BASE_URL}/favicon.svg`,
  email: company.contact.email,
  telephone: company.contact.telephone,
  address: {
    "@type": "PostalAddress",
    addressLocality: company.operatingBase.city,
    addressCountry: company.operatingBase.countryCode,
  },
  areaServed: { "@type": "Country", name: "Saudi Arabia" },
  knowsLanguage: company.availableLanguages,
  sameAs: company.sameAs,
};
for (const { file, node } of entityFacts) {
  for (const [key, expected] of Object.entries(expectedEntity)) {
    assert.deepEqual(node[key], expected, `${file} organization ${key} conflicts with data/company.json`);
  }
}

const robots = read("robots.txt");
assert.match(
  robots,
  /^Content-Signal: search=yes, ai-input=yes, ai-train=no$/m,
  "robots.txt must publish the owner-approved Content-Signal policy",
);
for (const bot of ["GPTBot", "Google-Extended", "ClaudeBot", "CCBot", "Bytespider", "KimiBot", "meta-externalagent", "Applebot-Extended"]) {
  assert.match(robots, new RegExp(`User-agent: ${bot}\\nDisallow: /(?:\\n|$)`), `${bot} must be blocked under ai-train=no`);
}
for (const bot of ["Googlebot", "bingbot", "Applebot", "OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Perplexity-User", "Kimi-SearchBot", "Kimi-User", "meta-webindexer", "meta-externalfetcher", "facebookexternalhit"]) {
  assert.match(robots, new RegExp(`User-agent: ${bot}\\nContent-Signal: search=yes, ai-input=yes, ai-train=no\\nAllow: /`), `${bot} must remain available for search or user-directed retrieval`);
}

const vercel = JSON.parse(read("vercel.json"));
const globalHeaders = vercel.headers.find((entry) => entry.source === "/:path*")?.headers || [];
const globalHeaderMap = Object.fromEntries(globalHeaders.map((header) => [header.key.toLowerCase(), header.value]));
assert.equal(globalHeaderMap["content-signal"], "search=yes, ai-input=yes, ai-train=no");
assert.match(globalHeaderMap["content-security-policy-report-only"] || "", /report-uri \/api\/csp-report/);
assert.match(globalHeaderMap["content-security-policy"] || "", /default-src 'self'/);
assert.equal(globalHeaderMap["reporting-endpoints"], 'csp-endpoint="https://vestedksa.com/api/csp-report"');
assert.ok(fs.existsSync(path.join(ROOT, "api/csp-report.js")), "CSP reporting endpoint is missing");
const aiCatalogHeaders = vercel.headers.find((entry) => entry.source === "/.well-known/ai-catalog.json")?.headers || [];
const aiCatalogHeaderMap = Object.fromEntries(aiCatalogHeaders.map((header) => [header.key.toLowerCase(), header.value]));
assert.equal(aiCatalogHeaderMap["content-type"], "application/json; charset=utf-8");
assert.equal(aiCatalogHeaderMap["access-control-allow-origin"], "*");
const mutableAssetHeaders = vercel.headers.find((entry) => entry.source === "/(.*)\\.(js|css)")?.headers || [];
const mutableAssetHeaderMap = Object.fromEntries(mutableAssetHeaders.map((header) => [header.key.toLowerCase(), header.value]));
assert.equal(
  mutableAssetHeaderMap["cache-control"],
  "public, max-age=300, must-revalidate",
  "unversioned JavaScript and CSS must not use immutable browser caching",
);

const middleware = read("middleware.ts");
for (const route of ["/llms.txt", "/openapi.json", "/api/a2a", "/data/:path*", "/.well-known/:path*"]) {
  assert.ok(middleware.includes(`'${route}'`), `middleware telemetry coverage is missing ${route}`);
}
for (const event of ["crawler_visit", "llms_read", "openapi_read", "agent_resource_read"]) {
  assert.ok(middleware.includes(`'${event}'`), `middleware telemetry event is missing ${event}`);
}
assert.ok(!middleware.includes("markdown_representation_read"), "Markdown reads belong only to the response handler");
assert.equal(read("api/markdown.js").match(/markdown_representation_read/g)?.length, 1);
const telemetry = read("lib/server-agent-telemetry.cjs");
assert.ok(telemetry.includes("GA4_API_SECRET"), "server-side agent telemetry delivery is missing");
assert.ok(!telemetry.includes('headers["x-forwarded-for"]'), "agent telemetry must not record IP addresses");
assert.ok(!telemetry.includes("req.socket"), "agent telemetry must not inspect client sockets");

const a2aApi = read("api/a2a.js");
const mcpApi = read("api/mcp.js");
const abuseGuard = read("lib/agent-abuse-guard.cjs");
const concierge = read("lib/agent-concierge.cjs");
assert.ok(a2aApi.includes('PROTOCOL_VERSION = "1.0"'), "A2A endpoint must pin the supported protocol version");
assert.ok(a2aApi.includes('method !== "SendMessage"'), "A2A endpoint must expose only the declared direct-response method");
assert.ok(a2aApi.includes('"Cache-Control", "no-store"'), "A2A message responses must not be cached");
assert.ok(a2aApi.includes("32 * 1024"), "A2A endpoint must preserve the 32 KiB body limit");
assert.ok(mcpApi.includes("32 * 1024"), "MCP endpoint must preserve the 32 KiB body limit");
assert.ok(a2aApi.includes("blockedForMs") && mcpApi.includes("blockedForMs"), "agent endpoints must preserve the repeated-abuse safety brake");
assert.ok(!abuseGuard.includes("console."), "agent abuse guard must not log source identifiers");
assert.ok(!a2aApi.includes("api/contact"), "A2A endpoint must not call the contact endpoint");
assert.ok(!concierge.includes("fetch("), "Agent Concierge must remain deterministic and free of external side effects");
for (const token of ["storesConversation: false", "logsPromptOrPersonalData: false", "contactActionPerformed: false"]) {
  assert.ok(concierge.includes(token), `Agent Concierge safety contract missing ${token}`);
}

const assetSize = file => fs.statSync(path.join(ROOT, file)).size;
const mobile = assetSize("assets/hero-800.webp");
const desktop = assetSize("assets/hero-1440.webp");
assert.ok(mobile < 45 * 1024 && desktop < 100 * 1024, "Responsive image budget exceeded");
assert.ok(assetSize("assets/fonts/noto-sans-arabic.woff2") < 100 * 1024);
for (const file of ["index.html", "ar/index.html", "zh/index.html"]) {
  for (const image of ["hero-800.webp", "hero-1440.webp"]) {
    assert.ok(read(file).includes(image) && read("assets/business.css").includes(image));
  }
}
assert.ok(read("404.html").includes("noindex"));
assert.ok(assetSize("favicon.ico") > 0);

console.log(
  `Site integrity validation passed: ${sitemapUrls.length} canonical pages, ` +
  `${entityFacts.length} consistent organization nodes, consent gate on every page, ` +
  `phone and WhatsApp on every page, crawler policy aligned, mobile/desktop images ${mobile}/${desktop} bytes.`
);
