const SETUP = {
  TELEGRAM_BOT_TOKEN: 'PASTE_TELEGRAM_BOT_TOKEN',
  TELEGRAM_CHAT_ID: 'PASTE_TELEGRAM_CHAT_ID',
  RUN_EVERY_MINUTES: 5, // allowed: 1, 5, 10, 15, 30
};

// The local builder replaces this one declaration with validated data.
const PERSONAL_FILTER = null;
const CONFIG = {
  SEARCH_URLS: [
    'https://www.onlinejobs.ph/jobseekers/jobsearch?jobkeyword=go+high+level&skill_tags=&gig=on&partTime=on&fullTime=on&isFromJobsearchForm=1',
    'https://www.onlinejobs.ph/jobseekers/jobsearch?jobkeyword=ghl&skill_tags=&gig=on&partTime=on&fullTime=on&isFromJobsearchForm=1',
    'https://www.onlinejobs.ph/jobseekers/jobsearch?jobkeyword=gohighlevel&skill_tags=&gig=on&partTime=on&fullTime=on&isFromJobsearchForm=1',
    'https://www.onlinejobs.ph/jobseekers/jobsearch?jobkeyword=highlevel&skill_tags=&gig=on&partTime=on&fullTime=on&isFromJobsearchForm=1',
  ],
  MAX_RESULTS_PER_SEARCH: 30,
  DETAIL_FETCH_BATCH_SIZE: 15,
  MONTH_HOURS: 160,
  WEEKS_PER_MONTH: 52 / 12,
  MIN_USD_PER_HOUR: 6,
  TELEGRAM_MIN_GROUP_INTERVAL_MS: 3200,
  SEARCH_SLEEP_MS_MIN: 800,
  SEARCH_SLEEP_MS_MAX: 1500,
  DETAIL_SLEEP_MS_MIN: 400,
  DETAIL_SLEEP_MS_MAX: 1000,
  REQUIRED_KEYWORD_PATTERNS: [
    /\bghl\b/i,
    /\bgohighlevel\b/i,
    /\bhighlevel\b/i,
    /\bgo\s+high\s+level\b/i,
  ],
  TELEGRAM_MAX_TEXT_LENGTH: 4000,
  RECENT_SENT_IDS_LIMIT: 400,
  MAX_PENDING: 300,
  MAX_RUN_MS: 270000,
};

const FX_TO_USD = {
  USD: 1.0,
  PHP: 1.0 / 58.435,
  AUD: 0.7125,
  EUR: 1.1547,
  GBP: 1.29,
  CAD: 0.74,
  NZD: 0.66,
  SGD: 0.74,
};

const USD_TO_PHP = 1 / FX_TO_USD.PHP;
const BASE_URL = 'https://www.onlinejobs.ph';

if (PERSONAL_FILTER) {
  CONFIG.SEARCH_URLS = PERSONAL_FILTER.any.map(term =>
    BASE_URL + '/jobseekers/jobsearch?jobkeyword=' + encodeURIComponent(term) +
    '&skill_tags=&gig=on&partTime=on&fullTime=on&isFromJobsearchForm=1');
}

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Connection': 'keep-alive',
};

const STOP_HEADINGS = new Set([
  'TYPE OF WORK',
  'WAGE / SALARY',
  'HOURS PER WEEK',
  'DATE UPDATED',
  'JOB OVERVIEW',
  'SKILL REQUIREMENT',
  'VIEW OTHER JOB POSTS FROM:',
  'VIEW OTHER JOB POSTS FROM',
  'SHARE THIS POST',
  'WHY IS THIS BLURRED?',
  'REPORT',
]);

const APPLY_TEXT_PATTERNS = [
  /\bapply for this job\b/i,
  /\bplease\s+login\s+or\s+register\s+as\s+jobseeker\s+to\s+apply\b/i,
  /\bapply now\b/i,
  /\bapply here\b/i,
];

const POSTED_ON_REGEX = /Posted on\s+(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})/i;
const RANGE_REGEX = /(\d[\d,]*(?:\.\d+)?)\s*(?:[$₱€£]|USD|PHP|AUD|CAD)?\s*(?:[-–—]|\bto\b)\s*(?:[$₱€£]|USD|PHP|AUD|CAD)?\s*(\d[\d,]*(?:\.\d+)?)/i;
const NO_RATE_REGEX = /\b(?:tbd|n\/?a|negotiable|commission|dependent on experience|dependent on ability|base off experience|based on experience|performance bonuses?)\b/i;

const CURRENCY_PATTERNS = [
  ['PHP', /\b(?:php|peso|pesos)\b|₱/i],
  ['AUD', /\b(?:aud|australian dollars?)\b|a\$/i],
  ['EUR', /\b(?:eur|euro|euros)\b|€/i],
  ['GBP', /\b(?:gbp|pounds?|sterling)\b|£/i],
  ['CAD', /\b(?:cad|canadian dollars?)\b|c\$/i],
  ['NZD', /\b(?:nzd|new zealand dollars?)\b|nz\$/i],
  ['SGD', /\b(?:sgd|singapore dollars?)\b|s\$/i],
  ['USD', /\b(?:usd|us\$|dollars?)\b|\$/i],
];

const HOURLY_UNIT_REGEX = /(?:\/\s*(?:hour|hr|hrs)\b)|(?:\b(?:per|an?|each)\s+(?:hour|hr|hrs)\b)|(?:\b(?:hourly|hour|hr|hrs)\b)/i;
const MONTHLY_UNIT_REGEX = /(?:\/\s*(?:month|mo)\b)|(?:\b(?:per|an?|each)\s+(?:month|mo)\b)|(?:\b(?:monthly|month|mo)\b)|(?:\bp\/?m\b)/i;

function setup() {
  _validateSetup_();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) throw new Error('Monitor busy. Retry setup later.');
  try {
    const props = PropertiesService.getScriptProperties();
    const cfg = _checkDestination_();
    const botId = _verifyTelegramAuth_(cfg);
    const old = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'runMonitor');
    const interval = String(SETUP.RUN_EVERY_MINUTES);
    const previous = props.getProperty('OLJ_INTERVAL');
    const replace = !old.length || previous !== interval;
    // Snapshot existing listings only on first setup. Never replay old jobs on repair.
    const checkpoints = _loadCheckpoints_();
    const baseline = {};
    for (const url of CONFIG.SEARCH_URLS) {
      const keyword = _getKeywordFromUrl_(url);
      if (!checkpoints[keyword]) {
        const rows = _readSearch_(url);
        baseline[keyword] = _advanceCheckpoint_(null, rows);
      }
    }
    const created = replace
      ? ScriptApp.newTrigger('runMonitor').timeBased().everyMinutes(SETUP.RUN_EVERY_MINUTES).create()
      : null;
    try {
      if (Object.keys(baseline).length) _saveCheckpoints_(Object.assign(checkpoints, baseline));
      props.setProperties({OLJ_INTERVAL: interval, OLJ_DESTINATION: cfg.chatId, OLJ_BOT_ID: botId});
    } catch (err) {
      if (created) ScriptApp.deleteTrigger(created);
      throw err;
    }
    // Keep unrelated triggers and a working schedule until replacement succeeds.
    old.slice(replace ? 0 : 1).forEach(t => ScriptApp.deleteTrigger(t));
    _recordRunHeartbeat_('SETUP_COMPLETED');
  } finally {
    lock.releaseLock();
  }
}

function runMonitor() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) {
    Logger.log('Another run is already in progress. Skipping.');
    return;
  }

  try {
    _recordRunHeartbeat_('START');
    Logger.log('runMonitor fired at: ' + new Date().toISOString());
    const result = _runMonitorCore_();
    _recordRunHeartbeat_(result.waiting ? 'PENDING' : 'SUCCESS');
  } catch (err) {
    _recordRunHeartbeat_('ERROR', String(err));
    throw err;
  } finally {
    lock.releaseLock();
  }
}

function testTelegram() {
  const cfg = _checkDestination_();
  _verifyTelegramAuth_(cfg);
  const ok = _sendTelegramMessage_('✅ Telegram test from OLJ monitor.', cfg);
  Logger.log(ok > 0 ? 'Telegram test sent.' : 'Telegram test failed.');
}

function showRunMonitorScheduleStatus() {
  const props = PropertiesService.getScriptProperties();
  const tz = Session.getScriptTimeZone() || 'Asia/Manila';

  const lastStatus = props.getProperty('RUNMONITOR_LAST_STATUS') || 'N/A';
  const lastRunLocal = props.getProperty('RUNMONITOR_LAST_RUN_LOCAL') || 'N/A';
  const expectedNextLocal = props.getProperty('RUNMONITOR_EXPECTED_NEXT_LOCAL') || 'N/A';
  const lastError = props.getProperty('RUNMONITOR_LAST_ERROR') || '';

  Logger.log('runMonitor status: ' + lastStatus);
  Logger.log('Last actual run: ' + lastRunLocal + ' (' + tz + ')');
  Logger.log('Expected next run: ' + expectedNextLocal + ' (' + tz + ')');

  if (lastError) {
    Logger.log('Last error: ' + lastError);
  }
}

function _readSearch_(url) {
  const html = _fetchTextWithRetries_(url);
  const rows = _extractSearchJobLinks_(html, url, CONFIG.MAX_RESULTS_PER_SEARCH);
  if (!rows.length && !/\b(?:no (?:jobs|results) found|0 job listings)\b/i.test(_htmlToText_(html))) {
    throw new Error('Unexpected search page. Check source access and listing format.');
  }
  if (rows.length === CONFIG.MAX_RESULTS_PER_SEARCH) Logger.log('Search result limit reached.');
  _sleepRandom_(CONFIG.SEARCH_SLEEP_MS_MIN, CONFIG.SEARCH_SLEEP_MS_MAX);
  return rows;
}

function _advanceCheckpoint_(previous, rows) {
  const next = _computeLatestSignature_(rows);
  // Never backfill the initial page or an existing installation's old watermark.
  next.baseline = previous ? (previous.baseline ?? previous.latest_posted_on) : next.latest_posted_on;
  if (previous && previous.latest_posted_on >= next.latest_posted_on) {
    if (previous.latest_posted_on > next.latest_posted_on) {
      next.latest_posted_on = previous.latest_posted_on;
      next.latest_job_ids = previous.latest_job_ids;
    } else {
      next.latest_job_ids = Array.from(new Set(previous.latest_job_ids.concat(next.latest_job_ids)));
    }
  }
  const seen = new Set(previous ? (previous.seen_ids || previous.undated_ids || []) : []);
  for (const row of rows) seen.add(row.job_id);
  next.seen_ids = Array.from(seen).slice(-90);
  // Bound tied timestamps too. Each search can return at most 30 IDs per page.
  next.latest_job_ids = next.latest_job_ids.slice(-CONFIG.MAX_RESULTS_PER_SEARCH);
  return next;
}

function _jobKey_(id) {
  return 'OLJ_JOB_' + id;
}

function _saveJob_(item) {
  PropertiesService.getScriptProperties().setProperty(_jobKey_(item.job_id), JSON.stringify(item));
}

function _readPending_(props, recent) {
  const jobs = {};
  const stored = props.getProperties();
  for (const key of Object.keys(stored)) {
    if (!/^OLJ_JOB_\d+$/.test(key)) continue;
    const item = JSON.parse(stored[key]);
    if (key !== _jobKey_(item.job_id) || !_jobUrl_(item.job_url) || _extractJobId_(item.job_url) !== item.job_id) {
      throw new Error('Invalid pending job. Review saved monitor state.');
    }
    if (recent.has(item.job_id)) props.deleteProperty(key);
    else jobs[item.job_id] = item;
  }
  return jobs;
}

function _runMonitorCore_() {
  _validateSetup_();
  _checkDestination_();
  const started = Date.now();
  const props = PropertiesService.getScriptProperties();
  const checkpoints = _loadCheckpoints_();
  const recent = new Set(_loadRecentSentJobIds_());
  const pending = _readPending_(props, recent);
  const fresh = {};
  let searchFailed = false;
  for (const url of CONFIG.SEARCH_URLS) {
    if (Date.now() - started >= CONFIG.MAX_RUN_MS) {
      searchFailed = true;
      break;
    }
    const keyword = _getKeywordFromUrl_(url);
    let found;
    try {
      found = _readSearch_(url);
    } catch (err) {
      searchFailed = true;
      Logger.log('Search unavailable: ' + keyword + '. Kept its checkpoint.');
      continue;
    }
    const old = checkpoints[keyword];
    for (const row of found) {
      const id = row.job_id;
      if (pending[id] || recent.has(id) || !_rowIsNewerThanCheckpoint_(row, old)) continue;
      if (!fresh[id]) {
        fresh[id] = {job_id: id, job_url: row.job_url, posted_on: row.posted_on};
      } else {
        fresh[id].job_url = _chooseBetterUrl_(fresh[id].job_url, row.job_url);
        if (!fresh[id].posted_on) fresh[id].posted_on = row.posted_on;
      }
    }
    checkpoints[keyword] = _advanceCheckpoint_(old, found);
    Logger.log("Search '" + keyword + "': " + found.length + ' found');
  }

  // Persist work before moving the watermark. A job may vanish from the next page.
  const capacity = CONFIG.MAX_PENDING - Object.keys(pending).length;
  const added = Object.values(fresh);
  const overflow = added.length > capacity;
  const updates = {};
  for (const item of added.slice(0, Math.max(0, capacity))) {
    pending[item.job_id] = item;
    updates[_jobKey_(item.job_id)] = JSON.stringify(item);
  }
  if (Object.keys(updates).length) props.setProperties(updates);
  if (!overflow) _saveCheckpoints_(checkpoints);
  const items = Object.values(pending).filter(item => {
    if (item.sending) {
      Logger.log('Delivery needs review for job ' + item.job_id + ', part ' + (1 + (item.part || 0)));
      return false;
    }
    return !item.retryAt || item.retryAt <= Date.now();
  });
  if (Number(props.getProperty('OLJ_RETRY_AFTER')) > Date.now()) return {rows_notified: 0, waiting: true};
  const detailMap = _fetchJobDetailsMap_(items, started);

  const rows = [];
  let skippedNoDetail = 0;
  let skippedNoKeyword = 0;
  let skippedNoApply = 0;
  let skippedLowKnownPay = 0;

  items.forEach(item => {
    const detail = detailMap[item.job_id];

    if (!detail) {
      skippedNoDetail++;
      item.failures = (item.failures || 0) + 1;
      // Retry once on the next run, then back off to at most one attempt per hour.
      if (item.failures > 1) {
        item.retryAt = Date.now() + Math.min(60, 5 * Math.pow(2, item.failures - 2)) * 60000;
      }
      _saveJob_(item);
      Logger.log('Pending detail retry: ' + item.job_id);
      return;
    }

    if (item.part && (!detail.has_keyword_signal || !detail.has_apply_signal)) {
      item.sending = 'content changed';
      _saveJob_(item);
      return;
    }
    if (!detail.has_keyword_signal) {
      skippedNoKeyword++;
      props.deleteProperty(_jobKey_(item.job_id));
      Logger.log('Skipped no overview keyword match: ' + item.job_url);
      return;
    }

    if (!detail.has_apply_signal) {
      skippedNoApply++;
      props.deleteProperty(_jobKey_(item.job_id));
      Logger.log('Skipped no apply signal: ' + item.job_url);
      return;
    }

    const comp = _parseCompensation_(detail.wage_salary);
    const knownUsdPerHourHigh = _computeKnownHighUsdPerHour_(comp);

    const payPasses = PERSONAL_FILTER ? _matchesPersonalPay_(comp, PERSONAL_FILTER)
      : comp.is_unknown || knownUsdPerHourHigh == null || knownUsdPerHourHigh >= CONFIG.MIN_USD_PER_HOUR;
    if (!payPasses) {
      skippedLowKnownPay++;
      if (item.part) {
        item.sending = 'content changed';
        _saveJob_(item);
      } else {
        props.deleteProperty(_jobKey_(item.job_id));
      }
      Logger.log(
        'Skipped by pay filter: ' +
        item.job_url +
        ' | raw wage=' + (detail.wage_salary || 'N/A') +
        ' | usd/hour high=' + knownUsdPerHourHigh
      );
      return;
    }

    rows.push({
      job_id: item.job_id,
      job_url: item.job_url,
      job_title: detail.job_title,
      type_of_work: detail.type_of_work,
      wage_salary: detail.wage_salary,
      hours_per_week: detail.hours_per_week,
      compensation: comp,
      posted_on: item.posted_on || '',
      job_overview: detail.job_overview,
    });
  });

  Logger.log(
    'Passed filters: ' + rows.length +
    ' | skipped no detail: ' + skippedNoDetail +
    ' | skipped no overview keyword: ' + skippedNoKeyword +
    ' | skipped no apply: ' + skippedNoApply +
    ' | skipped known low pay: ' + skippedLowKnownPay
  );

  rows.sort((a, b) => {
    const aPosted = a.posted_on || '';
    const bPosted = b.posted_on || '';

    if (aPosted < bPosted) return -1;
    if (aPosted > bPosted) return 1;

    return (a.job_title || '').localeCompare(b.job_title || '');
  });

  const sent = _notifyNewJobs_(rows, pending, started);
  if (overflow) throw new Error('Pending queue full. Search checkpoints held.');
  if (searchFailed) throw new Error('One or more searches failed. See execution log.');
  const held = Object.values(pending).filter(item => item.sending);
  if (held.length) Logger.log('Held deliveries: ' + held.length);

  Logger.log(
    'Done. Rows notified: ' +
    sent +
    '. Time: ' +
    ((Date.now() - started) / 1000).toFixed(2) +
    's'
  );

  return {
    rows_notified: sent,
    waiting: held.length > 0 || items.length < Object.keys(pending).length || skippedNoDetail > 0 || sent < rows.length,
    unique_checked: items.length,
    skipped_no_detail: skippedNoDetail,
    skipped_no_keyword: skippedNoKeyword,
    skipped_no_apply: skippedNoApply,
    skipped_low_known_pay: skippedLowKnownPay,
  };
}

function _validateSetup_() {
  const allowed = [1, 5, 10, 15, 30];

  if (!allowed.includes(SETUP.RUN_EVERY_MINUTES)) {
    throw new Error('RUN_EVERY_MINUTES must be one of: ' + allowed.join(', '));
  }

  const token = _setting_('TELEGRAM_BOT_TOKEN');
  const chatId = _setting_('TELEGRAM_CHAT_ID');
  if (!token) {
    throw new Error('Paste your Telegram bot token first.');
  }

  if (!chatId) {
    throw new Error('Paste your Telegram chat ID first.');
  }
  return {token: token, chatId: chatId};
}

function _setting_(key) {
  const configured = String(SETUP[key] || '').trim();
  if (configured && !/^(PASTE_|REPLACE_)/.test(configured)) return configured;
  if (typeof PropertiesService === 'undefined') return '';
  return String(PropertiesService.getScriptProperties().getProperty(key) || '').trim();
}

function _checkDestination_() {
  const cfg = _getTelegramConfig_();
  const target = PropertiesService.getScriptProperties().getProperty('OLJ_DESTINATION');
  if (target && target !== cfg.chatId) {
    throw new Error('Destination changed. Review pending alerts before switching chats.');
  }
  return cfg;
}

function _getTelegramConfig_() {
  return _validateSetup_();
}

function _verifyTelegramAuth_(cfg) {
  function get(method, query) {
    let response;
    try {
      response = UrlFetchApp.fetch('https://api.telegram.org/bot' + cfg.token + '/' + method + query, {
        muteHttpExceptions: true, followRedirects: false,
      });
    } catch (err) {
      throw new Error('Telegram verification unavailable.');
    }
    const code = response.getResponseCode();
    if (code !== 200) throw new Error('Telegram verification failed: ' + code);
    let body;
    try { body = JSON.parse(response.getContentText()); } catch (err) {}
    if (!body || !body.ok || !body.result) throw new Error('Invalid Telegram verification response.');
    return body.result;
  }
  const me = get('getMe', '');
  if (!me.is_bot || !me.id) throw new Error('Invalid bot identity.');
  const bound = PropertiesService.getScriptProperties().getProperty('OLJ_BOT_ID');
  if (bound && bound !== String(me.id)) throw new Error('Bot identity changed. Delivery blocked.');
  const query = '?chat_id=' + encodeURIComponent(cfg.chatId);
  const chat = get('getChat', query);
  if (PERSONAL_FILTER && (chat.type !== 'group' || chat.username || String(chat.id) !== cfg.chatId)) {
    throw new Error('Expected the verified private group.');
  }
  if (chat.type === 'private') return String(me.id);
  const member = get('getChatMember', query + '&user_id=' + me.id);
  const admin = member.status === 'administrator' || member.status === 'creator';
  const allowed = chat.type === 'channel'
    ? admin && !!member.can_post_messages
    : admin || (member.status === 'member' && (!chat.permissions || chat.permissions.can_send_messages))
      || (member.status === 'restricted' && member.is_member && member.can_send_messages);
  if (!allowed) throw new Error('Bot cannot post to this destination.');
  return String(me.id);
}

function _recordRunHeartbeat_(status, errorMessage) {
  const props = PropertiesService.getScriptProperties();
  const tz = Session.getScriptTimeZone() || 'Asia/Manila';
  const now = new Date();

  props.setProperty('RUNMONITOR_LAST_STATUS', String(status || 'UNKNOWN'));
  props.setProperty('RUNMONITOR_LAST_RUN_ISO', now.toISOString());
  props.setProperty(
    'RUNMONITOR_LAST_RUN_LOCAL',
    Utilities.formatDate(now, tz, 'yyyy-MM-dd HH:mm:ss')
  );

  if (errorMessage) {
    props.setProperty('RUNMONITOR_LAST_ERROR', String(errorMessage));
  } else {
    props.deleteProperty('RUNMONITOR_LAST_ERROR');
  }

  const expectedNext = new Date(now.getTime() + SETUP.RUN_EVERY_MINUTES * 60 * 1000);
  props.setProperty('RUNMONITOR_EXPECTED_NEXT_ISO', expectedNext.toISOString());
  props.setProperty(
    'RUNMONITOR_EXPECTED_NEXT_LOCAL',
    Utilities.formatDate(expectedNext, tz, 'yyyy-MM-dd HH:mm:ss')
  );
}

function _loadCheckpoints_() {
  const raw = PropertiesService.getScriptProperties().getProperty('CHECKPOINTS_JSON');
  if (!raw) return {};
  let obj;
  try { obj = JSON.parse(raw); } catch (err) {}
  if (!obj || Array.isArray(obj) || typeof obj !== 'object' ||
      !Object.values(obj).every(c => c && typeof c.latest_posted_on === 'string' && Array.isArray(c.latest_job_ids))) {
    throw new Error('Invalid checkpoints. Stopped to prevent replay.');
  }
  return obj;
}

function _saveCheckpoints_(obj) {
  PropertiesService.getScriptProperties().setProperty(
    'CHECKPOINTS_JSON',
    JSON.stringify(obj)
  );
}

function _loadRecentSentJobIds_() {
  const raw = PropertiesService.getScriptProperties().getProperty('RECENT_SENT_JOB_IDS_JSON');
  if (!raw) return [];

  let arr;
  try { arr = JSON.parse(raw); } catch (err) {}
  if (!Array.isArray(arr) || !arr.every(id => /^\d+$/.test(String(id)))) {
    throw new Error('Invalid recent job history. Stopped to prevent replay.');
  }
  return arr.map(String);
}

function _saveRecentSentJobIds_(jobIds) {
  const cleaned = Array.from(new Set((jobIds || []).map(String).filter(Boolean)));
  const trimmed = cleaned.slice(-CONFIG.RECENT_SENT_IDS_LIMIT);

  PropertiesService.getScriptProperties().setProperty(
    'RECENT_SENT_JOB_IDS_JSON',
    JSON.stringify(trimmed)
  );
}

function _appendRecentSentJobIds_(jobIds) {
  const existing = _loadRecentSentJobIds_();
  const merged = existing.concat((jobIds || []).map(String));
  _saveRecentSentJobIds_(merged);
}

function _getKeywordFromUrl_(url) {
  const match = url.match(/[?&]jobkeyword=([^&]+)/i);
  return match ? decodeURIComponent(match[1].replace(/\+/g, ' ')).trim() : '';
}

function _extractJobId_(jobUrl) {
  const cleaned = String(jobUrl).replace(/\/+$/, '');
  const last = cleaned.split('/').pop();
  const match = last.match(/(\d+)$/);
  return match ? match[1] : last;
}

function _isSlugUrl_(jobUrl) {
  const cleaned = String(jobUrl).replace(/\/+$/, '');
  const last = cleaned.split('/').pop();
  return !/^\d+$/.test(last);
}

function _chooseBetterUrl_(existingUrl, newUrl) {
  return _isSlugUrl_(newUrl) && !_isSlugUrl_(existingUrl) ? newUrl : existingUrl;
}

function _jobUrl_(href) {
  const path = String(href || '').split(/[?#]/)[0].replace(/^https?:\/\/(?:www\.)?onlinejobs\.ph\//i, '/');
  if (!/^\/jobseekers\/job\/(?:[^\/\\<>"'\s]+-)?\d+\/?$/.test(path) || path.length > 700) return '';
  return BASE_URL + path.replace(/\/$/, '');
}

function _sleepRandom_(minMs, maxMs) {
  const ms = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  Utilities.sleep(ms);
}

function _fetchTextWithRetries_(url) {
  let lastError = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = UrlFetchApp.fetch(url, {
        method: 'get',
        headers: HEADERS,
        followRedirects: true,
        muteHttpExceptions: true,
      });

      const code = response.getResponseCode();
      if (code >= 200 && code < 300) {
        return response.getContentText();
      }

      lastError = new Error('HTTP ' + code + ' for ' + url);
      if (code < 500) break;
    } catch (err) {
      lastError = err;
    }

    Utilities.sleep(1000 * (attempt + 1));
  }

  throw lastError || new Error('Failed to fetch: ' + url);
}

function _htmlToText_(html) {
  let text = String(html || '');

  text = text.replace(/<script[\s\S]*?<\/script>/gi, ' ');
  text = text.replace(/<style[\s\S]*?<\/style>/gi, ' ');
  text = text.replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ');

  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<\/(p|div|li|ul|ol|h1|h2|h3|h4|h5|h6|section|article|tr|td|th)>/gi, '\n');

  text = text.replace(/<[^>]+>/g, ' ');
  text = _decodeHtmlEntities_(text);
  text = text.replace(/\r/g, '\n');
  text = text.replace(/\n[ \t]+/g, '\n');
  text = text.replace(/[ \t]+\n/g, '\n');
  text = text.replace(/\n{3,}/g, '\n\n');
  text = text.replace(/[ \t]{2,}/g, ' ');

  return text.trim();
}

function _decodeCodePoint_(code) {
  return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
    ? String.fromCodePoint(code) : '\uFFFD';
}

function _decodeHtmlEntities_(text) {
  const map = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&nbsp;': ' ',
    '&ndash;': '-',
    '&mdash;': '-',
    '&rsquo;': "'",
    '&lsquo;': "'",
    '&ldquo;': '"',
    '&rdquo;': '"',
    '&hellip;': '...',
  };

  let out = text;
  Object.keys(map).forEach(key => {
    out = out.split(key).join(map[key]);
  });

  out = out.replace(/&#(\d+);/g, function (_, dec) {
    return _decodeCodePoint_(Number(dec));
  });

  out = out.replace(/&#x([0-9a-f]+);/gi, function (_, hex) {
    return _decodeCodePoint_(parseInt(hex, 16));
  });

  return out;
}

function _extractPostedOn_(text) {
  const match = String(text || '').match(POSTED_ON_REGEX);
  return match ? match[1].trim().replace(/\s+/g, ' ') : '';
}

function _extractSearchJobLinks_(html, searchUrl, limit) {
  const jobs = new Map();
  const source = String(html).replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  const links = /<a\b[^>]*?\shref\s*=\s*["']([^"']*\/jobseekers\/job\/[^"']+)["'][^>]*>/gi;
  let match;
  let previous;
  // End each listing at the next job anchor, even when the next link is invalid.
  function finish(end) {
    if (!previous) return;
    const url = previous.url;
    const id = _extractJobId_(url);
    const fragment = source.slice(previous.start, end).split(/<\/(?:article|li|tr)\s*>/i)[0];
    const stamp = _extractPostedOn_(_htmlToText_(fragment));
    const job = jobs.get(id);
    if (job) {
      job.job_url = _chooseBetterUrl_(job.job_url, url);
      if (!job.posted_on) job.posted_on = stamp;
    } else if (jobs.size < limit) {
      jobs.set(id, {job_id: id, job_url: url, posted_on: stamp,
        search_url: searchUrl, search_keyword: _getKeywordFromUrl_(searchUrl)});
    }
  }
  while ((match = links.exec(source)) !== null) {
    finish(match.index);
    const url = _jobUrl_(match[1]);
    previous = url ? {start: links.lastIndex, url: url} : null;
  }
  finish(source.length);
  return Array.from(jobs.values());
}

function _splitLines_(text) {
  return String(text || '')
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean);
}

function _extractSection_(lines, heading) {
  const headingUpper = String(heading).toUpperCase();
  let startIdx = -1;

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].toUpperCase() === headingUpper) {
      startIdx = i;
      break;
    }
  }

  if (startIdx === -1) return '';

  const collected = [];
  for (let i = startIdx + 1; i < lines.length; i++) {
    const lineUpper = lines[i].toUpperCase();

    if (lineUpper === headingUpper) continue;
    if (STOP_HEADINGS.has(lineUpper)) break;

    collected.push(lines[i]);
  }

  return collected.join('\n').trim();
}

function _cleanOverview_(text) {
  return _splitLines_(text)
    .filter(line => line.toUpperCase() !== 'JOB OVERVIEW')
    .join('\n')
    .trim();
}

function _hasRequiredKeyword_(text) {
  const source = _normalizeSpace_(String(text || ''));
  for (let i = 0; i < CONFIG.REQUIRED_KEYWORD_PATTERNS.length; i++) {
    if (CONFIG.REQUIRED_KEYWORD_PATTERNS[i].test(source)) {
      return true;
    }
  }
  return false;
}

function _termPattern_(term) {
  // Treat input as text, including C++, brackets and other regex punctuation.
  const literal = term.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
  return new RegExp('(?:^|[^\\p{L}\\p{N}_])(' + literal + ')(?![\\p{L}\\p{N}_])', 'iu');
}

function _matchesPersonalJob_(title, overview, type, filter) {
  const fields = filter.scope === 'overview' ? [overview] : [title, overview];
  const normalized = fields.map(_normalizeSpace_);
  function contains(term) {
    const phrase = _termPattern_(term);
    return normalized.some(field => phrase.test(field));
  }
  const work = _normalizeSpace_(type).toLowerCase().replace(/[\s-]+/g, '-');
  return (!filter.types.length || filter.types.includes(work)) &&
    filter.any.some(contains) && filter.require.every(contains) && !filter.exclude.some(contains);
}

function _matchesPersonalPay_(comp, filter) {
  if (comp.is_unknown || comp.inferred) return filter.includeUnknown;
  const amount = filter.range === 'lower' ? comp.value_low : comp.value_high;
  const hours = comp.period === 'monthly' ? CONFIG.MONTH_HOURS : 1;
  return amount * FX_TO_USD[comp.currency] / hours >= filter.minimum;
}

function _parseJobDetail_(html, jobUrl) {
  const titleMatch = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const title = titleMatch ? _htmlToText_(titleMatch[1]) : '';

  const plainText = _htmlToText_(html);
  const lines = _splitLines_(plainText);

  const typeOfWork = _extractSection_(lines, 'TYPE OF WORK');
  const wageSalary = _extractSection_(lines, 'WAGE / SALARY');
  const hoursPerWeek = _extractSection_(lines, 'HOURS PER WEEK');
  const jobOverview = _cleanOverview_(_extractSection_(lines, 'JOB OVERVIEW'));

  if (!title || !jobOverview) return null;
  const applySignal = !/\b(?:no longer accepting applications|applications? (?:are )?closed|job (?:is )?closed)\b/i.test(plainText) &&
    (APPLY_TEXT_PATTERNS.some(rx => rx.test(plainText)) ||
      /<(?:a|button)\b[^>]*>\s*apply\s*<\//i.test(html));

  const keywordSignal = PERSONAL_FILTER
    ? _matchesPersonalJob_(title, jobOverview, typeOfWork.split('\n')[0], PERSONAL_FILTER)
    : _hasRequiredKeyword_(jobOverview);

  return {
    job_id: _extractJobId_(jobUrl),
    job_url: jobUrl,
    job_title: title || (lines[0] || ''),
    type_of_work: typeOfWork ? typeOfWork.split('\n')[0].trim() : '',
    wage_salary: wageSalary ? wageSalary.split('\n')[0].trim() : '',
    hours_per_week: hoursPerWeek ? hoursPerWeek.split('\n')[0].trim() : '',
    job_overview: jobOverview,
    has_apply_signal: applySignal,
    has_keyword_signal: keywordSignal,
  };
}

function _fetchJobDetailsMap_(items, started) {
  const out = {};

  for (let i = 0; i < items.length; i += CONFIG.DETAIL_FETCH_BATCH_SIZE) {
    if (Date.now() - started >= CONFIG.MAX_RUN_MS) break;
    const batch = items.slice(i, i + CONFIG.DETAIL_FETCH_BATCH_SIZE);

    _sleepRandom_(CONFIG.DETAIL_SLEEP_MS_MIN, CONFIG.DETAIL_SLEEP_MS_MAX);

    const requests = batch.map(item => ({
      url: item.job_url,
      method: 'get',
      headers: HEADERS,
      followRedirects: true,
      muteHttpExceptions: true,
    }));

    const responses = UrlFetchApp.fetchAll(requests);

    for (let j = 0; j < batch.length; j++) {
      const item = batch[j];
      const response = responses[j];
      const code = response.getResponseCode();

      if (code === 404 || code === 410) {
        // A removed listing is terminal. All other failures remain queued.
        out[item.job_id] = {has_keyword_signal: false};
      } else if (code === 200) {
        const parsed = _parseJobDetail_(response.getContentText(), item.job_url);
        if (parsed) out[item.job_id] = parsed;
      }
    }
  }

  return out;
}

function _computeLatestSignature_(rows) {
  const validRows = rows.filter(r => r.posted_on);
  if (!validRows.length) {
    return {
      latest_posted_on: '',
      latest_job_ids: [],
    };
  }

  let latestPostedOn = '';
  validRows.forEach(r => {
    if (!latestPostedOn || r.posted_on > latestPostedOn) {
      latestPostedOn = r.posted_on;
    }
  });

  const latestJobIds = validRows
    .filter(r => r.posted_on === latestPostedOn)
    .map(r => r.job_id);

  return {
    latest_posted_on: latestPostedOn,
    latest_job_ids: latestJobIds,
  };
}

function _rowIsNewerThanCheckpoint_(row, checkpoint) {
  if (!checkpoint) return true;

  const rowPostedOn = row.posted_on || '';
  const checkpointPostedOn = checkpoint.latest_posted_on || '';

  if ((checkpoint.seen_ids || checkpoint.undated_ids || []).includes(row.job_id)) return false;
  if (!rowPostedOn) return true;
  if (!checkpointPostedOn) return true;
  if (rowPostedOn > checkpointPostedOn) return true;
  if (rowPostedOn < checkpointPostedOn) {
    if (checkpoint.baseline == null || rowPostedOn <= checkpoint.baseline) return false;
    const time = text => Date.parse(text.replace(' ', 'T') + 'Z');
    return time(checkpointPostedOn) - time(rowPostedOn) <= 48 * 60 * 60 * 1000;
  }

  const ids = new Set(checkpoint.latest_job_ids || []);
  return !ids.has(row.job_id);
}

function _normalizeSpace_(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function _isUnknownOrNoRatePay_(raw) {
  const text = _normalizeSpace_(String(raw || ''));
  if (!text) return true;
  return NO_RATE_REGEX.test(text);
}

function _toFloat_(text) {
  return Number(String(text || '').replace(/[^\d.]/g, ''));
}

function _countDigits_(value) {
  const s = String(value == null ? '' : value);
  const m = s.match(/\d/g);
  return m ? m.length : 0;
}

function _detectExplicitCurrency_(raw) {
  const text = String(raw || '');

  for (let i = 0; i < CURRENCY_PATTERNS.length; i++) {
    const entry = CURRENCY_PATTERNS[i];
    if (entry[1].test(text)) return entry[0];
  }

  return null;
}

function _extractPrimaryAmountInfo_(text) {
  const source = String(text || '');

  // Strip a repeated period only when both endpoints use the same unit.
  const rangeMatch = source.replace(/\/\s*(mo|month|hr|hour)s?(?=\s*[–—-]\s*[$₱€£]?\s*\d[\d,.]*\s*\/\s*\1s?\b)/gi, '').match(RANGE_REGEX);
  if (rangeMatch) {
    const low = _toFloat_(rangeMatch[1]);
    const high = _toFloat_(rangeMatch[2]);
    return {
      low: Math.min(low, high),
      high: Math.max(low, high),
    };
  }

  const numberMatch = source.match(/\d[\d,]*(?:\.\d+)?/);
  if (numberMatch) {
    const value = _toFloat_(numberMatch[0]);
    return { low: value, high: value };
  }

  return null;
}

function _detectPayUnit_(text) {
  const source = String(text || '');

  if (HOURLY_UNIT_REGEX.test(source)) return 'hourly';
  if (MONTHLY_UNIT_REGEX.test(source)) return 'monthly';

  return null;
}

function _inferNoCurrencyCompensation_(highValue, digits, unit) {
  if (unit === 'hourly') {
    if (digits <= 2) return { currency: 'USD', period: 'hourly' };
    if (digits === 3) return { currency: 'PHP', period: 'hourly' };
    if (digits === 4) return { currency: 'USD', period: 'hourly' };
    return { currency: 'PHP', period: 'hourly' };
  }

  if (unit === 'monthly') {
    if (digits >= 5) return { currency: 'PHP', period: 'monthly' };
    return { currency: 'USD', period: 'monthly' };
  }

  if (digits <= 2) return { currency: 'USD', period: 'hourly' };
  if (digits === 3) return { currency: 'USD', period: 'monthly' };
  if (digits === 4) return { currency: 'USD', period: 'monthly' };
  return { currency: 'PHP', period: 'monthly' };
}

function _inferExplicitCurrencyNoUnit_(currency, highValue, digits) {
  if (!currency) return null;

  if (currency === 'PHP') {
    if (digits <= 3) return { currency: 'PHP', period: 'hourly' };
    return { currency: 'PHP', period: 'monthly' };
  }

  if (highValue <= 99) return { currency: currency, period: 'hourly' };
  return { currency: currency, period: 'monthly' };
}

function _parseCompensation_(raw) {
  const result = {
    raw: String(raw || ''),
    is_unknown: false,
    currency: null,
    period: null,
    inferred: false,
    value_low: null,
    value_high: null,
    usd_hourly_high: null,
    usd_monthly_high: null,
  };

  const text = _normalizeSpace_(String(raw || ''));

  if (!text) {
    result.is_unknown = true;
    return result;
  }

  if (_isUnknownOrNoRatePay_(text) && !/\d/.test(text)) {
    result.is_unknown = true;
    return result;
  }

  if (/\b(?:weekly|yearly|annually|annual|daily)\b|(?:\/|\bper\s+)\s*(?:week|year|day|project)\b/i.test(text) &&
      !_detectPayUnit_(text)) {
    result.is_unknown = true;
    return result;
  }
  const amountInfo = _extractPrimaryAmountInfo_(text.replace(/(\d+(?:\.\d+)?)\s*k\b/gi,
    (_, amount) => String(Number(amount) * 1000)));
  if (!amountInfo) {
    result.is_unknown = true;
    return result;
  }

  const highValue = amountInfo.high;
  const digits = _countDigits_(Math.floor(highValue));
  const explicitCurrency = _detectExplicitCurrency_(text);
  const detectedUnit = _detectPayUnit_(text);

  result.value_low = amountInfo.low;
  result.value_high = amountInfo.high;

  let inferred = null;

  if (explicitCurrency && detectedUnit) {
    inferred = {
      currency: explicitCurrency,
      period: detectedUnit,
    };
  } else if (explicitCurrency && !detectedUnit) {
    inferred = _inferExplicitCurrencyNoUnit_(explicitCurrency, highValue, digits);
    result.inferred = true;
  } else {
    inferred = _inferNoCurrencyCompensation_(highValue, digits, detectedUnit);
    result.inferred = true;
  }

  if (!inferred || !FX_TO_USD[inferred.currency]) {
    result.is_unknown = true;
    return result;
  }

  result.currency = inferred.currency;
  result.period = inferred.period;

  const usdValueHigh = _round2_(highValue * FX_TO_USD[inferred.currency]);

  if (inferred.period === 'hourly') {
    result.usd_hourly_high = usdValueHigh;
  } else if (inferred.period === 'monthly') {
    result.usd_monthly_high = usdValueHigh;
  } else {
    result.is_unknown = true;
  }

  return result;
}

function _computeKnownHighUsdPerHour_(comp) {
  if (!comp || comp.is_unknown) return null;

  if (comp.usd_hourly_high != null) {
    return _round2_(comp.usd_hourly_high);
  }

  if (comp.usd_monthly_high != null) {
    return comp.usd_monthly_high / CONFIG.MONTH_HOURS;
  }

  return null;
}

function _parseHoursPerWeekHigh_(raw) {
  if (!raw) return null;

  const text = String(raw).replace(/—/g, '-').replace(/–/g, '-');
  const rangeMatch = text.match(RANGE_REGEX);
  if (rangeMatch) return Math.max(_toFloat_(rangeMatch[1]), _toFloat_(rangeMatch[2]));

  const numberMatch = text.match(/\d[\d,]*(?:\.\d+)?/);
  if (numberMatch) return _toFloat_(numberMatch[0]);

  return null;
}

function _estimateMonthlySalaryPhpFromComp_(comp, hoursPerWeek) {
  if (!comp || comp.is_unknown) return null;

  if (comp.period === 'monthly' && comp.value_high != null) {
    if (comp.currency === 'PHP') {
      return _round2_(comp.value_high);
    }
    return _round2_(comp.value_high * FX_TO_USD[comp.currency] * USD_TO_PHP);
  }

  if (comp.period === 'hourly' && comp.value_high != null) {
    const hoursHigh = _parseHoursPerWeekHigh_(hoursPerWeek);
    const weeklyHours = hoursHigh != null ? hoursHigh : 40;

    if (comp.currency === 'PHP') {
      return _round2_(comp.value_high * weeklyHours * CONFIG.WEEKS_PER_MONTH);
    }

    const usdMonthly = comp.value_high * FX_TO_USD[comp.currency] * weeklyHours * CONFIG.WEEKS_PER_MONTH;
    return _round2_(usdMonthly * USD_TO_PHP);
  }

  return null;
}

function _round2_(num) {
  return Math.round(num * 100) / 100;
}

function _escapeHtml_(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Keep short fields on one line. Limit escaped length without cutting an entity or emoji.
function _label_(value, limit) {
  const text = _normalizeSpace_(value);
  if (_escapeHtml_(text).length <= limit) return text;
  let out = '', size = 1;
  for (const char of text) {
    size += _escapeHtml_(char).length;
    if (size > limit) break;
    out += char;
  }
  return out.trimEnd() + '…';
}

function _monthlyRange_(comp, hours) {
  if (comp.is_unknown || comp.inferred || !comp.value_low) return '';
  let lowHours, highHours;
  if (comp.period === 'hourly') {
    const match = String(hours || '').match(/^(\d+(?:\.\d+)?)(?:\s*(?:[-–—]|to)\s*(\d+(?:\.\d+)?))?\s*(?:hours?|hrs?)?(?:\s*(?:\/|per)\s*(?:week|wk))?$/i);
    if (!match) return '';
    lowHours = match[1];
    highHours = match[2] || lowHours;
    if (+lowHours <= 0 || +highHours < +lowHours || +highHours > 168) return '';
  } else if (comp.currency === 'PHP') return '';
  const low = _estimateMonthlySalaryPhpFromComp_({...comp, value_high:comp.value_low}, lowHours);
  const high = _estimateMonthlySalaryPhpFromComp_(comp, highHours);
  const pesos = n => '₱' + Math.round(n).toLocaleString('en-US');
  return '≈ ' + pesos(low) + (Math.round(low) === Math.round(high) ? '' : '–' + pesos(high)) + '/month';
}

// Quote instructions from the listing. A heading alone does not prove a requirement.
function _applicationLines_(overview) {
  const lines = _splitLines_(overview).flatMap(line => line.length > 165
    ? line.split(/(?<=[.!?])\s+(?=[A-Z])/u) : [line]);
  const selected = [], fallback = [];
  let following = 0, masked = false;
  for (const line of lines) {
    const heading = /^(?:how to apply|to apply|application (?:instructions|process|requirements)|apply here)\b/i.test(line);
    if (heading) following = 4;
    const direct = /\b(?:apply (?:here|via|using|through|by|at)|(?:screening|application) form|subject line)\b/i.test(line) ||
      /\b(?:start|begin|include|use|put)\b.{0,75}\b(?:word|phrase|code|subject|application|message)\b/i.test(line) ||
      /\b(?:submit|attach|send|include|record|provide|upload|required)\b.{0,65}\b(?:resume|résumé|portfolio|loom|video|voice|audio|recording|sample|cv)(?!\p{L})/iu.test(line) ||
      /\b(?:video|voice|recording|loom)\b.{0,45}\brequired\b/i.test(line);
    if ((direct || following) && /-{5,}|\[link (?:hidden|removed)\]/i.test(line)) {
      masked = true;
      if (/^(?:apply here:?\s*)?-{5,}$/i.test(line)) continue;
    }
    if (heading && !/[:–-]\s*\S/.test(line)) continue;
    if (/^please submit:?$/i.test(line)) continue;
    if (direct || heading) selected.push(line);
    else if (following) fallback.push(line);
    if (following && !heading) following--;
  }
  const chosen = new Set([...new Set(selected.concat(fallback))].slice(0, 4));
  const result = lines.filter(line => chosen.delete(line)).map(line => _label_(line, 165));
  if (masked) result.unshift('Link hidden. Check the original listing.');
  return result;
}

function _alertFacts_(row) {
  const overview = row.job_overview || '';
  const source = _normalizeSpace_(PERSONAL_FILTER && PERSONAL_FILTER.scope === 'both'
    ? row.job_title + '\n' + overview : overview);
  const patterns = PERSONAL_FILTER ? PERSONAL_FILTER.any.map(_termPattern_) : CONFIG.REQUIRED_KEYWORD_PATTERNS;
  const matches = patterns.map(re => re.exec(source)).filter(Boolean).map(m => m[1] || m[0]);
  const optional = overview.split(/[\n.!?]+/).find(line =>
    /\b(?:a plus|not required|optional|nice to have|bonus skill)\b/i.test(line) &&
    patterns.some(re => re.test(_normalizeSpace_(line))));
  const comp = row.compensation || _parseCompensation_(row.wage_salary);
  const otherPay = comp.period === 'monthly' ? /\b(?:per hour|hourly)\b|\/(?:hr|hour)\b/i :
    comp.period === 'hourly' ? /\b(?:per month|monthly)\b|\/(?:mo|month)\b/i : null;
  const payNote = otherPay && _splitLines_(overview).find(line =>
    otherPay.test(line) && /(?:[$₱€£]\s*\d|\b(?:USD|PHP)\s*\d|\d\s*(?:USD|PHP)\b)/i.test(line));
  const hours = _label_(row.hours_per_week, 45);
  const schedule = /^\d+(?:\.\d+)?(?:\s*(?:[–—-]|to)\s*\d+(?:\.\d+)?)?$/i.test(hours) ? hours + ' hrs/week' :
    hours && 'Hours/week · ' + hours;
  return {
    title: _label_(row.job_title || 'Untitled job', 220),
    pay: _label_(row.wage_salary || 'Pay not listed', 150),
    monthly: payNote ? '' : _monthlyRange_(comp, hours),
    schedule: [_label_(row.type_of_work, 60), schedule].filter(Boolean).join(' · '),
    posted: _label_(row.posted_on, 40).replace(/(\d\d:\d\d):\d\d$/, '$1'),
    matches: _label_([...new Set(matches)].join(', '), 145),
    optional: _label_(optional, 155),
    payNote: _label_(payNote, 170),
    apply: _applicationLines_(overview),
  };
}

function _alertNotes_(facts) {
  return [
    facts.matches && '🎯 ' + facts.matches,
    facts.optional && '💬 ' + facts.optional,
    facts.payNote && '⚠️ Check pay · ' + facts.payNote,
    facts.apply.length && '📌 How to apply\n' + facts.apply.join('\n'),
  ].filter(Boolean);
}

function _jobLink_(row, label) {
  let url = _jobUrl_(row.job_url);
  if (_escapeHtml_(url).length > 900) url = BASE_URL + '/jobseekers/job/' + _extractJobId_(url);
  return url ? '<a href="' + _escapeHtml_(url) + '">' + _escapeHtml_(label) + '</a>' : _escapeHtml_(label);
}

function _buildTelegramMessages_(row) {
  const f = _alertFacts_(row);
  const header = [
    '🔥 <b>' + _escapeHtml_(f.title) + '</b>',
    '💰 <b>' + _escapeHtml_(f.pay) + '</b>',
    f.monthly && '🇵🇭 ' + f.monthly,
    f.schedule && '⏰ ' + _escapeHtml_(f.schedule),
    f.posted && '📅 Posted ' + _escapeHtml_(f.posted),
    ..._alertNotes_(f).map(_escapeHtml_),
    '\n' + _jobLink_(row, 'View original job ↗'),
    '\n📄 <b>Job description</b>',
  ].filter(Boolean).join('\n');
  const max = CONFIG.TELEGRAM_MAX_TEXT_LENGTH;
  const open = '\n<blockquote expandable>', close = '</blockquote>';
  const budget = max - header.length - open.length - close.length;
  if (budget < 100) throw new Error('Oversized alert header for job ' + row.job_id);
  const chunks = _splitOverview_(String(row.job_overview || '').trim() || 'No description', budget, max - 110);
  return chunks.map((chunk, index) => {
    const prefix = index ? '📄 <b>Job description (' + (index + 1) + '/' + chunks.length + ')</b>' : header;
    return prefix + open + chunk + close;
  });
}

// A grouped alert is one delivery. Keep a separate link and terms for each job.
function _groupMessage_(rows) {
  const facts = rows.map(_alertFacts_);
  const first = facts[0];
  const listings = rows.map((row, i) => {
    const f = facts[i];
    return _jobLink_(row, f.title) + '\n' +
      [f.pay, f.monthly, f.schedule, f.posted].filter(Boolean).map(_escapeHtml_).join(' · ');
  });
  const matches = [...new Set(facts.map(f => f.matches).filter(Boolean))];
  const notes = _alertNotes_({...first, matches:_label_(matches.join(' · '), 180),
    payNote:facts.find(f => f.payNote)?.payNote});
  const header = ['🔥 <b>' + rows.length + ' listings with the same description</b>',
    ...notes.map(_escapeHtml_), '', listings.join('\n\n')].join('\n');
  const overview = rows[0].job_overview.trim();
  const budget = CONFIG.TELEGRAM_MAX_TEXT_LENGTH - header.length - 100;
  if (budget < 250) return '';
  const full = _escapeHtml_(overview);
  const excerpt = full.length > budget;
  return header + (excerpt ? '\n\n📄 Excerpt · Open a title for full text' : '\n\n📄 Job description') +
    '\n<blockquote expandable>' + (excerpt ? _escapeHtml_(_label_(overview, budget)) : full) + '</blockquote>';
}

function* _deliveryGroups_(rows, pending) {
  const groups = [], byText = new Map();
  for (const row of rows) {
    const key = _normalizeSpace_(row.job_overview);
    const eligible = key.length >= 160 && !pending[row.job_id].part && !pending[row.job_id].sending;
    let group = eligible && byText.get(key);
    if (!group) {
      group = [];
      groups.push(group);
      if (eligible) byText.set(key, group);
    }
    group.push(row);
  }
  for (const group of groups) {
    while (group.length) {
      let size = Math.min(group.length, 10), message;
      while (size > 1 && !(message = _groupMessage_(group.slice(0, size)))) size--;
      const batch = group.splice(0, size);
      yield {rows:batch, messages:message ? [message] : _buildTelegramMessages_(batch[0])};
    }
  }
}

// Count escaped characters, keep words together when possible and never split a surrogate pair.
function _splitOverview_(text, firstLimit, laterLimit) {
  const chunks = [];
  let current = '';
  let limit = firstLimit;
  function flush() {
    chunks.push(current);
    current = '';
    limit = laterLimit;
  }
  for (const token of text.match(/\s+|\S+/g) || []) {
    const escaped = _escapeHtml_(token);
    if (current && current.length + escaped.length > limit) flush();
    if (escaped.length <= limit) {
      current += escaped;
    } else {
      for (const char of token) {
        const part = _escapeHtml_(char);
        if (current.length + part.length > limit) flush();
        current += part;
      }
    }
  }
  if (current) flush();
  return chunks;
}

// Only call after checking the actual chat for the indicated part.
// "received" advances one part, "retry" resends it, "skip" closes the whole job.
function resolveDelivery(jobId, part, decision) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) throw new Error('Monitor busy.');
  try {
    _checkDestination_();
    const props = PropertiesService.getScriptProperties();
    const key = _jobKey_(String(jobId));
    const item = JSON.parse(props.getProperty(key) || 'null');
    if (!item || !item.sending || part !== (item.part || 0) + 1 ||
        !['received', 'retry', 'skip'].includes(decision)) {
      throw new Error('Check the held job ID, part number and decision.');
    }
    if (item.sending === 'content changed' && decision !== 'skip') {
      throw new Error('Content changed. Review this job before skipping it.');
    }
    if (decision === 'skip' || (decision === 'received' && part === item.parts)) {
      _appendRecentSentJobIds_([item.job_id]);
      props.deleteProperty(key);
    } else {
      if (decision === 'received') item.part = part;
      delete item.sending;
      _saveJob_(item);
    }
  } finally {
    lock.releaseLock();
  }
}

function _notifyNewJobs_(rows, pending, started) {
  if (!rows.length) return 0;
  const props = PropertiesService.getScriptProperties();
  const cfg = _checkDestination_();
  if (props.getProperty('OLJ_BOT_ID')) _verifyTelegramAuth_(cfg);
  else if (PERSONAL_FILTER) throw new Error('Complete setup before delivery.');
  let sent = 0;
  let lastSend = 0;
  jobs: for (const delivery of _deliveryGroups_(rows, pending)) {
    const {messages} = delivery;
    const ids = delivery.rows.map(row => row.job_id);
    const members = ids.map(id => pending[id]);
    const item = members[0];
    function saveState(status) {
      const updates = {};
      for (const member of members) {
        delete member.retryAt;
        delete member.failures;
        if (status) member.sending = status;
        else delete member.sending;
        member.digest = digest;
        member.parts = messages.length;
        updates[_jobKey_(member.job_id)] = JSON.stringify(member);
      }
      props.setProperties(updates);
    }
    const digest = messages.length > 1 || item.part
      ? Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, messages.join('\n')))
      : '';
    if (item.part && item.digest !== digest) {
      item.sending = 'content changed';
      _saveJob_(item);
      continue;
    }
    for (let index = item.part || 0; index < messages.length; index++) {
      if (Date.now() - started >= CONFIG.MAX_RUN_MS) return sent;
      if (lastSend) {
        const delay = CONFIG.TELEGRAM_MIN_GROUP_INTERVAL_MS - (Date.now() - lastSend);
        if (delay > 0) Utilities.sleep(delay);
      }
      if (Date.now() - started >= CONFIG.MAX_RUN_MS) return sent;
      // A timeout may occur after Telegram accepted the message. Never resend it blindly.
      saveState('unconfirmed');
      const messageId = _sendTelegramMessage_(messages[index], cfg);
      if (messageId === 'rejected') {
        saveState('rejected');
        Logger.log('Telegram rejected job ' + ids.join(', ') + ', part ' + (index + 1));
        lastSend = Date.now();
        continue jobs;
      }
      if (!messageId) {
        saveState('');
        throw new Error('Not all Telegram messages were sent. Remaining parts queued.');
      }
      lastSend = Date.now();
      delete item.sending;
      item.last_message_id = messageId;
      item.part = index + 1;
      if (item.part < messages.length) _saveJob_(item);
    }
    _appendRecentSentJobIds_(ids);
    for (const member of members) {
      delete member.sending;
      props.deleteProperty(_jobKey_(member.job_id));
      Logger.log('Telegram sent job ' + member.job_id + ' | message ' + item.last_message_id);
    }
    sent += ids.length;
  }
  return sent;
}

function _sendTelegramMessage_(text, cfg) {
  let response;
  try {
    response = UrlFetchApp.fetch('https://api.telegram.org/bot' + cfg.token + '/sendMessage', {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({
        chat_id: cfg.chatId, text: text, parse_mode: 'HTML', disable_web_page_preview: true,
      }),
      followRedirects: false,
      muteHttpExceptions: true,
    });
  } catch (err) {
    throw new Error('Unconfirmed Telegram delivery. Check the destination before retrying.');
  }

  const code = response.getResponseCode();
  let body;
  try { body = JSON.parse(response.getContentText()); } catch (err) {}
  if (code === 200 && body && body.ok === true && body.result && Number.isInteger(body.result.message_id) && body.result.message_id > 0) {
    return body.result.message_id;
  }
  if (code === 429) {
    const seconds = Number(body && body.parameters && body.parameters.retry_after);
    const wait = Number.isFinite(seconds) && seconds > 0 ? seconds : 60;
    PropertiesService.getScriptProperties().setProperty('OLJ_RETRY_AFTER', String(Date.now() + wait * 1000));
    return false;
  }
  if (code >= 400 && code < 500 && code !== 408 && body && body.ok === false) {
    Logger.log('Telegram rejected message: ' + code);
    // A single invalid payload must not block the rest of the destination.
    if (code === 400 && /message (?:is )?too long|can't parse entities|message text is empty|unsupported start tag/i.test(body.description || '')) {
      return 'rejected';
    }
    return false;
  }
  throw new Error('Unconfirmed Telegram delivery. HTTP ' + code + '.');
}
