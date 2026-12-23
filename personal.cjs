// Compile a standalone, single-owner Apps Script in memory. No credentials in source.
const fs = require('node:fs');
const path = require('node:path');

function name(value, max) {
  if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/u.test(value) || !value.isWellFormed()) {
    throw Error('Expected a single line of text');
  }
  const text = value.trim().replace(/\s+/gu, ' ');
  if (!text || text.length > max) throw Error('Invalid text length');
  return text;
}

function list(values, max) {
  if (!Array.isArray(values) || values.length > max) throw Error('Invalid filter list');
  return [...new Set(values.map(value => name(value, 60).toLowerCase()))];
}

function validateFilter(input) {
  const filter = {
    any: list(input.any, 5),
    require: list(input.require ?? [], 10),
    exclude: list(input.exclude ?? [], 10),
    types: list(input.types ?? [], 3),
    scope: input.scope ?? 'both',
    range: input.range ?? 'lower',
    minimum: input.minimum ?? 0,
    includeUnknown: input.includeUnknown ?? false,
  };
  if (!filter.any.length || filter.any.some(term => Object.hasOwn(Object.prototype, term)) ||
      filter.types.some(type => !['full-time', 'part-time', 'gig'].includes(type)) ||
      !['overview', 'both'].includes(filter.scope) || !['lower', 'upper'].includes(filter.range) ||
      !Number.isFinite(filter.minimum) || filter.minimum < 0 || typeof filter.includeUnknown !== 'boolean') {
    throw Error('Invalid personal filter');
  }
  if (filter.require.some(term => filter.exclude.includes(term)) ||
      filter.any.every(term => filter.exclude.includes(term))) throw Error('Conflicting filters');
  return filter;
}

// These functions ship only in the standalone personal script.
function stopJobwire_(disconnect) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) throw Error('A check is in progress. Try again after it finishes.');
  try {
    const props = PropertiesService.getScriptProperties();
    props.setProperty('JOBWIRE_PAUSED', '1');
    for (const trigger of ScriptApp.getProjectTriggers()) {
      if (trigger.getHandlerFunction() === 'runMonitor') ScriptApp.deleteTrigger(trigger);
    }
    if (disconnect) {
      props.deleteProperty('TELEGRAM_BOT_TOKEN');
      props.deleteProperty('TELEGRAM_CHAT_ID');
    }
    _recordRunHeartbeat_(disconnect ? 'DISCONNECTED' : 'PAUSED');
    props.deleteProperty('RUNMONITOR_EXPECTED_NEXT_ISO');
    props.deleteProperty('RUNMONITOR_EXPECTED_NEXT_LOCAL');
  } finally {
    lock.releaseLock();
  }
}

function pauseAlerts() { stopJobwire_(false); }
function resumeAlerts() { setup(); }
function disconnectAlerts() { stopJobwire_(true); }

function compile(input, template) {
  const filter = validateFilter(input);
  const username = name(input.username, 32);
  if (!/^[a-z][a-z0-9_]{1,28}bot$/i.test(username)) throw Error('Invalid bot username');
  const profile = {username, botName: name(input.botName, 64), groupName: name(input.groupName, 128)};
  const marker = 'const PERSONAL_FILTER = null;';
  if (template.split(marker).length !== 2 || !template.includes("TELEGRAM_BOT_TOKEN: 'PASTE_TELEGRAM_BOT_TOKEN'") ||
      !template.includes("TELEGRAM_CHAT_ID: 'PASTE_TELEGRAM_CHAT_ID'") || /\d{6,}:[\w-]{30,}/.test(template)) {
    throw Error('Expected a clean, unconfigured template');
  }
  const guarded = template
    .replace("    _recordRunHeartbeat_('START');",
      "    if (PropertiesService.getScriptProperties().getProperty('JOBWIRE_PAUSED')) return;\n$&")
    .replace("    _recordRunHeartbeat_('SETUP_COMPLETED');", "    props.deleteProperty('JOBWIRE_PAUSED');\n$&")
    // OnlineJobs uses "Any" when the employer accepts every work type, so it matches every selection.
    .replace('return (!filter.types.length || filter.types.includes(work)) &&',
      "return (!filter.types.length || work === 'any' || filter.types.includes(work)) &&");
  if (guarded.split("'JOBWIRE_PAUSED'").length !== 3) throw Error('Missing schedule controls');
  if (!guarded.includes("work === 'any'")) throw Error('Missing job type Any match');
  const source = guarded.replace(marker, () => 'const PERSONAL_FILTER = ' + JSON.stringify(filter) + ';' +
    '\nconst ALERT_PROFILE = ' + JSON.stringify(profile) + ';')
    + '\n' + [stopJobwire_, pauseAlerts, resumeAlerts, disconnectAlerts].join('\n');
  return {profile, filter, source};
}

function build(input) {
  return compile(input, fs.readFileSync(path.join(__dirname, 'ghl.gs'), 'utf8'));
}

// Adapters must supply an isolated project and a temporary Telegram session.
// Reconcile existing resources under the same owner before creating anything.
async function provision(input, google, telegram) {
  const {profile, filter, source} = build(input);
  const account = await google.authorize();
  if (!account.canInstallSchedule) throw Error('Google schedule unavailable');
  const project = await account.ensureProject(source);
  if (!account.id || !project.id || account.id !== project.owner || project.private !== true || project.sheetBound !== false) {
    throw Error('Expected a private standalone project for the authorized user');
  }
  const session = await telegram.authorize(profile, project.id);
  try {
    if (!session.owner || session.project !== project.id) throw Error('Session mismatch');
    const bot = await session.ensureBot(profile);
    if (!bot.id || bot.id === session.owner || bot.owner !== session.owner || bot.username !== profile.username || !bot.canJoin) {
      throw Error('Bot mismatch');
    }
    const group = await session.ensureGroup(profile.groupName, bot.id);
    if (!group.id || !group.private || group.owner !== session.owner || group.name !== profile.groupName ||
        group.members.length !== 2 || !group.members.includes(session.owner) || !group.members.includes(bot.id) ||
        !group.canPost || group.missing.length) throw Error('Group mismatch');
    const binding = await session.bindToProject(project, bot.id, group.id);
    if (binding.bot !== bot.id || binding.group !== group.id || binding.project !== project.id) {
      throw Error('Pairing mismatch');
    }
    await project.setup();
    if (await project.scheduleCount() !== 1) throw Error('Expected one schedule');
    return {status: 'scheduled', project: project.id, group: group.id, filter};
  } finally {
    await session.close();
  }
}

module.exports = {build, provision, browserFunctions: [name, list, validateFilter,
  stopJobwire_, pauseAlerts, resumeAlerts, disconnectAlerts, compile]};
