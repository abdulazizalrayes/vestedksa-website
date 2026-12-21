const inquiryText = {
  "en": {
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
    "ok": "Thank you. We’ll be in touch within 24 hours.",
    "error": "We couldn’t send your request. Please try again or email hello@vestedksa.com."
  },
  "ar": {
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
    "ok": "شكرًا لكم. سنتواصل معكم خلال ٢٤ ساعة.",
    "error": "تعذّر إرسال الطلب. يرجى المحاولة مرة أخرى أو مراسلتنا على hello@vestedksa.com"
  },
  "zh-Hans": {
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
    "ok": "谢谢。我们将在24小时内与您联系。",
    "error": "发送失败。请重试或发邮件至 hello@vestedksa.com。"
  }
};
const copy = inquiryText[document.documentElement.lang] || inquiryText.en;

function pushDataLayerEvent(eventName, payload = {}) {
  if (eventName === 'lead_form_start' || eventName === 'lead_form_submit') {
    const query = new URLSearchParams(window.location.search);
    const campaign = {};
    for (const [queryKey, eventKey] of [
      ['utm_source', 'campaign_source'],
      ['utm_medium', 'campaign_medium'],
      ['utm_campaign', 'campaign_name'],
    ]) {
      const values = query.getAll(queryKey);
      const value = values.length === 1 ? values[0] : '';
      // Only bounded campaign labels, never arbitrary query or form content.
      if (/^[a-zA-Z][a-zA-Z0-9_-]{0,99}$/.test(value) && !/\d{9,}/.test(value)) {
        campaign[eventKey] = value;
      }
    }
    payload = { ...payload, ...campaign, send_to: 'G-7STG2HDV42' };
  }
  eventName = window.VestedAnalytics?.eventName(eventName) || eventName;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ event: eventName, ...payload });
  if (typeof window.gtag === 'function') {
    window.gtag('event', eventName, payload);
  }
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
  form.addEventListener('invalid', (event) => {
    const field = event.target;
    field.setCustomValidity(field.validity.typeMismatch ? form.dataset.invalidEmail : form.dataset.required);
  }, true);
  form.addEventListener('input', (event) => event.target.setCustomValidity(''));
});

// Form submission
let leadFormStarted = false;

function setFormMessage(message, isError = false) {
  const successMessage = document.getElementById('successMessage');
  successMessage.textContent = message;
  successMessage.classList.toggle('error', isError);
  successMessage.classList.add('show');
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
  data.pageUrl = window.location.href;
  data.referrer = document.referrer || '';
  data.userAgent = navigator.userAgent || '';
  if (/\bsynthetic owner-approved test\b|\bVES-QA-\d{8}-/i.test(data.message || '')) {
    window.VestedAnalytics?.markQa();
  }
  data.qaTest = window.VestedAnalytics?.isQaTraffic() === true;

  // Disable button and show loading state
  button.disabled = true;
  button.textContent = copy.busy;
  clearFormMessage();

  try {
    const response = await fetch('/api/contact', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(data)
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) {
      throw new Error(result.error || 'Vested contact delivery is temporarily unavailable.');
    }

    if (result.mailAccepted === true) pushDataLayerEvent('lead_form_submit', {
      form_name: 'contact',
      page_locale: document.documentElement.lang,
      service_interest: data.service || '',
    });

    setFormMessage(copy.ok);
    form.reset();
    leadFormStarted = false;
  } catch (error) {
    setFormMessage(copy.error, true);
  } finally {
    button.disabled = false;
    button.textContent = copy.send;
  }
}

// Form validation with visual feedback
const inputs = document.querySelectorAll('input, select, textarea');
inputs.forEach(input => {
  input.addEventListener('focus', function() {
    if (!leadFormStarted) {
      leadFormStarted = true;
      pushDataLayerEvent('lead_form_start', {
        form_name: 'contact',
        page_locale: document.documentElement.lang,
        page_type: 'contact',
        service_interest: document.getElementById('service').value,
      });
    }
  });
  input.addEventListener('blur', function() {
    if (this.value.trim() === '' && this.hasAttribute('required')) {
      this.style.borderColor = '#E5E5EA';
    }
  });
});
