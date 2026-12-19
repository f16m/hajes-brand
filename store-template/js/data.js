/* ==========================================================================
   Store Template — CMS & Storefront Default Data Schema (Complete 100%)
   ========================================================================== */

const STORE_DEFAULT_DATA = {
  pricing: {
    defaultCurrency: 'SAR',
    yerPerSarRate: 140,
    depositPercentage: 50,
    currencies: {
      SAR: { code: 'SAR', symbol: 'ر.س', label: 'ريال سعودي' },
      YER: { code: 'YER', symbol: 'ر.ي', label: 'ريال يمني' },
    },
  },
  shipping: {
    barEnabled: true,
    freeThresholdSAR: 450,
    progressTemplate: 'أضف بقيمة {amount} إضافية للحصول على شحن مجاني!',
    unlockedMessage: '🎉 تهانينا! حصلت على شحن مجاني بالكامل لطلبك',
    zones: [],
  },
  coupons: [],
  dropCountdown: { enabled: false, title: '', subtitle: '', endDate: '' },
  whatsappWidget: { enabled: false, phone: '', label: 'تواصل معنا', prefillMessage: 'مرحباً، لدي استفسار.' },
  invoice: {
    title: 'فاتورة / بوليصة شحن',
    brandSubtitle: 'اسم المتجر',
    taxOrCrNumber: '',
    supportPhone: '',
    socialHandle: '',
    whatsappHeader: '*فاتورة طلب من المتجر*',
    footerNote: 'شكراً لطلبك. يرجى مراجعة تفاصيل الطلب وسياسة المتجر.',
    showLogo: true,
    showPaymentDetails: true,
    showDepositBreakdown: true,
    showOrderStatus: true,
    showSignatures: true,
  },
  paymentMethods: [],
  site: {
    announcement: 'مرحباً بك في متجرنا الإلكتروني',
    logoDark: 'assets/logo.svg',
    logoLight: 'assets/logo-light.svg',
  },
  nav: {
    collection: 'المنتجات',
    hekaya: 'من نحن',
    asdaa: 'آراء العملاء',
    support: 'خدمة العملاء',
  },
  hero: {
    badge: 'مرحباً بك',
    titleLine1: 'اكتشف منتجاتنا',
    titleLine2: 'واختر ما يناسبك.',
    subtitle: 'أضف وصفاً مختصراً لمتجرك ومنتجاتك هنا من لوحة التحكم.',
    ctaPrimary: 'تسوق الآن',
    ctaSecondary: 'تعرف علينا',
    image: 'assets/hero-placeholder.svg',
  },
  collection: {
    eyebrow: 'تصفح منتجاتنا',
    title: 'منتجات المتجر',
  },
  categories: [],
  products: [],
  sizeGuide: {
    title: 'دليل المقاسات',
    note: 'أضف دليل المقاسات المناسب لنوع منتجاتك من لوحة التحكم.',
    rows: [],
  },
  hekaya: {
    eyebrow: 'من نحن',
    title: 'قصتنا',
    body: 'اكتب قصة متجرك ورسالتك والقيمة التي تقدمها للعملاء.',
    pillars: [],
    quote: 'شكراً لثقتكم بنا.',
    quoteAuthor: 'فريق المتجر',
    quoteYear: '',
  },
  asdaa: {
    eyebrow: 'آراء العملاء',
    title: 'ماذا يقول عملاؤنا؟',
  },
  reviews: [],
  support: {
    eyebrow: 'نحن هنا لمساعدتك',
    title: 'خدمة العملاء',
    subtitle: 'تواصل معنا إذا احتجت إلى أي مساعدة.',
    formTitle: 'أرسل استفسارك',
    formSubtitle: 'سنرد عليك في أقرب وقت ممكن.',
  },
  faqs: [],
  footer: {
    description: 'أضف نبذة تعريفية عن متجرك هنا.',
    contactNote: 'يسعدنا استقبال استفساراتكم.',
    copyright: 'جميع الحقوق محفوظة ©',
    tagline: 'تجربة تسوق مميزة',
  },
};

function deepMerge(target, source) {
  const output = Object.assign({}, target);
  if (target && typeof target === 'object' && source && typeof source === 'object') {
    Object.keys(source).forEach((key) => {
      if (Array.isArray(source[key])) {
        output[key] = source[key];
      } else if (source[key] && typeof source[key] === 'object' && key in target) {
        output[key] = deepMerge(target[key], source[key]);
      } else {
        output[key] = source[key];
      }
    });
  }
  return output;
}

const STORE_DATA = (function loadCmsConfig() {
  try {
    const saved = localStorage.getItem('store_cms_config_v1');
    if (saved) {
      return deepMerge(STORE_DEFAULT_DATA, JSON.parse(saved));
    }
  } catch (_) {}
  return JSON.parse(JSON.stringify(STORE_DEFAULT_DATA));
})();
if (typeof STORE_DEFAULT_DATA !== 'undefined') window.STORE_DEFAULT_DATA = STORE_DEFAULT_DATA;
if (typeof STORE_DATA !== 'undefined') window.STORE_DATA = STORE_DATA;