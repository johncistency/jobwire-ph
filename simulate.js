// Recreate Apps Script globals for each check. This adapter has no network transport.
function simulate(filter, samples) {
  const data = new Map([['TELEGRAM_BOT_TOKEN','fixture'],['TELEGRAM_CHAT_ID','-1']]);
  const store = {
    getProperties: () => Object.fromEntries(data),
    getProperty: key => data.get(key) ?? null,
    setProperty: (key, value) => data.set(key, value),
    setProperties: obj => Object.entries(obj).forEach(([k,v]) => data.set(k,v)),
    deleteProperty: key => data.delete(key),
  };
  const records = [], jobs = [];
  const response = text => ({getResponseCode: () => 200, getContentText: () => text});
  const success = result => response(JSON.stringify({ok:true, result}));
  const api = {
    fetch(url, request) {
      const route = new URL(url);
      if (route.pathname === '/jobseekers/jobsearch') {
        return response(jobs.map((_,n) => '<article><a href="/jobseekers/job/Sample-' +
          (n+1) + '">Listing</a> Posted on 2026-12-19 09:41:00</article>').join('') || 'No jobs found');
      }
      switch (route.pathname) {
        case '/botfixture/getMe': return success({id:1, is_bot:true});
        case '/botfixture/getChat': return success({type:'group', id:-1, permissions:{can_send_messages:true}});
        case '/botfixture/getChatMember': return success({status:'member'});
        case '/botfixture/sendMessage': {
          const payload = JSON.parse(request.payload);
          if (payload.chat_id !== '-1') throw Error('Invalid local destination');
          const message = payload.text.replace(/<\/?b>|<a href="[^"]+">|<\/a>|<blockquote expandable>|<\/blockquote>/g,'')
            .replace('View original job ↗','Sample only');
          const text = _decodeHtmlEntities_(message);
          records.push({title:text.match(/^🔥 (.+)/)?.[1] || 'Continued', text});
          return success({message_id:records.length});
        }
        default: throw Error('Unsupported local action');
      }
    },
    fetchAll(requests) {
      return requests.map(({url}) => {
        const [title,pay,type,text,hours = ''] = jobs[Number(_extractJobId_(url))-1].map(_escapeHtml_);
        return response('<h1>'+title+'</h1><p>TYPE OF WORK</p><p>'+type+'</p><p>WAGE / SALARY</p><p>'+
          pay+'</p><p>HOURS PER WEEK</p><p>'+hours+'</p><p>JOB OVERVIEW</p><p>'+text+
          '</p><p>SKILL REQUIREMENT</p><p>Apply now</p>');
      });
    },
  };
  let scheduled;
  const services = {
    ScriptApp: {
      getProjectTriggers: () => [],
      newTrigger: handler => ({
        timeBased() {return this;}, everyMinutes() {return this;},
        create() {scheduled = handler; return {getHandlerFunction: () => handler};},
      }),
    },
    UrlFetchApp: api,
    PropertiesService: {getScriptProperties: () => store},
    LockService: {getScriptLock: () => ({tryLock: () => true, releaseLock() {}})},
    Session: {getScriptTimeZone: () => 'Asia/Manila'},
    Logger: {log() {}},
    // Compare full text for multipart equality in this short-lived simulation.
    Utilities: {formatDate: date => date.toISOString(), sleep() {}, DigestAlgorithm:{},
      computeDigest: (_,text) => text, base64Encode: text => text},
  };
  localEngine(filter, services).setup();
  if (scheduled !== 'runMonitor' || records.length) throw Error('Invalid initial state');
  jobs.push(...samples);
  localEngine(filter, services).runMonitor();
  const accepted = JSON.parse(data.get('RECENT_SENT_JOB_IDS_JSON') || '[]').length;
  const count = records.length;
  localEngine(filter, services).runMonitor();
  return {accepted, records, duplicates:records.length-count};
}
