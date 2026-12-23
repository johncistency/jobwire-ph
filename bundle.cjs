// Assemble the offline page from the same compiler and engine used by the Node tests.
const fs = require('node:fs');
const path = require('node:path');
const {browserFunctions, build} = require('./personal.cjs');
const read = file => fs.readFileSync(path.join(__dirname, file), 'utf8').replace(/\r\n/g, '\n');

function bundle() {
  const template = read('ghl.gs');
  build({any:['example'], botName:'Example', groupName:'Demo', username:'ExampleBot'});
  const code = [
    'const template = ' + JSON.stringify(template) + ';',
    ...browserFunctions.map(fn => fn.toString()),
    'function localEngine(PERSONAL_FILTER, services = {}) {',
    'const {PropertiesService, ScriptApp, Logger, Session, Utilities, LockService, UrlFetchApp} = services;',
    template.replace('const PERSONAL_FILTER = null;', ''),
    'return {setup,runMonitor,USD_TO_PHP,_alertFacts_,_alertNotes_,_parseCompensation_,_matchesPersonalJob_,_matchesPersonalPay_,_escapeHtml_,_extractJobId_,_decodeHtmlEntities_};}',
    'const {_parseCompensation_,_matchesPersonalJob_,_matchesPersonalPay_,_escapeHtml_,_extractJobId_,_decodeHtmlEntities_} = localEngine(null);',
    read('simulate.js'),
    read('app.js'),
  ].join('\n');
  if (/<\/script/i.test(code)) throw Error('Unexpected closing script element');
  const mime = {woff2:'font/woff2',webp:'image/webp',webm:'video/webm',mp4:'video/mp4'};
  const licenses = ['inter', 'newsreader'].map(font => read('assets/' + font + '-OFL.txt'));
  return read('setup.html')
    .replace('/* FONT LICENSES */', () => '/*\n' + licenses.join('\n') + '\n*/')
    .replace(/assets\/([\w-]+\.(woff2|webp|webm|mp4))/g, (_, file, ext) => {
      const bytes = fs.readFileSync(path.join(__dirname, 'assets', file));
      return 'data:' + mime[ext] + ';base64,' + bytes.toString('base64');
    })
    .replace('/* BUNDLE */', () => code);
}
if (require.main === module) fs.writeFileSync(path.join(__dirname, 'Jobwire.html'), bundle());
module.exports = bundle;
