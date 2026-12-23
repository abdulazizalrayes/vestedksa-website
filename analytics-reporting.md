# Vested KSA Analytics Reporting

Monthly review owner: Vested KSA marketing/operations

## Primary Business Questions

1. Which countries are sending qualified market-entry traffic?
2. Which service pages and guide topics create contact intent?
3. Which languages are being used or requested?
4. Where do visitors leave before contacting Vested KSA?

## Sales outcomes
Count distinct, verified company inquiries in the sales record. Qualify only after confirming a Saudi milestone, responsible contact, timing and commercial fit. Track meetings held, scoped opportunities, proposals and wins separately. Exclude QA and duplicates.

The revised lead_form_submit signals SMTP acceptance only. Earlier client successes can include filtered submissions. Keep language switches, downloads, email, phone and WhatsApp clicks diagnostic. Never add overlapping CTA events together.

Use `page_locale` (en, ar, zh-Hans) for reporting. Map the legacy `language` parameter and zh code when comparing older data. Use `npm run report:genuine-conversions` with aggregate rows for diagnostics. Optional verified, deduplicated sales counts come only from a separate owner-reviewed aggregate. Unknown values remain null. Never add stages to one another.

Review by segment and language at 28 and 56 days after release. Compare non-overlapping windows, separating search impressions, AI placements, accepted forms, verified contacts, qualified projects, meetings, proposals and wins. Keep clicks to email, WhatsApp and phone distinct from actual replies. Exclude restaurants and retail from prospect counts. Count recurring needs or substantial projects with a credible organization, sponsor and next decision. Keep company names out of analytics.

Supporting events
- `service_path_select`
- `lead_form_error`

- `lead_form_start`
- `lead_cta_click`
- `view_key_page`
- `cookie_consent_update`

## Monthly Dashboard Views

Review these dimensions and metrics every month:

- Traffic by country, city, source, medium, and landing page.
- Leads by country, service interest, source, medium, and landing page.
- Language switch clicks by `from_locale`, `to_locale`, and `page_path`.
- Checklist downloads by page path and source.
- Email clicks and contact-form starts compared with successful submissions.
- Search Console queries, impressions, clicks, average position, and indexed pages.
- Vercel log hits for `/llms.txt`, `/openapi.json`, `/data/`, `/.well-known/`, `/api/mcp`, and `/api/a2a`.
- MCP tool-call counts by tool name from privacy-safe server logs.
- A2A Agent Concierge calls by selected skill and coarse fit outcome from privacy-safe server logs.
- Exclude `validation-probe` traffic from commercial funnel counts so release checks do not look like demand.

## Recommended Segments

- Saudi market-entry intent: visitors landing on `/services`, `/why-saudi`, `/faq`, or any `/insights/` guide.
- Conversion intent: visitors with `lead_cta_click`, `lead_form_start`, `email_click`, or `checklist_download_click`.
- Language demand: visitors with `language_switch_click`, grouped by destination language and country.
- High-value geography: traffic and leads from GCC, United States, United Kingdom, China, India, Germany, and France.

## Monthly Actions

- Add or improve one guide for a high-impression, low-click Search Console query.
- Improve one page with high contact-form starts but low submissions.
- Review country and language demand before adding more localized content.
- Check that the sitemap is submitted and key pages remain indexed in Search Console.
- Confirm the top lead sources are represented in next month's content and outreach plan.
- Review Vercel logs for AI crawler/resource reads and MCP usage.
- Run `node scripts/validate-agent-readiness.js` after major content or routing updates.
- Review `/data/analytics-events.json` for the approved event taxonomy before adding or renaming events.
- Review `/docs/advanced-analytics-playbook.md` during monthly Search Console and GA4 reporting.

## Agent And AI Referral Checks

Use these operational checks until a dedicated approved logging sink is added:

- Vercel logs containing `agent_readiness_event`.
- Vercel logs where path contains `/api/mcp`.
- Vercel logs where path contains `/api/a2a` and events `a2a_metadata_read`, `a2a_message_send`, `a2a_non_fit_routed`, `a2a_inquiry_prepared`, or `a2a_error`.
- Vercel logs where path contains `/llms.txt`, `/openapi.json`, `/data/`, or `/.well-known/`.
- Vercel logs where path contains `/data/answer-engine.json`, `/data/source-map.json`, `/data/agent-manifest.json`, or `/data/procurement-routing.json`.
- GA4 referral/source reports for AI assistants and agent browsers.
- Search Console URL inspection for `llms.txt`, `openapi.json`, `/data/company.json`, and guide pages.

Do not log full prompts, personal information, private inquiry details, IDs, bank data, passports, confidential documents, full user agents, IP addresses, or query strings.

## Agent Funnel Report

Generate an aggregate from the authenticated Vested Vercel project. On the Hobby plan, run this within the one-hour runtime-log retention window:

```bash
npx vercel logs --project project-ivd9v --environment production --since 1h --query 'agent_readiness_event' --json --limit 1000 --no-branch \
  | npm run --silent report:agent-funnel
```

The report counts discovery, A2A messages, good/maybe/not-fit outcomes, inquiry preparations, non-fit routes, errors, selected skills, and broad agent classes. It ignores raw Vercel envelope fields and excludes validation probes by default. Use `npm run --silent report:agent-funnel -- --json` for structured output. Do not treat request counts as unique people or companies.

For durable trend reporting, configure `GA4_API_SECRET` on the Vested Vercel production project after owner approval. The server telemetry then sends the same allowlisted dimensions to Vested GA4 property `529693438` through Measurement Protocol with non-personalized ads enabled. Never reuse another company's GA4 secret or measurement ID.

## Three-language sales review

Group home interactions by page_locale and service_path_select (market-entry, suppliers, operations). Match the corresponding inquiry service values (launch, vendor, operations). Keep combined requests separate until Sales identifies the primary need. Preserve secondary needs in the sales record without double-counting the company. Compare verified inquiries, qualified conversations, meetings and proposals. No click, download or browser event alone proves receipt.
