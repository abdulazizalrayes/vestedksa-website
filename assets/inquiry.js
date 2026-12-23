const inquiryText = {
  "en": {
    "length": "Use no more than {max} characters. Your text is still here.",
    "invalid": "Please check the fields and try again.",
    "intent": {
      "launch": [
        "Plan your Saudi launch",
        "What will your company do in Saudi Arabia, and when do you expect to start?"
      ],
      "vendor": [
        "Review your buyer requirements",
        "What are you supplying, what has the buyer requested and when is it due?"
      ],
      "operations": [
        "Discuss local operations",
        "What do you want handled locally, how often and from what date?"
      ],
      "combined": [
        "Discuss several services",
        "Which services do you need together, and which deadline comes first?"
      ]
    },
    "send": "Send message",
    "busy": "Sending…",
    "ok": "Thank you. We aim to send an initial reply within 24 hours.",
    "error": "We couldn’t send your request. Please try again or email hello@vestedksa.com."
  },
  "ar": {
    "length": "الحد الأقصى {max} حرفًا. لا يزال النص الذي كتبتموه هنا.",
    "invalid": "يرجى مراجعة الحقول ثم إعادة المحاولة.",
    "intent": {
      "launch": [
        "خطة التأسيس في المملكة",
        "ما النشاط الذي تنوون مزاولته في المملكة ومتى تخططون للبدء؟"
      ],
      "vendor": [
        "مراجعة متطلبات العميل",
        "ما المنتج أو الخدمة التي ستقدمونها؟ وما متطلبات العميل والموعد النهائي؟"
      ],
      "operations": [
        "إدارة العمليات المحلية",
        "ما المهام التي ترغبون في إسنادها إلينا؟ وكم مرة تتكرر ومتى نبدأ؟"
      ],
      "combined": [
        "طلب عدة خدمات",
        "ما الخدمات التي تحتاجون إليها معًا؟ وما أقرب موعد يجب الالتزام به؟"
      ]
    },
    "send": "إرسال الطلب",
    "busy": "جارٍ الإرسال…",
    "ok": "شكرًا لكم. نسعى إلى إرسال ردّ أولي خلال ٢٤ ساعة.",
    "error": "تعذّر إرسال الطلب. يرجى المحاولة مرة أخرى أو مراسلتنا على hello@vestedksa.com"
  },
  "zh-Hans": {
    "length": "最多可输入 {max} 个字符。您填写的内容仍在此处。",
    "invalid": "请核对表单内容后重试。",
    "intent": {
      "launch": [
        "规划沙特业务落地",
        "贵公司计划在沙特开展什么业务？预计何时启动？"
      ],
      "vendor": [
        "核对采购要求",
        "您供应什么产品或服务？采购方有什么要求？截止日期是什么时候？"
      ],
      "operations": [
        "商讨本地运营",
        "哪些工作需要在当地处理？频率如何？希望从何时开始？"
      ],
      "combined": [
        "商讨多项服务",
        "您需要哪些配套服务？最早的截止日期是什么时候？"
      ]
    },
    "send": "发送需求",
    "busy": "正在发送…",
    "ok": "谢谢。我们争取在24小时内给予初步回复。",
    "error": "发送失败。请重试或发邮件至 hello@vestedksa.com。"
  }
};
const copy = inquiryText[document.documentElement.lang] || inquiryText.en;

function pushDataLayerEvent(eventName, payload = {}) {
  window.VestedAnalytics?.track(eventName, payload);
}

function leadDetails() {
  return {
    form_name: 'contact',
    page_locale: document.documentElement.lang,
    service_interest: document.getElementById('service').value || '',
  };
}

function reportError(category) {
  pushDataLayerEvent('lead_form_error', { ...leadDetails(), error_category: category });
}

function setupInquiry() {
  const choice = document.getElementById('service');
  const message = document.getElementById('requestHint');
  const defaultHint = message.textContent;
  const heading = document.querySelector('.contact-form h2');
  const defaultHeading = heading.textContent;
  const intent = copy.intent;
  const update = () => {
    const prompts = intent[choice.value] || [defaultHeading, defaultHint];
    heading.textContent = prompts[0];
    message.textContent = prompts[1];
  };
  const values = new URLSearchParams(window.location.search).getAll('service');
  if (values.length === 1 && [...choice.options].some(o => o.value === values[0])) {
    choice.value = values[0];
  }
  choice.addEventListener('change', update);
  window.addEventListener('pageshow', update);
  choice.form.addEventListener('reset', () => queueMicrotask(update));
  update();
}
document.addEventListener('DOMContentLoaded', () => {
  setupInquiry();
  const form = document.getElementById('contactForm');
  form.addEventListener('submit', handleFormSubmit);
  const counter = document.getElementById('requestCount');
  const limits = new Map();
  // Keep native limits without JS. With JS, retain the whole paste for editing.
  for (const field of form.querySelectorAll('[maxlength]')) {
    limits.set(field, field.maxLength);
    field.removeAttribute('maxlength');
  }
  function validate(field) {
    const max = limits.get(field);
    const length = field.value.length;
    const tooLong = max && length > max;
    const badEmail = field.type === 'email' && (field.validity.typeMismatch ||
      (length && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(field.value)));
    const issue = tooLong ? copy.length.replace('{max}', max)
      : !field.value.trim() ? form.dataset.required
      : badEmail ? form.dataset.invalidEmail : '';
    field.setCustomValidity(issue);
    if (!issue) field.removeAttribute('aria-invalid');
    if (tooLong) field.setAttribute('aria-invalid', 'true');
    if (field.id === 'message') {
      counter.textContent = length + ' / ' + max + (tooLong ? ' · ' + issue : '');
      counter.classList.toggle('error', Boolean(tooLong));
    }
    return tooLong ? 'length' : 'validation';
  }
  let invalidBatch = false;
  form.addEventListener('invalid', event => {
    const category = validate(event.target);
    event.target.setAttribute('aria-invalid', 'true');
    if (invalidBatch) return;
    invalidBatch = true;
    reportError(category);
    setTimeout(() => { invalidBatch = false; }, 0);
  }, true);
  function onEdit(event) {
    const field = event.target;
    if (!field.required) return;
    validate(field);
    clearFormMessage();
    if (!leadFormStarted && field.value.trim()) {
      leadFormStarted = true;
      pushDataLayerEvent('lead_form_start', { ...leadDetails(), page_type: 'contact' });
    }
  }
  form.addEventListener('input', onEdit);
  form.addEventListener('change', onEdit);
  function sync() {
    for (const field of form.querySelectorAll('[required]')) validate(field);
  }
  sync();
  window.addEventListener('pageshow', sync);
  form.addEventListener('reset', () => queueMicrotask(sync));
});

// Form submission
let leadFormStarted = false;

function setFormMessage(message, isError = false) {
  const successMessage = document.getElementById('successMessage');
  successMessage.textContent = message;
  successMessage.classList.toggle('error', isError);
  successMessage.classList.add('show');
  successMessage.scrollIntoView?.({ block: 'nearest' });
}

function clearFormMessage() {
  const successMessage = document.getElementById('successMessage');
  successMessage.classList.remove('show', 'error');
  successMessage.textContent = '';
}

async function handleFormSubmit(event) {
  event.preventDefault();

  const form = document.getElementById('contactForm');
  const button = form.querySelector('.submit-button');

  if (button.disabled) return;

  // Get form data
  const formData = new FormData(form);
  const data = Object.fromEntries(formData);
  data.pageUrl = (window.location.origin || '') + (window.location.pathname || '/contact');
  data.referrer = window.VestedAnalytics?.referrerOrigin() || '';
  Object.assign(data, window.VestedAnalytics?.campaign());
  data.userAgent = navigator.userAgent || '';
  if (/\bsynthetic owner-approved test\b|\bVES-QA-\d{8}-/i.test(data.message || '')) {
    window.VestedAnalytics?.markQa();
  }
  data.qaTest = window.VestedAnalytics?.isQaTraffic() === true;

  // Disable button and show loading state
  button.disabled = true;
  button.textContent = copy.busy;
  clearFormMessage();

  let category = 'network';
  try {
    const response = await fetch('/api/contact', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(data)
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok || result?.ok !== true || result.mailAccepted !== true) {
      category = response.status === 413 ? 'length'
        : response.status === 429 ? 'rate_limit'
        : response.status === 400 ? 'validation'
        : 'delivery';
      throw new Error('No mail acceptance');
    }
    pushDataLayerEvent('lead_form_submit', {
      form_name: 'contact',
      page_locale: document.documentElement.lang,
      service_interest: data.service || '',
    });

    setFormMessage(copy.ok);
    form.reset();
    leadFormStarted = false;
  } catch (error) {
    setFormMessage(['validation', 'length'].includes(category) ? copy.invalid : copy.error, true);
    reportError(category);
  } finally {
    button.disabled = false;
    button.textContent = copy.send;
  }
}
