(() => {
  'use strict';

  // Same drawing as BrandMark.tsx.
  const BRAND_MARK = '<svg class="brand-mark" aria-hidden="true" viewBox="17.5 0 67 100"><path d="M27 92V42C27 35 32 32 38 35L71 52C77 55 77 61 71 64L27 86" fill="none" stroke="currentColor" stroke-width="15.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="27" cy="9.5" r="9.5" fill="#ffbe0b"/></svg>';

  const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPES[ch]);

  async function fetchJSON(path) {
    const response = await fetch(path, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`Failed to load ${path} (${response.status})`);
    return response.json();
  }

  // An embedded player (embed=1) is only the player, and the page around it counts the visit.
  const embedded = document.documentElement.classList.contains('is-embed');

  // Gate tokens and stream links ride at the end of the query string; they never leave the page.
  const withoutSecrets = (url) => String(url || '').replace(/[?&](?:token|endpoint|url|startapp)=[^]*$/, '');

  function trackVisit(apiUrl) {
    let visitorId = '';
    try {
      visitorId = localStorage.getItem('vid') || '';
      if (!visitorId) {
        visitorId = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
        localStorage.setItem('vid', visitorId);
      }
    } catch {
      visitorId = '';
    }
    const connection = navigator.connection || {};
    const body = {
      path: withoutSecrets(location.pathname + location.search),
      referrer: withoutSecrets(document.referrer),
      visitorId,
      language: navigator.language,
      screen: `${screen.width}x${screen.height}`,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      connection: { effectiveType: connection.effectiveType, downlink: connection.downlink, rtt: connection.rtt },
    };
    // A plain string body is sent as text/plain, which needs no CORS preflight.
    fetch(`${apiUrl.replace(/\/+$/, '')}/api/visit`, { method: 'POST', body: JSON.stringify(body), keepalive: true, credentials: 'omit' }).catch(() => {});
  }

  // ---------- Ad blockers: the same checks as web/src/lib/adBlock.ts ----------

  const PROBE_URLS = ['https://quge5.com/88/tag.min.js', 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js'];
  const PROBE_TIMEOUT_MS = 6000;
  const INSTANT_REFUSAL_MS = 250;
  const RECHECK_DELAY_MS = 400;
  const CRAWLERS = /bot|crawl|spider|slurp|google-|googleother|mediapartners|facebookexternalhit|lighthouse/i;

  const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

  async function failedAfter(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    const started = performance.now();
    try {
      await fetch(url, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: controller.signal });
      return null;
    } catch {
      return controller.signal.aborted ? null : performance.now() - started;
    } finally {
      clearTimeout(timer);
    }
  }

  async function refused(url) {
    if ((await failedAfter(url)) === null) return false;
    await pause(RECHECK_DELAY_MS);
    const again = await failedAfter(url);
    return again !== null && again < INSTANT_REFUSAL_MS;
  }

  async function baitHidden() {
    const bait = document.createElement('div');
    bait.className = 'adsbox ad-banner ad-placement textads banner-ads pub_300x250';
    bait.setAttribute('aria-hidden', 'true');
    bait.style.cssText = 'position:absolute;left:-9999px;top:-9999px;width:300px;height:10px;';
    bait.innerHTML = '&nbsp;';
    document.body.append(bait);
    await pause(300);
    const style = getComputedStyle(bait);
    const hidden = bait.offsetHeight === 0 || style.display === 'none' || style.visibility === 'hidden';
    bait.remove();
    return hidden;
  }

  async function adsBlocked() {
    if (CRAWLERS.test(navigator.userAgent) || !(await window.LedgerWithAds)) return false;
    const [hidden, ...refusals] = await Promise.all([baitHidden(), ...PROBE_URLS.map(refused)]);
    return hidden || (refusals.some(Boolean) && navigator.onLine);
  }

  const blockedView = (name) => `
    <section class="player-hero">
      <div class="player-frame player-frame--empty">
        <div class="player-start player-blocked" role="alert">
          <h1>Ad blocker detected</h1>
          <p>Ads keep ${esc(name)} free. Turn off your ad blocker here, or any VPN or DNS app that blocks ads, then reload.</p>
          <div class="player-blocked__actions">
            <button class="btn btn--solid" type="button" data-reload>Reload</button>
            <a class="btn" href="profile/">Go ad-free</a>
          </div>
          <p>Already Pro? <a href="signin/">Sign in</a></p>
        </div>
      </div>
    </section>`;

  async function init() {
    const main = document.getElementById('main');
    try {
      const site = await fetchJSON('data/site.json');
      if (!embedded && /^https?:\/\//.test(site.apiUrl || '')) trackVisit(site.apiUrl);
      document.getElementById('site-header').innerHTML = `<a class="brand" href="./">${BRAND_MARK}<span>${esc(site.name)}</span></a>`;
      if (await adsBlocked()) {
        main.innerHTML = blockedView(site.name);
        main.querySelector('[data-reload]').addEventListener('click', () => location.reload());
        return;
      }
      const view = await window.LedgerPlayer({ esc, fetchJSON });
      main.innerHTML = view.html;
      view.mount?.(main);
      document.title = `${view.title} | ${site.name}`;
    } catch (error) {
      main.innerHTML = '<p class="loading" role="alert">The player couldn’t be loaded. Reload the page to try again.</p>';
      console.error(error);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
