// Offline integration tests. No environment variables, accounts, browser or network.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {test} = require('node:test');
const {build, provision} = require('./personal.cjs');

const input = {
  any: ['GHL', 'GoHighLevel'], require: ['automation'], exclude: ['unpaid'],
  types: ['full-time'], minimum: 8, botName: 'Example Jobs',
  username: 'ExampleJobsBot', groupName: 'Job alerts',
};
const job = (id, changes = {}) => ({
  id, title: 'GHL specialist', text: 'Build automation', wage: '$8-$10/hour',
  type: 'Full-time', stamp: '2026-12-19 08:01:00', ...changes,
});
const response = body => ({getResponseCode: () => 200, getContentText: () => body});
const ok = result => response(JSON.stringify({ok: true, result}));

function sandbox(n, faults = {}) {
  const id = 'project-' + n;
  const owner = 'account-' + n;
  const user = n * 10;
  const bot = user + 1;
  const chat = -1000 - n;
  const jobs = [job(10, {stamp: '2026-12-19 08:00:00'})];
  const messages = [], events = [], queries = [];
  const rejected = [];
  const stored = new Map(), triggers = new Set();
  const properties = {
    getProperty: key => stored.get(key) ?? null,
    getProperties: () => Object.fromEntries(stored),
    setProperty(key, value) {
      assert.ok(Buffer.byteLength(value) <= 9216);
      stored.set(key, value);
    },
    setProperties(obj) { for (const [k,v] of Object.entries(obj)) this.setProperty(k,v); },
    deleteProperty: key => stored.delete(key),
  };
  let locked = false, source, identity, group;
  const services = {
    Session: {getScriptTimeZone: () => 'Asia/Manila'},
    Logger: {log() {}},
    Utilities: {sleep() {}, formatDate: date => date.toISOString()},
    PropertiesService: {getScriptProperties: () => properties},
    LockService: {getScriptLock: () => ({
      tryLock() { if (locked) return false; locked = true; return true; },
      releaseLock() { locked = false; },
    })},
    ScriptApp: {
      getProjectTriggers: () => [...triggers],
      deleteTrigger: trigger => triggers.delete(trigger),
      newTrigger: handler => ({
        timeBased() { return this; },
        everyMinutes(minutes) { this.minutes = minutes; return this; },
        create() {
          if (faults.quota) throw Error('Trigger quota');
          const trigger = {getHandlerFunction: () => handler, minutes: this.minutes};
          triggers.add(trigger);
          return trigger;
        },
      }),
    },
    UrlFetchApp: {
      fetch(url, options) {
        const target = new URL(url);
        if (target.origin === 'https://www.onlinejobs.ph') {
          assert.equal(target.pathname, '/jobseekers/jobsearch');
          queries.push(target.searchParams.get('jobkeyword'));
          return response(jobs.map(j => '<article><a href="/jobseekers/job/Test-' + j.id +
            '">Test</a> Posted on ' + j.stamp + '</article>').join('') || 'No jobs found');
        }
        assert.equal(target.origin, 'https://api.telegram.org');
        assert.equal(target.pathname.split('/')[1], 'botfixture-' + n);
        const method = target.pathname.split('/')[2];
        if (method === 'getMe') return ok({is_bot: true, id: faults.reportedBot ?? bot});
        if (method === 'sendMessage') {
          const payload = JSON.parse(options.payload);
          assert.equal(payload.chat_id, faults.altChat || String(chat));
          assert.equal(payload.parse_mode, 'HTML');
          if (faults.rateLimit) return {getResponseCode: () => 429,
            getContentText: () => JSON.stringify({ok:false,parameters:{retry_after:60}})};
          if (faults.reject && payload.text.includes('Test-' + faults.reject)) {
            rejected.push(faults.reject);
            return {getResponseCode: () => 400,
              getContentText: () => JSON.stringify({ok: false, description: 'Bad Request: message is too long'})};
          }
          messages.push(payload.text);
          if (faults.timeout) throw Error('Connection lost after acceptance');
          return ok({message_id: messages.length, chat: {id: chat}});
        }
        assert.equal(target.searchParams.get('chat_id'), faults.altChat || String(chat));
        if (method === 'getChat') return ok({type: 'group', id: chat, permissions: {can_send_messages: true}});
        assert.equal(method, 'getChatMember');
        assert.equal(target.searchParams.get('user_id'), String(bot));
        return ok({status: 'member'});
      },
      fetchAll(requests) {
        return requests.map(({url}) => {
          const j = jobs.find(row => url === 'https://www.onlinejobs.ph/jobseekers/job/Test-' + row.id);
          assert.ok(j);
          return response('<h1>' + j.title + '</h1><div>TYPE OF WORK</div><p>' + j.type +
            '</p><div>WAGE / SALARY</div><p>' + j.wage + '</p><div>HOURS PER WEEK</div><p>' +
            (j.hours || '') + '</p><div>JOB OVERVIEW</div><p>' +
            j.text + '</p><div>SKILL REQUIREMENT</div><p>' + (j.action ?? 'Apply now') + '</p>');
        });
      },
    },
  };
  // Each trigger invocation starts with fresh globals. Only service state survives.
  function execute(call) {
    return vm.runInNewContext(source + '\n' + call, {...services}, {timeout: 3000, displayErrors: false});
  }
  const project = {
    id, owner, private: true, sheetBound: false,
    setup: () => execute('setup()'), scheduleCount: () => triggers.size,
    ...faults.project,
  };
  const google = {authorize() {
    events.push('Google');
    return {id: owner, canInstallSchedule: !faults.noSchedule, ensureProject(code) {
      if (source && source !== code) throw Error('Project mismatch');
      if (!source) events.push('create project');
      source = code;
      return project;
    }};
  }};
  const telegram = {authorize(profile, projectId) {
    events.push('Telegram');
    return {
      project: projectId, owner: user,
      ensureBot() {
        if (!identity) events.push('create bot');
        identity ??= {id: bot, owner: user, username: profile.username, canJoin: true, ...faults.bot};
        return identity;
      },
      ensureGroup(name, invited) {
        assert.equal(invited, bot);
        if (!group) events.push('create group');
        group ??= {id: chat, name, owner: user, private: true, members: [user, bot],
          missing: [], canPost: true, ...faults.group};
        return group;
      },
      bindToProject(p, b, g) {
        assert.deepEqual([p.id, b, g], [id, bot, chat]);
        events.push('bind');
        properties.setProperties({TELEGRAM_BOT_TOKEN: 'fixture-' + n, TELEGRAM_CHAT_ID: String(chat)});
        return {bot: b, group: g, project: p.id, ...faults.binding};
      },
      close() { events.push('close'); },
    };
  }};
  function tick() {
    assert.equal(triggers.size, 1);
    const [trigger] = triggers;
    assert.equal(trigger.getHandlerFunction(), 'runMonitor');
    assert.equal(trigger.minutes, 5);
    execute('runMonitor()');
    assert.equal(locked, false);
  }
  return {jobs, messages, events, queries, tick, stored, triggers, rejected, execute,
    testChat: () => execute('testTelegram()'),
    start: (profile = input) => provision(profile, google, telegram)};
}

test('pause, resume and disconnect preserve history and isolate the other owner', async () => {
  const a = sandbox(81), b = sandbox(82);
  await a.start();
  await b.start();
  a.jobs.push(job(12));
  a.tick();
  const history = a.stored.get('RECENT_SENT_JOB_IDS_JSON');
  assert.ok(history);
  a.execute('pauseAlerts(); pauseAlerts(); runMonitor()');
  assert.equal(a.triggers.size, 0);
  assert.equal(a.stored.get('RUNMONITOR_LAST_STATUS'), 'PAUSED');
  a.execute('resumeAlerts(); resumeAlerts()');
  a.tick();
  assert.equal(a.messages.length, 1);
  const unrelated = {getHandlerFunction: () => 'other'};
  a.triggers.add(unrelated);
  a.execute('disconnectAlerts(); runMonitor()');
  assert.deepEqual([...a.triggers], [unrelated]);
  assert.equal(a.stored.has('TELEGRAM_BOT_TOKEN'), false);
  assert.equal(a.stored.has('TELEGRAM_CHAT_ID'), false);
  assert.equal(a.stored.get('RECENT_SENT_JOB_IDS_JSON'), history);
  assert.throws(() => a.execute('resumeAlerts()'), /bot token/);
  b.jobs.push(job(13));
  b.tick();
  assert.equal(b.messages.length, 1);
});

const sameText = 'Build automation for remote teams. ' +
  'Work with sales leads to test campaigns, set up client reports and maintain a library of workflow templates. ' +
  'Basic GoHighLevel knowledge is a plus but not required.';

test('ten matching descriptions share one alert with all terms and links, filtered and distinct jobs stay separate', async () => {
  const s = sandbox(21);
  await s.start();
  for (let i = 0; i < 10; i++) s.jobs.push(job(100+i, {title:'GHL role ' + i, hours:String(20+i),
    wage:'$' + (10+i) + '/hr', text:i === 1 ? sameText.replace('teams. ', 'teams.<br>') : sameText}));
  s.jobs.push(job(110,{text:sameText,wage:'$1/hr'}),job(111,{text:sameText + ' Apply via form.'}));
  s.tick();
  s.tick();
  assert.equal(s.messages.length,2);
  const message = s.messages.find(m => m.includes('10 listings'));
  assert.ok(message && message.length <= 4000);
  for (let i = 0; i < 10; i++) {
    assert.ok(message.includes('Test-' + (100+i) + '">GHL role ' + i + '</a>\n$' + (10+i) + '/hr'));
    assert.ok(message.includes((20+i) + ' hrs/week'));
    assert.ok(!s.stored.has('OLJ_JOB_' + (100+i)));
  }
  assert.equal(message.split('<blockquote expandable>').length,2);
  assert.match(message,/💬 Basic GoHighLevel knowledge is a plus but not required/);
  assert.doesNotMatch(s.messages.join(''),/Test-110/);
  assert.match(s.messages.join(''),/Test-111/);
});

test('a grouped timeout holds every listing and never automatically replays it', async () => {
  const faults = {timeout:true};
  const s = sandbox(22,faults);
  await s.start();
  s.jobs.push(job(120,{text:sameText}),job(121,{text:sameText}));
  assert.throws(s.tick,/Unconfirmed/);
  faults.timeout = false;
  s.tick();
  assert.equal(s.messages.length,1);
  for (const id of [120,121]) assert.equal(JSON.parse(s.stored.get('OLJ_JOB_'+id)).sending,'unconfirmed');
});

test('grouped retry preserves all jobs, marks long excerpts and escapes HTML', async () => {
  const faults = {rateLimit:true};
  const s = sandbox(23,faults);
  await s.start();
  const text = sameText + ' &lt;tag&gt; 🧑‍💻 &amp;'.repeat(650);
  s.jobs.push(job(130,{text}),job(131,{text}));
  assert.throws(s.tick,/Not all Telegram/);
  for (const id of [130,131]) assert.ok(!JSON.parse(s.stored.get('OLJ_JOB_'+id)).sending);
  faults.rateLimit = false;
  s.stored.delete('OLJ_RETRY_AFTER');
  s.tick();
  s.tick();
  assert.equal(s.messages.length,1);
  const [message] = s.messages;
  assert.ok(message.length <= 4000 && message.isWellFormed());
  assert.match(message,/Test-130[\s\S]*Test-131[\s\S]*Excerpt[\s\S]*&lt;tag&gt;/);
  assert.doesNotMatch(message,/<tag>/);
});

test('a rejected group holds each job but still delivers unrelated alerts', async () => {
  const s = sandbox(24,{reject:141});
  await s.start();
  s.jobs.push(job(140,{text:sameText}),job(141,{text:sameText}),job(142));
  s.tick();
  s.tick();
  assert.deepEqual(s.rejected,[141]);
  assert.equal(s.messages.length,1);
  assert.match(s.messages[0],/Test-142/);
  for (const id of [140,141]) assert.equal(JSON.parse(s.stored.get('OLJ_JOB_'+id)).sending,'rejected');
});

test('two approvals, private group, silent start, one matching alert and no replay', async () => {
  const s = sandbox(1);
  assert.equal((await s.start()).status, 'scheduled');
  assert.deepEqual(s.events, ['Google', 'create project', 'Telegram', 'create bot', 'create group', 'bind', 'close']);
  assert.deepEqual(s.queries, ['ghl', 'gohighlevel']);
  assert.equal(s.messages.length, 0);
  s.jobs.push(job(11), job(12, {text: 'Unpaid automation'}), job(13, {wage: '$7-$10/hr'}),
    job(14, {text: 'Sales'}), job(15, {wage: 'TBD'}), job(16, {type: 'Part-time'}),
    job(17, {title: 'GHList'}), job(18, {wage: '8'}));
  s.tick();
  s.tick();
  assert.equal(s.messages.length, 1);
  assert.match(s.messages[0], /Test-11\b/);
  assert.equal(s.stored.get('RUNMONITOR_LAST_STATUS'), 'SUCCESS');
  await s.start();
  s.tick();
  assert.equal(s.messages.length, 1);
  assert.equal(s.events.filter(e => e.startsWith('create')).length, 3);
});

test('job type Any matches every selected type, other types stay filtered', async () => {
  const s = sandbox(14);
  await s.start();
  s.jobs.push(job(81, {type: 'Any'}), job(82, {type: 'Gig'}));
  s.tick();
  assert.equal(s.messages.length, 1);
  assert.match(s.messages[0], /Test-81\b/);
});

test('same job IDs and group names across owners do not share history or destinations', async () => {
  const first = sandbox(2), second = sandbox(3);
  await Promise.all([first.start(), second.start({...input, username: 'OtherJobsBot',
    any: ['Canva'], range: 'upper', includeUnknown: true, scope: 'overview'})]);
  for (const s of [first, second]) {
    s.jobs.push(job(20), job(21, {text: 'Canva automation', wage: '$7-$10/hour'}),
      job(22, {text: 'Canva automation', wage: 'TBD'}));
    s.tick();
  }
  assert.deepEqual([first, second].map(s => s.messages.map(m => m.match(/Test-(\d+)/)[1])), [['20'], ['21','22']]);
});

test('unsupported scheduling, wrong account or shared project stops before Telegram', async () => {
  for (const faults of [{noSchedule: true}, {project: {owner: 'other'}},
    {project: {private: false}}, {project: {sheetBound: true}}]) {
    const s = sandbox(4, faults);
    await assert.rejects(s.start(), /schedule unavailable|private standalone/);
    assert.ok(!s.events.includes('Telegram'));
  }
});

test('invalid bot or invitation closes the session and prevents delivery', async () => {
  for (const faults of [{bot: {owner: 999}}, {bot: {canJoin: false}}, {group: {missing: [51]}},
    {group: {owner: 999}}, {group: {members: [50, 51, 99]}}, {group: {private: false}},
    {group: {canPost: false}}]) {
    const s = sandbox(5, faults);
    await assert.rejects(s.start(), /mismatch/);
    assert.equal(s.events.at(-1), 'close');
    assert.ok(!s.events.includes('bind'));
    assert.equal(s.triggers.size, 0);
  }
});

test('trigger failure and recovery reuse the verified bot and group', async () => {
  const faults = {quota: true};
  const s = sandbox(6, faults);
  await assert.rejects(s.start(), /quota/);
  assert.equal(s.events.at(-1), 'close');
  assert.equal(s.triggers.size, 0);
  faults.quota = false;
  await s.start();
  assert.equal(s.events.filter(e => e.startsWith('create')).length, 3);
  s.tick();
});

test('late indexing within the lookback delivers once without replaying the baseline', async () => {
  const s = sandbox(8);
  s.jobs.push(job(9, {stamp: '2026-12-19 07:59:00'}));
  await s.start();
  s.jobs.push(job(41, {stamp: '2026-12-19 08:10:00'}));
  s.tick();
  s.jobs.push(job(42, {stamp: '2026-12-19 08:05:00'}));
  s.tick();
  s.tick();
  assert.deepEqual(s.messages.map(m => m.match(/Test-(\d+)/)[1]), ['41', '42']);
});

test('one permanently rejected post does not starve later alerts', async () => {
  const s = sandbox(9, {reject: 51});
  await s.start();
  s.jobs.push(job(51), job(52));
  s.tick();
  s.tick();
  assert.deepEqual(s.rejected, [51]);
  assert.equal(s.messages.length, 1);
  assert.match(s.messages[0], /Test-52/);
  assert.equal(JSON.parse(s.stored.get('OLJ_JOB_51')).sending, 'rejected');
});

test('a changed destination blocks both scheduled and test sends', async () => {
  const faults = {};
  const s = sandbox(10, faults);
  await s.start();
  faults.altChat = 'other';
  s.stored.set('TELEGRAM_CHAT_ID', 'other');
  assert.throws(s.tick, /Destination changed/);
  assert.throws(s.testChat, /Destination changed/);
  assert.equal(s.messages.length, 0);
});

test('a crossed pairing stops before scheduling and closes Telegram', async () => {
  for (const binding of [{project: 'elsewhere'}, {group: -1999}, {bot: 444}]) {
    const s = sandbox(11, {binding});
    await assert.rejects(s.start(), /Pairing mismatch/);
    assert.equal(s.triggers.size, 0);
    assert.equal(s.events.at(-1), 'close');
    assert.equal(s.messages.length, 0);
  }
});

test('bot substitution after activation blocks delivery until recovery', async () => {
  const faults = {};
  const s = sandbox(12, faults);
  await s.start();
  faults.reportedBot = 9999;
  s.jobs.push(job(61));
  assert.throws(s.testChat, /Bot identity changed/);
  assert.throws(s.tick, /Bot identity changed/);
  assert.equal(s.messages.length, 0);
  delete faults.reportedBot;
  s.tick();
  assert.equal(s.messages.length, 1);
});

test('closed listings, unrelated footer text and stale results do not generate alerts', async () => {
  const s = sandbox(13);
  await s.start();
  s.jobs.push(job(71, {action: 'Applications closed. Apply now'}),
    job(72, {action: 'How to apply'}), job(73, {stamp: '2026-12-22 09:00:00'}));
  s.tick();
  s.jobs.push(job(74));
  s.tick();
  assert.equal(s.messages.length, 1);
  assert.match(s.messages[0], /Test-73/);
});

test('literal input, URL encoding, invalid filters, secret-free output', async () => {
  for (const bad of [{any: []}, {any: ['__proto__']}, {minimum: -1}, {minimum: NaN},
    {types: ['unknown']}, {username: 'bad'}, {exclude: ['automation']}]) {
    assert.throws(() => build({...input, ...bad}));
  }
  const custom = {...input, any: ['C++', '.*', 'a&b=2', "x');throw Error();//"]};
  const s = sandbox(7);
  await s.start(custom);
  assert.deepEqual(s.queries, custom.any.map(term => term.toLowerCase()));
  s.jobs.push(job(31, {title: 'C++ developer'}), job(32));
  s.tick();
  assert.equal(s.messages.length, 1);
  assert.match(s.messages[0], /Test-31\b/);
  assert.ok(!build({...input, token: 'fake-value'}).source.includes('fake-value'));
});
