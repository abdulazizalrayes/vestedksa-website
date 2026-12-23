import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parse } from "parse5";
import { XMLParser } from "fast-xml-parser";

const origin = "https://vestedksa.com";
const read = file => fs.readFileSync(file, "utf8");
const urls = new XMLParser({ ignoreAttributes: false }).parse(read("sitemap.xml")).urlset.url;
const prefix = { en: "", ar: "/ar", "zh-Hans": "/zh" };
const pathFor = (route, lang) => prefix[lang] + (route === "/" ? "" : route) || "/";
const attributes = node => Object.fromEntries(node.attrs.map(a => [a.name, a.value]));
function* tags(node) {
  if (node.tagName) yield node;
  for (const child of node.childNodes || []) yield* tags(child);
}
const pages = new Map(urls.map(row => {
  const pathname = new URL(row.loc).pathname;
  const file = ["/", "/ar", "/zh"].includes(pathname)
    ? pathname.slice(1).replace(/^(ar|zh)$/, "$1/") + "index.html"
    : pathname.slice(1) + ".html";
  const nodes = [...tags(parse(read(file)))];
  const query = tag => nodes.filter(n => n.tagName === tag).map(attributes);
  return [pathname, { row, query, ids: new Set(nodes.map(n => attributes(n).id).filter(Boolean)) }];
}));

test("Every page family has reciprocal HTML and sitemap language links", () => {
  for (const [pathname, { row, query }] of pages) {
    const locale = query("html")[0].lang;
    const route = pathname.replace(/^\/(ar|zh)(?=\/|$)/, "") || "/";
    assert.ok(Object.hasOwn(prefix, locale), pathname);
    assert.equal(pathFor(route, locale), pathname);
    assert.equal(query("html")[0].dir, locale === "ar" ? "rtl" : "ltr", pathname);
    assert.equal(query("h1").length, 1, pathname);
    const expected = Object.fromEntries(Object.keys(prefix).map(lang => {
      const target = pathFor(route, lang);
      assert.ok(pages.has(target), target);
      return [lang, origin + target];
    }));
    expected["x-default"] = expected.en;
    const alternates = query("link").filter(a => a.rel === "alternate" && a.hreflang);
    assert.equal(alternates.length, 4, pathname);
    assert.deepEqual(Object.fromEntries(alternates.map(a => [a.hreflang, a.href])), expected, pathname);
    assert.deepEqual(Object.fromEntries(row["xhtml:link"].map(a => [a["@_hreflang"], a["@_href"]])), expected, pathname);
  }
});

test("In-site paths, anchors, forms and documents keep the visitor's language", () => {
  const downloads = new Set();
  for (const [pathname, { query }] of pages) {
    const lang = query("html")[0].lang;
    const languages = query("a").filter(link => link.hreflang);
    assert.equal(languages.length, 3, pathname);
    const route = pathname.replace(/^\/(ar|zh)(?=\/|$)/, "") || "/";
    for (const locale of Object.keys(prefix)) {
      const choice = languages.find(a => a.hreflang === locale);
      assert.equal(choice?.href, pathFor(route, locale), pathname + " language link " + locale);
      assert.equal(choice["aria-current"], lang === locale ? "page" : undefined);
    }
    for (const { href, hreflang } of query("a")) {
      if (hreflang) continue;
      if (!href?.startsWith("/") && !href?.startsWith("#")) continue;
      const link = new URL(href, origin + pathname);
      const target = link.pathname;
      if (target.endsWith(".txt")) {
        const suffix = lang === "en" ? "" : "-" + lang.slice(0, 2);
        assert.equal(target.replace(/-(ar|zh)\.txt$/, ".txt").slice(0, -4) + suffix + ".txt", target);
        assert.ok(fs.existsSync(target.slice(1)), target);
        downloads.add(target);
        continue;
      }
      const page = pages.get(target);
      assert.ok(page, pathname + " links to an unknown route " + href);
      assert.equal(page.query("html")[0].lang, lang, pathname + " links to " + href);
      if (link.hash) assert.ok(page.ids.has(link.hash.slice(1)), pathname + " links to " + href);
      if (link.searchParams.has("service")) {
        assert.ok(page.query("option").some(o => o.value === link.searchParams.get("service")), href);
      }
    }
    for (const form of query("form")) assert.equal(form.action, "/api/contact", pathname);
  }
  assert.equal(downloads.size, 12);
});

test("each offer connects a worked example to related guides and a localized service request", () => {
  const offers = { "saudi-market-entry": "launch", "saudi-supplier-qualification": "vendor", "saudi-managed-operations": "operations" };
  for (const locale of Object.keys(prefix)) {
    const site = prefix[locale];
    const mainLinks = path => {
      const source = path === "" ? "index" : path;
      const doc = parse(read([site.slice(1), source + ".html"].filter(Boolean).join("/")));
      const main = [...tags(doc)].find(t => t.tagName === "main");
      return [...tags(main)].filter(t => t.tagName === "a").map(t => attributes(t).href);
    };
    const targets = Object.keys(offers).map(slug => site + "/" + slug);
    const directory = mainLinks("services");
    for (const [slug, interest] of Object.entries(offers)) {
      const path = site + "/" + slug;
      assert.ok(directory.includes(path) && mainLinks("").includes(path), path);
      const entry = pages.get(path);
      assert.equal(entry.query("table").length, 1);
      assert.ok(entry.query("th").length >= 3 && entry.query("th").every(t => t.scope));
      assert.ok(mainLinks(slug).includes(site + "/contact?service=" + interest));
      assert.ok(mainLinks(slug).some(h => h.startsWith(site + "/insights/")));
    }
    const guides = [...pages.keys()].filter(p => p.startsWith(site + "/insights/"));
    assert.equal(guides.length, 8);
    for (const guide of guides) {
      assert.ok(directory.includes(guide), guide);
      assert.ok(mainLinks(guide.slice(site.length + 1)).some(h => targets.includes(h)), guide);
    }
  }
});
