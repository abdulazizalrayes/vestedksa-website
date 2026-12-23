import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source = fs.readFileSync(new URL('../assets/inquiry.js', import.meta.url), 'utf8');
function run(search) {
  const commands = [];
  const window = { location: { search }, addEventListener() {}, VestedConsent: { getStatus: () => 'accepted' },
    gtag(...args) { commands.push(args); } };
  const document = { documentElement: { lang: 'en' }, querySelectorAll: () => [], addEventListener() {}, readyState: 'loading',
    head: { appendChild() {} }, createElement: () => ({}) };
  const context = vm.createContext({ window, document, URLSearchParams,
    localStorage: { getItem: () => 'accepted' },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} } });
  vm.runInContext(fs.readFileSync(new URL('../analytics-loader.js', import.meta.url), 'utf8'), context);
  commands.length = 0;
  vm.runInContext(source, context);
  return { context, window, commands };
}

test('existing approved QA URL supplies campaign fields without sending a request', () => {
  const state = run('?utm_source=owner_qa&utm_medium=verification&utm_campaign=vested_delivery_20261111');
  for (const event of ['lead_form_start', 'lead_form_submit']) {
    state.context.pushDataLayerEvent(event, { form_name: 'contact' });
    const [command, name, payload] = state.commands.at(-1);
    assert.equal(command, 'event');
    assert.equal(name, `qa_${event}`);
    assert.equal(payload.campaign_source, 'owner_qa');
    assert.equal(payload.campaign_medium, 'verification');
    assert.equal(payload.campaign_name, 'vested_delivery_20261111');
    assert.equal(payload.send_to, 'G-7STG2HDV42');
    assert.equal(state.window.dataLayer.at(-1).campaign_name, payload.campaign_name);
  }
  assert.equal(state.commands.length, 2);
});

test('missing, duplicate, personal and malformed campaign values are not forwarded', () => {
  for (const query of ['', '?utm_campaign=a&utm_campaign=b', '?utm_campaign=user%40example.com',
    '?utm_campaign=phone966500067865', '?utm_campaign=%3Cscript%3E', '?utm_campaign=' + 'a'.repeat(101)]) {
    const state = run(query);
    state.context.pushDataLayerEvent('lead_form_submit', { form_name: 'contact' });
    assert.equal(state.commands[0][2].campaign_name, undefined);
    assert.equal(state.commands[0][2].send_to, 'G-7STG2HDV42');
  }
});

test('genuine analytics events remain unchanged', () => {
  const state = run('?utm_source=google');
  state.context.pushDataLayerEvent('view_key_page', { page_type: 'contact' });
  assert.deepEqual(JSON.parse(JSON.stringify(state.commands[0])),
    ['event', 'view_key_page', { page_type: 'contact' }]);
});

test('only explicit mail acceptance emits a form event', async () => {
  for (const accepted of [true, false, undefined]) {
    const { context, commands } = run('');
    const button = {};
    context.document.getElementById = () => ({
      querySelector: () => button, reset() {},
      classList: { add() {}, remove() {}, toggle() {} }
    });
    context.FormData = class { *[Symbol.iterator]() { yield ['service','vendor']; } };
    context.navigator = {};
    context.fetch = async () => ({ ok: true, json: async () => ({ok:true, mailAccepted: accepted}) });
    await context.handleFormSubmit({preventDefault() {}});
    assert.equal(commands.filter(c => c[1] === 'lead_form_submit').length, accepted ? 1 : 0);
  }
});

test('buyers can choose any main path, combine needs or change their minds', () => {
  const home = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const contact = fs.readFileSync(new URL('../contact.html', import.meta.url), 'utf8');
  const options = [...contact.matchAll(/<option value="([^"]*)"/g)].map(([, value]) => ({ value }));
  const flows = { 'market-entry': 'launch', suppliers: 'vendor', operations: 'operations' };
  for (const [fragment, service] of Object.entries(flows)) {
    assert.ok(home.includes('href="#' + fragment + '" class="path"'));
    const panel = home.split('<section id="' + fragment + '"')[1].split('</section>')[0];
    assert.ok(panel.includes('href="/contact?service=' + service + '"'));
  }
  assert.ok(home.includes('href="/contact?service=combined"'));
  for (const value of [...Object.values(flows), 'combined', 'invalid', 'launch&service=vendor']) {
    const { context } = run('?service=' + value);
    const heading = { textContent: 'Contact' };
    const hint = { textContent: 'Your request' };
    const choice = {
      value: '', options, form: { addEventListener() {} },
      addEventListener(type, fn) { this[type] = fn; }
    };
    context.document.getElementById = id => id === 'service' ? choice : hint;
    context.document.querySelector = () => heading;
    context.setupInquiry();
    const valid = !['invalid', 'launch&service=vendor'].includes(value);
    assert.equal(choice.value, valid ? value : '');
    assert.equal(hint.textContent !== 'Your request', valid);
    choice.value = 'finance';
    choice.change();
    assert.equal(hint.textContent, 'Your request');
    assert.equal(heading.textContent, 'Contact');
  }
});

test('every Vested homepage has three local paths plus combined intake and eight service links', () => {
  for (const prefix of ['', 'ar/', 'zh/']) {
    const homepage = fs.readFileSync(new URL('../' + prefix + 'index.html', import.meta.url), 'utf8');
    const form = fs.readFileSync(new URL('../' + prefix + 'contact.html', import.meta.url), 'utf8');
    assert.ok(form.includes('action="/api/contact" method="post"'));
    assert.ok(form.includes('src="/assets/inquiry.js?v=20261223-1"'));
    for (const service of ['launch','operations','vendor','combined','formation','hr','finance','legal','workspace','logistics']) {
      assert.ok(homepage.includes('href="/' + prefix + 'contact?service=' + service + '"'));
      assert.ok(form.includes('value="' + service + '"'));
    }
    for (const locale of ['', 'ar/', 'zh/']) {
      assert.ok(form.includes('href="https://vestedksa.com/' + locale + 'contact"'));
    }
    for (const [,file] of homepage.matchAll(/href="(\/ksa-[^"]+\.txt)" download/g)) {
      assert.ok(fs.existsSync(new URL('..' + file, import.meta.url)));
    }
  }
});
