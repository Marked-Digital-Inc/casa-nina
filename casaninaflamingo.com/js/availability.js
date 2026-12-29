/* ============================================================================
   Casa Nina Flamingo — availability calendar (book.html)

   · Fetches /api/availability (see api/availability.js). Blocked ranges are
     [start, end) with the end exclusive, so a guest may check in on the day
     another party checks out.
   · States, all shown honestly in the note under the calendar:
       loading       while /api/availability is fetched (the page's own text)
       live          feed connected: booked nights are dimmed
       connecting    no feed yet (status "unconfigured"/"error", or the request
                     fails): every date shows as open and the note says the
                     live calendar is being connected
       demo          book.html?demo=1 renders sample bookings so the design
                     can be reviewed before the feed exists (never on by default)
   · Picking a start and end date fills #checkin / #checkout in the form, and
     typing dates into the form highlights them here. If a booking lies between
     the two, the second date becomes the new check-in (2026-12-29).
   · Two months side by side from 760px up, one below. Past dates disabled.
   · The line under the calendar states the stay rules for the picked dates:
     four-night minimum; over the holidays (nights of December 17 to January 7,
     the Holiday season on rates.html) seven nights and the Full Casa only.
     It never blocks a request: the team confirms every one personally.
   · The same line gives the estimated stay total: every night is added up at
     its own rate (RATES below, the figures on rates.html, plus the January
     rate), so a stay across two seasons is right. It shows the Full Casa and
     the Half Casa, or only the one the guest has chosen (then with a price per
     guest). A stay under the minimum gets the price of the shortest stay
     instead. The [data-cal-inc] note (what is included, taxes and fees) shows
     with any price; its wording is in book.html.
   · The January rate (window.CN_JANUARY_RATE, set in main.js): its nights get
     a gold dot, the line under the calendar names the rate, and those nights
     are not holiday nights (January 6 and 7, 2027: four-night minimum and
     the Half Casa offered). Links with data-cal-month="YYYY-MM", and
     book.html?month=YYYY-MM, open the calendar on that month.
   No dependencies.
   ============================================================================ */
(function(){
  'use strict';

  var root = document.getElementById('availability-calendar');
  if (!root) return;

  var endpoint   = root.getAttribute('data-endpoint') || '/api/availability';
  var monthsEl   = root.querySelector('[data-cal-months]');
  var noteEl     = root.querySelector('[data-cal-note]') || document.querySelector('[data-cal-note]');   /* 2026-12-08: the note sits in the small print under the form buttons */
  var pickEl     = root.querySelector('[data-cal-pick]');
  var incEl      = root.querySelector('[data-cal-inc]');              /* "Includes ... Taxes & Airbnb fees ..." */
  var prevBtn    = root.querySelector('[data-cal-prev]');
  var nextBtn    = root.querySelector('[data-cal-next]');
  var badgeEl    = root.querySelector('[data-cal-badge]');
  var checkinEl  = document.getElementById('checkin');
  var checkoutEl = document.getElementById('checkout');
  var optionEl   = document.getElementById('option');
  var MIN_NIGHTS = 4, HOLIDAY_MIN_NIGHTS = 7;
  var JR = window.CN_JANUARY_RATE && window.CN_JANUARY_RATE.active ? window.CN_JANUARY_RATE : null;
  var HOLIDAY_ENDS = JR ? 'January\u00a05' : 'January\u00a07';   /* the January rate takes January 6 and 7, 2027 */

  /* Nightly rates in USD. These are the figures printed on rates.html: when a rate
     changes, change it in both places. The January rate comes from js/january.js. */
  var RATES = {
    holiday: { full: 3499, half: null },                            /* December 17 to January 7; no Half Casa */
    high:    { full: 2499, half: 999 },                             /* January 8 to May 31, November 1 to December 16 */
    quiet:   { full: 2199, half: 799 },                             /* June 1 to August 31 */
    green:   { full: 1999, half: 699 }                              /* September 1 to October 31 */
  };
  var CASAS = { full: { name: 'Full\u00a0Casa', guests: 14 }, half: { name: 'Half\u00a0Casa', guests: 6 } };

  /* The form's Booking Option starts on Full Casa, so its value alone does not say the
     guest chose it. They have once they change it, use a "Check Full/Half Casa dates"
     button, or arrive on a link with ?option=. Until then both totals show. */
  var optionChosen = /[?&]option=(full|half)(&|$)/.test(location.search);

  var NOTES = {
    loading:    'Loading live availability\u2026',
    live:       'Availability is refreshed a few times a day from our booking calendar. Every request is confirmed personally by our team.',
    connecting: 'Live availability is being connected. Choose your dates and our team will confirm them personally, usually the same day.',
    demo:       'Sample availability for design review. Live dates appear here once the booking calendar is connected.'
  };

  var today = stripTime(new Date());
  var view  = new Date(today.getFullYear(), today.getMonth(), 1);   // first visible month
  var blocked = [];                                                  // [[Date start, Date end), ...]
  var selStart = null, selEnd = null;

  /* ---------- helpers ---------- */
  function stripTime(d){ return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function iso(d){ return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function pad(n){ return (n < 10 ? '0' : '') + n; }
  function fromIso(s){ var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(d, n){ var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function sameDay(a, b){ return a && b && a.getTime() === b.getTime(); }
  function nightsBetween(a, b){ return Math.round((b - a) / 86400000); }
  function isBlockedNight(d){                       /* is the night starting on d unavailable? */
    for (var i = 0; i < blocked.length; i++){ if (d >= blocked[i][0] && d < blocked[i][1]) return true; }
    return false;
  }
  function rangeHasBlockedNight(a, b){ for (var d = new Date(a); d < b; d = addDays(d, 1)){ if (isBlockedNight(d)) return true; } return false; }
  function isPromoNight(d){ return !!(JR && JR.isNight(d)); }
  function isHolidayNight(d){ if (isPromoNight(d)) return false; var m = d.getMonth(), day = d.getDate(); return (m === 11 && day >= 17) || (m === 0 && day <= 7); }   /* same rule as js/rates.js, minus January-rate nights */
  function rangeHasHolidayNight(a, b){ for (var d = new Date(a); d < b; d = addDays(d, 1)){ if (isHolidayNight(d)) return true; } return false; }
  function nightRate(d, casa){                      /* USD for the night starting on d; null if that casa is not offered */
    if (isPromoNight(d)) return JR[casa];
    if (isHolidayNight(d)) return RATES.holiday[casa];
    var m = d.getMonth();
    return (m >= 5 && m <= 7 ? RATES.quiet : m === 8 || m === 9 ? RATES.green : RATES.high)[casa];
  }
  function quote(a, b, casa){                       /* the nights of [a, b) added up: { total, parts: [{ rate, nights }] } */
    var total = 0, parts = [], at = {};
    for (var d = new Date(a); d < b; d = addDays(d, 1)){
      var r = nightRate(d, casa); if (r === null) return null;
      if (at[r] === undefined){ at[r] = parts.length; parts.push({ rate: r, nights: 0 }); }
      parts[at[r]].nights++; total += r;
    }
    return { total: total, parts: parts };
  }
  function usd(n){ return '$' + Math.round(n).toLocaleString('en-US'); }
  function monthsVisible(){ return window.matchMedia('(min-width: 760px)').matches ? 2 : 1; }
  var fmtMonth = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });
  var fmtLong  = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  var fmtShort = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
  var WEEKDAYS = ['S','M','T','W','T','F','S'];

  /* ---------- render ---------- */
  function render(){
    monthsEl.innerHTML = '';
    var n = monthsVisible();
    for (var i = 0; i < n; i++){
      monthsEl.appendChild(renderMonth(new Date(view.getFullYear(), view.getMonth() + i, 1)));
    }
    prevBtn.disabled = view <= new Date(today.getFullYear(), today.getMonth(), 1);
    updatePick();
  }

  function renderMonth(first){
    var wrap = document.createElement('div'); wrap.className = 'avail__month';
    var h = document.createElement('h3'); h.className = 'avail__title'; h.textContent = fmtMonth.format(first); wrap.appendChild(h);

    var grid = document.createElement('div'); grid.className = 'avail__grid'; grid.setAttribute('role', 'group'); grid.setAttribute('aria-label', fmtMonth.format(first));
    WEEKDAYS.forEach(function(w){ var c = document.createElement('span'); c.className = 'avail__wd'; c.textContent = w; grid.appendChild(c); });

    var lead = first.getDay();                                  /* Sunday-first, matching the audience's calendars */
    for (var i = 0; i < lead; i++){ var pad_ = document.createElement('span'); pad_.className = 'avail__pad'; grid.appendChild(pad_); }

    var days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    for (var d = 1; d <= days; d++){
      var date = new Date(first.getFullYear(), first.getMonth(), d);
      var b = document.createElement('button'); b.type = 'button'; b.className = 'avail__day';
      b.textContent = d; b.setAttribute('data-date', iso(date));
      var past = date < today, blockedNight = isBlockedNight(date);
      var label = fmtLong.format(date);
      if (past){ b.disabled = true; b.classList.add('is-past'); }
      else if (blockedNight){ b.classList.add('is-blocked'); label += ', booked'; }
      else if (isPromoNight(date)){ b.classList.add('is-promo'); label += ', January rate'; }
      if (sameDay(date, today)) b.classList.add('is-today');
      if (selStart && sameDay(date, selStart)) b.classList.add('is-start');
      if (selEnd && sameDay(date, selEnd)) b.classList.add('is-end');
      if (selStart && selEnd && date > selStart && date < selEnd) b.classList.add('is-range');
      if (selStart && !selEnd && sameDay(date, selStart)) b.setAttribute('aria-pressed', 'true');
      b.setAttribute('aria-label', label);
      grid.appendChild(b);
    }
    wrap.appendChild(grid);
    return wrap;
  }

  /* ---------- selection ---------- */
  function onDayClick(e){
    var btn = e.target.closest('.avail__day'); if (!btn || btn.disabled) return;
    var date = fromIso(btn.getAttribute('data-date'));
    if (!selStart || selEnd || date <= selStart){
      /* first click, or restarting: check-in cannot be a booked night */
      if (btn.classList.contains('is-blocked')){ say('That night is already booked. Choose another check-in date.'); return; }
      selStart = date; selEnd = null; clearInputs(); render(); return;
    }
    /* second click = check-out (that day itself may be someone else's check-in) */
    if (rangeHasBlockedNight(selStart, date)){
      if (btn.classList.contains('is-blocked')){ say('Those dates include a booked night. Try a shorter stay or a different start.'); return; }
      /* a free day on the far side of a booking: start again from there, or the guest is stuck with the first check-in */
      selStart = date; clearInputs(); render();
      say('Those dates include a booked night, so check-in is now ' + fmtShort.format(date) + '. Choose your check-out date.'); return;
    }
    selEnd = date; render(); writeInputs();
  }

  function updatePick(){
    if (selStart && selEnd) showStay();
    else if (selStart) say('Check-in ' + fmtShort.format(selStart) + '. Now choose your check-out date.');
    else { pickEl.hidden = true; pickEl.textContent = ''; showIncludes(false); }
  }
  function say(msg){ pickEl.textContent = msg; pickEl.hidden = false; showIncludes(false); }
  function showIncludes(on){ if (incEl) incEl.hidden = !on; pickEl.classList.toggle('has-inc', !!(on && incEl)); }

  /* Jan 11 -> Jan 15 . 4 nights . Full Casa: Est. $7,996 USD ($1,999/nt) . Half Casa: Est. $2,796 USD ($699/nt) */
  function showStay(){
    var n = nightsBetween(selStart, selEnd), holiday = rangeHasHolidayNight(selStart, selEnd);
    var min = holiday ? HOLIDAY_MIN_NIGHTS : MIN_NIGHTS;
    var chosen = optionChosen && optionEl ? optionEl.value : '';
    var casas = holiday ? ['full'] : chosen ? [chosen] : ['full', 'half'];
    var line = [[fmtShort.format(selStart) + ' \u2192 ' + fmtShort.format(selEnd)], [n + (n === 1 ? ' night' : ' nights')]];

    if (holiday && chosen === 'half') line.push(['the Half Casa is not offered over the holidays, December\u00a017\u00a0\u2013\u2060\u00a0' + HOLIDAY_ENDS]);   /* the dates never split, even after the dash */
    if (n < min){
      line.push([min + (holiday ? '-night minimum over the holidays' : '-night minimum applies') + ' (' + min + '\u00a0nights from ' +
        casas.map(function(c){ return usd(shortestStay(min, c)) + '\u00a0USD ' + CASAS[c].name; }).join(' / ') + ')']);
    } else {
      casas.forEach(function(c){ line.push(casaTotal(c, casas.length === 1)); });
    }
    writeLine(line);
    showIncludes(true);
  }

  /* What the shortest allowed stay from the picked check-in costs. Four nights that would
     run into the holidays are priced at the check-in night's rate: they can start earlier. */
  function shortestStay(min, casa){
    var end = addDays(selStart, min);
    if (min === MIN_NIGHTS && rangeHasHolidayNight(selStart, end)) return min * nightRate(selStart, casa);
    return quote(selStart, end, casa).total;
  }

  /* Full Casa: <strong>Est. $7,996 USD</strong> ($1,999/nt . ~$571/guest for 14) */
  function casaTotal(casa, perGuest){
    var q = quote(selStart, selEnd, casa), strong = document.createElement('strong'), detail = document.createElement('span');
    strong.textContent = 'Est.\u00a0' + usd(q.total) + '\u00a0USD';
    var how = q.parts.length === 1 ? usd(q.parts[0].rate) + '/nt'
      : q.parts.map(function(p, i){ return p.nights + (i ? '' : p.nights === 1 ? '\u00a0night' : '\u00a0nights') + '\u00a0at\u00a0' + usd(p.rate); }).join(' + ');
    if (perGuest) how += ' \u00b7 ~' + usd(q.total / CASAS[casa].guests) + '/guest\u00a0for\u00a0' + CASAS[casa].guests;
    detail.className = 'avail__how'; detail.textContent = '(' + how + ')';
    return [CASAS[casa].name + ':\u00a0', strong, ' ', detail];
  }

  /* Each part of the line is its own segment, so it wraps between parts and never starts a row with a dot (styles.css). */
  function writeLine(line){
    var clip = document.createElement('span'), segs = document.createElement('span');
    clip.className = 'avail__line'; segs.className = 'avail__segs'; clip.appendChild(segs);
    line.forEach(function(parts, i){
      var seg = document.createElement('span'); seg.className = 'avail__seg';
      if (i){ var dot = document.createElement('span'); dot.className = 'avail__dot'; dot.textContent = ' \u00b7 '; seg.appendChild(dot); }
      parts.forEach(function(p){ seg.appendChild(typeof p === 'string' ? document.createTextNode(p) : p); });
      segs.appendChild(seg);
    });
    if (!pickEl.hidden && pickEl.textContent === clip.textContent) return;      /* unchanged: a screen reader is not told twice */
    pickEl.textContent = ''; pickEl.appendChild(clip); pickEl.hidden = false;
  }

  function writeInputs(){
    if (checkinEl)  checkinEl.value  = iso(selStart);
    if (checkoutEl) checkoutEl.value = iso(selEnd);
  }
  function clearInputs(){ if (checkinEl) checkinEl.value = ''; if (checkoutEl) checkoutEl.value = ''; }

  /* typed dates in the form reflect back onto the calendar */
  function fromInputs(){
    var a = checkinEl && checkinEl.value ? fromIso(checkinEl.value) : null;
    var b = checkoutEl && checkoutEl.value ? fromIso(checkoutEl.value) : null;
    if (a && b && b > a){ selStart = a; selEnd = b; view = new Date(a.getFullYear(), a.getMonth(), 1); }
    else if (a){ selStart = a; selEnd = null; view = new Date(a.getFullYear(), a.getMonth(), 1); }
    render();
  }

  /* ---------- data ---------- */
  function setState(state){
    root.setAttribute('data-state', state);
    noteEl.textContent = NOTES[state];
    if (badgeEl){ badgeEl.hidden = state !== 'demo'; badgeEl.textContent = state === 'demo' ? 'Sample data' : ''; }
  }

  function sampleBlocked(){
    /* Relative to today so the review never goes stale: a few stays over the next three months. */
    var m = today.getMonth(), y = today.getFullYear();
    function r(mo, d1, d2){ return [new Date(y, m + mo, d1), new Date(y, m + mo, d2)]; }
    return [r(0, 24, 29), r(1, 3, 9), r(1, 15, 20), r(2, 1, 8), r(2, 22, 27)];
  }

  function load(){
    if (/[?&]demo=1/.test(location.search)){ blocked = sampleBlocked(); setState('demo'); render(); return; }
    var ctrl = ('AbortController' in window) ? new AbortController() : null;
    var timer = ctrl && setTimeout(function(){ ctrl.abort(); }, 4000);
    fetch(endpoint, { signal: ctrl && ctrl.signal })
      .then(function(r){ if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function(data){
        clearTimeout(timer);
        if (data && data.status === 'live' && Array.isArray(data.blocked)){
          blocked = data.blocked.map(function(p){ return [fromIso(p[0]), fromIso(p[1])]; });
          setState('live');
        } else { setState('connecting'); }
        render();
      })
      .catch(function(){ clearTimeout(timer); setState('connecting'); render(); });
  }

  /* ---------- wire up ---------- */
  monthsEl.addEventListener('click', onDayClick);
  prevBtn.addEventListener('click', function(){ view = new Date(view.getFullYear(), view.getMonth() - 1, 1); render(); });
  nextBtn.addEventListener('click', function(){ view = new Date(view.getFullYear(), view.getMonth() + 1, 1); render(); });
  if (checkinEl)  checkinEl.addEventListener('change', fromInputs);
  if (checkoutEl) checkoutEl.addEventListener('change', fromInputs);
  function chose(){ optionChosen = true; if (selStart && selEnd) updatePick(); }
  if (optionEl)   optionEl.addEventListener('change', chose);
  document.addEventListener('click', function(e){ if (e.target.closest && e.target.closest('[data-option]')) chose(); });   /* book.html has set the option by now */

  /* Open the calendar on a given month: data-cal-month="2027-01" on a link, or book.html?month=2027-01 */
  function showMonth(ym){
    var m = /^(\d{4})-(\d{2})$/.exec(ym || ''); if (!m) return;
    var target = new Date(+m[1], +m[2] - 1, 1);
    if (target < new Date(today.getFullYear(), today.getMonth(), 1)) return;
    if (!selStart) { view = target; render(); }
  }
  document.addEventListener('click', function(e){
    var a = e.target.closest ? e.target.closest('[data-cal-month]') : null;
    if (a) showMonth(a.getAttribute('data-cal-month'));
  });
  var qMonth = /[?&]month=(\d{4}-\d{2})/.exec(location.search);
  if (qMonth) view = (function(){ var p = qMonth[1].split('-'); var t = new Date(+p[0], +p[1] - 1, 1); return t < view ? view : t; })();
  var mq = window.matchMedia('(min-width: 760px)');
  (mq.addEventListener ? mq.addEventListener('change', render) : mq.addListener(render));

  setState('loading'); render(); load();   /* 2026-12-22: starts as "Loading live availability"; the fallback note shows only if the feed fails */
})();
