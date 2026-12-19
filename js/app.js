/* ==========================================================================
   Store Template — Storefront Logic (Cloud-Synced with Supabase + Local Fallback)
   ========================================================================== */

(function () {
  const Sec = window.StoreSecurity;
  const Cloud = window.StoreCloud;
  const esc = Sec.escapeHTML;
  const safeUrl = Sec.sanitizeUrl;

  const STORAGE_KEYS = {
    CMS: 'store_cms_config_v1',
    CART: 'store_cart_v1',
    WISHLIST: 'store_wishlist_v1',
    ORDERS: 'store_orders_v1',
    MESSAGES: 'store_messages_v1',
    CURRENCY: 'store_currency_v1',
  };

  let storeData = JSON.parse(JSON.stringify(STORE_DATA));
  let activeCurrency = localStorage.getItem(STORAGE_KEYS.CURRENCY) || storeData.pricing?.defaultCurrency || 'SAR';
  let currentCategory = 'all';
  let currentSearchQuery = '';
  let cart = [];
  let wishlist = [];
  let appliedCoupon = null;

  const cardSelectedColorMap = {};
  let modalProduct = null;
  let modalColorIndex = 0;
  let modalSize = 'M';

  // ------------------------------------------------------------------------
  // Cloud Sync Loader (Fetch Storefront Config from Supabase)
  // ------------------------------------------------------------------------
  async function syncStorefrontFromCloud() {
    if (!Cloud?.isEnabled || !Cloud.client) return;
    try {
      const { data, error } = await Cloud.client
        .from('store_config')
        .select('config')
        .eq('id', 'main')
        .maybeSingle();

      if (!error && data && data.config) {
        storeData = deepMerge(STORE_DEFAULT_DATA, data.config);
        localStorage.setItem(STORAGE_KEYS.CMS, JSON.stringify(storeData));
        refreshAllStorefrontUI();
      }
    } catch (err) {
      console.warn('Cloud sync fallback to local cache:', err);
    }
  }

  function refreshAllStorefrontUI() {
    renderStorefrontCMS();
    initDropCountdown();
    renderCategoryFilters();
    populateShippingCities();
    updateCurrencyUI();
    renderWishlist();
    renderReviews();
    renderFaqs();
    if (window.lucide) lucide.createIcons();
  }

  // ------------------------------------------------------------------------
  // Config Helpers
  // ------------------------------------------------------------------------
  function getShippingConfig() {
    return Object.assign(
      {
        barEnabled: true,
        freeThresholdSAR: 450,
        progressTemplate: 'أضف بقيمة {amount} إضافية للحصول على شحن مجاني!',
        unlockedMessage: '🎉 تهانينا! حصلت على شحن مجاني بالكامل لطلبك',
        zones: [],
      },
      storeData.shipping || {}
    );
  }

  function getCouponsList() {
    if (Array.isArray(storeData.coupons)) return storeData.coupons;
    return [];
  }

  function getDropConfig() {
    return Object.assign(
      {
        enabled: false,
        title: '',
        subtitle: '',
        endDate: '',
      },
      storeData.dropCountdown || {}
    );
  }

  function getWhatsappConfig() {
    return Object.assign(
      {
        enabled: false,
        phone: '',
        label: 'استفسر عبر واتساب',
        prefillMessage: 'مرحباً، لدي استفسار حول منتجاتكم.',
      },
      storeData.whatsappWidget || {}
    );
  }

  // ------------------------------------------------------------------------
  // Currency & Price Formatting
  // ------------------------------------------------------------------------
  function convertFromSAR(amountSAR) {
    const val = Number(amountSAR || 0);
    if (activeCurrency === 'YER') {
      const rate = Number(storeData.pricing?.yerPerSarRate) || 140;
      return Math.round(val * rate);
    }
    return Math.round(val);
  }

  function getProductPrice(product) {
    if (activeCurrency === 'YER') {
      if (product.priceYER) return Number(product.priceYER);
      return convertFromSAR(product.priceSAR);
    }
    return Number(product.priceSAR || 0);
  }

  function formatPrice(amount) {
    const symbol = activeCurrency === 'YER' ? 'ر.ي' : 'ر.س';
    return `${Number(amount || 0).toLocaleString('en-US')} ${symbol}`;
  }

  function updateCurrencyUI() {
    const label = document.getElementById('currency-label');
    if (label) {
      label.textContent = activeCurrency === 'YER' ? 'ر.ي (YER)' : 'ر.س (SAR)';
    }
    populateShippingCities();
    renderProducts();
    renderWishlist();
    renderCart();
  }

  document.getElementById('currency-toggle-btn')?.addEventListener('click', () => {
    activeCurrency = activeCurrency === 'SAR' ? 'YER' : 'SAR';
    localStorage.setItem(STORAGE_KEYS.CURRENCY, activeCurrency);
    updateCurrencyUI();
    showToast(`تم تحويل الأسعار إلى ${activeCurrency === 'YER' ? 'الريال اليمني' : 'الريال السعودي'}`);
  });

  // ------------------------------------------------------------------------
  // Variant Stock Helper
  // ------------------------------------------------------------------------
  function getVariantStock(product, colorObj, size) {
    if (!product || product.inStock === false) return 0;
    if (colorObj && colorObj.stock && typeof colorObj.stock[size] === 'number') {
      return Math.max(0, colorObj.stock[size]);
    }
    return 10;
  }

  function getTotalProductStock(product) {
    if (!product || product.inStock === false) return 0;
    return (product.colors || []).reduce((sum, c) => {
      if (!c.stock) return sum + 10;
      return sum + Object.values(c.stock).reduce((a, b) => a + Number(b || 0), 0);
    }, 0);
  }

  // ------------------------------------------------------------------------
  // Toast Notification
  // ------------------------------------------------------------------------
  function showToast(msg) {
    const el = document.getElementById('toast');
    const txt = document.getElementById('toast-message');
    if (!el || !txt) return;
    txt.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.add('hidden'), 3200);
  }

  // ------------------------------------------------------------------------
  // Limited Drop Countdown Timer
  // ------------------------------------------------------------------------
  let countdownInterval = null;
  function initDropCountdown() {
    const box = document.getElementById('drop-countdown-box');
    if (!box) return;
    const cfg = getDropConfig();

    if (!cfg.enabled || !cfg.endDate) {
      box.classList.add('hidden');
      return;
    }

    const targetTime = new Date(cfg.endDate).getTime();
    if (isNaN(targetTime) || targetTime <= Date.now()) {
      box.classList.add('hidden');
      return;
    }

    document.getElementById('drop-title').textContent = cfg.title || 'إطلاق الإصدار المحدود';
    document.getElementById('drop-subtitle').textContent = cfg.subtitle || 'كمية محدودة';
    box.classList.remove('hidden');

    const tick = () => {
      const diff = targetTime - Date.now();
      if (diff <= 0) {
        box.classList.add('hidden');
        clearInterval(countdownInterval);
        return;
      }
      const d = Math.floor(diff / (1000 * 60 * 60 * 24));
      const h = Math.floor((diff / (1000 * 60 * 60)) % 24);
      const m = Math.floor((diff / (1000 * 60)) % 60);
      const s = Math.floor((diff / 1000) % 60);

      document.getElementById('cd-days').textContent = String(d).padStart(2, '0');
      document.getElementById('cd-hours').textContent = String(h).padStart(2, '0');
      document.getElementById('cd-mins').textContent = String(m).padStart(2, '0');
      document.getElementById('cd-secs').textContent = String(s).padStart(2, '0');
    };

    clearInterval(countdownInterval);
    tick();
    countdownInterval = setInterval(tick, 1000);
  }

  // ------------------------------------------------------------------------
  // Hydrate Storefront Content & Floating WhatsApp Widget from CMS
  // ------------------------------------------------------------------------
  function renderStorefrontCMS() {
    const s = storeData;
    const setText = (id, val) => {
      const el = document.getElementById(id);
      if (el && val !== undefined) el.textContent = val;
    };
    const setImg = (id, src) => {
      const el = document.getElementById(id);
      if (el && src) el.src = safeUrl(src, 'assets/logo.png');
    };

    setText('site-announcement', s.site?.announcement);
    setImg('header-logo', s.site?.logoDark);
    setImg('hekaya-logo', s.site?.logoLight);
    setImg('footer-logo', s.site?.logoLight);

    setText('nav-collection', s.nav?.collection);
    setText('nav-hekaya', s.nav?.hekaya);
    setText('nav-asdaa', s.nav?.asdaa);
    setText('nav-support', s.nav?.support);

    setText('hero-badge', s.hero?.badge);
    setText('hero-line1', s.hero?.titleLine1);
    setText('hero-line2', s.hero?.titleLine2);
    setText('hero-subtitle', s.hero?.subtitle);
    setText('hero-cta1', s.hero?.ctaPrimary);
    setText('hero-cta2', s.hero?.ctaSecondary);
    setImg('hero-image', s.hero?.image);

    setText('collection-eyebrow', s.collection?.eyebrow);
    setText('collection-title', s.collection?.title);

    setText('hekaya-eyebrow', s.hekaya?.eyebrow);
    setText('hekaya-title', s.hekaya?.title);
    setText('hekaya-body', s.hekaya?.body);
    setText('hekaya-quote', s.hekaya?.quote);
    setText('hekaya-quote-author', s.hekaya?.quoteAuthor);
    setText('hekaya-quote-year', s.hekaya?.quoteYear);

    const pillarsEl = document.getElementById('hekaya-pillars');
    if (pillarsEl && Array.isArray(s.hekaya?.pillars)) {
      pillarsEl.innerHTML = s.hekaya.pillars
        .map(
          (p) => `
          <div class="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-1.5">
            <i data-lucide="${esc(p.icon || 'shield-check')}" class="w-5 h-5 text-store-accent"></i>
            <h3 class="font-extrabold text-sm text-white">${esc(p.title)}</h3>
            <p class="text-xs text-white/70 leading-relaxed">${esc(p.desc)}</p>
          </div>`
        )
        .join('');
    }

    setText('asdaa-eyebrow', s.asdaa?.eyebrow);
    setText('asdaa-title', s.asdaa?.title);

    setText('support-eyebrow', s.support?.eyebrow);
    setText('support-title', s.support?.title);
    setText('support-subtitle', s.support?.subtitle);
    setText('support-form-title', s.support?.formTitle);
    setText('support-form-subtitle', s.support?.formSubtitle);

    setText('footer-desc', s.footer?.description);
    setText('footer-contact-note', s.footer?.contactNote);
    setText('footer-copyright', s.footer?.copyright);
    setText('footer-tagline', s.footer?.tagline);

    const waCfg = getWhatsappConfig();
    const cleanPhone = String(waCfg.phone || '').replace(/\D/g, '');
    const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(waCfg.prefillMessage || '')}`;

    const floatBtn = document.getElementById('floating-whatsapp-btn');
    const floatLbl = document.getElementById('floating-wa-label');
    const footerWa = document.getElementById('footer-whatsapp-link');

    if (floatBtn) {
      floatBtn.classList.toggle('hidden', waCfg.enabled === false);
      floatBtn.href = waUrl;
    }
    if (floatLbl) floatLbl.textContent = waCfg.label || 'استفسر عبر واتساب';
    if (footerWa) footerWa.href = waUrl;
  }

  // ------------------------------------------------------------------------
  // Wishlist Logic
  // ------------------------------------------------------------------------
  function loadWishlist() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.WISHLIST) || '[]');
      wishlist = Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      wishlist = [];
    }
  }

  function saveWishlist() {
    localStorage.setItem(STORAGE_KEYS.WISHLIST, JSON.stringify(wishlist));
  }

  function toggleWishlist(productId) {
    const idx = wishlist.indexOf(productId);
    if (idx >= 0) {
      wishlist.splice(idx, 1);
      showToast('تمت الإزالة من قائمة المفضلة');
    } else {
      wishlist.push(productId);
      showToast('تمت الإضافة إلى قائمة المفضلة ♥');
    }
    saveWishlist();
    renderProducts();
    renderWishlist();
    if (modalProduct && modalProduct.id === productId) renderProductModal();
  }

  function renderWishlist() {
    const badge = document.getElementById('wishlist-badge');
    const container = document.getElementById('wishlist-items-container');
    if (badge) {
      badge.textContent = wishlist.length;
      badge.classList.toggle('hidden', wishlist.length === 0);
    }
    if (!container) return;

    const likedProducts = (storeData.products || []).filter((p) => wishlist.includes(p.id));
    if (likedProducts.length === 0) {
      container.innerHTML = `
        <div class="text-center py-16 space-y-3 text-store-muted">
          <i data-lucide="heart" class="w-10 h-10 mx-auto opacity-30"></i>
          <p class="font-bold text-sm">قائمة المفضلة فارغة حالياً</p>
          <p class="text-xs">اضغط على أيقونة القلب على أي منتج لحفظه هنا.</p>
        </div>`;
      if (window.lucide) lucide.createIcons();
      return;
    }

    container.innerHTML = likedProducts
      .map((p) => {
        const img = safeUrl(p.colors?.[0]?.images?.[0], 'assets/hoodie-black.jpg');
        return `
        <div class="flex items-center gap-3.5 p-3 rounded-2xl bg-store-stone border border-black/8">
          <img src="${esc(img)}" alt="${esc(p.name)}" class="w-16 h-20 object-cover rounded-xl shrink-0" />
          <div class="flex-1 text-xs space-y-1">
            <h4 class="font-extrabold text-store-dark">${esc(p.name)}</h4>
            <p class="font-black text-sm">${formatPrice(getProductPrice(p))}</p>
            <div class="flex items-center gap-2 pt-1">
              <button type="button" data-open-product="${esc(p.id)}" data-close-wl="1" class="px-3 py-1 rounded-lg bg-store-dark text-white font-bold">
                اختيار المقاس
              </button>
              <button type="button" data-toggle-wishlist="${esc(p.id)}" class="text-red-600 font-bold hover:underline">
                إزالة
              </button>
            </div>
          </div>
        </div>`;
      })
      .join('');
    if (window.lucide) lucide.createIcons();
  }

  document.getElementById('open-wishlist-btn')?.addEventListener('click', () => {
    renderWishlist();
    document.getElementById('wishlist-drawer')?.classList.remove('hidden');
  });

  document.getElementById('close-wishlist-btn')?.addEventListener('click', () => {
    document.getElementById('wishlist-drawer')?.classList.add('hidden');
  });

  // ------------------------------------------------------------------------
  // Add Item Directly to Cart Helper
  // ------------------------------------------------------------------------
  function addItemToCart(product, colorObj, size) {
    if (!product) return false;
    const maxStock = getVariantStock(product, colorObj, size);
    if (maxStock <= 0) {
      showToast('عذراً، نفدت كمية هذا المقاس');
      return false;
    }

    const colorId = colorObj?.id || 'default';
    const existing = cart.find((it) => it.id === product.id && it.colorId === colorId && it.size === size);

    if (existing) {
      if (existing.qty >= maxStock) {
        showToast(`الحد الأقصى المتوفر في المخزون هو ${maxStock} قطع`);
        return false;
      }
      existing.qty += 1;
    } else {
      cart.push({
        id: product.id,
        name: product.name,
        colorId,
        colorName: colorObj?.name || '',
        size,
        qty: 1,
        image: safeUrl(colorObj?.images?.[0], 'assets/hoodie-black.jpg'),
      });
    }

    saveCart();
    renderCart();
    document.getElementById('cart-drawer')?.classList.remove('hidden');
    showToast(`تمت إضافة ${product.name} (${size}) إلى السلة`);
    return true;
  }

  // ------------------------------------------------------------------------
  // Category Filters & Enhanced Interactive Product Cards
  // ------------------------------------------------------------------------
  function renderCategoryFilters() {
    const bar = document.getElementById('category-filters');
    if (!bar) return;
    const cats = storeData.categories || [];
    if (cats.length === 0) {
      bar.classList.add('hidden');
      bar.classList.remove('flex');
      return;
    }

    bar.classList.remove('hidden');
    bar.classList.add('flex');
    const allBtn = `<button type="button" data-filter-cat="all" class="px-4 py-2 rounded-full text-xs font-bold transition ${
      currentCategory === 'all' ? 'bg-store-dark text-white' : 'bg-white border border-black/15 hover:bg-black/5'
    }">الكل</button>`;

    const catBtns = cats
      .map(
        (c) => `<button type="button" data-filter-cat="${esc(c.id)}" class="px-4 py-2 rounded-full text-xs font-bold transition ${
          currentCategory === c.id ? 'bg-store-dark text-white' : 'bg-white border border-black/15 hover:bg-black/5'
        }">${esc(c.label)}</button>`
      )
      .join('');

    bar.innerHTML = allBtn + catBtns;
  }

  function renderProducts() {
    const grid = document.getElementById('products-grid');
    if (!grid) return;

    const filtered = (storeData.products || []).filter((p) => {
      if (p.isVisible === false) return false;

      const matchCat = currentCategory === 'all' || p.category === currentCategory;
      if (!matchCat) return false;

      if (!currentSearchQuery) return true;
      const q = currentSearchQuery.toLowerCase();
      const colorsText = (p.colors || []).map((c) => c.name).join(' ');
      const searchable = `${p.name} ${p.description || ''} ${p.badge || ''} ${colorsText}`.toLowerCase();
      return searchable.includes(q);
    });

    if (filtered.length === 0) {
      grid.innerHTML = `
        <div class="col-span-full text-center py-12 bg-white rounded-3xl border border-black/8 space-y-2">
          <p class="font-extrabold text-base">لم نجد منتج يطابق «${esc(currentSearchQuery || 'اختيارك')}»</p>
          <p class="text-xs text-store-muted">جرّب البحث بكلمة أخرى مثل: سكون، أسود، زيتوني، أو سحّاب.</p>
        </div>`;
      return;
    }

    grid.innerHTML = filtered
      .map((p) => {
        const colors = p.colors || [];
        const activeIdx = cardSelectedColorMap[p.id] ?? 0;
        const activeColor = colors[activeIdx] || colors[0];
        const primaryImg = safeUrl(activeColor?.images?.[0], 'assets/hoodie-black.jpg');
        const secondaryImg = activeColor?.images?.[1] ? safeUrl(activeColor.images[1], '') : '';

        const price = formatPrice(getProductPrice(p));
        const totalStock = getTotalProductStock(p);
        const soldOut = p.inStock === false || totalStock <= 0;
        const isLiked = wishlist.includes(p.id);
        const sizes = p.sizes || ['S', 'M', 'L', 'XL'];

        return `
        <article class="group bg-white rounded-3xl overflow-hidden border border-black/8 shadow-xs hover:shadow-xl transition flex flex-col justify-between">
          <div>
            <div class="relative aspect-[4/5] bg-store-sand overflow-hidden">
              <img src="${esc(primaryImg)}" alt="${esc(p.name)}" data-open-product="${esc(p.id)}" class="w-full h-full object-cover transition duration-500 cursor-pointer ${
          secondaryImg ? 'group-hover:opacity-0' : 'group-hover:scale-105'
        }" />

              ${
                secondaryImg
                  ? `<img src="${esc(secondaryImg)}" alt="${esc(p.name)}" data-open-product="${esc(p.id)}" class="w-full h-full object-cover absolute inset-0 opacity-0 group-hover:opacity-100 group-hover:scale-105 transition duration-500 cursor-pointer" />`
                  : ''
              }

              <span class="absolute top-3 right-3 px-3 py-1 rounded-full bg-white/90 backdrop-blur-xs text-[11px] font-extrabold shadow-2xs pointer-events-none">
                ${esc(p.badge)}
              </span>
              <button type="button" data-toggle-wishlist="${esc(p.id)}" aria-label="إضافة للمفضلة" class="absolute top-3 left-3 p-2 rounded-full bg-white/90 backdrop-blur-xs shadow-2xs hover:scale-110 transition">
                <i data-lucide="heart" class="w-4 h-4 ${isLiked ? 'text-red-600 fill-red-600' : 'text-store-dark'}"></i>
              </button>

              ${
                !soldOut
                  ? `<div class="hidden sm:block absolute inset-x-3 bottom-3 p-2 rounded-2xl bg-white/95 backdrop-blur-md shadow-lg opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition duration-300">
                      <span class="block text-[10px] font-extrabold text-store-muted text-center mb-1.5">إضافة سريعة (${esc(activeColor?.name || '')})</span>
                      <div class="grid grid-cols-4 gap-1">
                        ${sizes
                          .map((sz) => {
                            const qty = getVariantStock(p, activeColor, sz);
                            const dis = qty <= 0;
                            return `<button type="button" data-quick-add="${esc(p.id)}:${activeIdx}:${esc(sz)}" ${dis ? 'disabled' : ''} class="py-1 rounded-lg text-[11px] font-extrabold transition ${
                              dis
                                ? 'bg-black/5 text-store-muted/40 line-through cursor-not-allowed'
                                : 'bg-store-stone hover:bg-store-dark hover:text-white text-store-dark'
                            }">${esc(sz)}</button>`;
                          })
                          .join('')}
                      </div>
                    </div>`
                  : `<div class="absolute inset-0 bg-black/55 flex items-center justify-center pointer-events-none">
                      <span class="px-4 py-1.5 rounded-full bg-white text-store-dark text-xs font-black">نفدت الكمية</span>
                    </div>`
              }
            </div>

            <div class="p-5 space-y-2.5">
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-1.5">
                  ${colors
                    .map(
                      (c, cIdx) => `<button type="button" data-card-color="${esc(p.id)}:${cIdx}" title="${esc(c.name)}" class="w-5 h-5 rounded-full border flex items-center justify-center transition ${
                        cIdx === activeIdx ? 'border-store-dark scale-110 ring-1 ring-store-dark/30' : 'border-black/20 hover:scale-105'
                      }">
                        <span style="background:${esc(c.hex)}" class="w-3.5 h-3.5 rounded-full"></span>
                      </button>`
                    )
                    .join('')}
                </div>
                <span class="text-[11px] text-store-muted font-semibold">${esc(activeColor?.name || '')}</span>
              </div>

              <h3 class="font-extrabold text-base leading-snug cursor-pointer hover:underline" data-open-product="${esc(p.id)}">${esc(p.name)}</h3>
              <p class="font-black text-lg text-store-dark">${price}</p>
            </div>
          </div>

          <div class="px-5 pb-5">
            <button type="button" data-open-product="${esc(p.id)}" ${soldOut ? 'disabled' : ''} class="w-full py-3 rounded-xl font-bold text-xs transition ${
          soldOut
            ? 'bg-black/10 text-store-muted cursor-not-allowed'
            : 'bg-store-dark text-white hover:bg-store-charcoal'
        }">
              ${soldOut ? 'غير متوفر حالياً' : 'التفاصيل والمقاسات'}
            </button>
          </div>
        </article>`;
      })
      .join('');

    if (window.lucide) lucide.createIcons();
  }

  const storeSearchInput = document.getElementById('store-search-input');
  const clearStoreSearchBtn = document.getElementById('clear-store-search-btn');

  storeSearchInput?.addEventListener('input', (e) => {
    currentSearchQuery = e.target.value.trim();
    if (clearStoreSearchBtn) {
      clearStoreSearchBtn.classList.toggle('hidden', currentSearchQuery.length === 0);
    }
    renderProducts();
  });

  clearStoreSearchBtn?.addEventListener('click', () => {
    if (!storeSearchInput) return;
    storeSearchInput.value = '';
    currentSearchQuery = '';
    clearStoreSearchBtn.classList.add('hidden');
    renderProducts();
    storeSearchInput.focus();
  });

  function focusStoreSearch() {
    const section = document.getElementById('collection');
    section?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => storeSearchInput?.focus(), 450);
  }

  document.getElementById('header-search-btn')?.addEventListener('click', focusStoreSearch);
  document.getElementById('mobile-bar-search')?.addEventListener('click', focusStoreSearch);

  // ------------------------------------------------------------------------
  // Product Modal
  // ------------------------------------------------------------------------
  function openProductModal(productId, initialColorIdx = null) {
    const prod = (storeData.products || []).find((p) => p.id === productId);
    if (!prod) return;

    modalProduct = prod;
    modalColorIndex = initialColorIdx !== null ? initialColorIdx : cardSelectedColorMap[productId] ?? 0;
    const activeColor = prod.colors?.[modalColorIndex] || prod.colors?.[0];
    const availableSize = (prod.sizes || ['M']).find((sz) => getVariantStock(prod, activeColor, sz) > 0);
    modalSize = availableSize || prod.sizes?.[0] || 'M';

    renderProductModal();
    document.getElementById('product-modal')?.classList.remove('hidden');
  }

  function renderProductModal() {
    if (!modalProduct) return;
    const colors = modalProduct.colors || [];
    const activeColor = colors[modalColorIndex] || colors[0];
    const images = activeColor?.images || ['assets/hoodie-black.jpg'];
    const isLiked = wishlist.includes(modalProduct.id);

    document.getElementById('pm-badge').textContent = modalProduct.badge;
    document.getElementById('pm-title').textContent = modalProduct.name;
    document.getElementById('pm-price').textContent = formatPrice(getProductPrice(modalProduct));
    document.getElementById('pm-desc').textContent = modalProduct.description || '';
    document.getElementById('pm-image').src = safeUrl(images[0], 'assets/hoodie-black.jpg');
    document.getElementById('pm-selected-color-name').textContent = activeColor?.name || '';

    const wlBtn = document.getElementById('pm-wishlist-btn');
    if (wlBtn) {
      wlBtn.innerHTML = `<i data-lucide="heart" class="w-5 h-5 ${isLiked ? 'text-red-600 fill-red-600' : 'text-store-dark'}"></i>`;
      wlBtn.onclick = () => toggleWishlist(modalProduct.id);
    }

    const thumbsEl = document.getElementById('pm-thumbs');
    thumbsEl.innerHTML = images
      .map(
        (src, i) => `
        <button type="button" data-pm-thumb="${esc(safeUrl(src, 'assets/hoodie-black.jpg'))}" class="w-14 h-16 rounded-xl overflow-hidden border-2 ${
          i === 0 ? 'border-store-dark' : 'border-transparent opacity-70 hover:opacity-100'
        }">
          <img src="${esc(safeUrl(src, 'assets/hoodie-black.jpg'))}" alt="" class="w-full h-full object-cover" />
        </button>`
      )
      .join('');

    const colorsEl = document.getElementById('pm-colors');
    colorsEl.innerHTML = colors
      .map(
        (c, i) => `
        <button type="button" data-pm-color="${i}" title="${esc(c.name)}" class="w-8 h-8 rounded-full border-2 flex items-center justify-center transition ${
          i === modalColorIndex ? 'border-store-dark scale-110' : 'border-black/15'
        }">
          <span style="background:${esc(c.hex)}" class="w-6 h-6 rounded-full"></span>
        </button>`
      )
      .join('');

    const sizesEl = document.getElementById('pm-sizes');
    sizesEl.innerHTML = (modalProduct.sizes || ['S', 'M', 'L', 'XL'])
      .map((sz) => {
        const qty = getVariantStock(modalProduct, activeColor, sz);
        const disabled = qty <= 0;
        const selected = sz === modalSize && !disabled;
        return `
        <button type="button" data-pm-size="${esc(sz)}" ${disabled ? 'disabled' : ''} class="py-2.5 rounded-xl text-xs font-extrabold border transition ${
          disabled
            ? 'bg-black/5 text-store-muted/50 border-black/5 line-through cursor-not-allowed'
            : selected
            ? 'bg-store-dark text-white border-store-dark'
            : 'bg-white border-black/15 hover:border-store-dark'
        }">
          ${esc(sz)}
        </button>`;
      })
      .join('');

    const selectedStock = getVariantStock(modalProduct, activeColor, modalSize);
    const hintEl = document.getElementById('pm-stock-hint');
    const addBtn = document.getElementById('pm-add-to-cart');

    if (selectedStock <= 0) {
      hintEl.textContent = '(نفدت الكمية لهذا المقاس)';
      hintEl.className = 'text-red-600 font-bold';
      addBtn.disabled = true;
      addBtn.className = 'w-full bg-black/15 text-store-muted font-bold py-4 rounded-2xl cursor-not-allowed mt-2';
    } else {
      hintEl.textContent = selectedStock <= 3 ? `(متبقي ${selectedStock} قطع فقط)` : '(متوفر)';
      hintEl.className = 'text-emerald-700 font-semibold';
      addBtn.disabled = false;
      addBtn.className = 'w-full bg-store-dark text-white font-bold py-4 rounded-2xl hover:bg-store-charcoal transition mt-2';
    }
    if (window.lucide) lucide.createIcons();
  }

  document.getElementById('close-product-modal')?.addEventListener('click', () => {
    document.getElementById('product-modal')?.classList.add('hidden');
  });

  document.getElementById('pm-add-to-cart')?.addEventListener('click', () => {
    if (!modalProduct) return;
    const activeColor = modalProduct.colors?.[modalColorIndex] || modalProduct.colors?.[0];
    if (addItemToCart(modalProduct, activeColor, modalSize)) {
      document.getElementById('product-modal')?.classList.add('hidden');
    }
  });

  // ------------------------------------------------------------------------
  // Cart, Free Shipping Bar, Coupons & Deposit
  // ------------------------------------------------------------------------
  function loadCart() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.CART) || '[]');
      cart = Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      cart = [];
    }
  }

  function saveCart() {
    localStorage.setItem(STORAGE_KEYS.CART, JSON.stringify(cart));
  }

  function populateShippingCities() {
    const sel = document.getElementById('cart-shipping-city');
    if (!sel) return;
    const currentVal = sel.value;
    const zones = getShippingConfig().zones || [];
    sel.innerHTML = zones
      .map((z) => {
        const feeConverted = convertFromSAR(z.feeSAR);
        return `<option value="${esc(z.id)}">${esc(z.name)} (${formatPrice(feeConverted)})</option>`;
      })
      .join('');
    if (currentVal && zones.some((z) => z.id === currentVal)) {
      sel.value = currentVal;
    }
  }

  document.getElementById('cart-shipping-city')?.addEventListener('change', renderCart);

  function getCartTotalsBreakdown() {
    const subtotal = cart.reduce((sum, item) => {
      const prod = (storeData.products || []).find((p) => p.id === item.id);
      const unitPrice = prod ? getProductPrice(prod) : 0;
      const safeQty = Sec.clampPositiveInt(item.qty, 1, 50);
      return sum + unitPrice * safeQty;
    }, 0);

    let discount = 0;
    if (appliedCoupon && subtotal > 0) {
      if (appliedCoupon.type === 'percent') {
        discount = Math.round((subtotal * Number(appliedCoupon.value || 0)) / 100);
      } else {
        discount = Math.min(subtotal, convertFromSAR(appliedCoupon.value || 0));
      }
    }

    const afterDiscount = Math.max(0, subtotal - discount);

    const shipCfg = getShippingConfig();
    const freeThreshold = convertFromSAR(shipCfg.freeThresholdSAR || 450);
    const qualifiesFreeShipping = afterDiscount >= freeThreshold && afterDiscount > 0;

    const citySel = document.getElementById('cart-shipping-city');
    const selectedZone = (shipCfg.zones || []).find((z) => z.id === citySel?.value) || shipCfg.zones?.[0];
    const baseShippingFee = selectedZone ? convertFromSAR(selectedZone.feeSAR) : 0;
    const shippingFee = qualifiesFreeShipping || subtotal === 0 ? 0 : baseShippingFee;

    const grandTotal = afterDiscount + shippingFee;

    return {
      subtotal,
      discount,
      afterDiscount,
      freeThreshold,
      qualifiesFreeShipping,
      shippingFee,
      cityName: selectedZone?.name || '',
      grandTotal,
    };
  }

  document.getElementById('apply-coupon-btn')?.addEventListener('click', () => {
    const input = document.getElementById('cart-coupon-input');
    const code = (input?.value || '').trim().toUpperCase();
    if (!code) return;

    const found = getCouponsList().find((c) => c.code.toUpperCase() === code && c.active !== false);
    if (!found) {
      appliedCoupon = null;
      showToast('كود الخصم غير صحيح أو منتهي الصلاحية');
      renderCart();
      return;
    }

    appliedCoupon = found;
    showToast(`تم تفعيل كود الخصم (${found.code}) بنجاح!`);
    renderCart();
  });

  function renderCart() {
    const container = document.getElementById('cart-items-container');
    const badge = document.getElementById('cart-badge');
    const mobileBadge = document.getElementById('mobile-cart-badge');
    const proceedBtn = document.getElementById('proceed-checkout-btn');

    const totalQty = cart.reduce((s, i) => s + Sec.clampPositiveInt(i.qty, 1, 50), 0);
    [badge, mobileBadge].forEach((b) => {
      if (!b) return;
      b.textContent = totalQty;
      b.classList.toggle('hidden', totalQty === 0);
    });

    const totals = getCartTotalsBreakdown();
    const shipCfg = getShippingConfig();

    const fsWrap = document.getElementById('free-shipping-bar-wrap');
    const fsMsg = document.getElementById('free-shipping-msg');
    const fsFill = document.getElementById('free-shipping-fill');

    if (fsWrap) {
      fsWrap.classList.toggle('hidden', shipCfg.barEnabled === false);
    }
    if (fsMsg && fsFill && shipCfg.barEnabled !== false) {
      if (totals.qualifiesFreeShipping) {
        fsMsg.textContent = shipCfg.unlockedMessage || '🎉 تهانينا! حصلت على شحن مجاني بالكامل لطلبك';
        fsFill.style.width = '100%';
      } else {
        const diff = Math.max(0, totals.freeThreshold - totals.afterDiscount);
        const pct = totals.freeThreshold > 0 ? Math.min(100, Math.round((totals.afterDiscount / totals.freeThreshold) * 100)) : 0;
        const tpl = shipCfg.progressTemplate || 'أضف بقيمة {amount} إضافية للحصول على شحن مجاني!';
        fsMsg.textContent = tpl.replace('{amount}', formatPrice(diff));
        fsFill.style.width = `${pct}%`;
      }
    }

    if (!container) return;

    if (cart.length === 0) {
      container.innerHTML = `
        <div class="text-center py-14 space-y-3 text-store-muted">
          <i data-lucide="shopping-bag" class="w-10 h-10 mx-auto opacity-40"></i>
          <p class="font-bold text-sm">سلة المشتريات فارغة حالياً</p>
        </div>`;
      document.getElementById('cart-subtotal').textContent = formatPrice(0);
      document.getElementById('cart-shipping-fee').textContent = formatPrice(0);
      document.getElementById('cart-grand-total').textContent = formatPrice(0);
      if (proceedBtn) proceedBtn.classList.add('hidden');
      document.getElementById('checkout-form')?.classList.add('hidden');
      if (window.lucide) lucide.createIcons();
      return;
    }

    if (proceedBtn) proceedBtn.classList.remove('hidden');

    container.innerHTML = cart
      .map((item, idx) => {
        const prod = (storeData.products || []).find((p) => p.id === item.id);
        const unitPrice = prod ? getProductPrice(prod) : 0;
        const safeQty = Sec.clampPositiveInt(item.qty, 1, 50);
        return `
        <div class="flex gap-3.5 p-3 rounded-2xl bg-store-stone border border-black/8">
          <img src="${esc(safeUrl(item.image, 'assets/hoodie-black.jpg'))}" alt="${esc(item.name)}" class="w-16 h-20 object-cover rounded-xl shrink-0" />
          <div class="flex-1 flex flex-col justify-between text-xs">
            <div>
              <h4 class="font-extrabold text-store-dark">${esc(item.name)}</h4>
              <p class="text-store-muted mt-0.5">${esc(item.colorName)} • مقاس ${esc(item.size)}</p>
            </div>
            <div class="flex items-center justify-between pt-2">
              <div class="inline-flex items-center gap-2 bg-white rounded-lg border border-black/10 px-2 py-1">
                <button type="button" data-cart-dec="${idx}" class="font-bold px-1">-</button>
                <span class="font-extrabold">${safeQty}</span>
                <button type="button" data-cart-inc="${idx}" class="font-bold px-1">+</button>
              </div>
              <span class="font-black">${formatPrice(unitPrice * safeQty)}</span>
            </div>
          </div>
        </div>`;
      })
      .join('');

    document.getElementById('cart-subtotal').textContent = formatPrice(totals.subtotal);
    const discRow = document.getElementById('cart-discount-row');
    const couponMsg = document.getElementById('applied-coupon-msg');
    if (appliedCoupon && totals.discount > 0) {
      discRow?.classList.remove('hidden');
      document.getElementById('cart-discount-amount').textContent = `- ${formatPrice(totals.discount)}`;
      if (couponMsg) {
        couponMsg.textContent = `✓ كود الخصم (${appliedCoupon.code}) مُطبّق`;
        couponMsg.classList.remove('hidden');
      }
    } else {
      discRow?.classList.add('hidden');
      couponMsg?.classList.add('hidden');
    }

    document.getElementById('cart-shipping-fee').textContent =
      totals.shippingFee === 0 ? 'مجاني 🎉' : formatPrice(totals.shippingFee);
    document.getElementById('cart-grand-total').textContent = formatPrice(totals.grandTotal);

    updateCheckoutDepositSummary(totals.grandTotal);
    if (window.lucide) lucide.createIcons();
  }

  function updateCheckoutDepositSummary(grandTotal) {
    const total = typeof grandTotal === 'number' ? grandTotal : getCartTotalsBreakdown().grandTotal;
    const pct = Number(storeData.pricing?.depositPercentage) || 50;
    const deposit = Math.round((total * pct) / 100);
    const remaining = Math.max(0, total - deposit);

    const pctEl = document.getElementById('checkout-deposit-pct');
    const depEl = document.getElementById('checkout-deposit-amount');
    const remEl = document.getElementById('checkout-remaining-amount');

    if (pctEl) pctEl.textContent = `${pct}%`;
    if (depEl) depEl.textContent = formatPrice(deposit);
    if (remEl) remEl.textContent = formatPrice(remaining);
  }

  function populateCheckoutPaymentMethods() {
    const sel = document.getElementById('co-payment-method');
    const box = document.getElementById('co-payment-details-box');
    if (!sel) return;

    const enabledMethods = (storeData.paymentMethods || []).filter((m) => m.enabled !== false);
    sel.innerHTML = enabledMethods.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');

    const renderSelectedDetails = () => {
      const chosen = enabledMethods.find((m) => m.id === sel.value) || enabledMethods[0];
      if (!chosen || !box) return;
      box.innerHTML = `
        <p>رقم الحساب / المحفظة: <strong class="text-sm select-all" dir="ltr">${esc(chosen.accountNumber)}</strong></p>
        <p>اسم المستلم: <strong>${esc(chosen.recipientName)}</strong></p>
        ${chosen.note ? `<p class="text-[11px] text-store-muted pt-1">${esc(chosen.note)}</p>` : ''}
      `;
    };

    sel.onchange = renderSelectedDetails;
    renderSelectedDetails();
  }

  function openCartDrawer() {
    document.getElementById('cart-drawer')?.classList.remove('hidden');
  }

  document.getElementById('open-cart-btn')?.addEventListener('click', openCartDrawer);
  document.getElementById('mobile-bar-cart')?.addEventListener('click', openCartDrawer);

  document.getElementById('close-cart-btn')?.addEventListener('click', () => {
    document.getElementById('cart-drawer')?.classList.add('hidden');
  });

  document.getElementById('proceed-checkout-btn')?.addEventListener('click', () => {
    populateCheckoutPaymentMethods();
    updateCheckoutDepositSummary();
    document.getElementById('checkout-form')?.classList.remove('hidden');
  });

  // ------------------------------------------------------------------------
  // Cloud Checkout Submission (Supabase + Local Backup)
  // ------------------------------------------------------------------------
  document.getElementById('checkout-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (cart.length === 0) return;

    const rate = Sec.checkRateLimit('checkout_submit', 20000);
    if (!rate.allowed) {
      showToast(`يرجى الانتظار ${rate.waitSec} ثانية قبل إرسال طلب جديد`);
      return;
    }

    const custName = Sec.cleanText(document.getElementById('co-name').value, 80);
    const custPhone = Sec.cleanText(document.getElementById('co-phone').value, 20);
    const addrDetail = Sec.cleanText(document.getElementById('co-address-detail').value, 150);
    const txRef = Sec.cleanText(document.getElementById('co-tx-ref').value, 60);

    if (!custName || custName.length < 3) {
      showToast('يرجى إدخال اسم المستلم بشكل صحيح');
      return;
    }
    if (!Sec.isValidPhone(custPhone)) {
      showToast('يرجى إدخال رقم جوال صحيح (8 إلى 15 رقماً)');
      return;
    }
    if (!txRef || txRef.length < 3) {
      showToast('يرجى إدخال رقم مرجع الحوالة الصحيح');
      return;
    }

    const validatedItems = [];
    for (const item of cart) {
      const prod = (storeData.products || []).find((p) => p.id === item.id && p.isVisible !== false);
      if (!prod || prod.inStock === false) continue;
      const col = (prod.colors || []).find((c) => c.id === item.colorId);
      const maxStock = getVariantStock(prod, col, item.size);
      const safeQty = Sec.clampPositiveInt(item.qty, 1, Math.max(1, maxStock));
      if (maxStock <= 0) continue;

      validatedItems.push({
        id: prod.id,
        name: prod.name,
        colorId: item.colorId,
        colorName: col?.name || item.colorName,
        size: item.size,
        qty: safeQty,
        unitPrice: getProductPrice(prod),
      });
    }

    if (validatedItems.length === 0) {
      showToast('بعض القطع في السلة لم تعد متوفرة بالمخزون');
      return;
    }

    const totals = getCartTotalsBreakdown();
    const pct = Number(storeData.pricing?.depositPercentage) || 50;
    const depositPaid = Math.round((totals.grandTotal * pct) / 100);
    const remainingOnDelivery = Math.max(0, totals.grandTotal - depositPaid);

    const methodId = document.getElementById('co-payment-method').value;
    const methodObj = (storeData.paymentMethods || []).find((m) => m.id === methodId && m.enabled !== false);

    const orderId = `HJ-${Math.floor(10000 + Math.random() * 90000)}`;
    const customerObj = {
      name: custName,
      phone: custPhone,
      city: `${totals.cityName} - ${addrDetail}`,
    };
    const paymentObj = {
      methodId,
      methodName: methodObj?.name || methodId,
      transactionRef: txRef,
      depositPercent: pct,
      depositPaid,
      remainingOnDelivery,
      verified: false,
    };

    const submitBtn = e.target.querySelector('button[type="submit"]');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'جاري إرسال الطلب بأمان...';
    }

    try {
      if (Cloud?.isEnabled && Cloud.client) {
        const { error } = await Cloud.client.from('store_orders').insert({
          id: orderId,
          currency: activeCurrency,
          subtotal: totals.subtotal,
          discount: totals.discount,
          coupon_code: appliedCoupon?.code || '',
          shipping_fee: totals.shippingFee,
          total: totals.grandTotal,
          status: 'pending_verification',
          stock_deducted: false,
          customer: customerObj,
          payment: paymentObj,
          items: validatedItems,
        });
        if (error) throw error;
      }

      const localOrder = {
        id: orderId,
        currency: activeCurrency,
        subtotal: totals.subtotal,
        discount: totals.discount,
        couponCode: appliedCoupon?.code || '',
        shippingFee: totals.shippingFee,
        total: totals.grandTotal,
        status: 'pending_verification',
        stockDeducted: false,
        createdAt: new Date().toISOString(),
        customer: customerObj,
        payment: paymentObj,
        items: validatedItems,
      };
      const existingOrders = JSON.parse(localStorage.getItem(STORAGE_KEYS.ORDERS) || '[]');
      existingOrders.unshift(localOrder);
      localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(existingOrders));

      cart = [];
      appliedCoupon = null;
      saveCart();
      renderCart();
      e.target.reset();
      document.getElementById('cart-drawer')?.classList.add('hidden');
      showToast(`تم استلام طلبك (${orderId})! احتفظ برقم الطلب لتتبّع حالته.`);
    } catch (err) {
      console.error('Order submission error:', err);
      showToast('حدث خطأ أثناء إرسال الطلب، يرجى المحاولة مرة أخرى.');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'تأكيد الدفع وإرسال الطلب';
      }
    }
  });

  // ------------------------------------------------------------------------
  // Secure Cloud Customer Order Tracking Modal (RPC)
  // ------------------------------------------------------------------------
  const TRACK_STEPS = [
    { key: 'pending_verification', label: 'استلام الطلب ومراجعة العربون' },
    { key: 'confirmed', label: 'تم تأكيد الدفع وقيد التجهيز' },
    { key: 'shipped', label: 'تم شحن الطلب مع المندوب' },
    { key: 'delivered', label: 'تم التسليم بنجاح' },
  ];

  function openTrackModal() {
    document.getElementById('track-order-modal')?.classList.remove('hidden');
    document.getElementById('track-query-input')?.focus();
  }

  document.getElementById('open-track-modal-btn')?.addEventListener('click', openTrackModal);
  document.getElementById('mobile-bar-track')?.addEventListener('click', openTrackModal);
  document.getElementById('mobile-track-btn')?.addEventListener('click', () => {
    document.getElementById('mobile-menu')?.classList.add('hidden');
    openTrackModal();
  });
  document.getElementById('footer-track-order-btn')?.addEventListener('click', openTrackModal);
  document.getElementById('close-track-modal')?.addEventListener('click', () => {
    document.getElementById('track-order-modal')?.classList.add('hidden');
  });

  document.getElementById('track-order-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = Sec.cleanText(document.getElementById('track-query-input').value, 40).toLowerCase();
    const resultsEl = document.getElementById('track-order-results');
    if (!q || !resultsEl) return;

    resultsEl.innerHTML = '<div class="p-4 text-center text-xs text-store-muted">جاري البحث عن طلبك...</div>';

    let matched = [];

    if (Cloud?.isEnabled && Cloud.client) {
      const { data, error } = await Cloud.client.rpc('track_store_order', { p_query: q });
      if (!error && Array.isArray(data)) {
        matched = data.map((row) => ({
          id: row.id,
          currency: row.currency,
          total: row.total,
          status: row.status,
          createdAt: row.created_at,
          remainingOnDelivery: row.remaining_on_delivery,
          items: row.items || [],
        }));
      }
    }

    if (matched.length === 0) {
      const localOrders = JSON.parse(localStorage.getItem(STORAGE_KEYS.ORDERS) || '[]');
      matched = localOrders
        .filter(
          (o) =>
            String(o.id || '').toLowerCase() === q ||
            (q.length >= 8 && String(o.customer?.phone || '').replace(/\s+/g, '').includes(q.replace(/\s+/g, '')))
        )
        .map((o) => ({
          id: o.id,
          currency: o.currency,
          total: o.total,
          status: o.status,
          createdAt: o.createdAt,
          remainingOnDelivery: o.payment?.remainingOnDelivery || 0,
          items: o.items || [],
        }));
    }

    if (matched.length === 0) {
      resultsEl.innerHTML = `
        <div class="p-6 rounded-2xl bg-store-stone text-center text-xs text-store-muted">
          لم يتم العثور على طلبات مطابقة لـ «${esc(q)}». تأكد من رقم الطلب الكامل أو رقم الجوال.
        </div>`;
      return;
    }

    resultsEl.innerHTML = matched
      .map((o) => {
        const symbol = o.currency === 'YER' ? 'ر.ي' : 'ر.س';
        const isCancelled = o.status === 'cancelled';
        const stepIdx = TRACK_STEPS.findIndex((s) => s.key === o.status);

        const timelineHtml = isCancelled
          ? `<div class="p-3 rounded-xl bg-red-50 text-red-700 text-xs font-bold">هذا الطلب ملغي. تواصل مع خدمة العملاء للمساعدة.</div>`
          : `<div class="space-y-2 pt-2">
              ${TRACK_STEPS.map((st, idx) => {
                const done = idx <= stepIdx;
                return `
                <div class="flex items-center gap-2.5 text-xs ${done ? 'text-store-dark font-extrabold' : 'text-store-muted/60'}">
                  <span class="w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${
                    done ? 'bg-emerald-600 text-white' : 'bg-black/10 text-store-muted'
                  }">${done ? '✓' : idx + 1}</span>
                  <span>${esc(st.label)}</span>
                </div>`;
              }).join('')}
            </div>`;

        return `
        <div class="p-4 rounded-2xl bg-store-stone border border-black/10 space-y-3">
          <div class="flex items-center justify-between border-b border-black/8 pb-2">
            <span class="font-black text-sm">${esc(o.id)}</span>
            <span class="text-[11px] text-store-muted">${new Date(o.createdAt).toLocaleDateString('ar-SA')}</span>
          </div>
          ${timelineHtml}
          <div class="text-xs pt-2 border-t border-black/8 space-y-1">
            <p>الإجمالي: <strong>${Number(o.total).toLocaleString()} ${symbol}</strong> (المتبقي عند الاستلام: <strong>${Number(
          o.remainingOnDelivery || 0
        ).toLocaleString()} ${symbol}</strong>)</p>
            <p class="text-store-muted">القطع: ${(o.items || []).map((i) => `${esc(i.name)} (${esc(i.size)}) ×${i.qty}`).join('، ')}</p>
          </div>
        </div>`;
      })
      .join('');
  });

  // ------------------------------------------------------------------------
  // Smart Size Recommender & Size Guide Modal
  // ------------------------------------------------------------------------
  document.getElementById('sr-calc-btn')?.addEventListener('click', () => {
    const h = Number(document.getElementById('sr-height').value);
    const w = Number(document.getElementById('sr-weight').value);
    const fit = document.getElementById('sr-fit').value;
    const resBox = document.getElementById('sr-result-box');
    if (!h || !w || !resBox) return;

    let size = 'M';
    if (w < 60 && h < 170) size = 'S';
    else if (w < 73 && h < 178) size = 'M';
    else if (w < 88 && h < 186) size = 'L';
    else size = 'XL';

    if (fit === 'oversized' && size !== 'XL') {
      const order = ['S', 'M', 'L', 'XL'];
      const next = order[order.indexOf(size) + 1];
      if (next && w >= 58) size = next;
    }

    resBox.innerHTML = `المقاس الأنسب لك بناءً على قياساتك هو: <span class="text-base font-black underline mx-1">${size}</span>`;
    resBox.classList.remove('hidden');
  });

  function openSizeGuide() {
    document.getElementById('sg-title').textContent = storeData.sizeGuide?.title || 'دليل مقاسات المقاسات';
    document.getElementById('sg-note').textContent = storeData.sizeGuide?.note || '';
    const tbody = document.getElementById('sg-tbody');
    tbody.innerHTML = (storeData.sizeGuide?.rows || [])
      .map(
        (r) => `
        <tr>
          <td class="py-2.5 px-3 font-black">${esc(r.size)}</td>
          <td class="py-2.5 px-3">${esc(r.chest)}</td>
          <td class="py-2.5 px-3">${esc(r.length)}</td>
          <td class="py-2.5 px-3">${esc(r.sleeve)}</td>
        </tr>`
      )
      .join('');
    document.getElementById('size-guide-modal')?.classList.remove('hidden');
    if (window.lucide) lucide.createIcons();
  }

  document.getElementById('pm-size-guide-btn')?.addEventListener('click', openSizeGuide);
  document.getElementById('footer-size-guide-btn')?.addEventListener('click', openSizeGuide);
  document.getElementById('close-size-guide')?.addEventListener('click', () => {
    document.getElementById('size-guide-modal')?.classList.add('hidden');
  });

  // ------------------------------------------------------------------------
  // Reviews & FAQs (Cloud Synced)
  // ------------------------------------------------------------------------
  function renderReviews() {
    const grid = document.getElementById('reviews-grid');
    if (!grid) return;

    const approved = (storeData.reviews || []).filter((r) => r.approved !== false);
    grid.innerHTML = approved
      .map((r) => {
        const starsCount = Sec.clampPositiveInt(r.rating, 1, 5);
        return `
        <div class="bg-white p-6 rounded-3xl border border-black/8 space-y-3 shadow-2xs">
          <div class="flex items-center justify-between">
            <span class="text-amber-500 text-sm">${'★'.repeat(starsCount)}</span>
            <span class="text-xs text-store-muted">${esc(r.date || '')}</span>
          </div>
          <p class="text-sm text-store-dark leading-relaxed">«${esc(r.text)}»</p>
          <div class="pt-2 border-t border-black/5 text-xs">
            <strong class="block">${esc(r.author)}</strong>
            <span class="text-store-muted">${esc(r.product)}</span>
          </div>
        </div>`;
      })
      .join('');
  }

  function renderFaqs() {
    const container = document.getElementById('faq-accordion');
    if (!container) return;

    container.innerHTML = (storeData.faqs || [])
      .map(
        (f) => `
        <details class="group bg-store-stone rounded-2xl border border-black/8 p-5">
          <summary class="flex items-center justify-between font-extrabold text-sm cursor-pointer list-none">
            <span>${esc(f.q)}</span>
            <i data-lucide="chevron-down" class="w-4 h-4 transition group-open:rotate-180"></i>
          </summary>
          <p class="text-xs sm:text-sm text-store-muted leading-relaxed mt-3 pt-3 border-t border-black/8">${esc(f.a)}</p>
        </details>`
      )
      .join('');
  }

  document.getElementById('open-review-modal-btn')?.addEventListener('click', () => {
    const sel = document.getElementById('rev-product');
    sel.innerHTML = (storeData.products || []).map((p) => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join('');
    document.getElementById('review-modal')?.classList.remove('hidden');
  });

  document.getElementById('close-review-modal')?.addEventListener('click', () => {
    document.getElementById('review-modal')?.classList.add('hidden');
  });

  document.getElementById('add-review-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rate = Sec.checkRateLimit('review_submit', 30000);
    if (!rate.allowed) {
      showToast(`يرجى الانتظار ${rate.waitSec} ثانية قبل إضافة تقييم آخر`);
      return;
    }

    const author = Sec.cleanText(document.getElementById('rev-author').value, 50);
    const product = Sec.cleanText(document.getElementById('rev-product').value, 80);
    const rating = Sec.clampPositiveInt(document.getElementById('rev-rating').value, 1, 5);
    const text = Sec.cleanText(document.getElementById('rev-text').value, 400);
    if (!author || !text) return;

    if (Cloud?.isEnabled && Cloud.client) {
      await Cloud.client.rpc('submit_store_review', {
        p_author: author,
        p_product: product,
        p_rating: rating,
        p_text: text,
      });
    }

    const newRev = {
      id: `rev-${Date.now()}`,
      author,
      product,
      rating,
      text,
      date: 'الآن',
      approved: true,
    };
    storeData.reviews.unshift(newRev);
    localStorage.setItem(STORAGE_KEYS.CMS, JSON.stringify(storeData));
    renderReviews();
    e.target.reset();
    document.getElementById('review-modal')?.classList.add('hidden');
    showToast('شكراً لمشاركة تجربتك معنا!');
  });

  document.getElementById('support-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rate = Sec.checkRateLimit('support_submit', 30000);
    if (!rate.allowed) {
      showToast(`يرجى الانتظار ${rate.waitSec} ثانية قبل إرسال رسالة أخرى`);
      return;
    }

    const name = Sec.cleanText(document.getElementById('sup-name').value, 80);
    const contact = Sec.cleanText(document.getElementById('sup-contact').value, 80);
    const topic = Sec.cleanText(document.getElementById('sup-topic').value, 50);
    const message = Sec.cleanText(document.getElementById('sup-message').value, 600);

    if (Cloud?.isEnabled && Cloud.client) {
      await Cloud.client.from('store_messages').insert({ name, contact, topic, message });
    }

    const msgs = JSON.parse(localStorage.getItem(STORAGE_KEYS.MESSAGES) || '[]');
    msgs.unshift({ name, contact, topic, message, createdAt: new Date().toISOString(), read: false });
    localStorage.setItem(STORAGE_KEYS.MESSAGES, JSON.stringify(msgs));

    e.target.reset();
    showToast('تم إرسال رسالتك لفريق خدمة العملاء بنجاح');
  });

  document.getElementById('mobile-menu-btn')?.addEventListener('click', () => {
    document.getElementById('mobile-menu')?.classList.toggle('hidden');
  });
  document.querySelectorAll('.mobile-nav-link').forEach((link) => {
    link.addEventListener('click', () => document.getElementById('mobile-menu')?.classList.add('hidden'));
  });

  // ------------------------------------------------------------------------
  // Delegated Click Listeners
  // ------------------------------------------------------------------------
  document.addEventListener('click', (e) => {
    const cardColorBtn = e.target.closest('[data-card-color]');
    if (cardColorBtn) {
      e.stopPropagation();
      const [prodId, idxStr] = cardColorBtn.dataset.cardColor.split(':');
      cardSelectedColorMap[prodId] = Number(idxStr);
      renderProducts();
      return;
    }

    const quickAddBtn = e.target.closest('[data-quick-add]');
    if (quickAddBtn && !quickAddBtn.disabled) {
      e.stopPropagation();
      const [prodId, idxStr, size] = quickAddBtn.dataset.quickAdd.split(':');
      const prod = (storeData.products || []).find((p) => p.id === prodId);
      const colorObj = prod?.colors?.[Number(idxStr)] || prod?.colors?.[0];
      addItemToCart(prod, colorObj, size);
      return;
    }

    const wlToggleBtn = e.target.closest('[data-toggle-wishlist]');
    if (wlToggleBtn) {
      e.stopPropagation();
      toggleWishlist(wlToggleBtn.dataset.toggleWishlist);
      return;
    }

    const openProdBtn = e.target.closest('[data-open-product]');
    if (openProdBtn && !openProdBtn.disabled) {
      if (openProdBtn.dataset.closeWl) {
        document.getElementById('wishlist-drawer')?.classList.add('hidden');
      }
      openProductModal(openProdBtn.dataset.openProduct);
      return;
    }

    const catBtn = e.target.closest('[data-filter-cat]');
    if (catBtn) {
      currentCategory = catBtn.dataset.filterCat;
      renderCategoryFilters();
      renderProducts();
      return;
    }

    const pmColorBtn = e.target.closest('[data-pm-color]');
    if (pmColorBtn) {
      modalColorIndex = Number(pmColorBtn.dataset.pmColor);
      const col = modalProduct?.colors?.[modalColorIndex];
      if (col && getVariantStock(modalProduct, col, modalSize) <= 0) {
        const altSize = (modalProduct.sizes || []).find((sz) => getVariantStock(modalProduct, col, sz) > 0);
        if (altSize) modalSize = altSize;
      }
      renderProductModal();
      return;
    }

    const pmThumbBtn = e.target.closest('[data-pm-thumb]');
    if (pmThumbBtn) {
      document.getElementById('pm-image').src = safeUrl(pmThumbBtn.dataset.pmThumb, 'assets/hoodie-black.jpg');
      return;
    }

    const pmSizeBtn = e.target.closest('[data-pm-size]');
    if (pmSizeBtn && !pmSizeBtn.disabled) {
      modalSize = pmSizeBtn.dataset.pmSize;
      renderProductModal();
      return;
    }

    const incBtn = e.target.closest('[data-cart-inc]');
    if (incBtn) {
      const idx = Number(incBtn.dataset.cartInc);
      const item = cart[idx];
      const prod = (storeData.products || []).find((p) => p.id === item.id);
      const col = (prod?.colors || []).find((c) => c.id === item.colorId);
      const maxStock = getVariantStock(prod, col, item.size);
      if (item.qty < maxStock) {
        item.qty += 1;
        saveCart();
        renderCart();
      } else {
        showToast(`الحد الأقصى المتوفر هو ${maxStock} قطع`);
      }
      return;
    }

    const decBtn = e.target.closest('[data-cart-dec]');
    if (decBtn) {
      const idx = Number(decBtn.dataset.cartDec);
      if (cart[idx].qty > 1) {
        cart[idx].qty -= 1;
      } else {
        cart.splice(idx, 1);
      }
      saveCart();
      renderCart();
    }
  });

  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEYS.CMS && e.newValue) {
      storeData = deepMerge(STORE_DEFAULT_DATA, JSON.parse(e.newValue));
      refreshAllStorefrontUI();
    }
  });

  // ------------------------------------------------------------------------
  // Boot Storefront
  // ------------------------------------------------------------------------
  loadCart();
  loadWishlist();
  refreshAllStorefrontUI();
  syncStorefrontFromCloud();
})();