const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const {build} = require('./personal.cjs');
const bundle = require('./bundle.cjs');

const page = fs.readFileSync(path.join(__dirname, 'Jobwire.html'), 'utf8').replace(/\r\n/g, '\n');
const script = page.split('<script>')[1].split('</script>')[0];
const library = script.slice(0, script.indexOf('// This page uses only local state.'));
const input = {any:['C++', 'GHL'], minimum:8, groupName:'Job alerts', botName:'Example', username:'DemoBot'};

test('standalone page is current, parses and blocks remote resources', () => {
  assert.equal(page, bundle());
  new vm.Script(script);
  assert.match(page,/default-src 'none'/);
  assert.doesNotMatch(page, /<script\s+src=/);
});

test('Jobwire PH embeds the branding, fonts and hero phone offline', () => {
  const markup = page.split('<script>')[0];
  assert.match(markup, /<h1[^>]*>Jobwire PH<\/h1>/);
  assert.doesNotMatch(markup, /(?:src|poster)="(?!data:)|url\((?!data:|#)/i);
  assert.doesNotMatch(markup, /<video|data:video\//);
  assert.match(markup, /class="phone"[^>]*role="img"/);
  for (const mime of ['font/woff2', 'image/webp']) {
    assert.ok(markup.includes('data:' + mime + ';base64,'));
  }
  assert.ok(markup.includes('SIL OPEN FONT LICENSE'));
  assert.equal(vm.runInNewContext(library + '\nlocalEngine(null).USD_TO_PHP * 8'), 467.48);
});

test('browser and Node compilers emit identical source including literal user text', () => {
  const custom = {...input, any: ['GHL','C++','A&B', '$&', '");throw Error();//']};
  const output = vm.runInNewContext(library + '\ncompile(input, template).source', {input:custom});
  assert.equal(output, build(custom).source.replace(/\r\n/g, '\n'));
  new vm.Script(output);
});

function alertFacts(changes) {
  const row = {job_title:'C++ Developer',job_overview:'Work on GHL integrations.',
    type_of_work:'Part-time',hours_per_week:'15',wage_salary:'$15–$20/hr', ...changes};
  return vm.runInNewContext(library + '\nlocalEngine(validateFilter(input))._alertFacts_(row)', {input,row});
}

test('show explicit pay ranges, avoid guessing missing units or hours, flag different pay periods', () => {
  assert.equal(alertFacts({}).monthly,'≈ ₱56,974–₱75,966/month');
  assert.equal(alertFacts({hours_per_week:'TBD'}).monthly,'');
  assert.equal(alertFacts({wage_salary:'1200 - 2500'}).monthly,'');
  assert.equal(alertFacts({wage_salary:'$1200/mo - $2500/mo'}).monthly,'≈ ₱70,122–₱146,088/month');
  const mixed = alertFacts({wage_salary:'$1300-$1500/month',job_overview:'We pay $5 USD per hour plus bonuses.'});
  assert.equal(mixed.monthly,'');
  assert.match(mixed.payNote,/\$5 USD per hour/);
});

test('surface original application instructions, hidden links and optional matches', () => {
  const f = alertFacts({job_overview:'GHL is optional.\nApply here: ----------\nStart your message with “BRAND”.\nA video recording is required.'});
  assert.equal(f.matches,'C++, GHL');
  assert.equal(f.optional,'GHL is optional');
  assert.deepEqual([...f.apply],['Link hidden. Check the original listing.', 'Start your message with “BRAND”.','A video recording is required.']);
  assert.equal(alertFacts({}).apply.length,0);
  const items = ['Résumé or work history','A written example','A required 1-minute video','Your hourly rate and availability'];
  assert.deepEqual([...alertFacts({job_overview:['How to apply','Please submit:', ...items].join('\n')}).apply], items);
});

test('offline engine uses a silent baseline, filters jobs and suppresses duplicate alerts', () => {
  const samples = [
    ['C++ developer','$10/hour','Full-time','Design a UI <b>with</b> tools'],
    ['GHL specialist','$7-$10/hour','Full-time','Test workflows'],
    ['Sales assistant','$15/hour','Full-time','Set appointments'],
  ];
  const run = profile => vm.runInNewContext(library + '\nsimulate(validateFilter(profile),samples)',
    {URL,profile,samples}, {timeout:2000});
  const strict = run(input);
  assert.equal(strict.accepted,1);
  assert.equal(strict.records[0].title,'C++ developer');
  assert.equal(strict.duplicates,0);
  const upper = run({...input,range:'upper'});
  assert.equal(upper.accepted,2);
  assert.equal(upper.duplicates,0);
  assert.equal(run({...input,minimum:200}).accepted,0);
});
