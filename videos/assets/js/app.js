(() => {
  'use strict';

  const PASS_KEY = 'videos-pass';
  const TELEGRAM_PROMPT_KEY = 'videos-telegram-prompt';
  const THEME_KEY = 'videos-theme';
  const PASS_MARGIN_MS = 60 * 1000;
  const SEARCH_DELAY_MS = 300;
  const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onTurnstileLoad';

  // The chip row and the sidebar show this many categories; the rest are on /c.
  const CHANNEL_LIMIT = 10;
  // The catalogue repeats: this many rows of videos, then one row of shorts.
  const ROWS_BETWEEN_SHELVES = 2;
  const SHORTS_PER_SHELF = 6;
  const UP_NEXT_LIMIT = 6;

  const svg = (size, body, extra = '') =>
    `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"${extra}>${body}</svg>`;

  const icons = {
    playSolid: (size = 14) => svg(size, '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>'),
    crown: (size = 12) => svg(size, '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>'),
    search: (size = 16) => svg(size, '<circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M20 20l-3.5-3.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
    close: (size = 18) => svg(size, '<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'),
    chevron: (size = 18, extra = '') => svg(size, '<path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>', extra),
    home: (size = 22, filled = false) => svg(size, `<path d="M4 10.2 12 4l8 6.2V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>`),
    cloudPlay: (size = 22) => svg(size, '<path d="M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9.5a4.5 4.5 0 0 1-.5 9z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M10.5 11.2v4.6l3.8-2.3z" fill="currentColor"/>'),
    user: (size = 22) => svg(size, '<circle cx="12" cy="8.5" r="3.8" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4.5 20c.9-3.6 3.9-5.6 7.5-5.6s6.6 2 7.5 5.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'),
    moon: svg(18, '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>', ' class="icon-moon"'),
    sun: svg(18, '<circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>', ' class="icon-sun"'),
    // The spine is cut out of the feather in the page colour, then continues past it as the nib.
    quill: '<svg class="brand__mark" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 2.5C12.8 2.9 7.7 8 6.5 15.5l-.3 2.3 2.3-.3c7.5-1.2 12.6-6.2 12-15z" fill="currentColor"/><path d="M8.4 15.6 15.2 8.8" fill="none" stroke="var(--bg)" stroke-width="1.5" stroke-linecap="round"/><path d="M3.5 21 7.4 16.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    shield: svg(22, '<path d="M12 3l7 3v5.5c0 4.4-3 8.2-7 9.5-4-1.3-7-5.1-7-9.5V6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M8.8 12.2l2.2 2.2 4.2-4.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'),
    send: svg(30, '<path d="M14.54 21.69a.5.5 0 0 0 .94-.03l6.5-19a.5.5 0 0 0-.64-.63l-19 6.5a.5.5 0 0 0-.02.93l7.93 3.18a2 2 0 0 1 1.11 1.11zM21.85 2.15 10.91 13.09" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'),
    telegram: svg(18, '<path d="M21 4L3 11.2l6 2.2L11.4 20l3.2-4 4.4 3.3z M9 13.4L18 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>'),
  };

  // ---------- Utilities ----------

  const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPES[ch]);

  function httpUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
      const url = new URL(value.trim());
      return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
    } catch {
      return '';
    }
  }

  const compactNumber = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
  const fullNumber = new Intl.NumberFormat('en-GB');
  const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  function formatViews(value, { full = false } = {}) {
    const count = Math.max(0, Math.floor(Number(value) || 0));
    return `${full ? fullNumber.format(count) : compactNumber.format(count)} ${count === 1 ? 'view' : 'views'}`;
  }

  const videoCount = (count) => `${fullNumber.format(count)} ${count === 1 ? 'video' : 'videos'}`;

  function formatDuration(seconds) {
    const total = Math.floor(Number(seconds) || 0);
    if (total <= 0) return '';
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
  }

  function timeAgo(iso) {
    const then = new Date(iso).getTime();
    if (!Number.isFinite(then)) return '';
    const minutes = Math.floor((Date.now() - then) / 60000);
    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes} min${minutes === 1 ? '' : 's'} ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
    return dateFormat.format(new Date(then));
  }

  const storage = {
    get(key) {
      try { return localStorage.getItem(key); } catch { return null; }
    },
    set(key, value) {
      try { localStorage.setItem(key, value); } catch { /* private mode: the pass lasts for this page only */ }
    },
    remove(key) {
      try { localStorage.removeItem(key); } catch { /* nothing stored */ }
    },
  };

  function tokenExpiry(token) {
    try {
      const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '=')));
      return Number(payload.exp) * 1000 || 0;
    } catch {
      return 0;
    }
  }

  let memoryPass = '';
  const pass = {
    get() {
      const token = storage.get(PASS_KEY) || memoryPass;
      return token && tokenExpiry(token) - PASS_MARGIN_MS > Date.now() ? token : '';
    },
    set(token) {
      memoryPass = token;
      storage.set(PASS_KEY, token);
    },
    clear() {
      memoryPass = '';
      storage.remove(PASS_KEY);
    },
  };

  const watchHref = (tag) => `/r/${encodeURIComponent(tag)}`;
  const categoryHref = (slug) => `/c/${encodeURIComponent(slug)}`;
  const CATEGORIES_HREF = '/c';

  function pathPart(pattern) {
    const match = location.pathname.match(pattern);
    try {
      return match ? decodeURIComponent(match[1]) : '';
    } catch {
      return '';
    }
  }

  // ---------- API ----------

  class ApiError extends Error {
    constructor(message, status, code) {
      super(message);
      this.status = status;
      this.code = code;
    }
  }

  // The pass is the access token and the captcha is how a new one is earned, so a request that
  // needs it waits for the captcha modal and retries once if the server says it has expired.
  function client(ctx) {
    const base = ctx.site.apiUrl.replace(/\/+$/, '');
    async function send(path, { method, body, token }) {
      const headers = { Accept: 'application/json' };
      if (body) headers['Content-Type'] = 'application/json';
      if (token) headers.Authorization = `Bearer ${token}`;
      let response;
      try {
        response = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined, credentials: 'omit' });
      } catch {
        throw new ApiError('Can’t reach the server right now. Check your connection and try again.', 0);
      }
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new ApiError(data.error || `Something went wrong (HTTP ${response.status}).`, response.status, data.code);
      return data;
    }

    return async function api(path, { method = 'GET', body, withPass = false } = {}) {
      if (!withPass) return send(path, { method, body });
      try {
        return await send(path, { method, body, token: await ensurePass(ctx) });
      } catch (err) {
        if (err.code !== 'pass_required') throw err;
        pass.clear();
        return send(path, { method, body, token: await ensurePass(ctx) });
      }
    };
  }

  // ---------- Captcha ----------

  let turnstileReady = null;
  function loadTurnstile() {
    turnstileReady ||= new Promise((resolve, reject) => {
      window.onTurnstileLoad = () => resolve(window.turnstile);
      const script = document.createElement('script');
      script.src = TURNSTILE_SRC;
      script.async = true;
      script.onerror = () => {
        turnstileReady = null;
        reject(new Error('The captcha couldn’t load. Disable any blocker for this site and reload.'));
      };
      document.head.appendChild(script);
    });
    return turnstileReady;
  }

  let sitekeyRequest = null;
  async function mountCaptcha(ctx, container, onChange) {
    // The server lookup only covers builds made before TURNSTILE_SITEKEY was set here.
    sitekeyRequest ||= ctx.site.turnstileSitekey
      ? Promise.resolve(ctx.site.turnstileSitekey)
      : ctx.api('/api/config').then((config) => config.sitekey);
    const [turnstile, sitekey] = await Promise.all([loadTurnstile(), sitekeyRequest]);
    container.innerHTML = '';
    const id = turnstile.render(container, {
      sitekey,
      theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
      callback: () => onChange(''),
      'expired-callback': () => onChange('The captcha expired. Please solve it again.'),
      'error-callback': () => onChange('The captcha hit a problem. It will retry on its own.'),
    });
    return {
      response: () => turnstile.getResponse(id) || '',
      reset: () => turnstile.reset(id),
    };
  }

  // Wires a captcha box, an error line and a button to one async action.
  async function captchaForm(ctx, root, action) {
    const box = root.querySelector('[data-captcha]');
    const error = root.querySelector('[data-error]');
    const button = root.querySelector('[data-submit]');
    const showError = (message) => {
      error.textContent = message;
      error.hidden = !message;
    };

    let widget;
    try {
      widget = await mountCaptcha(ctx, box, showError);
    } catch (err) {
      box.innerHTML = '';
      showError(err.message);
      return;
    }
    button.disabled = false;

    button.addEventListener('click', async () => {
      const response = widget.response();
      if (!response) {
        showError('Please solve the captcha first.');
        return;
      }
      button.disabled = true;
      button.classList.add('is-loading');
      showError('');
      try {
        await action(response);
      } catch (err) {
        showError(err.message);
        widget.reset();
        button.disabled = false;
        button.classList.remove('is-loading');
      }
    });
  }

  // Can't be dismissed: every page needs the pass. Concurrent callers share one modal.
  let passPrompt = null;
  function ensurePass(ctx) {
    const current = pass.get();
    if (current) return Promise.resolve(current);
    passPrompt ||= new Promise((resolve) => {
      const dialog = document.createElement('dialog');
      dialog.className = 'pass-modal';
      dialog.setAttribute('aria-labelledby', 'pass-modal-title');
      dialog.innerHTML = `
        <div class="gate__card" data-form>
          <span class="gate__icon">${icons.shield}</span>
          <span class="kicker">Security check</span>
          <h2 class="gate__title" id="pass-modal-title">Verify you’re human</h2>
          <p class="gate__text">Complete the check below to keep watching on ${esc(ctx.site.name)}. You’ll only need to do this about once a day.</p>
          <div class="captcha" data-captcha><span class="spinner" aria-hidden="true"></span></div>
          <p class="form-error" role="alert" data-error hidden></p>
          <button class="btn btn--solid btn--block" type="button" data-submit disabled>Continue</button>
        </div>`;

      let done = false;
      dialog.addEventListener('cancel', (event) => event.preventDefault());
      dialog.addEventListener('close', () => {
        if (!done) dialog.showModal();
      });
      document.body.appendChild(dialog);
      dialog.showModal();

      captchaForm(ctx, dialog.querySelector('[data-form]'), async (captcha) => {
        const { token } = await ctx.api('/api/pass', { method: 'POST', body: { captcha } });
        pass.set(token);
        done = true;
        dialog.close();
        dialog.remove();
        passPrompt = null;
        resolve(token);
      });
    });
    return passPrompt;
  }

  // ---------- Blogsite hand-off ----------

  // Accounts live on the blogsite: watching, shorts, Terabox Videos and signing in all open it with the pass in the fragment,
  // where it makes the visitor Member Lite once they register or sign in. The fragment never reaches a server log,
  // analytics or a Referer.
  function blogsiteHref(base, path) {
    const href = httpUrl(base);
    if (!href) return '';
    const url = new URL(href);
    url.search = '';
    url.hash = '';
    if (!url.pathname.endsWith('/')) url.pathname += '/';
    return new URL(path, url).href;
  }

  // Falls back to this tab when the browser blocks the new one (Safari can, once a captcha came between).
  function openInNewTab(href) {
    const tab = window.open('', '_blank');
    if (!tab) {
      location.href = href;
      return;
    }
    tab.opener = null;
    tab.location.replace(href);
  }

  let handingOff = false;
  async function openBlogsite(ctx, path, { signIn = false } = {}) {
    const target = blogsiteHref(ctx.site.blogsiteUrl, path);
    if (!target || handingOff) return;
    const withPass = (token) => `${target}#access=${encodeURIComponent(token)}${signIn ? '&auth=signin' : ''}`;
    const ready = pass.get();
    // Opened inside the click itself, so the browser doesn't treat the new tab as a pop-up.
    if (ready) return openInNewTab(withPass(ready));
    handingOff = true;
    try {
      openInNewTab(withPass(await ensurePass(ctx)));
    } finally {
      handingOff = false;
    }
  }

  const blogsitePaths = {
    signIn: 'videos/',
    video: (tag) => `videos/?v=${encodeURIComponent(tag)}`,
    short: (id) => `videos/?short=${encodeURIComponent(id)}`,
    pro: 'videos/?upgrade=pro',
    terabox: 'videos/?tab=terabox',
  };

  // ---------- Shared markup ----------

  function initials(name) {
    return String(name || '?').trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
  }

  function avatar(name, image, className = '') {
    const src = httpUrl(image);
    return src
      ? `<span class="avatar ${className}"><img src="${esc(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>`
      : `<span class="avatar avatar--text ${className}" aria-hidden="true">${esc(initials(name))}</span>`;
  }

  const timeBadge = (text) => (text ? `<span class="badge">${esc(text)}</span>` : '');

  const proBadge = () => `<span class="badge badge--pro">${icons.crown(11)}Pro</span>`;

  function thumb(image, duration, { eager = false, className = '', pro = false } = {}) {
    const src = httpUrl(image);
    const loading = eager ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"';
    const img = (cls, hidden = false) =>
      `<img class="${cls}" src="${esc(src)}" alt=""${hidden ? ' aria-hidden="true"' : ''} ${loading} decoding="async" referrerpolicy="no-referrer">`;
    // Any aspect ratio shows whole: the image sits over a blurred fill of itself instead of being cropped.
    const picture = !src
      ? `<span class="thumb__empty">${icons.playSolid(28)}</span>`
      : img('thumb__fill', true) + img('thumb__img');
    return `<span class="thumb ${className}">${picture}${pro ? proBadge() : ''}${timeBadge(duration)}</span>`;
  }

  function videoStats(video) {
    return [formatViews(video.views), video.createdAt ? timeAgo(video.createdAt) : ''].filter(Boolean).join(' · ');
  }

  /** A grid card; `compact` makes it a thumbnail-and-title row on wide screens (Up next). */
  function videoCard(video, { compact = false } = {}) {
    const category = video.category;
    return `
      <a class="card${compact ? ' card--compact' : ''}" href="${watchHref(video.tag)}">
        ${thumb(video.thumbnailSmall || video.thumbnail, formatDuration(video.durationSeconds), { pro: video.pro })}
        <span class="card__body">
          ${category ? avatar(category.name, category.avatar, 'card__avatar') : ''}
          <span class="card__text">
            <span class="card__title">${esc(video.title)}</span>
            <span class="card__meta">
              ${category ? `<span class="truncate">${esc(category.name)}</span>` : ''}
              <span>${esc(videoStats(video))}</span>
              ${video.pro && video.preview ? `<span class="card__preview">${esc(previewLabel(video))}</span>` : ''}
            </span>
          </span>
        </span>
      </a>`;
  }

  function previewLabel(video) {
    const length = formatDuration(video.preview?.durationSeconds);
    return length ? `Free ${length} preview` : 'Free preview';
  }

  /** Closes a shelf when the other shorts are for Member Pro; it opens the plans on the blogsite. */
  function proShortsCard(lockedCount) {
    return `
      <button class="short short--pro" type="button" data-blogsite="${blogsitePaths.pro}">
        <span class="thumb thumb--tall pro-tile">
          <span class="pro-tile__icon">${icons.crown(22)}</span>
          <span class="pro-tile__title">More shorts with Pro</span>
          <span class="pro-tile__sub">${esc(lockedCount.toLocaleString('en-US'))} more for Member Pro</span>
        </span>
        <span class="short__title pro-text">Get Member Pro</span>
      </button>`;
  }

  function shortCard(short) {
    const meta = short.views === undefined ? '' : formatViews(short.views);
    return `
      <button class="short" type="button" data-blogsite="${esc(blogsitePaths.short(short.id))}">
        ${thumb(short.thumbnailSmall || short.thumbnail, formatDuration(short.durationSeconds), { className: 'thumb--tall' })}
        <span class="short__title">${esc(short.title)}</span>
        ${meta ? `<span class="short__meta">${esc(meta)}</span>` : ''}
      </button>`;
  }

  function pager(page, pages, busy = false) {
    if (pages <= 1) return '';
    return `
      <nav class="pager" aria-label="Pages">
        <button class="pager__btn" type="button" data-turn="${page - 1}"${busy || page <= 1 ? ' disabled' : ''}>Previous</button>
        <span class="pager__label">Page ${page} of ${pages}</span>
        <button class="pager__btn" type="button" data-turn="${page + 1}"${busy || page >= pages ? ' disabled' : ''}>Next</button>
      </nav>`;
  }

  const loadingHtml = '<p class="loading"><span class="spinner" aria-hidden="true"></span>Loading…</p>';

  function problem(root, message, onRetry) {
    root.innerHTML = `
      <div class="problem" role="alert">
        <p>${esc(message)}</p>
        <button class="btn" type="button" data-retry>Try again</button>
      </div>`;
    root.querySelector('[data-retry]').addEventListener('click', onRetry);
  }

  function notice(main, title, message, action = '') {
    main.innerHTML = `
      <section class="notice">
        <h1>${esc(title)}</h1>
        <p>${esc(message)}</p>
        ${action}
      </section>`;
  }

  // ---------- Chrome: top bar and phone tab bar ----------

  function telegramLink(site) {
    const href = httpUrl(site.telegram);
    return href
      ? `<a class="pill-btn" href="${esc(href)}" target="_blank" rel="noopener" title="Telegram">${icons.telegram}<span>Telegram</span></a>`
      : '';
  }

  // Shown on a visitor's first open only. It can't be dismissed: the visitor either joins or says they already have.
  function showTelegramPrompt(site) {
    const href = httpUrl(site.telegram);
    if (!href || storage.get(TELEGRAM_PROMPT_KEY) || document.querySelector('.tg-modal')) return;

    const dialog = document.createElement('dialog');
    dialog.className = 'tg-modal';
    dialog.tabIndex = -1;
    dialog.setAttribute('aria-labelledby', 'tg-modal-title');
    dialog.innerHTML = `
      <span class="tg-modal__icon">${icons.send}</span>
      <h2 class="tg-modal__title" id="tg-modal-title">Join our Telegram</h2>
      <p class="tg-modal__text">Get new videos first and never lose access to the channel.</p>
      <a class="tg-modal__btn tg-modal__btn--join" href="${esc(href)}" target="_blank" rel="noopener" data-choice>Join now</a>
      <button class="tg-modal__btn tg-modal__btn--joined" type="button" data-choice>Already joined</button>`;

    let answered = false;
    dialog.addEventListener('cancel', (event) => event.preventDefault());
    // Browsers may still close it (a repeated Esc, the Android back gesture), so it reopens until answered.
    dialog.addEventListener('close', () => {
      if (!answered) {
        dialog.showModal();
        return;
      }
      storage.set(TELEGRAM_PROMPT_KEY, '1');
      dialog.remove();
    });
    dialog.addEventListener('click', (event) => {
      if (!event.target.closest('[data-choice]')) return;
      answered = true;
      dialog.close();
    });

    document.body.appendChild(dialog);
    dialog.showModal();
    dialog.focus();
  }

  const current = (on) => (on ? ' aria-current="page"' : '');

  /** `active` is 'home' or null; the home page also takes the search words as they're typed. */
  function renderChrome(ctx, active) {
    const { site } = ctx;
    const canSignIn = Boolean(blogsiteHref(site.blogsiteUrl, ''));
    const topbar = document.getElementById('topbar');
    topbar.innerHTML = `
      <div class="topbar__row container">
        <a class="brand" href="/">
          ${icons.quill}
          <span class="brand__name">${esc(site.name)}</span>
        </a>

        <form class="search" role="search" data-search>
          <span class="search__icon">${icons.search()}</span>
          <label class="sr-only" for="video-search">Search videos</label>
          <input id="video-search" type="search" placeholder="Search videos" autocomplete="off" enterkeyhint="search" data-search-input>
          <button class="tool-btn tool-btn--sm search__close" type="button" aria-label="Close search" data-search-close>${icons.close(16)}</button>
        </form>

        <div class="topbar__end">
          <nav class="sections" aria-label="Video sections">
            <a class="section-link" href="/" title="Home"${current(active === 'home')}>${icons.home(18, active === 'home')}<span>Home</span></a>
            <button class="section-link" type="button" title="Terabox Videos" data-blogsite="${blogsitePaths.terabox}"${canSignIn ? '' : ' disabled'}>${icons.cloudPlay(18)}<span>Terabox Videos</span></button>
          </nav>
          <span class="topbar__divider" aria-hidden="true"></span>
          ${telegramLink(site)}
          <button class="tool-btn" type="button" data-theme-toggle aria-label="Switch light or dark theme" title="Switch light or dark theme">${icons.moon}${icons.sun}</button>
          ${canSignIn ? `<button class="login-btn" type="button" data-blogsite="${blogsitePaths.signIn}" data-sign-in>Log in</button>` : ''}
        </div>
      </div>`;

    document.querySelector('.tabbar')?.remove();
    document.body.insertAdjacentHTML('beforeend', `
      <nav class="tabbar" aria-label="Video sections">
        <div class="tabbar__row">
          <a class="tab" href="/"${current(active === 'home')}><span class="tab__pill">${icons.home(22, active === 'home')}</span><span class="tab__label">Home</span></a>
          <button class="tab" type="button" data-blogsite="${blogsitePaths.terabox}"${canSignIn ? '' : ' disabled'}><span class="tab__pill">${icons.cloudPlay()}</span><span class="tab__label">Terabox Videos</span></button>
          <button class="tab" type="button" aria-pressed="false" data-search-open><span class="tab__pill">${icons.search(22)}</span><span class="tab__label">Search</span></button>
          <button class="tab" type="button" data-blogsite="${blogsitePaths.signIn}" data-sign-in${canSignIn ? '' : ' disabled'}><span class="tab__pill">${icons.user()}</span><span class="tab__label">Profile</span></button>
        </div>
      </nav>`);

    topbar.querySelector('[data-theme-toggle]').addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      storage.set(THEME_KEY, next);
    });

    const form = topbar.querySelector('[data-search]');
    const input = form.querySelector('[data-search-input]');
    const searchTab = document.querySelector('[data-search-open]');
    const setSearching = (on) => {
      topbar.classList.toggle('is-searching', on);
      searchTab.setAttribute('aria-pressed', String(on));
    };

    let timer;
    input.addEventListener('input', () => {
      if (!ctx.onSearch) return;
      clearTimeout(timer);
      timer = setTimeout(() => ctx.onSearch(input.value.trim()), SEARCH_DELAY_MS);
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const words = input.value.trim();
      input.blur();
      if (ctx.onSearch) {
        clearTimeout(timer);
        ctx.onSearch(words);
      } else if (words) {
        location.href = `/?q=${encodeURIComponent(words)}`;
      }
    });
    searchTab.addEventListener('click', () => {
      setSearching(true);
      // Focusing inside the tap is what lets phones raise the keyboard.
      input.focus();
    });
    form.querySelector('[data-search-close]').addEventListener('click', () => {
      setSearching(false);
      if (!input.value) return;
      input.value = '';
      ctx.onSearch?.('');
    });

    return { input };
  }

  // ---------- Catalogue (home and the watch page's More videos) ----------

  function visitorId() {
    try {
      let id = localStorage.getItem('vid') || '';
      if (!id) {
        id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
        localStorage.setItem('vid', id);
      }
      return id;
    } catch {
      return '';
    }
  }

  // Must match the grids' column breakpoints in style.css.
  const FULL_WIDTH_COLUMNS = [['(min-width: 80rem)', 4], ['(min-width: 67.5rem)', 3], ['(min-width: 40rem)', 2]];
  const BESIDE_SIDEBAR_COLUMNS = [['(min-width: 80rem)', 3], ['(min-width: 40rem)', 2]];

  const columnsFor = (queries) => queries.find(([query]) => window.matchMedia(query).matches)?.[1] ?? 1;

  function onColumnsChange(queries, callback) {
    for (const [query] of queries) window.matchMedia(query).addEventListener('change', callback);
  }

  function interleave(videos, shorts, videosPerBlock) {
    const sections = [];
    let videoAt = 0;
    let shortAt = 0;
    while (videoAt < videos.length || shortAt < shorts.length) {
      // With no shorts left to break them up, the remaining videos form one grid.
      const block = videos.slice(videoAt, shortAt < shorts.length ? videoAt + videosPerBlock : videos.length);
      videoAt += block.length;
      if (block.length) sections.push({ kind: 'videos', items: block });
      // Once the videos run out, the remaining shorts share one last shelf.
      const shelfSize = videoAt < videos.length ? SHORTS_PER_SHELF : shorts.length;
      const shelf = shorts.slice(shortAt, shortAt + shelfSize);
      shortAt += shelf.length;
      if (shelf.length) sections.push({ kind: 'shorts', items: shelf });
    }
    return sections;
  }

  /** One shelf per block of rows, carrying on through the shorts from where the previous page stopped. */
  function shortsForPage(shorts, page, shelves) {
    if (!shorts.length) return [];
    const count = Math.min(shelves * SHORTS_PER_SHELF, shorts.length);
    const start = ((page - 1) * shelves * SHORTS_PER_SHELF) % shorts.length;
    return Array.from({ length: count }, (_, i) => shorts[(start + i) % shorts.length]);
  }

  /** The first few categories, with the chosen one kept in view even when it's further down the list. */
  function leadingChannels(channels, chosen) {
    const first = channels.slice(0, CHANNEL_LIMIT);
    const picked = chosen && !first.some((c) => c.slug === chosen) ? channels.find((c) => c.slug === chosen) : undefined;
    return picked ? [picked, ...first.slice(0, CHANNEL_LIMIT - 1)] : first;
  }

  /** The shorts matching the search words (title or category, as the server matches videos) and the chosen category. */
  function matchingShorts(shorts, words, categoryName) {
    const needle = words.toLowerCase();
    return shorts.filter((short) => {
      const name = short.category?.name || '';
      return (!categoryName || name === categoryName) && (!needle || `${short.title} ${name}`.toLowerCase().includes(needle));
    });
  }

  function shelf(shorts, lockedCount = 0) {
    return `
      <section class="shelf" aria-label="Shorts">
        <h2 class="block-title">Shorts</h2>
        <div class="shelf__row">${shorts.map(shortCard).join('')}${lockedCount > 0 ? proShortsCard(lockedCount) : ''}</div>
      </section>`;
  }

  /**
   * The catalogue page: category chips (or a sidebar on wide screens), videos broken up by shorts shelves, and the pager.
   * Chips and sidebar rows link to /c/<slug>; on the home page they filter in place instead.
   */
  function catalogHtml({ data, shorts, lockedShorts = 0, category, sidebar, filtered, busy }) {
    const leading = leadingChannels(data.channels, category);
    const columns = columnsFor(sidebar ? BESIDE_SIDEBAR_COLUMNS : FULL_WIDTH_COLUMNS);
    const videosPerBlock = columns * ROWS_BETWEEN_SHELVES;
    const shelves = Math.max(1, Math.ceil(data.videos.length / videosPerBlock));
    const sections = interleave(data.videos, shortsForPage(shorts, data.page, shelves), videosPerBlock);
    const gridClass = sidebar ? 'grid grid--beside' : 'grid grid--full';
    const selected = (slug) => (category === slug ? ' aria-current="true"' : '');

    const chip = (slug, label, image) => `
      <a class="chip${slug ? ' chip--avatar' : ''}" href="${slug ? categoryHref(slug) : '/'}" data-category="${esc(slug)}"${selected(slug)}>
        ${slug ? avatar(label, image, 'chip__avatar') : ''}${esc(label)}
      </a>`;

    const chips = data.channels.length ? `
      <div class="chips${sidebar ? ' chips--beside' : ''}">
        <nav class="chips__row" aria-label="Categories">
          ${chip('', 'All')}
          ${leading.map((c) => chip(c.slug, c.name, c.avatar)).join('')}
        </nav>
        <div class="chips__more">
          <a class="chips__explore" href="${CATEGORIES_HREF}">Explore all${icons.chevron(16)}</a>
        </div>
      </div>` : '';

    const sideRow = (slug, label, icon, count) => `
      <li>
        <a class="side-row" href="${slug ? categoryHref(slug) : '/'}" data-category="${esc(slug)}"${selected(slug)}>
          ${icon}
          <span class="side-row__name">${esc(label)}</span>
          ${count === undefined ? '' : `<span class="side-row__count">${esc(fullNumber.format(count))}</span>`}
        </a>
      </li>`;

    const aside = sidebar && data.channels.length ? `
      <aside class="catalog__side" aria-labelledby="sidebar-categories-title">
        <h2 class="block-title" id="sidebar-categories-title">Categories</h2>
        <ul class="side-list">
          ${sideRow('', 'All videos', `<span class="side-row__icon">${icons.home(16)}</span>`)}
          ${leading.map((c) => sideRow(c.slug, c.name, avatar(c.name, c.avatar, 'avatar--md'), c.count)).join('')}
        </ul>
        ${data.channels.length > CHANNEL_LIMIT ? `<a class="show-more" href="${CATEGORIES_HREF}">Show more${icons.chevron(16)}</a>` : ''}
      </aside>` : '';

    const empty = data.total === 0 && !shorts.length
      ? `<p class="empty">${filtered ? 'No videos match your search.' : 'New videos are on the way. Check back soon.'}</p>`
      : '';

    return `
      <div class="catalog${aside ? ' catalog--sidebar' : ''}" data-catalog-top>
        <div class="catalog__main">
          ${chips}
          ${empty}
          <div class="catalog__sections${busy ? ' is-busy' : ''}" aria-busy="${busy}">
            ${sections.map((section) => (section.kind === 'shorts'
              ? shelf(section.items, lockedShorts)
              : `<section class="catalog__block" aria-label="Videos"><div class="${gridClass}">${section.items.map((v) => videoCard(v)).join('')}</div></section>`)).join('')}
          </div>
          ${pager(data.page, data.pages, busy)}
        </div>
        ${aside}
      </div>`;
  }

  /** Loads and draws the catalogue into `root`; on the home page the search box and the category filter drive it. */
  function mountCatalog(ctx, root, { home = false, onReady } = {}) {
    const params = new URLSearchParams(location.search);
    const state = {
      q: home ? (params.get('q') || '').trim() : '',
      category: home ? params.get('category') || '' : '',
      page: 1,
      data: null,
      shorts: [],
      lockedShorts: 0,
      busy: false,
    };
    const sidebar = home;
    let request = 0;
    let shortsLoad = null;

    // Filtered results show the matching shorts once, on the first page.
    function shownShorts() {
      if (!state.q && !state.category) return state.shorts;
      if (state.data.page !== 1) return [];
      const categoryName = state.category ? state.data.channels.find((c) => c.slug === state.category)?.name || '' : '';
      if (state.category && !categoryName) return [];
      return matchingShorts(state.shorts, state.q, categoryName);
    }

    function render() {
      if (!state.data) return;
      root.innerHTML = catalogHtml({
        data: state.data,
        shorts: shownShorts(),
        lockedShorts: state.lockedShorts,
        category: state.category,
        sidebar,
        filtered: Boolean(state.q || state.category),
        busy: state.busy,
      });
    }

    function setBusy(busy) {
      state.busy = busy;
      root.querySelector('.catalog__sections')?.classList.toggle('is-busy', busy);
      for (const button of root.querySelectorAll('.pager__btn')) {
        if (busy) button.disabled = true;
      }
    }

    async function load() {
      const mine = ++request;
      const query = new URLSearchParams({ page: String(state.page) });
      if (state.q) query.set('q', state.q);
      if (state.category) query.set('category', state.category);
      // Lets the server tailor the home feed to what this browser has watched.
      if (home && visitorId()) query.set('vid', visitorId());
      if (state.data) setBusy(true);
      else root.innerHTML = loadingHtml;
      shortsLoad ||= ctx.api('/api/shorts', { withPass: true }).then((r) => r, () => ({ shorts: [], lockedCount: 0 }));
      try {
        const [data, shorts] = await Promise.all([ctx.api(`/api/videos?${query}`, { withPass: true }), shortsLoad]);
        if (mine !== request) return;
        state.data = data;
        state.page = data.page;
        state.shorts = shorts.shorts || [];
        state.lockedShorts = shorts.lockedCount || 0;
        state.busy = false;
        render();
        onReady?.(state.data);
      } catch (err) {
        if (mine !== request) return;
        state.data = null;
        state.busy = false;
        problem(root, err.message, load);
      }
    }

    function syncUrl(push) {
      const url = new URL(location.href);
      for (const [key, value] of [['q', state.q], ['category', state.category]]) {
        if (value) url.searchParams.set(key, value);
        else url.searchParams.delete(key);
      }
      const next = url.pathname + url.search;
      if (next === location.pathname + location.search) return;
      history[push ? 'pushState' : 'replaceState'](null, '', next);
    }

    const scrollToTop = () => root.querySelector('[data-catalog-top]')?.scrollIntoView({ block: 'start' });

    root.addEventListener('click', (event) => {
      const turn = event.target.closest('[data-turn]');
      if (turn && !turn.disabled) {
        state.page = Number(turn.dataset.turn) || 1;
        load();
        scrollToTop();
        return;
      }
      const link = home && event.target.closest('a[data-category]');
      if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (link.dataset.category === state.category) return;
      state.category = link.dataset.category;
      state.page = 1;
      syncUrl(true);
      load();
    });

    if (home) {
      ctx.onSearch = (words) => {
        if (words === state.q) return;
        state.q = words;
        state.page = 1;
        syncUrl(false);
        load();
      };
      window.addEventListener('popstate', () => {
        const now = new URLSearchParams(location.search);
        state.q = (now.get('q') || '').trim();
        state.category = now.get('category') || '';
        state.page = 1;
        if (ctx.searchInput) ctx.searchInput.value = state.q;
        load();
      });
    }

    onColumnsChange(sidebar ? BESIDE_SIDEBAR_COLUMNS : FULL_WIDTH_COLUMNS, render);
    load();
    return state;
  }

  // ---------- Home ----------

  async function homePage(ctx, main) {
    if (location.pathname.endsWith('.html')) history.replaceState(null, '', `/${location.search}`);
    const { input } = renderChrome(ctx, 'home');
    ctx.searchInput = input;
    document.title = ctx.site.name;
    const state = mountCatalog(ctx, main, { home: true, onReady: () => showTelegramPrompt(ctx.site) });
    input.value = state.q;
  }

  // ---------- Watch ----------

  function watchLayout({ article, upNext, more }) {
    return `
      <div class="watch">
        ${article}
        ${upNext ? `
          <aside class="watch__side" aria-labelledby="up-next-title">
            <h2 class="block-title" id="up-next-title">Up next</h2>
            <div class="up-next">${upNext}</div>
          </aside>` : ''}
        ${more ? `
          <section class="watch__more" aria-labelledby="more-videos-title">
            <h2 class="block-title" id="more-videos-title">More videos</h2>
            ${more}
          </section>` : ''}
      </div>`;
  }

  function renderWatch(ctx, main, { video, related, same = [], others = [] }) {
    const category = video.category;
    document.title = `${video.title} · ${ctx.site.name}`;
    const canWatch = Boolean(blogsiteHref(ctx.site.blogsiteUrl, ''));
    const upNext = (related || [...same, ...others]).slice(0, UP_NEXT_LIMIT);

    const article = `
      <article class="watch__main">
        <button class="poster" type="button" data-blogsite="${esc(blogsitePaths.video(video.tag))}" aria-label="Watch this video"${canWatch ? '' : ' disabled'}>
          ${thumb(video.thumbnail, '', { eager: true, className: 'thumb--poster', pro: video.pro })}
          <span class="poster__play">${icons.playSolid(30)}</span>
        </button>
        ${video.pro ? `<p class="pro-note">${icons.crown(14)}<span>${video.preview ? `${esc(previewLabel(video))}. The full video is for Member Pro.` : 'This video is for Member Pro.'}</span></p>` : ''}

        <h1 class="watch__title" title="${esc(video.title)}">${esc(video.title)}</h1>
        <div class="watch__stats">
          <p class="watch__meta">
            <span>${esc(formatViews(video.views, { full: true }))}</span>
            ${video.createdAt ? `<span>${esc(timeAgo(video.createdAt))}</span>` : ''}
          </p>
          ${video.description ? `
            <button class="details-btn" type="button" aria-expanded="false" aria-controls="video-description" data-details>
              Description${icons.chevron(16, ' class="details-btn__chevron"')}
            </button>` : ''}
        </div>
        ${video.description ? `<div class="description" id="video-description" hidden><p>${esc(video.description)}</p></div>` : ''}

        ${category ? `
          <a class="channel-pill" href="${categoryHref(category.slug)}">
            ${avatar(category.name, category.avatar, 'avatar--sm')}
            <span class="truncate">${esc(category.name)}</span>
          </a>` : ''}
      </article>`;

    main.innerHTML = watchLayout({
      article,
      upNext: upNext.map((item) => videoCard(item, { compact: true })).join(''),
      more: '<div data-more></div>',
    });

    const toggle = main.querySelector('[data-details]');
    toggle?.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(open));
      main.querySelector('#video-description').hidden = !open;
    });

    mountCatalog(ctx, main.querySelector('[data-more]'));
  }

  // Old links used watch.html?v=<tag>; they're rewritten in place to /r/<tag>.
  function watchTag() {
    const legacy = new URLSearchParams(location.search).get('v');
    if (legacy) {
      history.replaceState(null, '', watchHref(legacy));
      return legacy;
    }
    return pathPart(/^\/r\/([^/]+)\/?$/);
  }

  async function watchPage(ctx, main) {
    renderChrome(ctx, null);
    const tag = watchTag();
    if (!tag) {
      location.replace('/');
      return;
    }
    const load = async () => {
      main.innerHTML = loadingHtml;
      try {
        const vid = visitorId();
        const query = vid ? `?vid=${encodeURIComponent(vid)}` : '';
        renderWatch(ctx, main, await ctx.api(`/api/videos/${encodeURIComponent(tag)}${query}`, { withPass: true }));
        showTelegramPrompt(ctx.site);
      } catch (err) {
        if (err.status === 404) {
          notice(main, 'Video not found', err.message, '<a class="btn" href="/">Browse all videos</a>');
          return;
        }
        problem(main, err.message, load);
      }
    };
    load();
  }

  // ---------- Categories (/c) and one category (/c/<slug>) ----------

  async function categoriesPage(ctx, main) {
    renderChrome(ctx, null);
    document.title = `Categories · ${ctx.site.name}`;
    const load = async () => {
      main.innerHTML = loadingHtml;
      try {
        const { channels } = await ctx.api('/api/videos?page=1&pageSize=1', { withPass: true });
        main.innerHTML = `
          <section class="categories" aria-labelledby="categories-title">
            <h1 class="page-title" id="categories-title">Categories</h1>
            <p class="page-sub">${esc(fullNumber.format(channels.length))} ${channels.length === 1 ? 'category' : 'categories'}</p>
            ${channels.length ? `
              <ul class="category-grid">
                ${channels.map((c) => `
                  <li>
                    <a class="category-card" href="${categoryHref(c.slug)}">
                      ${avatar(c.name, c.avatar, 'avatar--xl')}
                      <span class="category-card__text">
                        <span class="category-card__name">${esc(c.name)}</span>
                        <span class="category-card__count">${esc(videoCount(c.count))}</span>
                      </span>
                    </a>
                  </li>`).join('')}
              </ul>` : '<p class="empty">No categories yet.</p>'}
          </section>`;
        showTelegramPrompt(ctx.site);
      } catch (err) {
        problem(main, err.message, load);
      }
    };
    load();
  }

  async function categoryPage(ctx, main, slug) {
    renderChrome(ctx, null);
    const state = { page: 1, data: null };
    let request = 0;

    function render(busy = false) {
      const { data } = state;
      const category = data.channels.find((c) => c.slug === slug);
      if (!category) {
        document.title = ctx.site.name;
        notice(main, 'Category not found', 'This category doesn’t exist or has no videos yet.', `<a class="btn" href="${CATEGORIES_HREF}">All categories</a>`);
        return;
      }
      document.title = `${category.name} · ${ctx.site.name}`;
      main.innerHTML = `
        <div class="category" data-catalog-top>
          <a class="crumb" href="${CATEGORIES_HREF}">Categories${icons.chevron(14)}</a>
          <header class="category__head">
            ${avatar(category.name, category.avatar, 'avatar--hero')}
            <div class="category__text">
              <h1 class="page-title truncate">${esc(category.name)}</h1>
              <p class="page-sub">${esc(videoCount(category.count))}</p>
            </div>
          </header>
          <div class="grid grid--full catalog__sections${busy ? ' is-busy' : ''}" aria-busy="${busy}">
            ${data.videos.map((v) => videoCard(v)).join('')}
          </div>
          ${pager(data.page, data.pages, busy)}
        </div>`;
    }

    async function load() {
      const mine = ++request;
      if (state.data) render(true);
      else main.innerHTML = loadingHtml;
      try {
        const query = new URLSearchParams({ page: String(state.page), category: slug });
        const data = await ctx.api(`/api/videos?${query}`, { withPass: true });
        if (mine !== request) return;
        state.data = data;
        state.page = data.page;
        render();
        showTelegramPrompt(ctx.site);
      } catch (err) {
        if (mine !== request) return;
        state.data = null;
        problem(main, err.message, load);
      }
    }

    main.addEventListener('click', (event) => {
      const turn = event.target.closest('[data-turn]');
      if (!turn || turn.disabled) return;
      state.page = Number(turn.dataset.turn) || 1;
      load();
      main.querySelector('[data-catalog-top]')?.scrollIntoView({ block: 'start' });
    });
    load();
  }

  // ---------- Upgrade ----------

  // A Member's Upgrade button on the blogsite lands here as /#upgrade=<token>. The captcha (via the pass) is the only
  // step; the server checks the token and names the blogsite page to return to, which turns the pass into Member Lite.
  function takeUpgradeToken() {
    const match = location.hash.match(/^#upgrade=([^&]+)/);
    if (!match) return '';
    history.replaceState(null, '', location.pathname + location.search);
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return '';
    }
  }

  async function upgradePage(ctx, main, upgrade) {
    renderChrome(ctx, null);
    document.title = `Upgrading your account · ${ctx.site.name}`;
    main.innerHTML = `
      <section class="notice">
        <h1>Upgrading your account</h1>
        <p>Complete the quick security check and you’ll go straight back to watch.</p>
        <p class="loading"><span class="spinner" aria-hidden="true"></span>Getting things ready…</p>
      </section>`;
    try {
      const { url } = await ctx.api('/api/upgrade/continue', { method: 'POST', body: { upgrade }, withPass: true });
      const target = httpUrl(url);
      if (!target) throw new Error('The way back couldn’t be found. Press Upgrade on the blog again.');
      // In the fragment, not the query, so the pass never reaches a server log, analytics or a Referer.
      location.replace(`${target}#access=${encodeURIComponent(pass.get())}`);
    } catch (err) {
      notice(main, 'Couldn’t finish the upgrade', err.message, '<a class="btn" href="/">Browse videos</a>');
    }
  }

  // ---------- Visit tracking ----------

  // Gate tokens and stream links ride at the end of the query string; they never leave the page.
  const withoutSecrets = (url) => String(url || '').replace(/[?&](?:token|endpoint|url|startapp)=[^]*$/, '');

  function trackVisit(apiUrl) {
    const connection = navigator.connection || {};
    const body = {
      path: withoutSecrets(location.pathname + location.search),
      referrer: withoutSecrets(document.referrer),
      visitorId: visitorId(),
      language: navigator.language,
      screen: `${screen.width}x${screen.height}`,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      connection: { effectiveType: connection.effectiveType, downlink: connection.downlink, rtt: connection.rtt },
    };
    // A plain string body is sent as text/plain, which needs no CORS preflight.
    fetch(`${apiUrl.replace(/\/+$/, '')}/api/visit`, { method: 'POST', body: JSON.stringify(body), keepalive: true, credentials: 'omit' }).catch(() => {});
  }

  // ---------- Boot ----------

  function route() {
    if (document.body.dataset.page === 'watch' || /^\/r\/[^/]+\/?$/.test(location.pathname)) return { page: watchPage };
    if (/^\/c\/?$/.test(location.pathname)) return { page: categoriesPage };
    const slug = pathPart(/^\/c\/([^/]+)\/?$/);
    if (slug) return { page: categoryPage, arg: slug };
    return { page: homePage };
  }

  async function boot() {
    const main = document.getElementById('main');
    let site;
    try {
      const response = await fetch('/data/site.json', { cache: 'no-cache' });
      site = await response.json();
    } catch {
      notice(main, 'Site settings missing', 'data/site.json couldn’t be loaded.');
      return;
    }
    site.name ||= 'Videos';
    if (!httpUrl(site.apiUrl)) {
      notice(main, 'Server not set', 'Set API_URL in .env, then run npm run config.');
      return;
    }

    trackVisit(site.apiUrl);
    const ctx = { site };
    ctx.api = client(ctx);

    document.addEventListener('click', (event) => {
      const target = event.target.closest('[data-blogsite]');
      if (!target || target.disabled) return;
      event.preventDefault();
      openBlogsite(ctx, target.dataset.blogsite, { signIn: target.hasAttribute('data-sign-in') });
    });

    const upgrade = takeUpgradeToken();
    if (upgrade) return upgradePage(ctx, main, upgrade);
    const { page, arg } = route();
    await page(ctx, main, arg);
  }

  boot();
})();
