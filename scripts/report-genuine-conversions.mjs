import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { isQaCampaign } = require('../lib/qa-traffic.cjs');
const events = require('../data/analytics-events.json');
const actions = new Set([...events.contactAndEngagementEvents.map(item => item.name),
  'service_path_select', 'lead_cta_click', 'lead_form_start', 'lead_form_error', 'view_key_page']);
const machineEvents = new Set(events.supportingEvents.filter(name =>
  /^(?:agent_|mcp_|a2a_|demand_|markdown_|llms_|openapi_|inquiry_|crawler_|answer_)/.test(name)));
const outcomes = ['inboxReceipts', 'verifiedInquiries', 'qualifiedOpportunities', 'meetingsHeld', 'proposals', 'wins'];

function validCount(value) {
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || !['number', 'string'].includes(typeof value)) {
    throw new Error('Invalid aggregate count');
  }
  return Number(value);
}

// Only aggregate labels and counts leave this function. A browser event never
// supplies a sales outcome, even if its name contains "qualified" or "win".
export function summarizeConversions(input) {
  if (input.company !== 'Vested KSA' || String(input.propertyId) !== '529693438') throw new Error('Vested identity mismatch');
  if (![input.period?.start, input.period?.end].every(value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) || input.period.start > input.period.end || !Array.isArray(input.rows)) throw new Error('Period and aggregate rows required');
  const result = {
    company: 'Vested KSA', propertyId: '529693438', period: { start: input.period.start, end: input.period.end },
    attributedMailAcceptances: 0, attributedInteractions: {}, qaExcluded: 0, machineOrDiagnosticEvents: 0,
    unattributedUnverified: 0, reviewedSales: Object.fromEntries(outcomes.map(name => [name, null])),
  };
  if (input.reviewedSales) {
    if (input.reviewedSales.confirmedDeduplicated !== true || input.reviewedSales.source !== 'reviewed_sales_record') {
      throw new Error('Separate verified sales counts required');
    }
    for (const key of outcomes) {
      if (Object.hasOwn(input.reviewedSales, key)) result.reviewedSales[key] = validCount(input.reviewedSales[key]);
    }
  }
  for (const row of input.rows) {
    const count = validCount(row.eventCount);
    const name = String(row.eventName || '');
    const qa = name.startsWith('qa_') || row.synthetic === true || row.agentClass === 'validation-probe' ||
      [row.source, row.sessionSource, row.firstUserSource, row.campaignSource].some(value => String(value || '').toLowerCase() === 'owner_qa') ||
      [row.campaign, row.sessionCampaign, row.campaignName].some(isQaCampaign);
    if (qa) { result.qaExcluded += count; continue; }
    if (machineEvents.has(name) || row.agentClass) { result.machineOrDiagnosticEvents += count; continue; }
    if (!actions.has(name)) continue;
    const source = String(row.source || row.sessionSource || row.campaignSource || '').toLowerCase().trim();
    if (!source || ['(not set)', '(data not available)', '(other)', 'unassigned'].includes(source)) {
      result.unattributedUnverified += count;
      continue;
    }
    if (name === 'lead_form_submit') result.attributedMailAcceptances += count;
    else result.attributedInteractions[name] = (result.attributedInteractions[name] || 0) + count;
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(JSON.stringify(summarizeConversions(JSON.parse(fs.readFileSync(0, 'utf8'))), null, 2) + '\n');
}
