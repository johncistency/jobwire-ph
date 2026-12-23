// This page uses only local state. The preview calls the exported script's filter functions.
(() => {
  const $ = id => document.getElementById(id);
  function isOpen(el) {
    try { return el.matches(':popover-open'); } catch (e) { return el.classList.contains(':popover-open'); }
  }

  // Burger: the native popover handles Escape and outside clicks; keep aria-expanded in sync.
  var burger = document.getElementById('burger'), mobile = document.getElementById('mobile-menu');
  mobile.querySelector('a[href="#builder"]').onclick = () => mobile.hidePopover();
  mobile.addEventListener('toggle', function (e) {
    burger.setAttribute('aria-expanded', e.newState === 'open' ? 'true' : 'false');
  });
  // Close the mobile menu if the window grows past the mobile layout.
  matchMedia('(min-width: 43.8125em)').addEventListener('change', function (e) {
    if (e.matches && isOpen(mobile)) mobile.hidePopover();
  });

  // Services submenu: click toggles (native popover), hover previews on mouse devices.
  var drop = document.querySelector('.drop'),
      trigger = drop.querySelector('button'),
      menu = document.getElementById('services-menu'),
      canHover = matchMedia('(hover: hover)'),
      previewing = false;

  function placeMenu() {
    // Fallback for browsers without CSS anchor positioning.
    if (window.CSS && CSS.supports('position-area', 'block-end')) return;
    var t = trigger.getBoundingClientRect(), m = menu.getBoundingClientRect();
    var top = t.bottom + 8;
    if (top + m.height > innerHeight) top = Math.max(0, t.top - m.height - 8);
    var left = Math.min(Math.max(0, t.left - 16), innerWidth - m.width);
    menu.style.top = top + 'px';
    menu.style.left = left + 'px';
  }
  menu.addEventListener('toggle', function (e) {
    var open = e.newState === 'open';
    trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) placeMenu(); else previewing = false;
  });
  drop.addEventListener('pointerenter', function (e) {
    if (e.pointerType === 'touch' || !canHover.matches || isOpen(menu)) return;
    previewing = true;
    try { menu.showPopover({ source: trigger }); } catch (err) { menu.showPopover(); }
  });
  drop.addEventListener('pointerleave', function () {
    if (previewing && isOpen(menu)) menu.hidePopover();
    previewing = false;
  });
  trigger.addEventListener('click', function (e) {
    // A click during a hover preview pins the menu open instead of closing it.
    if (previewing) { previewing = false; e.preventDefault(); }
  });
  drop.addEventListener('focusout', function (e) {
    if (e.relatedTarget && !drop.contains(e.relatedTarget) && isOpen(menu)) menu.hidePopover();
  });

  var motionOK = matchMedia('(prefers-reduced-motion: no-preference)');

  // Hero phone: Telegram job notifications arrive one by one, newest on top.
  // Static when motion is reduced or the tab is hidden.
  var heroNotes = document.getElementById('notes');
  var heroAlerts = [
    ['Facebook Ads Specialist', '$1,800–$2,500/month', 'about ₱105,000–₱146,000'],
    ['GoHighLevel Automation VA', '$10/hour', 'about ₱584/hour'],
    ['Shopify Store Assistant', '$1,200/month', 'about ₱70,000'],
    ['Short-form Video Editor', '$9/hour', 'about ₱526/hour'],
    ['Executive Virtual Assistant', '$1,500/month', 'about ₱87,700'],
    ['Customer Support Specialist', '$8/hour', 'about ₱467/hour'],
  ];
  var heroNext = 0, heroTimer = null;
  function heroClock() {
    var now = new Date();
    $('locktime').textContent = now.getHours() % 12 + (now.getHours() % 12 ? 0 : 12) + ':' + String(now.getMinutes()).padStart(2, '0');
    $('lockdate').textContent = now.toLocaleDateString('en-PH', {weekday: 'long', day: 'numeric', month: 'long'});
  }
  function heroAdd(animate) {
    var a = heroAlerts[heroNext++ % heroAlerts.length];
    var item = document.createElement('div');
    item.className = animate ? 'note-item in' : 'note-item';
    var card = document.createElement('div');
    card.className = 'notif';
    var icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    var use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#plane');
    icon.appendChild(use);
    card.appendChild(icon);
    var top = document.createElement('div');
    top.className = 'top';
    top.appendChild(Object.assign(document.createElement('b'), {textContent: 'Jobs'}));
    top.appendChild(Object.assign(document.createElement('span'), {className: 'ago'}));
    card.appendChild(top);
    card.appendChild(Object.assign(document.createElement('p'), {textContent: 'New job: ' + a[0]}));
    var pay = document.createElement('p');
    pay.appendChild(Object.assign(document.createElement('span'), {className: 'pay', textContent: a[1]}));
    pay.appendChild(document.createTextNode(' · ' + a[2]));
    card.appendChild(pay);
    var wrap = document.createElement('div');
    wrap.appendChild(card);
    item.appendChild(wrap);
    heroNotes.prepend(item);
    while (heroNotes.children.length > 4) heroNotes.removeChild(heroNotes.lastChild);
    [...heroNotes.querySelectorAll('.ago')].forEach(function (el, i) { el.textContent = i ? i * 5 + 'm ago' : 'now'; });
  }
  function heroTick() { heroClock(); heroAdd(true); }
  function heroSync() {
    var run = motionOK.matches && !document.hidden;
    if (run && !heroTimer) heroTimer = setInterval(heroTick, 3200);
    if (!run && heroTimer) { clearInterval(heroTimer); heroTimer = null; }
  }
  heroClock();
  for (var h = 0; h < 3; h++) heroAdd(false);
  motionOK.addEventListener('change', heroSync);
  document.addEventListener('visibilitychange', heroSync);
  heroSync();

  const steps = [...document.querySelectorAll('.step')];
  const types = [...document.querySelectorAll('.choices input')];
  const pages = ['filters', 'telegram', 'review'];
  const samples = [
    ['GoHighLevel Automation Specialist', '$10–$15/hour', 'Full-time', 'Build GHL workflows, connect lead forms and automate follow-ups for a remote marketing team.\nHow to apply\nStart your message with “FLOW” and include a portfolio link.', '40'],
    ['GHL Workflow Assistant', '$6–$10/hour', 'Part-time', 'Set up CRM pipelines and test email automation in GoHighLevel.'],
    ['Social Media Designer', '$1,600/month', 'Full-time', 'Design social media templates in Canva and plan weekly content.'],
    ['GHL Landing Page Designer', 'Negotiable', 'Gig', 'Design a mobile landing page and set up GHL forms.'],
    ['Virtual Assistant', '$9/hour', 'Part-time', 'Manage the calendar, update GoHighLevel contacts and support the sales team.'],
  ];
  const pesoRate = localEngine(null).USD_TO_PHP;
  const fields = ['testtitle','testpay','testtype','testtext','testhours'];
  let step = 0, current = 0, terms = ['GoHighLevel','GHL'], result;
  $('username').value = 'Jobwire_' + crypto.getRandomValues(new Uint32Array(1))[0].toString(36) + 'Bot';
  function error(message = '') {
    $('error').hidden = !message;
    $('error').textContent = message;
  }
  function split(text) { return text.split(',').map(s => s.trim()).filter(Boolean); }
  function values() {
    const any = [...terms];
    for (const term of split($('keyword').value)) {
      if (!any.some(t => t.toLowerCase() === term.toLowerCase())) any.push(term);
    }
    if (!any.length) throw Error('Add at least one keyword.');
    if (any.length > 5) throw Error('Choose up to five keywords.');
    const kinds = types.filter(box => box.checked).map(box => box.value);
    if (!kinds.length) throw Error('Choose at least one job type.');
    if (!$('minimum').checkValidity() || $('minimum').value === '') throw Error('Enter a minimum pay of 0 or more.');
    return {any, types:kinds, require:split($('required').value), exclude:split($('exclude').value),
      scope:$('scope').value, range:$('range').value, minimum:$('minimum').valueAsNumber,
      includeUnknown:$('unknown').checked, groupName:$('group').value, botName:$('bot').value,
      username:$('username').value.trim().replace(/^@/,'')};
  }
  function drawTags() {
    $('tags').querySelectorAll('button').forEach(b => b.remove());
    for (const term of terms) {
      const button = document.createElement('button');
      button.className = 'tag';
      button.textContent = term;
      button.setAttribute('aria-label','Remove ' + term);
      const x = document.createElement('span');
      x.textContent = '×';
      button.append(x);
      button.onclick = () => {
        terms = terms.filter(t => t !== term);
        drawTags();
        $('keyword').focus();
      };
      $('keyword').before(button);
    }
    $('count').textContent = terms.length + ' / 5';
    preview();
  }
  function commit() {
    const draft = split($('keyword').value);
    const next = [...terms];
    for (const term of draft) if (!next.some(t => t.toLowerCase() === term.toLowerCase())) next.push(term);
    if (next.length > 5) return error('Choose up to five keywords.');
    terms = next;
    $('keyword').value = '';
    drawTags();
  }
  $('keyword').onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === ',' || e.key === 'Enter') {e.preventDefault(); commit();}
    if (e.key === 'Backspace' && !e.target.value) {terms.pop(); drawTags();}
  };
  $('keyword').onblur = () => { if ($('keyword').value) commit(); };
  $('tags').onclick = e => {if (e.target === $('tags')) $('keyword').focus();};
  function verdict([title, pay, type, text], f) {
    const comp = _parseCompensation_(pay);
    if (!f.types.includes(type.toLowerCase())) return 'This job type is outside your selection.';
    if (!_matchesPersonalJob_(title, text, type, f)) {
      if (_matchesPersonalJob_(title, text, type, {...f, exclude:[]})) return 'This job contains an excluded phrase.';
      if (_matchesPersonalJob_(title, text, type, {...f, exclude:[], require:[]})) return 'A required phrase is missing.';
      return 'None of your keywords appear in the selected fields.';
    }
    if (!_matchesPersonalPay_(comp, f)) return comp.is_unknown || comp.inferred ?
      'The pay is unclear. Enable jobs without clear pay to include it.' :
      'The selected rate is below your $' + f.minimum + '/hour minimum.';
    return '';
  }
  function preview() {
    error();
    const minimum = $('minimum').valueAsNumber;
    $('peso').textContent = Number.isFinite(minimum) && minimum > 0
      ? '≈ ₱' + (minimum * pesoRate).toLocaleString('en-PH', {maximumFractionDigits:2}) + '/hr' : '';
    const sample = samples[current];
    $('chatname').textContent = $('group').value.trim() || 'Private group';
    $('sender').textContent = $('bot').value.trim() || 'Alert bot';
    $('description').textContent = sample[3];
    $('samplecount').textContent = 'Sample ' + (current + 1) + ' of ' + samples.length;
    let reason, filter;
    try {
      filter = validateFilter(values());
      reason = verdict(sample, filter);
      const passed = samples.filter(job => !verdict(job,filter)).length;
      $('reviewtext').textContent = passed + ' of ' + samples.length + ' sample jobs match your filters.';
    } catch (e) {reason = e.message; error(reason);}
    const engine = localEngine(filter || {any:[],scope:'both'});
    const facts = engine._alertFacts_({job_title:sample[0], wage_salary:sample[1], type_of_work:sample[2],
      job_overview:sample[3], hours_per_week:sample[4], posted_on:'2026-12-19 09:41:00'});
    $('title').textContent = '🔥 ' + facts.title;
    $('rate').textContent = '💰 ' + facts.pay;
    $('facts').textContent = [facts.monthly && '🇵🇭 ' + facts.monthly, '⏰ ' + facts.schedule,
      '📅 Posted ' + facts.posted, ...engine._alertNotes_(facts)].filter(Boolean).join('\n');
    $('match').textContent = reason ? 'Filtered out' : 'Matches';
    $('match').classList.toggle('no', Boolean(reason));
    $('reason').textContent = reason || 'The keywords, job type and pay match your filters.';
  }
  function show(index) {
    error();
    if (index > step) {
      commit();
      try {
        const data = values();
        validateFilter(data);
        if (index === 2) {
          if (!data.groupName.trim() || !data.botName.trim()) throw Error('Enter a group name and a bot name.');
          result = compile(data, template);
          $('summary').replaceChildren();
          for (const [label, value] of [['Keywords', data.any.join(', ')],['Require',data.require.join(', ')],
            ['Exclude',data.exclude.join(', ')],['Search in',$('scope').selectedOptions[0].text],
            ['Job type',data.types.join(', ')],['Unclear pay',data.includeUnknown ? 'Include' : 'Exclude'],
            ['Minimum', '$' + data.minimum + '/hour · ' + data.range + ' rate'],['Group',result.profile.groupName],
            ['Bot', '@' + result.profile.username]]) {
            if (!value) continue;
            const row = document.createElement('div'), b = document.createElement('b');
            row.className = 'summaryrow';
            b.textContent = value;
            row.append(label,b);
            $('summary').append(row);
          }
          $('notice').textContent = '';
        }
      } catch (e) { error(e.message); return; }
    }
    step = index;
    steps.forEach((button,i) => {
      button.disabled = i > index + 1;
      if (index === i) button.setAttribute('aria-current','step');
      else button.removeAttribute('aria-current');
      $(pages[i]).hidden = index !== i;
    });
    $('back').textContent = ['Clear all','Back to filters','Back to Telegram'][index];
    $('next').hidden = index === 2;
    $('next').querySelector('span').textContent = index ? 'Review alert' : 'Continue to Telegram';
    preview();
    $('builder').scrollIntoView({block:'start'});
  }
  function reset(clear) {
    terms = clear ? [] : ['GoHighLevel','GHL'];
    for (const id of ['keyword','required','exclude']) $(id).value = '';
    $('minimum').value = clear ? 0 : 8;
    $('range').value = 'lower';
    $('scope').value = 'both';
    $('unknown').checked = false;
    types.forEach(box => box.checked = clear || box.value !== 'gig');
    current = 0;
    drawTags();
  }
  $('reset').onclick = () => reset(false);
  $('back').onclick = () => step ? show(step-1) : reset(true);
  $('next').onclick = () => show(step+1);
  steps.forEach((button,i) => button.onclick = () => show(i));
  $('more').onclick = () => {current = (current+1)%samples.length;preview();};
  $('prev').onclick = () => {current = (current+samples.length-1)%samples.length;preview();};
  document.querySelectorAll('[data-help]').forEach(button => {
    button.onclick = event => {
      event.preventDefault();
      if (isOpen(mobile)) mobile.hidePopover();
      $('info').showModal();
    };
  });
  $('edit').onclick = () => {
    fields.forEach((field,i) => $(field).value = samples[current][i] || '');
    $('custom').showModal();
  };
  $('listing').onsubmit = e => {
    e.preventDefault();
    const custom = fields.map(field => $(field).value.trim());
    if (!custom[0] || !custom[3]) return;
    samples[5] = custom;
    current = 5;
    $('custom').close();
    preview();
  };
  document.querySelector('.inside').addEventListener('input',preview);
  $('simulate').onclick = () => {
    const run = simulate(result.filter, samples);
    $('stats').textContent = run.accepted + ' of ' + samples.length + ' jobs matched. ' +
      run.duplicates + ' duplicate alerts on the second check.';
    $('outbox').replaceChildren();
    for (const record of run.records) {
      const row = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = record.title;
      const body = document.createElement('p');
      body.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere';
      body.textContent = record.text;
      row.append(summary,body);
      $('outbox').append(row);
    }
    if (!run.records.length) $('stats').textContent += ' Try a different keyword or listing.';
    $('report').showModal();
  };
  $('download').onclick = () => {
    const anchor = document.createElement('a');
    anchor.href = URL.createObjectURL(new Blob([result.source], {type:'text/plain;charset=utf-8'}));
    anchor.download = result.profile.username + '.gs';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(anchor.href),30000);
    $('notice').textContent = 'Download requested. Alerts are still offline.';
  };
  $('copy').onclick = async () => {
    try {await navigator.clipboard.writeText(result.source); $('notice').textContent = 'Script copied.';}
    catch { $('notice').textContent = 'Clipboard unavailable. Download the script instead.'; }
  };
  drawTags();
})();
