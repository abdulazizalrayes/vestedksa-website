import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const endpoint = new URL('../api/contact.js', import.meta.url);
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

async function submit(fields, native = false) {
  const sent = [];
  const demand = [];
  const require = createRequire(endpoint);
  const context = {
    Buffer, URLSearchParams, global: {}, process: { env: {} }, module: {}, sent,
    require: name => name.endsWith('demand-capture.cjs')
      ? { scheduleDemandCapture: (_, record) => demand.push(record) }
      : require(name),
  };
  vm.runInNewContext(read('api/contact.js') + '\nsendLeadAlertEmail = async record => sent.push(record);', context);
  const req = Object.assign(new EventEmitter(), {
    method: 'POST', headers: {
      'content-type': native ? 'application/x-www-form-urlencoded' : 'application/json',
      accept: native ? 'text/html' : 'application/json',
    },
  });
  const res = { setHeader() {}, end(value) { this.body = value; } };
  const pending = context.module.exports(req, res);
  const bytes = Buffer.from(native ? new URLSearchParams(fields).toString() : JSON.stringify(fields));
  const split = Math.max(1, bytes.indexOf('中') + 1);
  req.emit('data', bytes.subarray(0, split));
  req.emit('data', bytes.subarray(split));
  req.emit('end');
  await pending;
  return { ...res, sent, demand };
}

const data = {
  name: 'Buyer', company: 'Supplier', country: 'China', email: 'team@example.org',
  service: 'vendor', message: '"قائمة\n中\\new\\report"',
};

test('limits match all three forms and overlong submissions never reach mail', async () => {
  for (const [key, max] of Object.entries({ name: 120, email: 254, country: 120, company: 160, message: 4000 })) {
    for (const prefix of ['', 'ar/', 'zh/']) {
      assert.ok(read(prefix + 'contact.html').includes('name="' + key + '" maxlength="' + max + '"'));
    }
    const res = await submit({ ...data, [key]: 'x'.repeat(max + 1) });
    assert.equal(res.statusCode, 413);
    assert.equal(res.sent.length, 0);
    assert.equal(res.demand.length, 0);
  }
});

test('all six field boundaries preserve accepted text or reject it before delivery', async () => {
  const limits = { name: 120, email: 254, country: 120, company: 160, message: 4000, service: 80 };
  for (const native of [false, true]) {
    for (const [field, limit] of Object.entries(limits)) {
      for (const length of [limit - 1, limit, limit + 1]) {
        const suffix = field === 'email' ? '@example.org' : '';
        const value = (field === 'message' ? '中' : 'x').repeat(length - suffix.length) + suffix;
        const result = await submit({ ...data, [field]: value }, native);
        const label = [native ? 'form' : 'JSON', field, length].join(' ');
        assert.equal(result.statusCode, length > limit ? 413 : 200, label);
        assert.equal(result.sent.length, length > limit ? 0 : 1, label);
        if (length <= limit) assert.equal(result.sent[0][field], value, label);
        else assert.equal(result.demand.length, 0, label);
      }
    }
  }
});

test('Unicode, quotes, line breaks, literal backslashes and the final deadline survive', async () => {
  const message = data.message.padEnd(3990, '中') + '2027-01-31';
  const res = await submit({ ...data, message, campaign_name: 'team@example.org', campaign_source: 'partner' });
  assert.equal(res.statusCode, 200);
  assert.equal(JSON.parse(res.body).mailAccepted, true);
  assert.equal(res.sent[0].message, message);
  assert.equal(res.sent[0].campaignName, '');
  assert.equal(res.sent[0].campaignSource, 'partner');
  assert.equal(res.demand.length, 1);
});

test('native forms return static localized responses without rendering submitted text', async () => {
  for (const locale of ['en', 'ar', 'zh-Hans']) {
    const res = await submit({ ...data, message: '中'.repeat(4000), locale }, true);
    assert.equal(res.sent[0].message.length, 4000);
    assert.ok(res.body.includes('lang="' + locale + '"'));
    assert.equal(res.body.includes(data.email), false);
    assert.equal(res.body.includes('中'.repeat(12)), false);
  }
});

test('only consented landing labels survive a language change, then expire or clear on refusal', () => {
  const session = new Map();
  let consent = '';
  function page(path, search) {
    const window = { location: { origin: 'https://vestedksa.com', search }, dataLayer: [], addEventListener() {}, dispatchEvent() {} };
    const document = {
      readyState: 'loading', addEventListener() {}, createElement: () => ({}), head: { appendChild() {} },
      querySelector: () => ({ href: window.location.origin + path }),
    };
    vm.runInNewContext(read('analytics-loader.js'), {
      window, document, URL, URLSearchParams, CustomEvent,
      localStorage: { getItem: () => consent, setItem: (_, value) => { consent = value; } },
      sessionStorage: {
        getItem: key => session.get(key), setItem: (key, value) => session.set(key, value), removeItem: key => session.delete(key),
      },
    });
    return window;
  }
  const home = page('/ar', '?utm_source=referral&utm_campaign=launch&name=private&utm_medium=a%40example.org');
  home.VestedAnalytics.track('lead_form_start');
  assert.equal(session.size, 0);
  home.VestedConsent.accept();
  assert.equal(JSON.stringify([...session]).includes('private'), false);
  const contact = page('/zh/contact', '?utm_source=overwritten');
  contact.VestedAnalytics.track('lead_form_submit');
  const event = contact.dataLayer.at(-1)[2];
  assert.equal(event.campaign_source, 'referral');
  assert.equal(event.campaign_name, 'launch');
  assert.equal(event.campaign_medium, undefined);
  assert.equal(event.first_landing_path, '/ar');
  session.set('vested-ksa-landing', JSON.stringify({ until: 1, campaign_source: 'expired' }));
  assert.equal(page('/contact', '').VestedAnalytics.campaign().campaign_source, undefined);
  contact.VestedConsent.decline();
  assert.equal(session.size, 0);
  assert.equal(contact.VestedAnalytics.campaign().campaign_name, undefined);
});
