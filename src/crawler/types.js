import { detect as detectHeaders } from '../detectors/headers.js';
import { detect as detectHtml } from '../detectors/html.js';
import { detect as detectScripts } from '../detectors/scripts.js';
import { detect as detectJsGlobals } from '../detectors/jsGlobals.js';
import { detect as detectCookies } from '../detectors/cookies.js';
import { detect as detectDns } from '../detectors/dns.js';
import { detect as detectRobots } from '../detectors/robots.js';
import { detect as detectCss } from '../detectors/css.js';

export const detectors = [
  { name: 'headers', fn: detectHeaders },
  { name: 'html', fn: detectHtml },
  { name: 'scripts', fn: detectScripts },
  { name: 'jsGlobals', fn: detectJsGlobals },
  { name: 'cookies', fn: detectCookies },
  { name: 'dns', fn: detectDns },
  { name: 'robots', fn: detectRobots },
  { name: 'css', fn: detectCss },
];

