import { chromium } from 'playwright-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
import 'dotenv/config';

const TIMEOUT = Number.parseInt(process.env.PLAYWRIGHT_TIMEOUT, 10);
const NAVIGATION_RETRIES = parseInt(process.env.PLAYWRIGHT_NAVIGATION_RETRIES, 10);
const NAVIGATION_RETRY_DELAY_MS = parseInt(process.env.PLAYWRIGHT_NAVIGATION_RETRY_DELAY_MS, 10);
const ENABLE_STEALTH = String(process.env.PLAYWRIGHT_STEALTH).toLowerCase() !== 'false';

let stealthConfigured = false;

function configureStealth() {
  if (!ENABLE_STEALTH || stealthConfigured) return;
  chromium.use(StealthPlugin());
  stealthConfigured = true;
  console.log('[Playwright] Stealth plugin enabled');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractErrorCode(err) {
  const msg = String(err?.message || '');
  const netMatch = msg.match(/net::([A-Z0-9_]+)/i);
  if (netMatch?.[1]) return netMatch[1].toUpperCase();
  if (/timeout/i.test(msg)) return 'TIMEOUT';
  if (err?.name && String(err.name).toLowerCase() !== 'error') return String(err.name).toUpperCase();
  return 'UNKNOWN_NAVIGATION_ERROR';
}

function cleanPlaywrightMessage(message) {
  const raw = String(message || 'Navigation failed');
  const noAnsi = raw.replace(/\u001b\[[0-9;]*m/g, '');
  return noAnsi.split('\nCall log:')[0].trim();
}

function isRetryableNavigationError(err) {
  const msg = String(err?.message || '').toUpperCase();
  return (
    msg.includes('ERR_ABORTED') ||
    msg.includes('ERR_HTTP2_PROTOCOL_ERROR') ||
    msg.includes('ERR_NETWORK_CHANGED') ||
    msg.includes('ERR_CONNECTION_RESET') ||
    msg.includes('ERR_CONNECTION_CLOSED') ||
    msg.includes('TIMEOUT')
  );
}

async function gotoWithRetries(page, targetUrl, timeout) {
  const waitStrategies = ['domcontentloaded', 'load'];
  let lastError = null;

  for (let attempt = 1; attempt <= NAVIGATION_RETRIES; attempt++) {
    const waitUntil = waitStrategies[Math.min(attempt - 1, waitStrategies.length - 1)];
    try {
      const response = await page.goto(targetUrl, { timeout, waitUntil });
      return response;
    } catch (err) {
      lastError = err;
      if (!isRetryableNavigationError(err) || attempt >= NAVIGATION_RETRIES) {
        throw err;
      }
      console.warn(`[Playwright] Retry ${attempt}/${NAVIGATION_RETRIES} for ${targetUrl}: ${cleanPlaywrightMessage(err?.message)}`);
      await sleep(NAVIGATION_RETRY_DELAY_MS * attempt);
    }
  }

  throw lastError || new Error(`Navigation failed for ${targetUrl}`);
}

function shouldTryHttpFallback(url, err) {
  const msg = String(err?.message || '').toUpperCase();
  return (
    url.startsWith('https://') && (
      msg.includes('ERR_SSL') ||
      msg.includes('CERT_') ||
      msg.includes('TLS') ||
      msg.includes('SELF_SIGNED')
    )
  );
}

function determineSslCertificateState({ finalUrl, securityDetails = null, certificateIssueDetected = false }) {
  if (certificateIssueDetected) return 'unsafe';
  if (!String(finalUrl || '').startsWith('https://')) return 'unsafe';

  if (securityDetails?.validFrom != null && securityDetails?.validTo != null) {
    const now = Math.floor(Date.now() / 1000);
    if (securityDetails.validFrom > now || securityDetails.validTo < now) {
      return 'unsafe';
    }
  }

  return 'safe';
}

function navigationError(url, err, attemptedUrls = [], preferredCode = null) {
  const extracted = extractErrorCode(err);
  const code = (extracted === 'UNKNOWN_NAVIGATION_ERROR' && preferredCode)
    ? preferredCode
    : extracted;

  return {
    __crawlError: true,
    stage: 'navigation',
    code,
    message: cleanPlaywrightMessage(err?.message || 'Navigation failed'),
    attemptedUrls,
    finalUrl: url,
    sslCertificate: shouldTryHttpFallback(url, err) ? 'unsafe' : 'safe',
  };
}

export async function initBrowser() {
  console.log('[Playwright] Launching browser...');
  configureStealth();
  const browser = await chromium.launch({
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--disable-extensions',
      '--disable-plugins',
      '--no-first-run',
      '--no-default-browser-check',
    ],
  });
  console.log('[Playwright] Browser launched');
  return browser;
}

export async function closeBrowser(browser) {
  if (browser) {
    try {
      await browser.close();
      console.log('[Playwright] Browser closed');
    } catch (err) {
      console.error(`[Playwright] Error closing browser: ${err.message}`);
    }
  }
}

export async function crawlPage(url, browser) {
  if (!browser || !browser.isConnected()) {
    throw new Error('Browser is not connected');
  }

  let page = null;
  let context = null;
  try {
    context = await browser.newContext({ ignoreHTTPSErrors: true });
    page = await context.newPage();

    await page.setExtraHTTPHeaders({
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
    });

    await page.setViewportSize({ width: 1280, height: 800 });

    let responseHeaders = {};
    let statusCode = null;
    let securityDetails = null;
    let certificateIssueDetected = false;
    const loadedUrls = new Set();

    page.on('request', (request) => {
      loadedUrls.add(request.url());
    });

    page.on('response', async (response) => {
      const reqUrl = response.url();
      if (reqUrl === url || reqUrl === url + '/') {
        try {
          responseHeaders = response.headers();
          statusCode = response.status();
          if (typeof response.securityDetails === 'function') {
            securityDetails = response.securityDetails();
          }
        } catch (e) {}
      }
    });

    let finalUrl = url;
    const attemptedUrls = [url];
    try {
      const response = await gotoWithRetries(page, url, TIMEOUT);

      if (response) {
        statusCode = response.status();
        finalUrl = page.url();
        if (Object.keys(responseHeaders).length === 0) {
          responseHeaders = response.headers();
        }
        if (typeof response.securityDetails === 'function') {
          securityDetails = response.securityDetails();
        }
      }
    } catch (err) {
      if (err.message.includes('net::ERR_') || err.message.includes('Timeout')) {
        console.warn(`[Playwright] Navigation failed for ${url}: ${err.message}`);

        if (shouldTryHttpFallback(url, err)) {
          certificateIssueDetected = true;
          const httpUrl = url.replace(/^https:\/\//i, 'http://');
          attemptedUrls.push(httpUrl);
          const primaryCode = extractErrorCode(err);
          try {
            const response = await gotoWithRetries(page, httpUrl, TIMEOUT);

            if (response) {
              statusCode = response.status();
              finalUrl = page.url();
              if (Object.keys(responseHeaders).length === 0) {
                responseHeaders = response.headers();
              }
            }
          } catch (fallbackErr) {
            console.warn(`[Playwright] HTTP fallback failed for ${httpUrl}: ${fallbackErr.message}`);
            return navigationError(url, fallbackErr, attemptedUrls, primaryCode);
          }
        } else {
          return navigationError(url, err, attemptedUrls);
        }
      } else {
        finalUrl = page.url();
      }
    }

    const sslCertificate = determineSslCertificateState({
      finalUrl,
      securityDetails,
      certificateIssueDetected,
    });

    const htmlSource = await page.content().catch(() => '');

    const scriptData = await page.evaluate(() => {
      const scripts = Array.from(document.querySelectorAll('script'));
      return {
        scriptUrls: scripts
          .filter(s => s.src)
          .map(s => s.src)
          .filter(Boolean),
        inlineScripts: scripts
          .filter(s => !s.src && s.textContent)
          .map(s => s.textContent.trim())
          .filter(s => s.length > 0),
      };
    }).catch(() => ({ scriptUrls: [], inlineScripts: [] }));

    const cookiesRaw = await page.context().cookies().catch(() => []);

    const metaTags = await page.evaluate(() => {
      const tags = {};
      document.querySelectorAll('meta[name], meta[property]').forEach(el => {
        const key = el.getAttribute('name') || el.getAttribute('property');
        const value = el.getAttribute('content');
        if (key && value) tags[key] = value;
      });
      return tags;
    }).catch(() => ({}));

    const cssClasses = await page.evaluate(() => {
      const classes = new Set();
      document.querySelectorAll('[class]').forEach(el => {
        el.className.toString().split(/\s+/).forEach(c => {
          if (c.trim()) classes.add(c.trim());
        });
      });
      return Array.from(classes);
    }).catch(() => []);

    const jsGlobals = await page.evaluate(() => {
      const globals = {};
      const interestingKeys = [
        'React', 'ReactDOM', 'Vue', '__vue__', 'angular', 'jQuery', '$',
        'Backbone', 'Ember', 'next', '__NEXT_DATA__', 'nuxt', '__nuxt',
        'svelte', 'wp', 'wc', 'Shopify', 'Webflow', 'gsap', 'THREE',
        '__gaTracker', 'ga', 'gtag', 'dataLayer', '_fbq', 'fbq',
        'Stripe', 'paypal', 'Intercom', 'HubSpotConversations', 'zE',
        'Tawk_API', 'Crisp', '__ybug_settings', 'Sentry', 'DD_RUM',
        'bootstrap', 'M', 'angular',
      ];
      for (const key of interestingKeys) {
        try {
          if (window[key] !== undefined) {
            const val = window[key];
            globals[key] = typeof val === 'object' && val?.version
              ? val.version
              : typeof val;
          }
        } catch (e) {}
      }
      return globals;
    }).catch(() => ({}));

    return {
      url,
      finalUrl,
      statusCode,
      responseHeaders,
      htmlSource,
      scriptUrls: scriptData.scriptUrls,
      inlineScripts: scriptData.inlineScripts,
      cookies: cookiesRaw,
      jsGlobals,
      metaTags,
      cssClasses,
      loadedUrls: Array.from(loadedUrls),
      sslCertificate,
    };
  } catch (err) {
    console.error(`[Playwright] Unexpected error crawling ${url}: ${err.message}`);
    return {
      __crawlError: true,
      stage: 'crawl',
      code: extractErrorCode(err),
      message: String(err?.message || 'Unexpected crawler error'),
      attemptedUrls: [url],
      finalUrl: url,
      sslCertificate: shouldTryHttpFallback(url, err) ? 'unsafe' : 'safe',
    };
  } finally {
    if (page) {
      try {
        await page.close();
      } catch (e) {}
    }
    if (context) {
      try {
        await context.close();
      } catch (e) {}
    }
  }
}
