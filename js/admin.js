/* ==========================================================================
   Store Template — Admin Control Panel (Supabase Auth + Cloud DB + Storage)
   ========================================================================== */

(function () {
  const Sec = window.StoreSecurity;
  const Cloud = window.StoreCloud;
  const esc = Sec.escapeHTML;
  const safeUrl = Sec.sanitizeUrl;

  const STORAGE_KEYS = {
    CMS: 'store_cms_config_v1',
    ORDERS: 'store_orders_v1',
    MESSAGES: 'store_messages_v1',
  };

  let cmsData = JSON.parse(JSON.stringify(STORE_DATA));
  let cloudOrders = [];
  let cloudMessages = [];
  let orderFilter = 'all';
  let orderSearchQuery = '';
  let currentPrintOrderId = null;

  // ------------------------------------------------------------------------
  // 1. Admin Authentication via Supabase Auth (JWT Session)
  // ------------------------------------------------------------------------
  const loginGate =
    document.getElementById('admin-login-screen') ||
    document.getElementById('admin-login-gate');
  const dashboard =
    document.getElementById('admin-app') ||
    document.getElementById('admin-dashboard');
  const loginErr = document.getElementById('admin-login-error');

  async function unlockDashboard() {
    loginGate?.classList.add('hidden');
    dashboard?.classList.remove('hidden');
    await loadAllCloudData();
    initAdminPanel();
  }

  async function checkExistingSession() {
    if (!Cloud?.isEnabled || !Cloud.client) return;
    const { data } = await Cloud.client.auth.getSession();
    if (data?.session) {
      await unlockDashboard();
    }
  }

  checkExistingSession();

  document.getElementById('admin-login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const lockCheck = Sec.checkLoginAllowed();
    if (!lockCheck.allowed) {
      if (loginErr) {
        loginErr.textContent = `تم قفل الدخول مؤقتاً. انتظر ${lockCheck.remainingSec} ثانية.`;
        loginErr.classList.remove('hidden');
      }
      return;
    }

    const emailInput = document.getElementById('admin-email-input')?.value.trim();
    const passInput = document.getElementById('admin-password-input')?.value;

    if (!Cloud?.isEnabled || !Cloud.client) {
      if (loginErr) {
        loginErr.textContent = 'تعذر الاتصال بخدمة Supabase. تأكد من إعدادات supabase-client.js.';
        loginErr.classList.remove('hidden');
      }
      return;
    }

    const submitBtn = e.target.querySelector('button[type="submit"]');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'جاري التحقق...';
    }

    const { error } = await Cloud.client.auth.signInWithPassword({
      email: emailInput,
      password: passInput,
    });

    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'تسجيل الدخول الآمن';
    }

    if (!error) {
      Sec.resetLoginAttempts();
      loginErr?.classList.add('hidden');
      await unlockDashboard();
    } else {
      const failState = Sec.recordFailedLogin();
      if (loginErr) {
        loginErr.textContent = failState.locked
          ? 'تم تجاوز الحد المسموح! تم قفل الدخول لمدة ٥ دقائق.'
          : `البريد الإلكتروني أو كلمة المرور غير صحيحة (متبقي ${failState.attemptsLeft} محاولات).`;
        loginErr.classList.remove('hidden');
      }
    }
  });

  document.getElementById('admin-logout-btn')?.addEventListener('click', async () => {
    if (Cloud?.isEnabled && Cloud.client) {
      await Cloud.client.auth.signOut();
    }
    location.reload();
  });

  // ------------------------------------------------------------------------
  // 2. Cloud Data Synchronization (Fetch & Save)
  // ------------------------------------------------------------------------
  async function loadAllCloudData() {
    if (!Cloud?.isEnabled || !Cloud.client) return;

    try {
      // 1. Fetch CMS Config
      const { data: cfgRow, error: cfgErr } = await Cloud.client
        .from('store_config')
        .select('config')
        .eq('id', 'main')
        .maybeSingle();

      if (!cfgErr && cfgRow && cfgRow.config) {
        cmsData = deepMerge(STORE_DEFAULT_DATA, cfgRow.config);
        localStorage.setItem(STORAGE_KEYS.CMS, JSON.stringify(cmsData));
      } else if (!cfgErr) {
        await Cloud.client.from('store_config').upsert({
          id: 'main',
          config: cmsData,
          updated_at: new Date().toISOString(),
        });
      }

      // 2. Fetch Orders
      const { data: ordersRows, error: ordErr } = await Cloud.client
        .from('store_orders')
        .select('*')
        .order('created_at', { ascending: false });

      if (!ordErr && Array.isArray(ordersRows)) {
        cloudOrders = ordersRows.map((r) => ({
          id: r.id,
          currency: r.currency,
          subtotal: r.subtotal,
          discount: r.discount,
          couponCode: r.coupon_code,
          shippingFee: r.shipping_fee,
          total: r.total,
          status: r.status,
          stockDeducted: r.stock_deducted,
          createdAt: r.created_at,
          customer: r.customer,
          payment: r.payment,
          items: r.items,
        }));
        localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(cloudOrders));
      }

      // 3. Fetch Support Messages
      const { data: msgRows, error: msgErr } = await Cloud.client
        .from('store_messages')
        .select('*')
        .order('created_at', { ascending: false });

      if (!msgErr && Array.isArray(msgRows)) {
        cloudMessages = msgRows.map((m) => ({
          id: m.id,
          name: m.name,
          contact: m.contact,
          topic: m.topic,
          message: m.message,
          createdAt: m.created_at,
          read: Boolean(m.is_read),
        }));
        localStorage.setItem(STORAGE_KEYS.MESSAGES, JSON.stringify(cloudMessages));
      }
    } catch (err) {
      console.error('Failed loading cloud admin data:', err);
      showAdminToast('تنبيه: يتم العرض من النسخة المحلية حالياً');
    }
  }

  function showAdminToast(msg) {
    const el = document.getElementById('admin-toast');
    const txt = document.getElementById('admin-toast-msg');
    if (!el || !txt) return;
    txt.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.add('hidden'), 3200);
  }

  async function saveCms() {
    localStorage.setItem(STORAGE_KEYS.CMS, JSON.stringify(cmsData));
    renderAnalytics();

    if (Cloud?.isEnabled && Cloud.client) {
      const { error } = await Cloud.client
        .from('store_config')
        .upsert({ id: 'main', config: cmsData, updated_at: new Date().toISOString() });

      if (error) {
        console.error('Cloud saveCms error:', error);
        showAdminToast('خطأ في المزامنة السحابية: تأكد من صلاحيات تسجيل الدخول');
        return;
      }
    }

    showAdminToast('تم حفظ التغييرات ومزامنتها سحابياً بنجاح ✓');
  }

  function getOrders() {
    if (cloudOrders.length > 0) return cloudOrders;
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.ORDERS) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  async function handleImageUpload(file, folder, callback) {
    if (!file) return;
    showAdminToast('جاري ضغط ورفع الصورة إلى السحابة...');
    try {
      if (Cloud?.isEnabled) {
        const publicUrl = await Cloud.uploadImageToStorage(file, folder);
        if (publicUrl) {
          callback(publicUrl);
          return;
        }
      }
      const reader = new FileReader();
      reader.onload = () => callback(reader.result);
      reader.readAsDataURL(file);
    } catch (err) {
      console.error('Upload error:', err);
      showAdminToast('فشل رفع الصورة: ' + (err.message || 'خطأ غير معروف'));
    }
  }

  // ------------------------------------------------------------------------
  // 3. Tab Navigation & Mobile Sidebar
  // ------------------------------------------------------------------------
  document.querySelectorAll('.admin-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.admin-tab-btn').forEach((b) => {
        b.classList.remove('bg-store-accent', 'text-store-dark', 'font-bold');
        b.classList.add('text-white/80', 'hover:bg-white/10');
      });
      btn.classList.add('bg-store-accent', 'text-store-dark', 'font-bold');
      btn.classList.remove('text-white/80', 'hover:bg-white/10');

      const tab = btn.dataset.tab;
      const label = btn.dataset.label;
      const mobileTitle = document.getElementById('mobile-current-tab-title');
      if (mobileTitle && label) mobileTitle.textContent = label;

      document.querySelectorAll('.admin-tab-panel').forEach((p) => p.classList.add('hidden'));
      document.getElementById(`tab-${tab}`)?.classList.remove('hidden');

      document.getElementById('admin-sidebar')?.classList.add('translate-x-full');
      document.getElementById('mobile-sidebar-backdrop')?.classList.add('hidden');
      if (window.lucide) lucide.createIcons();
    });
  });

  document.getElementById('mobile-sidebar-open')?.addEventListener('click', () => {
    document.getElementById('admin-sidebar')?.classList.remove('translate-x-full');
    document.getElementById('mobile-sidebar-backdrop')?.classList.remove('hidden');
  });

  const closeMobileSidebar = () => {
    document.getElementById('admin-sidebar')?.classList.add('translate-x-full');
    document.getElementById('mobile-sidebar-backdrop')?.classList.add('hidden');
  };
  document.getElementById('mobile-sidebar-close')?.addEventListener('click', closeMobileSidebar);
  document.getElementById('mobile-sidebar-backdrop')?.addEventListener('click', closeMobileSidebar);

  // ------------------------------------------------------------------------
  // 4. Analytics, Net Profit & Low-Stock Alerts
  // ------------------------------------------------------------------------
  function renderAnalytics() {
    const orders = getOrders();
    const rate = Number(cmsData.pricing?.yerPerSarRate) || 140;

    let totalSalesSAR = 0;
    let totalDepositsSAR = 0;
    let totalRemainingSAR = 0;
    let totalCostSAR = 0;
    let pendingCount = 0;

    orders.forEach((o) => {
      if (o.status === 'pending_verification') pendingCount += 1;
      if (o.status === 'cancelled') return;

      const isYER = o.currency === 'YER';
      const toSAR = (val) => (isYER ? Number(val || 0) / rate : Number(val || 0));

      totalSalesSAR += toSAR(o.total);
      totalDepositsSAR += toSAR(o.payment?.depositPaid);
      totalRemainingSAR += toSAR(o.payment?.remainingOnDelivery);

      (o.items || []).forEach((it) => {
        const prod = (cmsData.products || []).find((p) => p.id === it.id);
        const unitCost = Number(prod?.costSAR || 0);
        totalCostSAR += unitCost * Number(it.qty || 1);
      });
    });

    const netProfitSAR = Math.max(0, totalSalesSAR - totalCostSAR);

    const setEl = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = v;
    };

    setEl('stat-total-orders', orders.length);
    setEl('stat-pending-orders', pendingCount);
    setEl('stat-total-products', (cmsData.products || []).length);
    setEl('stat-total-messages', cloudMessages.length);
    setEl('stat-total-sales', `${Math.round(totalSalesSAR).toLocaleString()} ر.س`);
    setEl('stat-total-deposits', `${Math.round(totalDepositsSAR).toLocaleString()} ر.س`);
    setEl('stat-total-remaining', `${Math.round(totalRemainingSAR).toLocaleString()} ر.س`);
    setEl('stat-net-profit', `${Math.round(netProfitSAR).toLocaleString()} ر.س`);
    setEl('nav-pending-orders-badge', pendingCount);
    setEl('nav-unread-msgs-badge', cloudMessages.length);
  }

  // ------------------------------------------------------------------------
  // 5. Orders Management & Auto Stock Deduction
  // ------------------------------------------------------------------------
  const STATUS_LABELS = {
    pending_verification: { text: 'بانتظار مراجعة العربون', cls: 'bg-amber-100 text-amber-900' },
    confirmed: { text: 'تم تأكيد الدفع', cls: 'bg-blue-100 text-blue-900' },
    shipped: { text: 'تم الشحن', cls: 'bg-purple-100 text-purple-900' },
    delivered: { text: 'تم التسليم', cls: 'bg-emerald-100 text-emerald-900' },
    cancelled: { text: 'ملغي', cls: 'bg-red-100 text-red-900' },
  };

  async function adjustStockForOrder(order, deltaMultiplier) {
    let changed = false;
    (order.items || []).forEach((item) => {
      const prod = (cmsData.products || []).find((p) => p.id === item.id);
      if (!prod) return;
      const col = (prod.colors || []).find((c) => c.id === item.colorId);
      if (!col) return;
      if (!col.stock) col.stock = { S: 5, M: 5, L: 5, XL: 5 };
      const curr = Number(col.stock[item.size] || 0);
      col.stock[item.size] = Math.max(0, curr + deltaMultiplier * Number(item.qty || 1));
      changed = true;
    });
    if (changed) {
      await saveCms();
      renderProductsAdmin();
    }
  }

  function renderOrdersTable() {
    const listEl = document.getElementById('admin-orders-list');
    if (!listEl) return;
    let orders = getOrders();

    if (orderFilter !== 'all') {
      orders = orders.filter((o) => o.status === orderFilter);
    }

    if (orderSearchQuery) {
      const q = orderSearchQuery.toLowerCase();
      orders = orders.filter((o) => {
        const hay = `${o.id} ${o.customer?.name || ''} ${o.customer?.phone || ''} ${o.payment?.transactionRef || ''}`.toLowerCase();
        return hay.includes(q);
      });
    }

    if (orders.length === 0) {
      listEl.innerHTML = '<div class="bg-white p-10 rounded-3xl border border-black/8 text-center text-xs text-store-muted">لا توجد طلبات مطابقة حالياً.</div>';
      return;
    }

    listEl.innerHTML = orders
      .map((o) => {
        const symbol = o.currency === 'YER' ? 'ر.ي' : 'ر.س';
        const st = STATUS_LABELS[o.status] || STATUS_LABELS.pending_verification;
        const itemsText = (o.items || [])
          .map((i) => `${esc(i.name)} (${esc(i.colorName)} / ${esc(i.size)}) ×${i.qty}`)
          .join(' • ');
        const safeWaPhone = String(o.customer?.phone || '').replace(/\D/g, '');
        const waMsg = encodeURIComponent(
          `مرحباً ${o.customer?.name || ''}، بخصوص طلبك رقم ${o.id} من المتجر (الإجمالي: ${o.total} ${symbol}، المتبقي عند الاستلام: ${o.payment?.remainingOnDelivery || 0} ${symbol}).`
        );

        return `
        <div class="bg-white p-5 rounded-3xl border border-black/8 shadow-2xs space-y-3 text-xs">
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-black/8 pb-3">
            <div>
              <span class="font-black text-sm">${esc(o.id)}</span>
              <span class="text-store-muted mr-2">${new Date(o.createdAt).toLocaleString('ar-SA')}</span>
              ${o.stockDeducted ? '<span class="mr-2 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold">✓ خُصم من المخزون</span>' : ''}
            </div>
            <span class="px-3 py-1 rounded-full text-[11px] font-extrabold ${st.cls}">${st.text}</span>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <strong class="block text-sm">${esc(o.customer?.name)}</strong>
              <span class="text-store-muted block" dir="ltr">${esc(o.customer?.phone)}</span>
              <span class="text-store-muted">${esc(o.customer?.city)}</span>
            </div>
            <div class="md:col-span-2 leading-relaxed">
              <p class="font-bold text-store-dark mb-1">${itemsText}</p>
              <p>الإجمالي: <strong>${Number(o.total).toLocaleString()} ${symbol}</strong> | العربون: <strong class="text-emerald-700">${Number(o.payment?.depositPaid || 0).toLocaleString()} ${symbol}</strong> | المتبقي: <strong class="text-amber-800">${Number(o.payment?.remainingOnDelivery || 0).toLocaleString()} ${symbol}</strong></p>
              <p class="text-store-muted mt-1">الوسيلة: <strong>${esc(o.payment?.methodName)}</strong> — مرجع: <strong class="font-mono">${esc(o.payment?.transactionRef)}</strong></p>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/8">
            <select data-order-status="${esc(o.id)}" class="px-3 py-1.5 rounded-xl border border-black/15 text-xs bg-store-stone font-bold">
              <option value="pending_verification" ${o.status === 'pending_verification' ? 'selected' : ''}>بانتظار المراجعة</option>
              <option value="confirmed" ${o.status === 'confirmed' ? 'selected' : ''}>تأكيد العربون</option>
              <option value="shipped" ${o.status === 'shipped' ? 'selected' : ''}>تم الشحن</option>
              <option value="delivered" ${o.status === 'delivered' ? 'selected' : ''}>تم التسليم</option>
              <option value="cancelled" ${o.status === 'cancelled' ? 'selected' : ''}>إلغاء الطلب</option>
            </select>
            <div class="flex items-center gap-2">
              <a href="https://wa.me/${safeWaPhone}?text=${waMsg}" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold hover:bg-emerald-700">
                واتساب
              </a>
              <button type="button" data-delete-order="${esc(o.id)}" class="px-3 py-1.5 rounded-xl bg-red-50 text-red-600 font-bold hover:bg-red-100">
                حذف
              </button>
              <button type="button" data-open-invoice="${esc(o.id)}" class="px-3 py-1.5 rounded-xl bg-store-dark text-white font-bold hover:bg-store-charcoal">
              الفاتورة
            </button>
            </div>
          </div>
         
        </div>`;
      })
      .join('');
  }

  document.getElementById('orders-search-input')?.addEventListener('input', (e) => {
    orderSearchQuery = e.target.value.trim();
    renderOrdersTable();
  });

  document.getElementById('orders-status-filter')?.addEventListener('change', (e) => {
    orderFilter = e.target.value;
    renderOrdersTable();
  });

  // ------------------------------------------------------------------------
  // 6. Currency, Deposit & Payment Methods Management
  // ------------------------------------------------------------------------
  function populateFinanceForms() {
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val;
    };

    setVal('cfg-default-currency', cmsData.pricing?.defaultCurrency || 'SAR');
    setVal('cfg-yer-rate', cmsData.pricing?.yerPerSarRate || 140);
    setVal('cfg-deposit-pct', cmsData.pricing?.depositPercentage || 50);

    const container = document.getElementById('admin-payment-methods-list');
    if (!container) return;
    container.innerHTML = (cmsData.paymentMethods || [])
      .map(
        (m, idx) => `
        <div class="p-4 rounded-2xl bg-store-stone border border-black/10 space-y-3 text-xs">
          <div class="flex items-center justify-between">
            <strong class="text-sm text-store-dark">${esc(m.name)}</strong>
            <label class="inline-flex items-center gap-2 font-bold cursor-pointer">
              <input type="checkbox" data-pm-toggle="${idx}" ${m.enabled !== false ? 'checked' : ''} class="w-4 h-4 accent-store-dark" />
              <span>مُفعّل للعملاء</span>
            </label>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-[11px] font-bold mb-1">اسم الوسيلة المعروض</label>
              <input type="text" data-pm-field="${idx}:name" value="${esc(m.name)}" class="w-full px-3 py-2 rounded-xl border border-black/15 bg-white font-bold" />
            </div>
            <div>
              <label class="block text-[11px] font-bold mb-1">رقم المحفظة / الحساب</label>
              <input type="text" dir="ltr" data-pm-field="${idx}:accountNumber" value="${esc(m.accountNumber)}" class="w-full px-3 py-2 rounded-xl border border-black/15 bg-white font-bold" />
            </div>
            <div>
              <label class="block text-[11px] font-bold mb-1">اسم المستلم</label>
              <input type="text" data-pm-field="${idx}:recipientName" value="${esc(m.recipientName)}" class="w-full px-3 py-2 rounded-xl border border-black/15 bg-white" />
            </div>
            <div>
              <label class="block text-[11px] font-bold mb-1">ملاحظة تظهر للعميل</label>
              <input type="text" data-pm-field="${idx}:note" value="${esc(m.note || '')}" class="w-full px-3 py-2 rounded-xl border border-black/15 bg-white" />
            </div>
          </div>
        </div>`
      )
      .join('');
  }

  document.getElementById('pricing-settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    cmsData.pricing.defaultCurrency = document.getElementById('cfg-default-currency')?.value || 'SAR';
    cmsData.pricing.yerPerSarRate = Number(document.getElementById('cfg-yer-rate')?.value) || 140;
    cmsData.pricing.depositPercentage = Number(document.getElementById('cfg-deposit-pct')?.value) || 50;
    await saveCms();
  });

  document.getElementById('add-payment-method-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('pm-new-name')?.value.trim();
    const accountNumber = document.getElementById('pm-new-account')?.value.trim();
    const recipientName = document.getElementById('pm-new-recipient')?.value.trim();
    const note = document.getElementById('pm-new-note')?.value.trim() || '';
    if (!name || !accountNumber || !recipientName) return;

    if (!Array.isArray(cmsData.paymentMethods)) cmsData.paymentMethods = [];
    cmsData.paymentMethods.push({
      id: `pm-${Date.now()}`,
      name,
      accountNumber,
      recipientName,
      note,
      enabled: true,
    });
    e.target.reset();
    populateFinanceForms();
    await saveCms();
  });

  // ------------------------------------------------------------------------
  // 7. Shipping Zones, Free Shipping Bar, Coupons & Drop Countdown
  // ------------------------------------------------------------------------
  function populateMarketingForms() {
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val;
    };
    const setChk = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.checked = val;
    };

    const ship = cmsData.shipping || {
      barEnabled: true,
      freeThresholdSAR: 450,
      progressTemplate: 'أضف بقيمة {amount} إضافية للحصول على شحن مجاني!',
      unlockedMessage: '🎉 تهانينا! حصلت على شحن مجاني بالكامل لطلبك',
      zones: [],
    };
    setChk('ship-bar-enabled', ship.barEnabled !== false);
    setVal('ship-free-threshold', ship.freeThresholdSAR || 450);
    setVal('ship-progress-tpl', ship.progressTemplate || 'أضف بقيمة {amount} إضافية للحصول على شحن مجاني!');
    setVal('ship-unlocked-msg', ship.unlockedMessage || '🎉 تهانينا! حصلت على شحن مجاني بالكامل لطلبك');

    const zonesContainer = document.getElementById('admin-shipping-zones-list');
    if (zonesContainer) {
      zonesContainer.innerHTML = (ship.zones || [])
        .map(
          (z, idx) => `
          <div class="grid grid-cols-12 gap-2 items-center bg-store-stone p-2.5 rounded-xl border border-black/8 text-xs">
            <input type="text" data-zone-field="${idx}:name" value="${esc(z.name)}" placeholder="اسم المدينة" class="col-span-7 px-3 py-1.5 rounded-lg border border-black/15 bg-white font-bold" />
            <div class="col-span-4 flex items-center gap-1">
              <input type="number" min="0" data-zone-field="${idx}:feeSAR" value="${z.feeSAR}" class="w-full px-2.5 py-1.5 rounded-lg border border-black/15 bg-white font-bold" />
              <span class="text-[11px] text-store-muted">ر.س</span>
            </div>
            <button type="button" data-del-zone="${idx}" class="col-span-1 text-red-600 font-black text-center hover:underline">×</button>
          </div>`
        )
        .join('');
    }

    const couponsContainer = document.getElementById('admin-coupons-list');
    if (couponsContainer) {
      const coupons = cmsData.coupons || [];
      couponsContainer.innerHTML =
        coupons.length === 0
          ? '<p class="text-xs text-store-muted">لا توجد كوبونات خصم حالياً.</p>'
          : coupons
              .map(
                (c, idx) => `
              <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-store-stone border border-black/8 text-xs">
                <div class="flex items-center gap-3">
                  <span class="px-2.5 py-1 rounded-lg bg-store-dark text-store-accent font-mono font-black">${esc(c.code)}</span>
                  <span class="font-bold">${c.type === 'percent' ? `خصم ${c.value}%` : `خصم ${c.value} ر.س`}</span>
                </div>
                <div class="flex items-center gap-3">
                  <label class="inline-flex items-center gap-1.5 font-bold cursor-pointer">
                    <input type="checkbox" data-coupon-toggle="${idx}" ${c.active !== false ? 'checked' : ''} class="w-4 h-4 accent-store-dark" />
                    <span>مفعّل</span>
                  </label>
                  <button type="button" data-del-coupon="${idx}" class="text-red-600 font-bold hover:underline">حذف</button>
                </div>
              </div>`
              )
              .join('');
    }

    const drop = cmsData.dropCountdown || { enabled: false, title: '', subtitle: '', endDate: '' };
    setChk('drop-enabled', !!drop.enabled);
    setVal('drop-cfg-title', drop.title || '');
    setVal('drop-cfg-subtitle', drop.subtitle || '');
    if (drop.endDate) {
      const d = new Date(drop.endDate);
      if (!isNaN(d.getTime())) {
        const localIso = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
        setVal('drop-cfg-end', localIso);
      }
    }
  }

  document.getElementById('save-free-threshold-btn')?.addEventListener('click', async () => {
    if (!cmsData.shipping) cmsData.shipping = { zones: [] };
    cmsData.shipping.barEnabled = Boolean(document.getElementById('ship-bar-enabled')?.checked);
    cmsData.shipping.freeThresholdSAR = Number(document.getElementById('ship-free-threshold')?.value) || 0;
    cmsData.shipping.progressTemplate =
      document.getElementById('ship-progress-tpl')?.value.trim() || 'أضف بقيمة {amount} إضافية للحصول على شحن مجاني!';
    cmsData.shipping.unlockedMessage =
      document.getElementById('ship-unlocked-msg')?.value.trim() || '🎉 تهانينا! حصلت على شحن مجاني بالكامل لطلبك';
    await saveCms();
  });

  document.getElementById('add-shipping-zone-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('sz-new-name')?.value.trim();
    const feeSAR = Number(document.getElementById('sz-new-fee')?.value) || 0;
    if (!name) return;
    if (!cmsData.shipping) cmsData.shipping = { barEnabled: true, freeThresholdSAR: 450, zones: [] };
    cmsData.shipping.zones.push({ id: `zone-${Date.now()}`, name, feeSAR });
    e.target.reset();
    populateMarketingForms();
    await saveCms();
  });

  document.getElementById('add-coupon-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = document.getElementById('cp-new-code')?.value.trim().toUpperCase();
    const type = document.getElementById('cp-new-type')?.value || 'percent';
    const value = Number(document.getElementById('cp-new-value')?.value);
    if (!code || !value) return;

    if (!Array.isArray(cmsData.coupons)) cmsData.coupons = [];
    cmsData.coupons.push({ code, type, value, active: true });
    e.target.reset();
    populateMarketingForms();
    await saveCms();
  });

  document.getElementById('drop-settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawDate = document.getElementById('drop-cfg-end')?.value;
    cmsData.dropCountdown = {
      enabled: Boolean(document.getElementById('drop-enabled')?.checked),
      title: document.getElementById('drop-cfg-title')?.value.trim() || '',
      subtitle: document.getElementById('drop-cfg-subtitle')?.value.trim() || '',
      endDate: rawDate ? new Date(rawDate).toISOString() : '',
    };
    await saveCms();
  });

  // ------------------------------------------------------------------------
  // 8. Products, Colors & Per-Size Stock Inventory
  // ------------------------------------------------------------------------
  function renderProductsAdmin() {
    const list = document.getElementById('admin-products-list');
    if (!list) return;

    list.innerHTML = (cmsData.products || [])
      .map((p, idx) => {
        const colorsHtml = (p.colors || [])
          .map((c, cIdx) => {
            const st = c.stock || { S: 5, M: 5, L: 5, XL: 5 };
            return `
            <div class="p-3 rounded-xl bg-white border border-black/10 space-y-2.5 text-xs">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2">
                  <input type="color" data-color-field="${idx}:${cIdx}:hex" value="${esc(c.hex)}" class="w-7 h-7 rounded cursor-pointer border-0" />
                  <input type="text" data-color-field="${idx}:${cIdx}:name" value="${esc(c.name)}" class="px-2.5 py-1 rounded-lg border border-black/15 font-bold w-28" />
                </div>
                <button type="button" data-del-color="${idx}:${cIdx}" class="text-red-600 font-bold hover:underline">حذف اللون</button>
              </div>
              <div class="grid grid-cols-4 gap-2 pt-1 border-t border-black/5">
                ${['S', 'M', 'L', 'XL']
                  .map(
                    (sz) => `
                  <div>
                    <label class="block text-[10px] font-bold text-store-muted">مقاس ${sz}</label>
                    <input type="number" min="0" data-stock-field="${idx}:${cIdx}:${sz}" value="${st[sz] ?? 0}" class="w-full px-2 py-1 rounded-lg border border-black/15 font-bold" />
                  </div>`
                  )
                  .join('')}
              </div>
            </div>`;
          })
          .join('');

        return `
        <div class="bg-white p-5 sm:p-6 rounded-3xl border border-black/8 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3 border-b border-black/8 pb-3">
            <div class="flex items-center gap-3">
              <img src="${esc(safeUrl(p.colors?.[0]?.images?.[0], 'assets/hoodie-black.jpg'))}" alt="${esc(p.name)}" class="w-12 h-14 object-cover rounded-xl bg-store-sand" />
              <div>
                <h4 class="font-extrabold text-base">${esc(p.name)}</h4>
                <span class="text-xs text-store-muted">الربح التقديري للقطعة: <strong class="text-emerald-700">${Math.max(0, Number(p.priceSAR || 0) - Number(p.costSAR || 0))} ر.س</strong></span>
              </div>
            </div>
            <div class="flex items-center gap-3 text-xs">
              <label class="inline-flex items-center gap-1.5 font-bold cursor-pointer">
                <input type="checkbox" data-prod-visible="${idx}" ${p.isVisible !== false ? 'checked' : ''} class="w-4 h-4 accent-store-dark" />
                <span>إظهار</span>
              </label>
              <label class="inline-flex items-center gap-1.5 font-bold cursor-pointer">
                <input type="checkbox" data-prod-stock="${idx}" ${p.inStock !== false ? 'checked' : ''} class="w-4 h-4 accent-store-dark" />
                <span>متوفر</span>
              </label>
              <button type="button" data-delete-prod="${idx}" class="px-3 py-1.5 rounded-lg bg-red-50 text-red-600 font-bold hover:bg-red-100">
                حذف
              </button>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label class="block font-bold mb-1">السعر (ر.س)</label>
              <input type="number" data-prod-field="${idx}:priceSAR" value="${p.priceSAR || 0}" class="w-full px-3 py-2 rounded-xl border border-black/15 font-bold" />
            </div>
            <div>
              <label class="block font-bold mb-1">السعر (ر.ي)</label>
              <input type="number" data-prod-field="${idx}:priceYER" value="${p.priceYER || 0}" class="w-full px-3 py-2 rounded-xl border border-black/15 font-bold" />
            </div>
            <div>
              <label class="block font-bold mb-1">التكلفة (ر.س)</label>
              <input type="number" data-prod-field="${idx}:costSAR" value="${p.costSAR || 0}" class="w-full px-3 py-2 rounded-xl border border-black/15 font-bold text-amber-800" />
            </div>
          </div>

          <div class="bg-store-stone p-3.5 rounded-2xl space-y-2.5">
            <div class="flex items-center justify-between text-xs font-extrabold">
              <span>الألوان والمخزون لكل مقاس:</span>
              <button type="button" data-add-color="${idx}" class="px-3 py-1 rounded-lg bg-store-dark text-white font-bold">
                + إضافة لون
              </button>
            </div>
            <div class="grid grid-cols-1 gap-3">${colorsHtml}</div>
          </div>
        </div>`;
      })
      .join('');
  }

  // ------------------------------------------------------------------------
  // Product Editor Modal — Colors, Storage Upload & Stock Matrix
  // ------------------------------------------------------------------------
  let editorColors = [];

  function parseEditorSizes() {
    const raw = document.getElementById('pe-sizes')?.value || 'S, M, L, XL';
    const sizes = raw
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    return sizes.length ? sizes : ['S', 'M', 'L', 'XL'];
  }

  function renderEditorColors() {
    const container = document.getElementById('pe-colors-container');
    if (!container) return;

    const sizes = parseEditorSizes();

    container.innerHTML = editorColors
      .map((col, cIdx) => {
        const stockObj = col.stock || {};
        const imgs = Array.isArray(col.images) && col.images.length ? col.images : ['assets/hoodie-black.jpg'];

        const thumbsHtml = imgs
          .map(
            (src, iIdx) => `
            <div class="relative w-12 h-14 rounded-lg overflow-hidden border border-black/15 bg-white shrink-0 group">
              <img src="${esc(safeUrl(src, 'assets/hoodie-black.jpg'))}" alt="" class="w-full h-full object-cover" />
              ${
                imgs.length > 1
                  ? `<button type="button" data-pe-del-img="${cIdx}:${iIdx}" class="absolute inset-0 bg-black/65 text-white text-xs font-black opacity-0 group-hover:opacity-100 transition flex items-center justify-center">×</button>`
                  : ''
              }
            </div>`
          )
          .join('');

        const stockInputs = sizes
          .map(
            (sz) => `
            <div>
              <label class="block text-[10px] font-bold text-store-muted">مقاس ${esc(sz)}</label>
              <input type="number" min="0" data-pe-stock="${cIdx}:${esc(sz)}" value="${Number(stockObj[sz] ?? 5)}" class="w-full px-2 py-1 rounded-lg border border-black/15 bg-white font-bold text-xs" />
            </div>`
          )
          .join('');

        return `
        <div class="p-3.5 rounded-2xl bg-store-stone border border-black/10 space-y-3 text-xs">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <input type="color" data-pe-col-hex="${cIdx}" value="${esc(col.hex || '#141416')}" class="w-7 h-7 rounded cursor-pointer border-0" />
              <input type="text" data-pe-col-name="${cIdx}" value="${esc(col.name || '')}" placeholder="اسم اللون" class="px-2.5 py-1.5 rounded-lg border border-black/15 bg-white font-bold w-32" />
            </div>
            <div class="flex items-center gap-2">
              <label class="px-2.5 py-1.5 rounded-lg bg-white border border-black/15 font-bold cursor-pointer hover:bg-black/5">
                + رفع صورة
                <input type="file" accept="image/*" data-pe-upload-img="${cIdx}" class="hidden" />
              </label>
              ${
                editorColors.length > 1
                  ? `<button type="button" data-pe-del-col="${cIdx}" class="text-red-600 font-bold hover:underline">حذف</button>`
                  : ''
              }
            </div>
          </div>

          <div class="flex items-center gap-2 overflow-x-auto pb-1">${thumbsHtml}</div>

          <div class="grid grid-cols-4 gap-2 pt-2 border-t border-black/10">${stockInputs}</div>
        </div>`;
      })
      .join('');
  }

  function openProductEditorForNew() {
    document.getElementById('product-editor-heading').textContent = 'إضافة منتج جديد';
    document.getElementById('product-editor-form')?.reset();
    document.getElementById('pe-id').value = '';
    document.getElementById('pe-sizes').value = 'S, M, L, XL';
    document.getElementById('pe-cost-sar').value = '0';
    document.getElementById('pe-instock').checked = true;
    document.getElementById('pe-visible').checked = true;

    editorColors = [
      {
        id: `col-${Date.now()}`,
        name: 'اللون',
        hex: '#141416',
        images: ['assets/hoodie-black.jpg'],
        stock: { S: 5, M: 5, L: 5, XL: 5 },
      },
    ];
    renderEditorColors();
    document.getElementById('product-editor-modal')?.classList.remove('hidden');
  }

  document.getElementById('open-add-product-btn')?.addEventListener('click', openProductEditorForNew);
  document.getElementById('close-product-editor')?.addEventListener('click', () => {
    document.getElementById('product-editor-modal')?.classList.add('hidden');
  });

  document.getElementById('pe-add-color-btn')?.addEventListener('click', () => {
    const sizes = parseEditorSizes();
    const stock = {};
    sizes.forEach((sz) => {
      stock[sz] = 5;
    });
    editorColors.push({
      id: `col-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: 'لون جديد',
      hex: '#3b4432',
      images: ['assets/hoodie-black.jpg'],
      stock,
    });
    renderEditorColors();
  });

  document.getElementById('pe-sizes')?.addEventListener('input', renderEditorColors);

  document.getElementById('pe-colors-container')?.addEventListener('input', (e) => {
    const nameIdx = e.target.dataset?.peColName;
    if (nameIdx !== undefined && editorColors[Number(nameIdx)]) {
      editorColors[Number(nameIdx)].name = e.target.value;
      return;
    }
    const hexIdx = e.target.dataset?.peColHex;
    if (hexIdx !== undefined && editorColors[Number(hexIdx)]) {
      editorColors[Number(hexIdx)].hex = e.target.value;
      return;
    }
    const stockKey = e.target.dataset?.peStock;
    if (stockKey) {
      const [cIdx, sz] = stockKey.split(':');
      const col = editorColors[Number(cIdx)];
      if (col) {
        if (!col.stock) col.stock = {};
        col.stock[sz] = Math.max(0, Number(e.target.value) || 0);
      }
    }
  });

  document.getElementById('pe-colors-container')?.addEventListener('change', (e) => {
    const upIdx = e.target.dataset?.peUploadImg;
    if (upIdx === undefined) return;
    const file = e.target.files?.[0];
    const cIdx = Number(upIdx);
    handleImageUpload(file, 'products', (url) => {
      if (!editorColors[cIdx]) return;
      if (!Array.isArray(editorColors[cIdx].images)) editorColors[cIdx].images = [];
      editorColors[cIdx].images.push(url);
      renderEditorColors();
      showAdminToast('تم رفع صورة اللون إلى السحابة ✓');
    });
  });

  document.getElementById('pe-colors-container')?.addEventListener('click', (e) => {
    const delCol = e.target.closest('[data-pe-del-col]');
    if (delCol) {
      const cIdx = Number(delCol.dataset.peDelCol);
      if (editorColors.length <= 1) return;
      editorColors.splice(cIdx, 1);
      renderEditorColors();
      return;
    }
    const delImg = e.target.closest('[data-pe-del-img]');
    if (delImg) {
      const [cIdx, iIdx] = delImg.dataset.peDelImg.split(':').map(Number);
      const imgs = editorColors[cIdx]?.images;
      if (Array.isArray(imgs) && imgs.length > 1) {
        imgs.splice(iIdx, 1);
        renderEditorColors();
      }
    }
  });

  document.getElementById('product-editor-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const sizes = parseEditorSizes();
    const priceSAR = Number(document.getElementById('pe-price-sar')?.value) || 0;
    const rate = Number(cmsData.pricing?.yerPerSarRate) || 140;
    const priceYER = Number(document.getElementById('pe-price-yer')?.value) || Math.round(priceSAR * rate);
    const costSAR = Number(document.getElementById('pe-cost-sar')?.value) || 0;

    const normalizedColors = (editorColors.length ? editorColors : [{ name: 'اللون', hex: '#141416', images: ['assets/hoodie-black.jpg'], stock: {} }]).map(
      (c, i) => {
        const stock = {};
        sizes.forEach((sz) => {
          stock[sz] = Math.max(0, Number(c.stock?.[sz] ?? 5));
        });
        return {
          id: c.id || `col-${Date.now()}-${i}`,
          name: (c.name || `لون ${i + 1}`).trim(),
          hex: c.hex || '#141416',
          images: Array.isArray(c.images) && c.images.length ? c.images : ['assets/hoodie-black.jpg'],
          stock,
        };
      }
    );

    const newProd = {
      id: `store-${Date.now()}`,
      name: document.getElementById('pe-name')?.value.trim() || 'منتج جديد',
      category: document.getElementById('pe-category')?.value.trim() || 'oversized',
      badge: document.getElementById('pe-badge')?.value.trim() || '٤٨٠ جم',
      priceSAR,
      priceYER,
      costSAR,
      sizes,
      inStock: Boolean(document.getElementById('pe-instock')?.checked),
      isVisible: Boolean(document.getElementById('pe-visible')?.checked),
      description: document.getElementById('pe-desc')?.value.trim() || '',
      colors: normalizedColors,
    };

    if (!Array.isArray(cmsData.products)) cmsData.products = [];
    cmsData.products.unshift(newProd);

    await saveCms();
    renderProductsAdmin();
    document.getElementById('product-editor-modal')?.classList.add('hidden');
  });


  // ------------------------------------------------------------------------
  // 9. Cloud Image Uploaders for Logos & Hero (Delegated via data-upload-target)
  // ------------------------------------------------------------------------
  document.addEventListener('change', (e) => {
    const uploadTargetId = e.target.dataset?.uploadTarget;
    if (uploadTargetId) {
      const file = e.target.files?.[0];
      const previewId = e.target.dataset.previewTarget;
      handleImageUpload(file, 'branding', (url) => {
        const txtInput = document.getElementById(uploadTargetId);
        const prevImg = previewId ? document.getElementById(previewId) : null;
        if (txtInput) txtInput.value = url;
        if (prevImg) prevImg.src = url;
        showAdminToast('تم رفع الصورة سحابياً — اضغط «حفظ» لتثبيتها');
      });
    }
  });

  // ------------------------------------------------------------------------
  // 10. Home CMS, Hekaya, Pillars, WhatsApp & Footer Forms
  // ------------------------------------------------------------------------
  function renderHekayaPillarsAdmin() {
    const container = document.getElementById('admin-hekaya-pillars-list');
    if (!container) return;
    const pillars = cmsData.hekaya?.pillars || [];
    container.innerHTML = pillars
      .map(
        (p, idx) => `
        <div class="p-4 rounded-2xl bg-store-stone border border-black/10 space-y-2.5 text-xs">
          <div class="flex items-center justify-between font-extrabold text-store-dark">
            <span>الركيزة #${idx + 1}</span>
            <select data-pillar-field="${idx}:icon" class="px-2 py-1 rounded-lg border border-black/15 bg-white text-xs font-bold">
              <option value="layers" ${p.icon === 'layers' ? 'selected' : ''}>طبقات القماش (layers)</option>
              <option value="scissors" ${p.icon === 'scissors' ? 'selected' : ''}>مقص التفصيل (scissors)</option>
              <option value="shield-check" ${p.icon === 'shield-check' ? 'selected' : ''}>درع الجودة (shield-check)</option>
            </select>
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">العنوان</label>
            <input type="text" data-pillar-field="${idx}:title" value="${esc(p.title || '')}" class="w-full px-3 py-1.5 rounded-xl border border-black/15 bg-white font-bold" />
          </div>
          <div>
            <label class="block text-[11px] font-bold mb-1">الوصف</label>
            <textarea rows="2" data-pillar-field="${idx}:desc" class="w-full px-3 py-1.5 rounded-xl border border-black/15 bg-white">${esc(p.desc || '')}</textarea>
          </div>
        </div>`
      )
      .join('');
  }

  function populateCmsForms() {
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val || '';
    };
    const setSrc = (id, val, fallback) => {
      const el = document.getElementById(id);
      if (el) el.src = safeUrl(val, fallback);
    };

    setVal('cms-announcement', cmsData.site?.announcement);
    setVal('cms-logo-dark', cmsData.site?.logoDark);
    setSrc('preview-logo-dark', cmsData.site?.logoDark, 'assets/logo.svg');
    setVal('cms-logo-light', cmsData.site?.logoLight);
    setSrc('preview-logo-light', cmsData.site?.logoLight, 'assets/logo-light.png');

    setVal('cms-nav-collection', cmsData.nav?.collection);
    setVal('cms-nav-hekaya', cmsData.nav?.hekaya);
    setVal('cms-nav-asdaa', cmsData.nav?.asdaa);
    setVal('cms-nav-support', cmsData.nav?.support);

    setVal('cms-hero-badge', cmsData.hero?.badge);
    setVal('cms-hero-line1', cmsData.hero?.titleLine1);
    setVal('cms-hero-line2', cmsData.hero?.titleLine2);
    setVal('cms-hero-subtitle', cmsData.hero?.subtitle);
    setVal('cms-hero-cta1', cmsData.hero?.ctaPrimary);
    setVal('cms-hero-cta2', cmsData.hero?.ctaSecondary);
    setVal('cms-hero-image', cmsData.hero?.image);
    setSrc('preview-hero-img', cmsData.hero?.image, 'assets/hero-hoodie.jpg');

    setVal('cms-collection-title', cmsData.collection?.title);
    setVal('cms-asdaa-title', cmsData.asdaa?.title);

    setVal('cms-hekaya-title', cmsData.hekaya?.title);
    setVal('cms-hekaya-body', cmsData.hekaya?.body);
    setVal('cms-hekaya-quote', cmsData.hekaya?.quote);
    setVal('cms-hekaya-author', cmsData.hekaya?.quoteAuthor);
    setVal('cms-hekaya-year', cmsData.hekaya?.quoteYear);

    setVal('cms-support-title', cmsData.support?.title);
    setVal('cms-support-subtitle', cmsData.support?.subtitle);
    setVal('cms-footer-desc', cmsData.footer?.description);
    setVal('cms-footer-copy', cmsData.footer?.copyright);

    setVal('cms-collection-eyebrow', cmsData.collection?.eyebrow);
    setVal('cms-asdaa-eyebrow', cmsData.asdaa?.eyebrow);
    setVal('cms-hekaya-eyebrow', cmsData.hekaya?.eyebrow);
    setVal('cms-support-form-title', cmsData.support?.formTitle);
    setVal('cms-support-form-subtitle', cmsData.support?.formSubtitle);
    setVal('cms-footer-contact-note', cmsData.footer?.contactNote);
    setVal('cms-footer-tagline', cmsData.footer?.tagline);
  } // <-- تم إضافة قوس الإغلاق المفقود هنا

  document.getElementById('home-cms-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    cmsData.site.announcement = document.getElementById('cms-announcement')?.value || '';
    cmsData.site.logoDark = document.getElementById('cms-logo-dark')?.value || '';
    cmsData.site.logoLight = document.getElementById('cms-logo-light')?.value || '';

    cmsData.nav.collection = document.getElementById('cms-nav-collection')?.value || '';
    cmsData.nav.hekaya = document.getElementById('cms-nav-hekaya')?.value || '';
    cmsData.nav.asdaa = document.getElementById('cms-nav-asdaa')?.value || '';
    cmsData.nav.support = document.getElementById('cms-nav-support')?.value || '';

    cmsData.hero.badge = document.getElementById('cms-hero-badge')?.value || '';
    cmsData.hero.titleLine1 = document.getElementById('cms-hero-line1')?.value || '';
    cmsData.hero.titleLine2 = document.getElementById('cms-hero-line2')?.value || '';
    cmsData.hero.subtitle = document.getElementById('cms-hero-subtitle')?.value || '';
    cmsData.hero.ctaPrimary = document.getElementById('cms-hero-cta1')?.value || '';
    cmsData.hero.ctaSecondary = document.getElementById('cms-hero-cta2')?.value || '';
    cmsData.hero.image = document.getElementById('cms-hero-image')?.value || '';

    cmsData.collection.title = document.getElementById('cms-collection-title')?.value || '';
    cmsData.asdaa.title = document.getElementById('cms-asdaa-title')?.value || '';

    await saveCms();
  });

  document.getElementById('hekaya-footer-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    cmsData.hekaya.title = document.getElementById('cms-hekaya-title')?.value || '';
    cmsData.hekaya.body = document.getElementById('cms-hekaya-body')?.value || '';
    cmsData.hekaya.quote = document.getElementById('cms-hekaya-quote')?.value || '';
    cmsData.hekaya.quoteAuthor = document.getElementById('cms-hekaya-author')?.value || '';
    cmsData.hekaya.quoteYear = document.getElementById('cms-hekaya-year')?.value || '';

    cmsData.support.title = document.getElementById('cms-support-title')?.value || '';
    cmsData.support.subtitle = document.getElementById('cms-support-subtitle')?.value || '';
    cmsData.footer.description = document.getElementById('cms-footer-desc')?.value || '';
    cmsData.footer.copyright = document.getElementById('cms-footer-copy')?.value || '';

    cmsData.collection.eyebrow = document.getElementById('cms-collection-eyebrow')?.value || '';
    cmsData.asdaa.eyebrow = document.getElementById('cms-asdaa-eyebrow')?.value || '';
    cmsData.hekaya.eyebrow = document.getElementById('cms-hekaya-eyebrow')?.value || '';
    cmsData.support.formTitle = document.getElementById('cms-support-form-title')?.value || '';
    cmsData.support.formSubtitle = document.getElementById('cms-support-form-subtitle')?.value || '';
    cmsData.footer.contactNote = document.getElementById('cms-footer-contact-note')?.value || '';
    cmsData.footer.tagline = document.getElementById('cms-footer-tagline')?.value || '';

    const waEnabledEl = document.getElementById('cms-wa-enabled');
    if (waEnabledEl) {
      cmsData.whatsappWidget = {
        enabled: waEnabledEl.checked,
        phone: document.getElementById('cms-wa-phone')?.value.trim() || '',
        label: document.getElementById('cms-wa-label')?.value.trim() || 'استفسر عبر واتساب',
        prefillMessage: document.getElementById('cms-wa-msg')?.value.trim() || '',
      };
    }

    await saveCms();
  });

  // ------------------------------------------------------------------------
  // 11. Size Guide, Reviews & FAQs Management
  // ------------------------------------------------------------------------
  function renderSizeGuideAdmin() {
  const titleEl = document.getElementById('sg-admin-title');
  const noteEl = document.getElementById('sg-admin-note');
  if (titleEl) titleEl.value = cmsData?.sizeGuide?.title || '';
  if (noteEl) noteEl.value = cmsData?.sizeGuide?.note || '';

  const tbody = document.getElementById('admin-sg-rows');
  if (!tbody) return;

  const rows = Array.isArray(cmsData?.sizeGuide?.rows) ? cmsData.sizeGuide.rows : [];
  tbody.innerHTML = rows
    .map(
      (r, idx) => `
      <tr>
        <td class="py-2 px-2">
          <input type="text" data-sg-field="${idx}:size" value="${esc(r.size || '')}" placeholder="XL" class="px-2 py-1 rounded border border-black/15 w-20 font-black" />
        </td>
        <td class="py-2 px-2">
          <input type="text" data-sg-field="${idx}:chest" value="${esc(r.chest || '')}" class="px-2 py-1 rounded border border-black/15 w-24" />
        </td>
        <td class="py-2 px-2">
          <input type="text" data-sg-field="${idx}:length" value="${esc(r.length || '')}" class="px-2 py-1 rounded border border-black/15 w-24" />
        </td>
        <td class="py-2 px-2">
          <input type="text" data-sg-field="${idx}:sleeve" value="${esc(r.sleeve || '')}" class="px-2 py-1 rounded border border-black/15 w-24" />
        </td>
        <td class="py-2 px-2">
          <button type="button" data-del-sg-row="${idx}" class="text-red-600 font-bold">×</button>
        </td>
      </tr>`
    )
    .join('');
}

function initSizeGuideAdmin() {
  const ensureRows = () => {
    window.cmsData = cmsData || {};
    cmsData.sizeGuide = cmsData.sizeGuide || { title: '', note: '', rows: [] };
    if (!Array.isArray(cmsData.sizeGuide.rows)) cmsData.sizeGuide.rows = [];
    return cmsData.sizeGuide.rows;
  };

  const addBtn = document.getElementById('sg-add-row-btn');
  const tbody = document.getElementById('admin-sg-rows');
  const saveBtn = document.getElementById('sg-save-btn');

  if (addBtn && !addBtn.dataset.bound) {
    addBtn.dataset.bound = '1';
    addBtn.addEventListener('click', () => {
      const rows = ensureRows();
      rows.push({ size: '', chest: '', length: '', sleeve: '' });
      renderSizeGuideAdmin();
      initSizeGuideAdmin();
    });
  }

  if (tbody && !tbody.dataset.bound) {
    tbody.dataset.bound = '1';

    tbody.addEventListener('input', (e) => {
      const input = e.target.closest('[data-sg-field]');
      if (!input) return;
      const [idxStr, field] = input.dataset.sgField.split(':');
      const idx = Number(idxStr);
      const rows = ensureRows();
      if (!rows[idx] || !field) return;
      rows[idx][field] = input.value;
    });

    tbody.addEventListener('click', (e) => {
      const delBtn = e.target.closest('[data-del-sg-row]');
      if (!delBtn) return;
      const idx = Number(delBtn.dataset.delSgRow);
      const rows = ensureRows();
      if (idx < 0 || idx >= rows.length) return;
      rows.splice(idx, 1);
      renderSizeGuideAdmin();
    });
  }

  if (saveBtn && !saveBtn.dataset.bound) {
    saveBtn.dataset.bound = '1';
    saveBtn.addEventListener('click', async () => {
      ensureRows();
      cmsData.sizeGuide.title = document.getElementById('sg-admin-title')?.value || '';
      cmsData.sizeGuide.note = document.getElementById('sg-admin-note')?.value || '';
      await saveCms();
    });
  }
}

  document.getElementById('sg-save-btn')?.addEventListener('click', async () => {
    cmsData.sizeGuide.title = document.getElementById('sg-admin-title')?.value || '';
    cmsData.sizeGuide.note = document.getElementById('sg-admin-note')?.value || '';
    await saveCms();
  });

  function renderReviewsAdmin() {
    const list = document.getElementById('admin-reviews-list');
    if (!list) return;

    list.innerHTML = (cmsData.reviews || [])
      .map(
        (r, idx) => `
        <div class="p-4 rounded-2xl bg-store-stone border border-black/8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div class="space-y-1 text-xs">
            <div class="flex items-center gap-2">
              <strong class="text-sm">${esc(r.author)}</strong>
              <span class="text-amber-500">${'★'.repeat(Sec.clampPositiveInt(r.rating, 1, 5))}</span>
              <span class="text-store-muted">• ${esc(r.product)}</span>
            </div>
            <p class="text-store-dark">«${esc(r.text)}»</p>
          </div>
          <div class="flex items-center gap-2 shrink-0 text-xs">
            <button type="button" data-toggle-rev="${idx}" class="px-3 py-1.5 rounded-lg font-bold ${
          r.approved !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'
        }">
              ${r.approved !== false ? 'ظاهر بالموقع' : 'مخفي'}
            </button>
            <button type="button" data-del-rev="${idx}" class="px-3 py-1.5 rounded-lg bg-red-50 text-red-600 font-bold">
              حذف
            </button>
          </div>
        </div>`
      )
      .join('');
  }

  function renderFaqsAdmin() {
    const list = document.getElementById('admin-faqs-list');
    if (!list) return;

    list.innerHTML = (cmsData.faqs || [])
      .map(
        (f, idx) => `
        <div class="p-4 rounded-2xl bg-store-stone border border-black/8 space-y-2 text-xs">
          <div class="flex items-center justify-between gap-2">
            <input type="text" data-faq-field="${idx}:q" value="${esc(f.q)}" class="flex-1 px-3 py-2 rounded-xl border border-black/15 font-bold bg-white" />
            <button type="button" data-del-faq="${idx}" class="text-red-600 font-bold px-2">حذف</button>
          </div>
          <textarea rows="2" data-faq-field="${idx}:a" class="w-full px-3 py-2 rounded-xl border border-black/15 bg-white">${esc(f.a)}</textarea>
        </div>`
      )
      .join('');
  }

  document.getElementById('add-faq-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = document.getElementById('new-faq-q')?.value.trim();
    const a = document.getElementById('new-faq-a')?.value.trim();
    if (!q || !a) return;
    cmsData.faqs.push({ q, a });
    e.target.reset();
    renderFaqsAdmin();
    await saveCms();
  });

  // ------------------------------------------------------------------------
  // 12. Customer Messages & Supabase Password Update / Backup
  // ------------------------------------------------------------------------
  function renderMessagesAdmin() {
    const list = document.getElementById('admin-messages-list');
    if (!list) return;
    const msgs = cloudMessages;

    if (msgs.length === 0) {
      list.innerHTML = '<div class="bg-white p-8 rounded-3xl text-center text-xs text-store-muted">لا توجد رسائل واردة حالياً.</div>';
      return;
    }

    list.innerHTML = msgs
      .map(
        (m, idx) => `
        <div class="bg-white p-5 rounded-2xl border border-black/8 space-y-2 text-xs">
          <div class="flex items-center justify-between">
            <div>
              <strong class="text-sm">${esc(m.name)}</strong>
              <span class="text-store-muted mr-2">${esc(m.contact)}</span>
            </div>
            <span class="px-2.5 py-1 rounded-full bg-store-stone font-bold">${esc(m.topic)}</span>
          </div>
          <p class="text-store-dark leading-relaxed">${esc(m.message)}</p>
          <div class="flex items-center justify-between text-[11px] text-store-muted pt-2 border-t border-black/5">
            <span>${new Date(m.createdAt).toLocaleString('ar-SA')}</span>
            <button type="button" data-del-msg="${esc(m.id ?? idx)}" class="text-red-600 font-bold hover:underline">حذف الرسالة</button>
          </div>
        </div>`
      )
      .join('');
  }

  document.getElementById('change-password-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const p1 = document.getElementById('new-admin-password')?.value || '';
    if (p1.length < 6) {
      showAdminToast('يجب أن تكون كلمة المرور ٦ أحرف على الأقل');
      return;
    }

    if (Cloud?.isEnabled && Cloud.client) {
      const { error } = await Cloud.client.auth.updateUser({ password: p1 });
      if (error) {
        showAdminToast('تعذر تحديث كلمة المرور: ' + error.message);
        return;
      }
      e.target.reset();
      showAdminToast('تم تحديث كلمة مرور حساب الإدارة في Supabase بنجاح ✓');
    }
  });

  document.getElementById('export-backup-btn')?.addEventListener('click', () => {
    const backup = {
      exportedAt: new Date().toISOString(),
      cms: cmsData,
      orders: getOrders(),
      messages: cloudMessages,
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `store-cloud-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showAdminToast('تم تنزيل النسخة الاحتياطية الكاملة');
  });

  document.getElementById('import-backup-input')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (parsed.cms) {
          cmsData = deepMerge(STORE_DEFAULT_DATA, parsed.cms);
          await saveCms();
        }
        initAdminPanel();
        showAdminToast('تمت استعادة الإعدادات ومزامنتها سحابياً');
      } catch (_) {
        showAdminToast('ملف النسخة الاحتياطية غير صالح');
      }
    };
    reader.readAsText(file);
  });

  document.getElementById('reset-default-cms-btn')?.addEventListener('click', async () => {
    if (!confirm('هل أنت متأكد من استعادة الإعدادات والمنتجات الافتراضية؟')) return;
    cmsData = JSON.parse(JSON.stringify(STORE_DEFAULT_DATA));
    await saveCms();
    initAdminPanel();
    showAdminToast('تمت استعادة البيانات الافتراضية ومزامنتها');
  });

  // ------------------------------------------------------------------------
  // 13. Delegated Inputs & Clicks inside Admin Dashboard
  // ------------------------------------------------------------------------
  document.addEventListener('input', (e) => {
    const prodField = e.target.dataset?.prodField;
    if (prodField) {
      const [idx, key] = prodField.split(':');
      const val = ['priceSAR', 'priceYER', 'costSAR'].includes(key) ? Number(e.target.value) : e.target.value;
      cmsData.products[Number(idx)][key] = val;
    }

    const colField = e.target.dataset?.colorField;
    if (colField) {
      const [pIdx, cIdx, key] = colField.split(':');
      cmsData.products[Number(pIdx)].colors[Number(cIdx)][key] = e.target.value;
    }

    const stockField = e.target.dataset?.stockField;
    if (stockField) {
      const [pIdx, cIdx, sz] = stockField.split(':');
      const col = cmsData.products[Number(pIdx)].colors[Number(cIdx)];
      if (!col.stock) col.stock = {};
      col.stock[sz] = Math.max(0, Number(e.target.value) || 0);
    }

    const pmField = e.target.dataset?.pmField;
    if (pmField) {
      const [idx, key] = pmField.split(':');
      cmsData.paymentMethods[Number(idx)][key] = e.target.value;
    }

    const zoneField = e.target.dataset?.zoneField;
    if (zoneField) {
      const [idx, key] = zoneField.split(':');
      cmsData.shipping.zones[Number(idx)][key] = key === 'feeSAR' ? Number(e.target.value) || 0 : e.target.value;
    }

    const sgField = e.target.dataset?.sgField;
    if (sgField) {
      const [idx, key] = sgField.split(':');
      cmsData.sizeGuide.rows[Number(idx)][key] = e.target.value;
    }

    const faqField = e.target.dataset?.faqField;
    if (faqField) {
      const [idx, key] = faqField.split(':');
      cmsData.faqs[Number(idx)][key] = e.target.value;
    }

    const pillarField = e.target.dataset?.pillarField;
    if (pillarField) {
      const [idx, key] = pillarField.split(':');
      if (cmsData.hekaya?.pillars?.[Number(idx)]) {
        cmsData.hekaya.pillars[Number(idx)][key] = e.target.value;
      }
    }
  });

  document.addEventListener('change', async (e) => {
    const orderStatusId = e.target.dataset?.orderStatus;
    if (orderStatusId) {
      const target = cloudOrders.find((o) => o.id === orderStatusId);
      if (target) {
        const newStatus = e.target.value;
        if (['confirmed', 'shipped', 'delivered'].includes(newStatus) && !target.stockDeducted) {
          await adjustStockForOrder(target, -1);
          target.stockDeducted = true;
          showAdminToast('تم تأكيد الطلب وخصم القطع من المخزون تلقائياً');
        } else if (newStatus === 'cancelled' && target.stockDeducted) {
          await adjustStockForOrder(target, 1);
          target.stockDeducted = false;
          showAdminToast('تم إلغاء الطلب وإعادة القطع للمخزون تلقائياً');
        } else {
          showAdminToast('تم تحديث حالة الطلب سحابياً');
        }
        target.status = newStatus;
        if (newStatus === 'confirmed') target.payment.verified = true;

        if (Cloud?.isEnabled && Cloud.client) {
          await Cloud.client
            .from('store_orders')
            .update({
              status: target.status,
              stock_deducted: target.stockDeducted,
              payment: target.payment,
            })
            .eq('id', target.id);
        }

        localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(cloudOrders));
        renderOrdersTable();
        renderAnalytics();
      }
      return;
    }

    if (e.target.dataset?.prodStock !== undefined) {
      cmsData.products[Number(e.target.dataset.prodStock)].inStock = e.target.checked;
      await saveCms();
    }

    if (e.target.dataset?.prodVisible !== undefined) {
      cmsData.products[Number(e.target.dataset.prodVisible)].isVisible = e.target.checked;
      await saveCms();
    }

    if (e.target.dataset?.pmToggle !== undefined) {
      cmsData.paymentMethods[Number(e.target.dataset.pmToggle)].enabled = e.target.checked;
      await saveCms();
    }

    if (e.target.dataset?.couponToggle !== undefined) {
      cmsData.coupons[Number(e.target.dataset.couponToggle)].active = e.target.checked;
      await saveCms();
    }
  });

  document.addEventListener('click', async (e) => {
    const delOrderBtn = e.target.closest('[data-delete-order]');
    if (delOrderBtn) {
      if (!confirm('حذف هذا الطلب نهائياً من قاعدة البيانات؟')) return;
      const targetId = delOrderBtn.dataset.deleteOrder;
      if (Cloud?.isEnabled && Cloud.client) {
        await Cloud.client.from('store_orders').delete().eq('id', targetId);
      }
      cloudOrders = cloudOrders.filter((o) => o.id !== targetId);
      localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(cloudOrders));
      renderOrdersTable();
      renderAnalytics();
      showAdminToast('تم حذف الطلب نهائياً');
      return;
    }

    const delProdBtn = e.target.closest('[data-delete-prod]');
    if (delProdBtn) {
      if (!confirm('هل تريد حذف هذا المنتج من المتجر؟')) return;
      cmsData.products.splice(Number(delProdBtn.dataset.deleteProd), 1);
      await saveCms();
      renderProductsAdmin();
      return;
    }

    const addColBtn = e.target.closest('[data-add-color]');
    if (addColBtn) {
      const pIdx = Number(addColBtn.dataset.addColor);
      cmsData.products[pIdx].colors.push({
        id: `col-${Date.now()}`,
        name: 'لون جديد',
        hex: '#222225',
        images: ['assets/hoodie-black.jpg'],
        stock: { S: 5, M: 5, L: 5, XL: 5 },
      });
      await saveCms();
      renderProductsAdmin();
      return;
    }

    const delColBtn = e.target.closest('[data-del-color]');
    if (delColBtn) {
      const [pIdx, cIdx] = delColBtn.dataset.delColor.split(':').map(Number);
      if (cmsData.products[pIdx].colors.length <= 1) {
        showAdminToast('يجب الإبقاء على لون واحد على الأقل');
        return;
      }
      cmsData.products[pIdx].colors.splice(cIdx, 1);
      await saveCms();
      renderProductsAdmin();
      return;
    }

    const delZoneBtn = e.target.closest('[data-del-zone]');
    if (delZoneBtn) {
      cmsData.shipping.zones.splice(Number(delZoneBtn.dataset.delZone), 1);
      populateMarketingForms();
      await saveCms();
      return;
    }

    const delCouponBtn = e.target.closest('[data-del-coupon]');
    if (delCouponBtn) {
      cmsData.coupons.splice(Number(delCouponBtn.dataset.delCoupon), 1);
      populateMarketingForms();
      await saveCms();
      return;
    }

    const toggleRevBtn = e.target.closest('[data-toggle-rev]');
    if (toggleRevBtn) {
      const rev = cmsData.reviews[Number(toggleRevBtn.dataset.toggleRev)];
      rev.approved = rev.approved === false ? true : false;
      await saveCms();
      renderReviewsAdmin();
      return;
    }

    const delRevBtn = e.target.closest('[data-del-rev]');
    if (delRevBtn) {
      cmsData.reviews.splice(Number(delRevBtn.dataset.delRev), 1);
      await saveCms();
      renderReviewsAdmin();
      return;
    }

    const delFaqBtn = e.target.closest('[data-del-faq]');
    if (delFaqBtn) {
      cmsData.faqs.splice(Number(delFaqBtn.dataset.delFaq), 1);
      await saveCms();
      renderFaqsAdmin();
      return;
    }

    const delMsgBtn = e.target.closest('[data-del-msg]');
    if (delMsgBtn) {
      const targetId = delMsgBtn.dataset.delMsg;
      if (Cloud?.isEnabled && Cloud.client) {
        await Cloud.client.from('store_messages').delete().eq('id', targetId);
      }
      cloudMessages = cloudMessages.filter((m) => String(m.id) !== String(targetId));
      renderMessagesAdmin();
      renderAnalytics();
      showAdminToast('تم حذف الرسالة');
    }
  });

  // ------------------------------------------------------------------------
  // Invoice Settings, Live Preview, Print & WhatsApp Share
  // ------------------------------------------------------------------------
  function getInvoiceConfig() {
    return Object.assign(
      {
        title: 'فاتورة / بوليصة شحن',
        brandSubtitle: 'اسم المتجر',
        taxOrCrNumber: '',
        supportPhone: '',
        socialHandle: '@yourstore',
        whatsappHeader: '*فاتورة طلب من المتجر | اسم المتجر*',
        footerNote:
          'شكراً لاختيارك المتجر — يُرجى من مندوب التوصيل تحصيل المبلغ المتبقي عند تسليم الشحنة. الاستبدال متاح خلال ٧ أيام بحالته الأصلية.',
        showLogo: true,
        showPaymentDetails: true,
        showDepositBreakdown: true,
        showOrderStatus: true,
        showSignatures: true,
      },
      cmsData.invoice || {}
    );
  }

  function populateInvoiceForm() {
    const inv = getInvoiceConfig();
    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.value = v || '';
    };
    const setChk = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.checked = v !== false;
    };

    setVal('inv-title', inv.title);
    setVal('inv-brand-subtitle', inv.brandSubtitle);
    setVal('inv-tax-cr', inv.taxOrCrNumber);
    setVal('inv-support-phone', inv.supportPhone);
    setVal('inv-social', inv.socialHandle);
    setVal('inv-wa-header', inv.whatsappHeader);
    setVal('inv-footer-note', inv.footerNote);

    setChk('inv-show-logo', inv.showLogo);
    setChk('inv-show-payment', inv.showPaymentDetails);
    setChk('inv-show-deposit', inv.showDepositBreakdown);
    setChk('inv-show-status', inv.showOrderStatus);
    setChk('inv-show-signatures', inv.showSignatures);
  }

  document.getElementById('invoice-settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    cmsData.invoice = {
      title: document.getElementById('inv-title')?.value.trim() || 'فاتورة / بوليصة شحن',
      brandSubtitle: document.getElementById('inv-brand-subtitle')?.value.trim() || '',
      taxOrCrNumber: document.getElementById('inv-tax-cr')?.value.trim() || '',
      supportPhone: document.getElementById('inv-support-phone')?.value.trim() || '',
      socialHandle: document.getElementById('inv-social')?.value.trim() || '',
      whatsappHeader: document.getElementById('inv-wa-header')?.value.trim() || '*فاتورة طلب من المتجر | اسم المتجر*',
      footerNote: document.getElementById('inv-footer-note')?.value.trim() || '',
      showLogo: Boolean(document.getElementById('inv-show-logo')?.checked),
      showPaymentDetails: Boolean(document.getElementById('inv-show-payment')?.checked),
      showDepositBreakdown: Boolean(document.getElementById('inv-show-deposit')?.checked),
      showOrderStatus: Boolean(document.getElementById('inv-show-status')?.checked),
      showSignatures: Boolean(document.getElementById('inv-show-signatures')?.checked),
    };
    await saveCms();
  });

  function openInvoiceModal(orderId) {
    const orders = getOrders();
    const order =
      orders.find((o) => o.id === orderId) ||
      orders[0] || {
        id: 'HJ-PREVIEW',
        currency: cmsData.pricing?.defaultCurrency || 'SAR',
        subtotal: 0,
        discount: 0,
        shippingFee: 15,
        total: 264,
        status: 'pending_verification',
        createdAt: new Date().toISOString(),
        customer: { name: 'عميل تجريبي', phone: '', city: 'المدينة والعنوان' },
        payment: { methodName: 'محفظة جيب (Jeeb)', transactionRef: 'REF-001', depositPercent: 50, depositPaid: 132, remainingOnDelivery: 132 },
        items: [{ name: 'اسم المنتج', colorName: 'اللون', size: 'L', qty: 1, unitPrice: 0 }],
      };

    currentPrintOrderId = order.id;
    const inv = getInvoiceConfig();
    const symbol = order.currency === 'YER' ? 'ر.ي' : 'ر.س';
    const stObj = STATUS_LABELS[order.status] || STATUS_LABELS.pending_verification;
    const area = document.getElementById('invoice-printable-area');
    if (!area) return;

    const contactParts = [];
    if (inv.supportPhone) contactParts.push(`جوال: ${esc(inv.supportPhone)}`);
    if (inv.socialHandle) contactParts.push(`حساب: ${esc(inv.socialHandle)}`);
    if (inv.taxOrCrNumber) contactParts.push(`سجل/ضريبة: ${esc(inv.taxOrCrNumber)}`);

    area.innerHTML = `
      <div class="flex items-start justify-between border-b-2 border-store-dark pb-4 gap-4">
        <div class="flex items-center gap-3">
          ${inv.showLogo ? `<img src="${esc(safeUrl(cmsData.site?.logoDark, 'assets/logo.svg'))}" alt="متجرك" class="h-12 w-auto object-contain" />` : ''}
          <div>
            ${inv.brandSubtitle ? `<p class="text-xs font-extrabold">${esc(inv.brandSubtitle)}</p>` : ''}
            ${contactParts.length ? `<p class="text-[11px] text-store-muted mt-0.5">${contactParts.join(' • ')}</p>` : ''}
          </div>
        </div>
        <div class="text-left">
          <h2 class="text-lg font-black">${esc(inv.title)}</h2>
          <p class="text-xs font-bold">رقم الطلب: ${esc(order.id)}</p>
          <p class="text-[11px] text-store-muted">${new Date(order.createdAt).toLocaleString('ar-SA')}</p>
          ${inv.showOrderStatus ? `<span class="inline-block mt-1 px-2 py-0.5 rounded text-[10px] font-extrabold ${stObj.cls}">${stObj.text}</span>` : ''}
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-store-stone p-4 rounded-2xl border border-black/10">
        <div class="space-y-1">
          <p class="text-[11px] font-bold text-store-muted">بيانات المستلم:</p>
          <p class="font-extrabold text-sm">${esc(order.customer?.name)}</p>
          <p dir="ltr" class="text-right font-bold">${esc(order.customer?.phone)}</p>
          <p class="text-xs">${esc(order.customer?.city)}</p>
        </div>
        ${
          inv.showPaymentDetails
            ? `<div class="space-y-1">
                <p class="text-[11px] font-bold text-store-muted">تفاصيل الدفع:</p>
                <p>الوسيلة: <strong>${esc(order.payment?.methodName)}</strong></p>
                <p>المرجع: <strong class="font-mono">${esc(order.payment?.transactionRef)}</strong></p>
                <p>العربون: <strong>${order.payment?.depositPercent || 50}%</strong></p>
              </div>`
            : ''
        }
      </div>

      <table class="w-full text-right border-collapse border border-black/15">
        <thead class="bg-store-dark text-white">
          <tr>
            <th class="py-2 px-3">المنتج</th>
            <th class="py-2 px-3">اللون</th>
            <th class="py-2 px-3">المقاس</th>
            <th class="py-2 px-3">الكمية</th>
            <th class="py-2 px-3">السعر</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-black/10">
          ${(order.items || [])
            .map(
              (it) => `
            <tr>
              <td class="py-2 px-3 font-bold">${esc(it.name)}</td>
              <td class="py-2 px-3">${esc(it.colorName || '-')}</td>
              <td class="py-2 px-3 font-bold">${esc(it.size || '-')}</td>
              <td class="py-2 px-3">${Number(it.qty || 1)}</td>
              <td class="py-2 px-3 font-bold">${Number((it.unitPrice || 0) * (it.qty || 1)).toLocaleString()} ${symbol}</td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>

      <div class="border-t border-black/15 pt-3 space-y-1.5">
        <div class="flex justify-between text-sm font-black"><span>الإجمالي الكلي:</span><span>${Number(order.total || 0).toLocaleString()} ${symbol}</span></div>
        ${
          inv.showDepositBreakdown
            ? `<div class="flex justify-between text-emerald-700 font-bold"><span>العربون المدفوع:</span><span>${Number(order.payment?.depositPaid || 0).toLocaleString()} ${symbol}</span></div>
               <div class="flex justify-between font-black bg-amber-50 p-2.5 rounded-xl border border-amber-300">
                 <span>المتبقي عند الاستلام:</span>
                 <span>${Number(order.payment?.remainingOnDelivery || 0).toLocaleString()} ${symbol}</span>
               </div>`
            : ''
        }
      </div>

      ${
        inv.showSignatures
          ? `<div class="grid grid-cols-2 gap-6 pt-4 border-t border-dashed border-black/20 text-[11px] text-store-muted">
              <div>توقيع المستلم: ___________________</div>
              <div class="text-left">توقيع المندوب: ___________________</div>
            </div>`
          : ''
      }

      ${inv.footerNote ? `<p class="text-center text-[11px] text-store-muted pt-3 border-t border-black/10">${esc(inv.footerNote)}</p>` : ''}
    `;

    document.getElementById('invoice-modal')?.classList.remove('hidden');
    if (window.lucide) lucide.createIcons();
  }

  document.getElementById('preview-sample-invoice-btn')?.addEventListener('click', () => {
    openInvoiceModal(currentPrintOrderId || getOrders()[0]?.id);
  });

  document.addEventListener('click', (e) => {
    const closeBtn = e.target.closest('#close-invoice-modal');
    if (closeBtn) {
      e.preventDefault();
      e.stopPropagation();
      document.getElementById('invoice-modal')?.classList.add('hidden');
      return;
    }

    const openInvBtn = e.target.closest('[data-open-invoice]');
    if (openInvBtn) {
      e.preventDefault();
      e.stopPropagation();
      const orderId = openInvBtn.dataset.openInvoice;
      if (typeof openInvoiceModal === 'function') {
        openInvoiceModal(orderId);
      }
      return;
    }

    const waBtn = e.target.closest('#share-invoice-whatsapp-btn');
    if (waBtn) {
      e.preventDefault();
      e.stopPropagation();

      const orders = getOrders();
      const order =
        orders.find((o) => o.id === currentPrintOrderId) ||
        orders[0] || {
          id: 'HJ-PREVIEW',
          currency: cmsData.pricing?.defaultCurrency || 'SAR',
          total: 264,
          customer: { name: 'عميل تجريبي', phone: '' },
          payment: { remainingOnDelivery: 132 },
          items: [{ name: 'اسم المنتج', size: 'L', qty: 1 }],
        };

      const inv = getInvoiceConfig();
      const symbol = order.currency === 'YER' ? 'ر.ي' : 'ر.س';
      const itemsText = (order.items || [])
        .map((i) => `- ${i.name} (${i.size || '-'}) ×${i.qty || 1}`)
        .join('\n');

      const lines = [
        inv.whatsappHeader,
        `رقم الطلب: *${order.id}*`,
        `العميل: ${order.customer?.name || ''}`,
        itemsText,
        `الإجمالي: *${Number(order.total || 0).toLocaleString()} ${symbol}*`,
        inv.showDepositBreakdown
          ? `المتبقي عند الاستلام: *${Number(order.payment?.remainingOnDelivery || 0).toLocaleString()} ${symbol}*`
          : '',
      ].filter(Boolean);

      const rawPhone = String(order.customer?.phone || '').replace(/\D/g, '');
      const phone = rawPhone.startsWith('967') ? rawPhone : rawPhone ? `967${rawPhone}` : '';
      const waUrl = phone
        ? `https://wa.me/${phone}?text=${encodeURIComponent(lines.join('\n'))}`
        : `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;

      const win = window.open(waUrl, '_blank', 'noopener,noreferrer');
      if (!win) {
        window.location.href = waUrl;
      }
    }
  });

  

 

  // ------------------------------------------------------------------------
  // 14. Initialize Admin Dashboard
  // ------------------------------------------------------------------------
  function initAdminPanel() {
    populateInvoiceForm();
    renderAnalytics();
    renderOrdersTable();
    populateFinanceForms();
    populateMarketingForms();
    renderProductsAdmin();
    renderHekayaPillarsAdmin();
    populateCmsForms();
    initSizeGuideAdmin();
    renderReviewsAdmin();
    renderFaqsAdmin();
    renderMessagesAdmin();
    if (window.lucide) lucide.createIcons();
  }
})();