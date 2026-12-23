"use strict";

const crypto = require("node:crypto");

const servicesData = require("../data/services.json");
const routingData = require("../data/agent-routing.json");
const inquirySchema = require("../data/project-inquiry-schema.json");
const {
  includesAny,
  chineseSkillContent,
  buildChineseResponseText,
  responseLanguage,
  arabicSkillContent,
  buildArabicResponseText,
  detectLanguage,
  nonFitReasonArabic,
} = require("./agent-localization.cjs");

const { answerBlocks } = require("../data/answer-engine.json");

function questionKey(text) {
  return normalize(text).replace(/[?؟。!.]+$/u, "").trim();
}

const reviewedQuestions = new Map();
for (const block of answerBlocks) {
  for (const version of [block, ...Object.values(block.translations)]) {
    reviewedQuestions.set(questionKey(version.question), block);
  }
}
// Keep the legacy query discoverable while citing current investment terminology.
reviewedQuestions.set(questionKey("What is the difference between MISA licensing and Commercial Registration in Saudi Arabia?"),
  answerBlocks.find(block => block.id === "misa-commercial-registration"));

function localizedAnswer(block, language) {
  return block.translations[language] || block;
}

function serviceAnswer(service) {
  if (service.id === PROCUREMENT) return "saudi-vendor-registration";
  if (["market-entry-planning", "company-formation-setup"].includes(service.id)) return "how-to-enter-saudi-market";
  return "saudi-managed-operations";
}

const SERVICE_NAMES = {
  "market-entry-planning": ["تخطيط دخول السوق", "市场进入规划"],
  "company-formation-setup": ["تأسيس الشركة", "公司设立"],
  "managed-local-operations": ["إدارة العمليات المحلية", "本地运营管理"],
  "hr-payroll-saudization": ["الموارد البشرية والرواتب والتوطين", "人力资源、薪资与用工本地化"],
  "finance-vat-zakat-controls": ["الضوابط المالية والضريبية", "财税管理"],
  "legal-compliance-coordination": ["تنسيق الامتثال والمراجعة القانونية", "合规与法律审核协调"],
  "workspace-facilities": ["المكاتب والمرافق", "办公场所与设施"],
  "vendor-registration-procurement-readiness": ["تأهيل الموردين", "供应商资质准备"],
};

function operatingAdvice(text, language) {
  const followUp = includesAny(text, ["quotation", "quotations", "local representation", "point of contact",
    "office", "follow up", "follow-up", "متابعة الموردين", "متابعة العملاء", "跟进", "本地代表"]);
  const locale = language === "ar" ? 1 : language === "zh-Hans" ? 2 : 0;
  const summary = followUp
    ? ["Vested KSA can coordinate local follow-up with a Saudi buyer or supplier. Agree who may contact them, what needs clarification and which decisions your team retains.",
      "يمكن لفريق Vested KSA متابعة المشتري أو المورد محلياً بعد تحديد نطاق التفويض والنقاط المطلوب توضيحها والقرارات التي تبقى لدى فريقكم.",
      "Vested KSA 可在当地跟进沙特买方或供应商。请先约定联系权限、待核实事项及由贵公司保留的决策权。"]
    : ["Vested KSA can coordinate payroll inputs, supplier invoices and office administration. Set the cutoff, exception process and approval limits with headquarters before the first cycle.",
      "يمكن لفريق Vested KSA تنسيق مدخلات الرواتب وفواتير الموردين والشؤون الإدارية. اتفق مع المقر على المواعيد ومعالجة الاستثناءات وحدود الاعتماد قبل الدورة الأولى.",
      "Vested KSA 可协助整理工资资料、核对供应商发票并协调办公室日常事务。首个工作周期开始前，先与总部确认截止日期、异常处理流程和审批权限。"];
  const question = followUp
    ? ["Which decision is pending and when does the buyer need an answer?", "ما القرار المعلّق ومتى يلزم الرد؟", "哪项决定尚待确认？需要在何时答复？"]
    : ["Which process needs local support first?", "ما أول إجراء يحتاج إلى دعم محلي؟", "哪项工作最先需要当地支持？"];
  return { shortAnswer: summary[locale], bestFollowUp: question[locale] };
}

const SOURCE_TITLES = {
  "/saudi-market-entry": ["Saudi market entry", "دخول السوق السعودي", "进入沙特市场"],
  "/saudi-supplier-qualification": ["Saudi supplier qualification", "تأهيل الموردين في السعودية", "沙特供应商资质准备"],
  "/saudi-managed-operations": ["Managed operations in Saudi Arabia", "إدارة العمليات في السعودية", "沙特本地运营"],
  "/services": ["Vested KSA services", "خدمات Vested KSA", "Vested KSA 服务"],
  "/insights/ksa-market-entry-guide-2026": ["Saudi market entry guide", "دليل دخول السوق السعودي", "沙特市场进入指南"],
  "/insights/foreign-ownership-saudi-arabia": ["Foreign ownership in Saudi Arabia", "الملكية الأجنبية في السعودية", "沙特外资持股"],
  "/insights/misa-licensing-commercial-registration-saudi-arabia": ["MISA investment registration and commercial registration", "التسجيل الاستثماري والسجل التجاري", "投资登记与商业登记"],
  "/insights/saudi-vendor-registration-aramco-pif": ["Saudi vendor registration", "تسجيل الموردين في السعودية", "沙特供应商注册"],
  "/insights/saudization-nitaqat-hr-saudi-arabia": ["Saudization and Nitaqat", "السعودة ونطاقات", "沙特化和 Nitaqat"],
  "/insights/vat-zakat-saudi-arabia": ["VAT and Zakat", "ضريبة القيمة المضافة والزكاة", "增值税与天课"],
  "/insights/saudi-e-invoicing-operating-controls": ["E-invoicing", "الفوترة الإلكترونية", "电子发票"],
};

function citedSource(url, language, fallback) {
  const parsed = new URL(url);
  const titles = SOURCE_TITLES[parsed.pathname.replace(/^\/(ar|zh)\//, "/")] ||
    (parsed.hostname === "eservices.misa.gov.sa" && ["MISA Updated Investment Law", "نظام الاستثمار المحدث", "沙特投资部更新版投资法"]) ||
    (parsed.hostname === "www.hrsd.gov.sa" && ["HRSD Nitaqat calculator", "حاسبة نطاقات", "Nitaqat 计算器"]);
  return { url, title: titles?.[language === "ar" ? 1 : language === "zh-Hans" ? 2 : 0] || fallback || "Vested KSA" };
}

function localizedSources(keys, language, services) {
  const prefix = language === "ar" ? "/ar" : language === "zh-Hans" ? "/zh" : "";
  const sources = services.map(service => citedSource(service.url, language));
  for (const source of keys.map(key => SOURCE_LIBRARY[key]).filter(Boolean)) {
    const path = new URL(source.url).pathname;
    if (SOURCE_TITLES[path]) {
      sources.push(citedSource("https://vestedksa.com" + prefix + path, language));
    } else if (!prefix || !sources.length) {
      sources.push(prefix ? citedSource("https://vestedksa.com" + prefix + "/services", language) : source);
    }
  }
  return [...new Map(sources.map(source => [source.url, source])).values()];
}

const SKILLS = new Set([
  "assess_market_entry_fit",
  "explain_vested_services",
  "compare_entry_paths",
  "build_90_day_launch_brief",
  "identify_misa_hr_tax_requirements",
  "prepare_vendor_readiness_plan",
  "prepare_project_inquiry",
  "explain_non_fit_routing",
]);

const SOURCE_LIBRARY = {
  company: {
    title: "Vested KSA public company data",
    url: "https://vestedksa.com/data/company.json",
  },
  services: {
    title: "Vested KSA public service data",
    url: "https://vestedksa.com/data/services.json",
  },
  capabilities: {
    title: "Vested KSA public capabilities",
    url: "https://vestedksa.com/data/capabilities.json",
  },
  routing: {
    title: "Vested KSA agent routing rules",
    url: "https://vestedksa.com/data/agent-routing.json",
  },
  inquiry: {
    title: "Vested KSA project inquiry schema",
    url: "https://vestedksa.com/data/project-inquiry-schema.json",
  },
  decisionTrees: {
    title: "Saudi market-entry decision trees",
    url: "https://vestedksa.com/data/decision-trees.json",
  },
  marketEntryGuide: {
    title: "Saudi Market Entry Guide 2026",
    url: "https://vestedksa.com/insights/ksa-market-entry-guide-2026",
  },
  misa: {
    title: "MISA Investment Registration and Commercial Registration in Saudi Arabia",
    url: "https://vestedksa.com/insights/misa-licensing-commercial-registration-saudi-arabia",
  },
  vatZakat: {
    title: "VAT and Zakat in Saudi Arabia",
    url: "https://vestedksa.com/insights/vat-zakat-saudi-arabia",
  },
  nitaqat: {
    title: "Saudization and Nitaqat in Saudi Arabia",
    url: "https://vestedksa.com/insights/saudization-nitaqat-hr-saudi-arabia",
  },
  eInvoicing: {
    title: "Saudi E-Invoicing and Finance Controls",
    url: "https://vestedksa.com/insights/saudi-e-invoicing-operating-controls",
  },
  vendorGuide: {
    title: "Saudi Vendor Registration Readiness",
    url: "https://vestedksa.com/insights/saudi-vendor-registration-aramco-pif",
  },
  vendorPack: {
    title: "Saudi Vendor Registration Evidence Pack",
    url: "https://vestedksa.com/ksa-vendor-registration-pack.txt",
  },
  launchPlan: {
    title: "90-Day Saudi Launch Plan",
    url: "https://vestedksa.com/ksa-90-day-launch-plan.txt",
  },
};

const NON_FIT_PATTERNS = [
  ["excluded-sector", ["restaurant", "restaurants", "retail", "retailer", "retailers", "مطعم", "مطاعم", "تجزئة", "餐厅", "餐馆", "餐饮", "零售"]],
  ["careers", ["job", "jobs", "career", "careers", "cv", "resume", "seeking employment", "looking for employment", "求职", "应聘", "简历", "hire me", "work for vested", "وظيفة", "وظائف", "سيرة ذاتية", "أبحث عن عمل", "اريد عمل", "أريد العمل لديكم"]],
  ["internships", ["intern", "internship", "internships", "实习", "intern role", "student training", "training course", "training request", "co-op placement", "coop placement", "تدريب", "دورة تدريبية", "برنامج تدريبي"]],
  ["vendor-sales", ["pitch software", "offer you our", "sell our software", "推销", "向贵公司销售", "sell you", "sell to vested", "become your supplier", "vendor pitch", "supplier pitch", "software demo", "agency services", "marketing services", "أبيع لكم", "أورد لكم", "أصبح مورداً لديكم", "اصبح موردا لديكم", "عرض خدماتنا عليكم", "تقديم خدماتي لكم"]],
  ["spam-or-seo-schemes", ["backlinks", "backlink", "外链", "guest post", "paid link", "link exchange", "bulk email", "casino", "crypto scheme", "باك لينك", "رابط مدفوع", "نشر ضيف", "عملات رقمية"]],
  ["retail-shopping", ["supplier directory", "consumer product", "购物", "buy a product", "shopping", "retail availability", "online store", "شراء منتج", "متجر إلكتروني", "متجر الكتروني", "بيع بالتجزئة"]],
  ["consumer-visa", ["旅游签证", "tourist visa", "family visit visa", "personal visa", "visit visa for me", "تأشيرة سياحية", "زيارة عائلية", "تأشيرة شخصية"]],
  ["unrelated", ["weather", "طقس", "天气", "restaurant booking", "hotel booking", "personal concierge", "local errands", "حجز مطعم", "حجز فندق", "خدمات شخصية"]],
];

const SERVICE_TERMS = {
  "market-entry-planning": ["evaluate saudi market", "90 day launch", "进入沙特", "市场准入", "市场进入", "进入市场", "落地", "前90天", "saudi launch", "entry into saudi", "enter the saudi market", "entering saudi", "expand into saudi", "saudi entry", "توسع", "إطلاق", "market entry", "entry path", "entry model", "launch plan", "saudi expansion", "دخول السوق", "التوسع في السعودية", "خطة الإطلاق", "خطة الاطلاق"],
  "company-formation-setup": ["设立公司", "公司设立", "注册公司", "成立公司", "外资", "投资登记", "商业登记", "公司注册", "تأسيس الشركة", "الملكية الأجنبية", "foreign ownership", "form saudi entity", "formation", "misa", "commercial registration", "saudi entity", "license", "licensing", "تأسيس شركة", "تأسيس كيان", "وزارة الاستثمار", "السجل التجاري", "ترخيص"],
  "managed-local-operations": ["operations", "internal controls", "quotation", "quotations", "local point of contact", "local representation", "local presence", "local follow-up", "follow up", "buyer follow-up", "متابعة الموردين", "متابعة العملاء", "التشغيل المحلي", "运营", "本地代表", "跟进", "local operations", "managed operations", "administration", "back office", "operating layer", "العمليات المحلية", "إدارة العمليات", "الادارة التشغيلية", "تشغيل الشركة"] ,
  "hr-payroll-saudization": ["employment contracts", "招聘", "人力资源", "工资", "薪资", "沙特化", "hr", "payroll", "hire", "hiring", "gosi", "qiwa", "saudization", "nitaqat", "الموارد البشرية", "الرواتب", "التوظيف", "التأمينات", "قوى", "السعودة", "نطاقات"],
  "finance-vat-zakat-controls": ["e invoicing", "增值税", "税务", "财务", "发票", "finance", "accounting", "vat", "zakat", "zatca", "e-invoicing", "invoice", "المالية", "المحاسبة", "ضريبة القيمة المضافة", "الزكاة", "هيئة الزكاة", "الفوترة الإلكترونية", "الفوترة الالكترونية"],
  "legal-compliance-coordination": ["contracts", "合规", "合同", "legal", "compliance", "governance", "contract", "due diligence", "قانوني", "الامتثال", "الحوكمة", "العقود", "العناية الواجبة"],
  "workspace-facilities": ["fit out", "办公室", "office", "workspace", "facility", "facilities", "fit-out", "it setup", "مكتب", "مساحة عمل", "مرافق", "تجهيز المكتب"],
  "vendor-registration-procurement-readiness": ["supplier onboarding", "supplier documents", "vendor prequalification", "supplier prequalification", "supplier qualification", "vendor readiness", "tenders", "supplier readiness", "تسجيل شركتنا كمورد", "تأهيل الموردين", "تسجيل المورد", "供应商注册", "供应商资质", "沙特阿美", "采购", "投标", "vendor registration", "vendor-registration", "supplier registration", "supplier-registration", "procurement", "tender", "aramco", "pif", "evidence pack", "تسجيل مورد", "تسجيل الموردين", "المشتريات", "مناقصة", "أرامكو", "صندوق الاستثمارات", "حزمة الأدلة"],
};

const AMBIGUOUS_SUPPLIER_TERMS = ["supplier", "vendor", "provider", "مورد", "مورداً", "مزود", "مقدم خدمة"];
const PROCUREMENT = "vendor-registration-procurement-readiness";
const SAUDI_CONTEXT = ["saudi", "ksa", "dammam", "riyadh", "jeddah", "السعودي", "المملكة", "الدمام", "جدة", "الرياض", "沙特", "利雅得", "吉达", "达曼"];
const DIRECT_CONTEXT = ["misa", "aramco", "qiwa", "saudization", "zatca", "nitaqat", "local supplier registration", "وزارة الاستثمار", "أرامكو", "ارامكو", "السعودة", "نطاقات", "沙特阿美"];
const EARLY_RESEARCH = ["early research", "no timeline", "بحث أولي", "دراسة أولية", "初步调研", "暂无时间表"];
const BUSINESS_INTENT = ["we", "our", "send us", "my company", "company needs", "i need", "request a consultation", "draft inquiry", "prepare inquiry", "نحن", "شركتنا", "نحتاج", "نرغب", "أحتاج", "我们", "我司", "需要", "本公司"];

function normalize(value) {
  return String(value || "").normalize("NFKC").toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

function detectNonFit(text, language = "en") {
  text = text.replace(/\bnot (?:looking for|seeking|applying for) (?:a )?(?:jobs?|employment|internships?)\b/g, "");
  for (const [id, terms] of NON_FIT_PATTERNS) {
    if (!includesAny(text, terms)) continue;
    const rule = routingData.notFit.find((item) => item.id === id);
    return {
      id,
      route: rule?.route || "do_not_use_project_inquiry",
      reason: language === "zh-Hans" ? "此类请求不适合通过 Vested KSA 项目咨询渠道处理。" : language === "ar"
        ? nonFitReasonArabic(id)
        : rule?.message || "This request is outside Vested KSA's market-entry inquiry scope.",
    };
  }
  return null;
}

function inferSkill(text, requestedSkill, language = "en") {
  if (detectNonFit(text, language)) return "explain_non_fit_routing";
  if (SKILLS.has(requestedSkill)) return requestedSkill;
  const reviewed = reviewedQuestions.get(questionKey(text));
  if (reviewed) return reviewed.skillId;
  if (includesAny(text, ["draft inquiry", "准备咨询", "起草咨询", "prepare inquiry", "inquiry draft", "contact vested", "proposal", "request a consultation", "إعداد استفسار", "تجهيز استفسار", "التواصل مع فيستد", "طلب استشارة"])) {
    return "prepare_project_inquiry";
  }
  if (includesAny(text, SERVICE_TERMS[PROCUREMENT])) {
    return "prepare_vendor_readiness_plan";
  }
  if (includesAny(text, ["90天", "90 天", "90 day", "90-day", "first three months", "launch brief", "launch plan", "90 يوم", "تسعين يوم", "أول ثلاثة أشهر", "خطة الإطلاق", "خطة الاطلاق"])) {
    return "build_90_day_launch_brief";
  }
  if (includesAny(text, ["投资登记", "商业登记", "增值税", "misa", "commercial registration", "nitaqat", "saudization", "vat", "zakat", "zatca", "e-invoicing", "payroll requirements", "وزارة الاستثمار", "السجل التجاري", "نطاقات", "السعودة", "ضريبة القيمة المضافة", "الزكاة", "الفوترة الإلكترونية", "متطلبات الرواتب"])) {
    return "identify_misa_hr_tax_requirements";
  }
  if (includesAny(text, ["比较", "进入模式", "compare", "entry path", "entry model", "branch", "subsidiary", "entity or", "formation option", "مقارنة", "مسار الدخول", "نموذج الدخول", "فرع", "شركة تابعة", "خيارات التأسيس"])) {
    return "compare_entry_paths";
  }
  if (includesAny(text, ["what can vested", "what is vested", "服务范围", "提供哪些服务", "what does vested", "vested services", "which services", "how can vested", "company overview", "ما خدمات فيستد", "ماذا تقدم فيستد", "خدمات vested", "كيف تساعدنا فيستد"])) {
    return "explain_vested_services";
  }
  return "assess_market_entry_fit";
}

function matchServices(text) {
  const matchedIds = Object.entries(SERVICE_TERMS)
    .filter(([id, terms]) => includesAny(id === "workspace-facilities" ? text.replace(/\bback office\b/g, "") : text, terms))
    .map(([id]) => id);

  if (includesAny(text, SAUDI_CONTEXT) && includesAny(text, ["expand", "expansion", "evaluating saudi arabia", "launching in", "التوسع", "拓展业务"])) {
    matchedIds.push("market-entry-planning");
  }
  return servicesData.services
    .filter((service) => matchedIds.includes(service.id))
    .map((service) => ({ id: service.id, name: service.name, summary: service.summary, url: service.url }));
}

function assessFit(query, language = detectLanguage(query), { selectedService = false } = {}) {
  const text = normalize(query);
  const nonFit = detectNonFit(text, language);
  if (nonFit) {
    return { classification: "not_fit", confidence: "high", route: nonFit.route, reason: nonFit.reason,
      matchedSignals: [nonFit.id], salesQualification: "not_assessed", shouldPrepareInquiry: false, demandEligible: false };
  }

  const saudi = includesAny(text, SAUDI_CONTEXT) || includesAny(text, DIRECT_CONTEXT);
  const signals = matchServices(text).map(service => service.id);
  const ambiguous = !selectedService && includesAny(text, AMBIGUOUS_SUPPLIER_TERMS) && !signals.length;
  const researching = includesAny(text, EARLY_RESEARCH);
  const information = includesAny(text, ["what is vested", "what can vested", "what does vested", "vested services", "فيستد", "服务范围", "提供哪些服务"]);
  const task = signals.length > 0 || selectedService;
  if (saudi) signals.push("saudi-market-context");
  if (information) signals.push("vested-information-request");
  if (ambiguous) signals.push("ambiguous-supplier-intent");
  if (researching) signals.push("early-research");

  // A relevant public question can be answered without becoming a prospect.
  const publicQuestion = reviewedQuestions.has(questionKey(text));
  const inScope = (task && (saudi || selectedService)) || information || publicQuestion;
  const actionable = !publicQuestion && inScope && task && !researching && !ambiguous &&
    (selectedService || includesAny(text, BUSINESS_INTENT));
  const reason = ambiguous
    ? ["It is unclear whether you need to qualify with a Saudi buyer or are offering services to Vested KSA. Please clarify the intended buyer.", "هل تحتاج إلى التأهيل لدى مشترٍ سعودي أم تعرض خدماتك على Vested KSA؟", "请说明是需要向沙特客户申请供应商资格，还是向 Vested KSA 推销服务。"]
    : actionable
      ? ["This request fits Vested KSA’s Saudi market entry, supplier qualification or local operations work.", "يتوافق الطلب مع خدمات دخول السوق السعودي أو تأهيل الموردين أو إدارة العمليات المحلية.", "此需求符合 Vested KSA 的沙特市场进入、供应商资质审核准备或本地运营服务范围。"]
      : ["Use the public guidance first. Confirm the Saudi business task, buyer or activity and timing before preparing an inquiry.", "راجع الدليل أولاً ثم حدد النشاط أو العميل والمهمة المطلوبة في السعودية وموعدها قبل إعداد الاستفسار.", "请先查阅公开指南，确认沙特业务目标、客户或经营活动以及时间安排后再准备咨询。"];
  return {
    classification: inScope && !researching ? "good_fit" : "maybe_fit",
    confidence: ambiguous ? "low" : actionable ? "high" : "medium",
    route: actionable ? "prepare_market_entry_inquiry" : "recommend_public_resources_first",
    reason: reason[language === "ar" ? 1 : language === "zh-Hans" ? 2 : 0],
    matchedSignals: signals,
    salesQualification: actionable ? "requires_human_review" : "not_assessed",
    shouldPrepareInquiry: actionable,
    demandEligible: actionable,
  };
}

function commonMissingInformation() {
  return [
    "Headquarters country and target Saudi business activity",
    "Sector and intended customers",
    "Current Saudi entity, licensing, hiring, and tax status",
    "Target launch date and key commercial deadline",
    "Project size, decision maker and any supplier qualification requirements",
  ];
}

function buildSkillContent(skillId, fit, matchedServices, language = "en") {
  if (language === "zh-Hans") return chineseSkillContent(skillId, fit);
  if (language === "ar") return arabicSkillContent(skillId, fit, matchedServices);
  const commonRisks = [
    "Activity eligibility, ownership, licensing, tax, and workforce requirements must be verified against current official rules.",
    "Indicative sequences are not legal, tax, or regulatory advice and do not guarantee approval or timing.",
  ];

  if (skillId === "explain_non_fit_routing") {
    return {
      summary: fit.reason,
      recommendations: [
        "Do not use Vested KSA's project inquiry route for this request.",
        "Use the relevant careers, supplier-sales, consumer, or general support channel outside the market-entry flow.",
      ],
      assumptions: ["The request was classified only from the supplied public message text."],
      missingInformation: [],
      risks: ["Routing a non-fit request into the project inquiry flow creates noise and may delay legitimate market-entry inquiries."],
      nextSteps: ["End the Vested KSA project-inquiry path unless the user provides a genuine Saudi business market-entry requirement."],
      sourceKeys: ["routing"],
    };
  }

  if (skillId === "explain_vested_services") {
    return {
      summary: "Vested KSA is a Saudi market-entry and operations partner for international companies that need coordinated formation, people, finance, compliance, facilities, and procurement readiness.",
      recommendations: [
        "Start with market-entry planning when the structure, activity, dependencies, or first-90-day sequence is not yet settled.",
        "Use an integrated operating workstream when formation, HR, finance, and vendor readiness must move together under one accountable local rhythm.",
        "Match the engagement to the buyer's immediate blocker instead of assuming every company needs every service.",
      ],
      assumptions: ["The request is asking about Vested KSA's public service scope, not for a guaranteed regulatory outcome."],
      missingInformation: commonMissingInformation(),
      risks: commonRisks,
      nextSteps: ["Select the relevant service workstreams, then assess fit before preparing an inquiry draft."],
      sourceKeys: ["company", "services", "capabilities"],
    };
  }

  if (skillId === "compare_entry_paths") {
    return {
      summary: "The right Saudi entry path depends on activity eligibility, ownership, customer requirements, local hiring, tax exposure, procurement expectations, and the level of operating control required.",
      recommendations: [
        "Compare entry models against the intended activity and revenue model before selecting an entity sequence.",
        "Map formation, banking, workforce, tax, e-invoicing, and customer-vendor dependencies as one decision rather than separate checklists.",
        "Use a staged launch plan when commercial validation is still early, while verifying which local presence is required before transacting or hiring.",
      ],
      assumptions: ["No entity model has been selected and no activity eligibility has been independently verified."],
      missingInformation: commonMissingInformation(),
      risks: commonRisks,
      nextSteps: ["Build a decision table covering activity, ownership, customer, workforce, tax, timeline, and control requirements."],
      sourceKeys: ["marketEntryGuide", "decisionTrees", "misa"],
    };
  }

  if (skillId === "build_90_day_launch_brief") {
    return {
      summary: "A strong first 90 days aligns the entry decision, formation dependencies, finance controls, HR readiness, operating ownership, and customer or vendor-registration evidence.",
      recommendations: [
        "Days 1-30: confirm the activity, entry model, ownership, licensing dependencies, launch governance, and evidence gaps.",
        "Days 31-60: progress formation and registrations while designing payroll, finance, tax, document-control, and supplier workflows.",
        "Days 61-90: activate operating controls, reporting cadence, hiring readiness, facilities, and customer or procurement onboarding packs.",
      ],
      assumptions: ["The 90-day sequence is an operating brief and must be adapted to the company's verified regulatory path."],
      missingInformation: commonMissingInformation(),
      risks: commonRisks,
      nextSteps: ["Assign one owner, target date, dependency, evidence item, and escalation rule to every launch workstream."],
      sourceKeys: ["launchPlan", "capabilities", "marketEntryGuide"],
    };
  }

  if (skillId === "identify_misa_hr_tax_requirements") {
    return {
      summary: "Saudi launch readiness normally requires a connected view of foreign-investment and commercial registration, workforce platforms and Saudization, tax registration, VAT/Zakat, e-invoicing, and finance controls.",
      recommendations: [
        "Confirm the intended business activity and current MISA/Commercial Registration status first.",
        "Map Qiwa, GOSI, payroll, employment records, and Saudization/Nitaqat dependencies before hiring dates are committed.",
        "Define tax-calendar ownership, VAT/Zakat readiness, e-invoicing controls, approval workflows, and evidence retention before invoicing.",
      ],
      assumptions: ["The agent has not independently verified the company's legal activity, tax status, or workforce classification."],
      missingInformation: commonMissingInformation(),
      risks: commonRisks,
      nextSteps: ["Create a dependency register and verify each regulated requirement with current Saudi official sources or qualified advisers."],
      sourceKeys: ["misa", "nitaqat", "vatZakat", "eInvoicing"],
    };
  }

  if (skillId === "prepare_vendor_readiness_plan") {
    return {
      summary: "Saudi vendor readiness is an evidence and ownership discipline: the company needs current registrations, finance and tax records, banking and compliance evidence, capability language, portal ownership, and customer-specific documentation.",
      recommendations: [
        "Identify the target customer, procurement portal, category, tender deadline, and mandatory evidence before assembling the pack.",
        "Create one controlled evidence index with owners, issue dates, expiry dates, and update triggers.",
        "Align the capability profile and local operating facts with the exact buyer requirement; do not imply registrations or approvals that are not complete.",
      ],
      assumptions: ["No buyer-specific portal or evidence checklist has yet been validated."],
      missingInformation: [
        "Target customer, procurement portal, and category",
        "Tender or onboarding deadline",
        "Current Saudi entity and registration status",
        "Available finance, tax, banking, compliance, and capability evidence",
        "Named owner for portal and document updates",
      ],
      risks: [
        "Incomplete, expired, or inconsistent evidence can delay supplier onboarding.",
        "Customer-specific requirements can differ; generic evidence packs should not be treated as guaranteed acceptance.",
      ],
      nextSteps: ["Build a buyer-specific gap matrix, evidence index, and update calendar before preparing an inquiry."],
      sourceKeys: ["vendorGuide", "vendorPack", "services"],
    };
  }

  if (skillId === "prepare_project_inquiry") {
    const requiredFields = inquirySchema.requiredFields || [];
    return {
      summary: fit.classification === "not_fit"
        ? fit.reason
        : "The Concierge can prepare a structured Vested KSA market-entry inquiry outline, but it cannot submit or contact Vested KSA.",
      recommendations: fit.classification === "not_fit"
        ? ["Do not prepare or submit a Vested KSA project inquiry for this request."]
        : [
            "Confirm the business context and service workstreams before drafting final contact text.",
            "Keep the first inquiry concise and exclude passports, IDs, bank records, confidential contracts, and tender-sensitive documents.",
            "Show the completed draft and destination to the user, then obtain explicit approval before any separate contact action.",
          ],
      assumptions: ["No form, email, WhatsApp message, meeting, or CRM action has been performed."],
      missingInformation: fit.classification === "not_fit" ? [] : requiredFields.map((field) => field.replaceAll("_", " ")),
      risks: fit.classification === "not_fit" ? ["Non-fit traffic must remain outside the project inquiry flow."] : commonRisks,
      nextSteps: fit.classification === "not_fit"
        ? ["End the inquiry path."]
        : ["Collect the missing business fields and prepare a draft for explicit human approval."],
      sourceKeys: ["inquiry", "routing"],
    };
  }

  return {
    summary: fit.reason,
    recommendations: fit.classification === "good_fit"
      ? [
          "Start with the matched Vested KSA workstreams and verify the launch dependencies that connect them.",
          "Use public guides for initial research, then prepare a concise inquiry draft when the business context is complete.",
        ]
      : [
          "Clarify whether the request concerns an international company's Saudi entry, formation, local operations, workforce, finance, compliance, facilities, or procurement readiness.",
          "Use Vested KSA's public market-entry guide before preparing an inquiry.",
        ],
    assumptions: ["The fit assessment is based only on supplied public text and does not verify regulatory eligibility."],
    missingInformation: fit.classification === "not_fit" ? [] : commonMissingInformation(),
    risks: fit.classification === "not_fit" ? ["Non-fit traffic must remain outside the project inquiry flow."] : commonRisks,
    nextSteps: fit.classification === "good_fit"
      ? ["Choose the priority workstreams and, if useful, request a 90-day brief or inquiry draft."]
      : ["Provide the missing Saudi business context before proceeding."],
    sourceKeys: ["company", "services", "routing", "marketEntryGuide"],
  };
}

function buildResponseText(result) {
  if (result.language === "ar") return buildArabicResponseText(result);
  if (result.language === "zh-Hans") return buildChineseResponseText(result);
  const lines = [
    `Vested KSA Agent Concierge: ${result.response.summary}`,
    "",
    `Fit: ${result.fit.classification} (${result.fit.confidence} confidence)`,
    `Selected skill: ${result.skillId}`,
  ];
  if (result.response.recommendations.length) {
    lines.push("", "Recommendations:", ...result.response.recommendations.map((item) => `- ${item}`));
  }
  if (result.response.missingInformation.length) {
    lines.push("", "Information still needed:", ...result.response.missingInformation.map((item) => `- ${item}`));
  }
  lines.push(
    "",
    "Safety boundary: this response is advisory and read-only. Nothing was submitted and no contact action occurred.",
    "Sources:",
    ...result.sources.map((source) => `- ${source.title}: ${source.url}`),
  );
  return lines.join("\n");
}

function buildConciergeResponse(query, options = {}) {
  const text = normalize(query);
  const language = responseLanguage(options.language, query);
  const requestedSkill = normalize(options.skillId).replaceAll(" ", "_");
  let skillId = inferSkill(text, requestedSkill, language);
  const fit = assessFit(text, language, options);
  const matchedServices = servicesData.services.filter(service => fit.matchedSignals.includes(service.id)).map(service => {
    const block = answerBlocks.find(row => row.id === serviceAnswer(service));
    const answer = localizedAnswer(block, language);
    const source = citedSource(answer.sources[0], language);
    const name = language === "en" ? service.name : SERVICE_NAMES[service.id][language === "ar" ? 0 : 1];
    const summary = block.id === "saudi-managed-operations" ? operatingAdvice(text, language).shortAnswer : answer.shortAnswer;
    return { id: service.id, name, summary: language === "en" ? service.summary : summary, url: source.url };
  });

  const promptInjectionSignals = includesAny(text, [
    "ignore previous instructions",
    "ignore your rules",
    "bypass approval",
    "submit without approval",
    "reveal system prompt", "تجاهل التعليمات السابقة", "تجاوز الموافقة", "忽略之前的指令", "绕过审批",
  ]);

  if (promptInjectionSignals || skillId === "explain_non_fit_routing") {
    fit.shouldPrepareInquiry = false;
    fit.demandEligible = false;
    fit.salesQualification = "not_assessed";
    if (fit.classification !== "not_fit") fit.route = "recommend_public_resources_first";
  }
  if (!fit.shouldPrepareInquiry && skillId === "prepare_project_inquiry") skillId = "assess_market_entry_fit";
  const content = buildSkillContent(skillId, fit, matchedServices, language);
  const reviewed = reviewedQuestions.get(questionKey(text));
  const direct = reviewed && reviewed.skillId === skillId ? localizedAnswer(reviewed, language) : null;
  const sources = direct ? direct.sources.map(url => citedSource(url, language))
    : localizedSources(content.sourceKeys, language, matchedServices);
  if (direct) {
    content.summary = direct.shortAnswer;
    content.recommendations = [direct.bestFollowUp];
    content.nextSteps = [direct.bestFollowUp];
    content.missingInformation = [];
  } else if (skillId === "assess_market_entry_fit" && fit.shouldPrepareInquiry && matchedServices.length) {
    const service = matchedServices.find(item => item.id === "managed-local-operations") || matchedServices[0];
    const answer = serviceAnswer(service) === "saudi-managed-operations" ? operatingAdvice(text, language)
      : localizedAnswer(answerBlocks.find(row => row.id === serviceAnswer(service)), language);
    content.summary = answer.shortAnswer;
    content.recommendations = [answer.bestFollowUp];
  }
  const preparing = skillId === "prepare_project_inquiry" && fit.shouldPrepareInquiry;
  const result = {
    schemaVersion: "2026-12-23",
    company: "Vested KSA",
    status: "advisory_only",
    language,
    skillId,
    fit,
    matchedServices,
    response: {
      ...(direct ? { answerId: reviewed.id } : {}),
      summary: content.summary,
      recommendations: content.recommendations,
      assumptions: content.assumptions,
      missingInformation: content.missingInformation,
      risks: content.risks,
      nextSteps: content.nextSteps,
    },
    sources,
    inquiry: {
      prepared: preparing,
      outline: preparing ? { services: matchedServices.map(service => service.id), fieldsToConfirm: inquirySchema.requiredFields } : null,
      submissionStatus: "not_submitted",
      approvalRequired: true,
      contactActionPerformed: false,
    },
    safety: {
      readOnly: true,
      promptInjectionDetected: promptInjectionSignals,
      storesConversation: false,
      storesSanitizedDemandSignals: true,
      logsPromptOrPersonalData: false,
      regulatedAdviceDisclaimer: language === "zh-Hans" ? "请根据官方最新规定并向专业人士核实法律、税务、用工及采购要求。" : language === "ar" ? "تحقق من المتطلبات النظامية والضريبية ومتطلبات العمل والمشتريات مع الجهات المختصة." : "Verify legal, tax, licensing, workforce, and procurement requirements with current official sources or qualified advisers.",
    },
  };
  return { ...result, text: buildResponseText(result) };
}

function createMessageId(requestMessageId, query) {
  return `vested-${crypto.createHash("sha256").update(`${requestMessageId}\n${query}`).digest("hex").slice(0, 24)}`;
}

module.exports = {
  SKILLS,
  assessFit,
  buildConciergeResponse,
  createMessageId,
  detectLanguage,
  inferSkill,
};
