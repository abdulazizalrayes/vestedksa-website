import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeConversions } from '../scripts/report-genuine-conversions.mjs';
const input = rows => ({ company: 'Vested KSA', propertyId: '529693438', period: { start: '2026-11-11', end: '2026-11-11' }, rows });
test('conversion report separates genuine, historical QA, new QA and uncertainty', () => {
  const result = summarizeConversions(input([
    { eventName: 'lead_form_submit', eventCount: 2, source: 'google' },
    { eventName: 'lead_form_submit', eventCount: 1, source: 'owner_qa' },
    { eventName: 'lead_form_submit', eventCount: 1, campaign: 'vested_attribution_20261111' },
    { eventName: 'qa_whatsapp_click', eventCount: 1 },
    { eventName: 'lead_form_submit', eventCount: 1, source: '(not set)' },
    { eventName: 'lead_form_submit', eventCount: 1 },
  ]));
  assert.equal(result.attributedMailAcceptances, 2);
  assert.equal(result.reviewedSales.qualifiedOpportunities, null);
  assert.equal(result.qaExcluded, 3);
  assert.equal(result.unattributedUnverified, 2);
});
test('conversion report rejects another company and invalid counts', () => {
  assert.throws(() => summarizeConversions({ ...input([]), propertyId: '1' }), /identity/);
  assert.throws(() => summarizeConversions(input([{ eventCount: -1 }])), /count/);
});

test('clicks, automated reads, accepted mail and reviewed sales stay separate', () => {
  const data = input([
    { eventName: 'phone_click', eventCount: 8, source: 'google' },
    { eventName: 'whatsapp_click', eventCount: 2, source: 'bing' },
    { eventName: 'markdown_representation_read', eventCount: 19 },
    { eventName: 'lead_form_submit', eventCount: 3, source: 'google' },
    { eventName: 'qualifiedOpportunities', eventCount: 99, source: 'google' },
    { eventName: 'qa_lead_form_submit', eventCount: 10 },
  ]);
  const reviewedSales = { confirmedDeduplicated: true, source: 'reviewed_sales_record', qualifiedOpportunities: 1, wins: 0 };
  const summary = summarizeConversions({ ...data, reviewedSales });
  assert.equal(summary.attributedMailAcceptances, 3);
  assert.equal(summary.qaExcluded, 10);
  assert.equal(summary.machineOrDiagnosticEvents, 19);
  assert.deepEqual(summary.attributedInteractions, { phone_click: 8, whatsapp_click: 2 });
  assert.equal(summary.reviewedSales.qualifiedOpportunities, 1);
  assert.equal(summary.reviewedSales.wins, 0);
  assert.equal(summary.reviewedSales.proposals, null);
  assert.throws(() => summarizeConversions({ ...data, reviewedSales: { wins: 2 } }), /verified/);
});
