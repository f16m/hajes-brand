/* ==========================================================================
   Store Template — Centralized Client-Side Security Module (Level 1 Hardening)
   Protections: Stored XSS, SHA-256 Auth, Brute-Force Lockout, Rate Limiting
   ========================================================================== */

(function (global) {
  'use strict';

  const LOCKOUT_KEY = 'store_admin_lockout_v1';
  const RATE_LIMIT_KEY = 'store_rate_limits_v1';
  const MAX_LOGIN_ATTEMPTS = 5;
  const LOCKOUT_DURATION_MS = 5 * 60 * 1000; // 5 دقائق

  // 1. مكافحة Stored XSS — تحويل المحارف الخطرة إلى كيانات آمنة
  function escapeHTML(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/`/g, '&#96;');
  }

  // 2. تنقية الروابط لمنع حقن javascript: أو data:text/html الضارة
  function sanitizeUrl(url, fallback = '') {
    if (!url || typeof url !== 'string') return fallback;
    const trimmed = url.trim();
    if (/^(javascript|vbscript|data:text\/html):/i.test(trimmed)) {
      return fallback;
    }
    return trimmed;
  }

  // 3. تجزئة كلمة المرور بخوارزمية SHA-256 عبر Web Crypto API
  async function sha256Hex(plainText) {
    const encoder = new TextEncoder();
    const data = encoder.encode(String(plainText));
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  // 4. نظام الحماية من تخمين كلمة المرور (Brute-Force Protection)
  function getLockoutState() {
    try {
      return JSON.parse(localStorage.getItem(LOCKOUT_KEY) || '{"attempts":0,"lockedUntil":0}');
    } catch (_) {
      return { attempts: 0, lockedUntil: 0 };
    }
  }

  function checkLoginAllowed() {
    const state = getLockoutState();
    const now = Date.now();
    if (state.lockedUntil && state.lockedUntil > now) {
      const remainingSec = Math.ceil((state.lockedUntil - now) / 1000);
      return { allowed: false, remainingSec };
    }
    if (state.lockedUntil && state.lockedUntil <= now) {
      localStorage.removeItem(LOCKOUT_KEY);
    }
    return { allowed: true, remainingSec: 0 };
  }

  function recordFailedLogin() {
    const state = getLockoutState();
    const attempts = (state.attempts || 0) + 1;
    if (attempts >= MAX_LOGIN_ATTEMPTS) {
      const lockedUntil = Date.now() + LOCKOUT_DURATION_MS;
      localStorage.setItem(LOCKOUT_KEY, JSON.stringify({ attempts, lockedUntil }));
      return { locked: true, attemptsLeft: 0, remainingSec: Math.ceil(LOCKOUT_DURATION_MS / 1000) };
    }
    localStorage.setItem(LOCKOUT_KEY, JSON.stringify({ attempts, lockedUntil: 0 }));
    return { locked: false, attemptsLeft: MAX_LOGIN_ATTEMPTS - attempts, remainingSec: 0 };
  }

  function resetLoginAttempts() {
    localStorage.removeItem(LOCKOUT_KEY);
  }

  // 5. محدد معدل الإرسال لمنع السبام (Rate Limiter)
  function checkRateLimit(actionKey, cooldownMs = 15000) {
    try {
      const store = JSON.parse(sessionStorage.getItem(RATE_LIMIT_KEY) || '{}');
      const lastTime = Number(store[actionKey] || 0);
      const now = Date.now();
      if (now - lastTime < cooldownMs) {
        const waitSec = Math.ceil((cooldownMs - (now - lastTime)) / 1000);
        return { allowed: false, waitSec };
      }
      store[actionKey] = now;
      sessionStorage.setItem(RATE_LIMIT_KEY, JSON.stringify(store));
      return { allowed: true, waitSec: 0 };
    } catch (_) {
      return { allowed: true, waitSec: 0 };
    }
  }

  // 6. التحقق الصارم من صحة المدخلات (Input Validation)
  function isValidPhone(phone) {
    const cleaned = String(phone || '').replace(/[\s\-+()]/g, '');
    return /^\d{8,15}$/.test(cleaned);
  }

  function clampPositiveInt(val, min = 1, max = 99) {
    const n = Math.floor(Number(val));
    if (!Number.isFinite(n)) return min;
    return Math.min(max, Math.max(min, n));
  }

  function cleanText(str, maxLength = 300) {
    return String(str || '').trim().slice(0, maxLength);
  }

  global.StoreSecurity = {
    escapeHTML,
    sanitizeUrl,
    sha256Hex,
    checkLoginAllowed,
    recordFailedLogin,
    resetLoginAttempts,
    checkRateLimit,
    isValidPhone,
    clampPositiveInt,
    cleanText,
  };
})(window);