/* RCIP prototype: state, router and screens. Vanilla JS, all state in memory. */
(function () {
  'use strict';
  const R = window.RCIP;
  const { log, sim, wait } = R;
  const $ = sel => document.querySelector(sel);

  const SCREENS = ['C1', 'C2', 'C3', 'T', 'W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7'];
  const NAMES = { C1: 'Return', C2: 'Preview', C3: 'Drop-off', T: 'Store', W1: 'Desk', W2: 'Case', W3: 'Grade', W4: 'Photos', W5: 'Refund', W6: 'Route', W7: 'Done' };
  const STEPS = [['W2', 'Case'], ['W3', 'Grade'], ['W4', 'Photos'], ['W5', 'Refund'], ['W6', 'Route'], ['W7', 'Done']];
  const AUTO_RETRY_MS = 10000;

  /* ---------- State ---------- */

  const settings = { store: 'A', item: 'poang', failNext: false };
  let run = 0;          // goes up on reset, so late answers from an old run are ignored
  let served = 0;
  let c = newCase();    // the current return case

  function newCase() {
    return {
      screen: 'C1', picked: false, reason: null, note: '', error: null,
      sealed: null, answers: {}, photos: [false, false],
      lookup: 'order', lookupError: '', busy: null, disputed: false,
      refund: { status: 'none', key: '', attempts: [], ref: '', retryAt: 0 },
      ledger: new Map(),  // the sample case is reused, so every run gets its own provider ledger
      override: { open: false, route: null, reason: null, error: '' },
      route: null,        // accepted route
      clock: { base: 0, step: null, since: 0, extra: 0, done: null }
    };
  }

  const item = () => R.ITEMS[settings.item];
  const store = () => R.STORES[settings.store];
  const grade = () => R.deriveGrade(c.sealed === true, c.answers);
  const recommendation = () => R.recommendRoute(item(), grade().grade, c.answers);
  const isCurrent = (kase, r) => r === run && kase === c;

  /* ---------- Formatting ---------- */

  const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const eur = n => (n < 0 ? '−' : '') + 'EUR ' + Math.abs(n).toFixed(2);
  const mmss = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  const words = s => Math.floor(s / 60) + ' min ' + String(Math.floor(s % 60)).padStart(2, '0') + ' s';
  const icon = n => `<svg class="icon" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const art = n => `<svg class="art" aria-hidden="true"><use href="#art-${n}"/></svg>`;
  const status = (tone, text) => `<span class="status ${tone}">${icon({ ok: 'check', wait: 'clock', bad: 'alert', off: 'minus' }[tone])}${text}</span>`;
  const shortSlid = () => '…' + store().slid.slice(-5);

  /* ---------- Desk-time clock (K1, simulated) ---------- */

  const stepSeconds = kase => (kase.sealed ? R.STEP_SECONDS_SEALED : R.STEP_SECONDS);

  function clockEnter(screen) {
    const k = c.clock;
    if (k.step) k.base += (stepSeconds(c)[k.step] || 0) + k.extra;
    k.extra = 0; k.step = null;
    if (screen === 'W7') k.done = k.base;
    else if (stepSeconds(c)[screen] && k.done === null) { k.step = screen; k.since = Date.now(); }
  }
  function clockNow() {
    const k = c.clock;
    if (k.done !== null) return k.done;
    if (!k.step) return k.base;
    const budget = (stepSeconds(c)[k.step] || 0) + k.extra;
    // eases towards the estimate for this step and never passes it
    return k.base + budget * (1 - Math.exp(-(Date.now() - k.since) / 9000));
  }

  /* ---------- Router ---------- */

  function go(screen) {
    const from = c.screen;
    c.error = null;
    if (screen[0] === 'W' && screen !== 'W1' && STEPS.findIndex(s => s[0] === screen) > STEPS.findIndex(s => s[0] === from)) clockEnter(screen);
    c.screen = screen;
    render(true);
  }

  const back = { C2: 'C1', C3: 'C2', W3: 'W2', W4: 'W3', W5: () => (c.sealed ? 'W2' : R.photosRequired(grade().grade) ? 'W4' : 'W3') };

  /* Fill in everything before `screen` with sample answers, so a jump always lands on a valid state. */
  function jump(screen) {
    run++;
    c = newCase();
    const n = SCREENS.indexOf(screen);
    const at = s => n >= SCREENS.indexOf(s);
    if (at('C2')) { c.picked = true; c.reason = R.REASONS[0]; }
    if (at('W3')) c.sealed = false;
    if (at('W4')) c.answers = { parts: 'yes', stable: 'yes', stains: 'no', scratches: 'yes', box: 'no' };
    if (at('W5')) c.photos = [true, true];
    if (at('W6')) {
      c.ledger.set(refundKey(), { ref: R.PSP_REF, amount: item().price });
      c.refund = { status: 'issued', key: refundKey(), attempts: [{ n: 1, status: 'ok' }], ref: R.PSP_REF, retryAt: 0 };
    }
    if (at('W7')) c.route = { id: recommendation().id, overridden: false, reason: null };
    if (at('W2')) STEPS.slice(0, STEPS.findIndex(s => s[0] === screen) + 1).forEach(s => clockEnter(s[0]));
    c.screen = screen;
    log.add('Demo', `jumped to ${screen === 'T' ? 'the store' : NAMES[screen]}, earlier steps filled with sample answers`);
    render(true);
  }

  function reset() {
    run++; served = 0;
    c = newCase();
    log.clear();
    render(true);
    say('Demo reset');
  }

  /* ---------- Actions ---------- */

  const refundKey = () => `rf_${R.CASE_ID}_1`;
  const say = text => { $('#live').textContent = text; };

  async function busy(name, work) {
    if (c.busy) return;
    const kase = c, r = run;
    kase.busy = name;
    render();
    await work();
    kase.busy = null;
    return isCurrent(kase, r);
  }

  async function sendRefund(kase, r) {
    const f = kase.refund;
    const attempt = { n: f.attempts.length + 1, status: 'sending' };
    f.attempts.push(attempt);
    f.status = attempt.n === 1 ? 'sending' : 'retrying';
    f.retryAt = 0;
    if (kase === c) render();
    const lostReply = attempt.n === 1 && settings.failNext;
    if (lostReply) settings.failNext = false;
    renderDock();
    try {
      const res = await sim.refund(kase.ledger, { key: f.key, amount: kase.amount, attempt: attempt.n }, lostReply);
      if (r !== run) return;
      attempt.status = 'ok';
      attempt.existing = res.existing;
      f.status = 'issued';
      f.ref = res.ref;
      log.add('RCIP', `refund_issued ×${kase.ledger.size} ${eur(kase.amount)} ref=${res.ref}`, 'ok');
      if (kase === c) say('Refund initiated, ' + eur(kase.amount));
    } catch (e) {
      if (r !== run) return;
      attempt.status = 'timeout';
      f.status = 'queued';
      f.retryAt = Date.now() + AUTO_RETRY_MS;
      if (kase === c) kase.clock.extra = R.K1.queuedExtra;
      log.add('RCIP', `refund queued, retry in ${AUTO_RETRY_MS / 1000} s with the same key`, 'wait');
      if (kase === c) say('Refund queued. RCIP retries automatically.');
      setTimeout(() => { if (r === run && f.status === 'queued') sendRefund(kase, r); }, AUTO_RETRY_MS);
    }
    if (kase === c) render();
  }

  const actions = {
    /* Customer */
    async check() {
      if (!c.picked) { c.error = 'item'; return render(); }
      if (!c.reason) { c.error = 'reason'; return render(); }
      if (await busy('check', () => sim.checkEligibility(item()))) go('C2');
    },
    toDropoff() { log.add('RCIP', `return ${R.CASE_ID} pre-registered, QR valid until 4 Jan 2027`); go('C3'); },
    toStore() { go('T'); },
    startDesk() { go('W1'); },

    /* Desk */
    async scan() { if (await busy('scan', () => sim.scanReturn(store()))) go('W2'); },
    lookupTab(v) { c.lookup = v; c.lookupError = ''; render(); },
    async find() {
      const val = id => ($('#' + id) || { value: '' }).value.trim();
      let ok, msg;
      if (c.lookup === 'order') {
        ok = val('order-no').replace(/\D/g, '') === '45017723';
        msg = 'No order with this number. The sample order is 4501-7723.';
      } else {
        const last4 = val('card-last4');
        ok = last4 === '4417' && Math.abs(parseFloat(val('card-amount').replace(',', '.')) - item().price) < 0.001;
        msg = /^\d{4}$/.test(last4) ? `No purchase found. The sample purchase is ${eur(item().price)}, card 4417.` : 'Enter the last 4 digits of the card.';
      }
      if (!ok) { c.lookupError = msg; return render(); }
      c.lookupError = '';
      actions.scan();
    },
    sealed(v) { c.sealed = v === 'yes'; c.answers = {}; c.photos = [false, false]; go(c.sealed ? 'W5' : 'W3'); },
    gradeNext() {
      if (!grade()) return;
      log.add('RCIP', `item_graded ${grade().grade} (${grade().because})`);
      go(R.photosRequired(grade().grade) ? 'W4' : 'W5');
    },
    async photo(v) {
      const n = Number(v);
      if (await busy('photo' + n, () => sim.takePhoto(n + 1))) { c.photos[n] = true; render(); }
    },
    toRefund() { if (c.photos.every(Boolean)) go('W5'); },
    async confirmRefund() {
      if (c.refund.status !== 'none') return; // a second tap never sends a second refund
      const kase = c, r = run;
      kase.amount = item().price;
      kase.refund.key = refundKey();
      kase.disputed = false;
      await sendRefund(kase, r);
      if (kase.refund.status !== 'issued') return;
      await wait(1500);
      if (isCurrent(kase, r) && c.screen === 'W5' && kase.refund.attempts.length === 1) go('W6');
    },
    retry() { if (c.refund.status === 'queued') sendRefund(c, run); },
    dispute() { c.disputed = !c.disputed; render(); },
    toRoute() { go('W6'); },
    openLog() { dock.log = true; renderDock(); },
    overrideOpen() { c.override = { open: !c.override.open, route: null, reason: null, error: '' }; render(); },
    overrideRoute(v) { c.override.route = v; c.override.error = ''; render(); },
    overrideReason(v) { c.override.reason = v; c.override.error = ''; render(); },
    accept() { finish({ id: recommendation().id, overridden: false, reason: null }); },
    override() {
      const o = c.override;
      if (!o.route) { o.error = 'Choose a route.'; return render(); }
      if (!o.reason) { o.error = 'Choose a reason. Every override needs one.'; return render(); }
      finish({ id: o.route, overridden: true, reason: o.reason });
    },
    next() {
      log.add('RCIP', 'desk ready for the next customer');
      served++;
      c = newCase();
      c.picked = true; c.reason = R.REASONS[0];
      go('W1');
    },
    back() { const b = back[c.screen]; if (b) go(typeof b === 'function' ? b() : b); }
  };

  async function finish(route) {
    if (c.busy) return;
    c.route = route; // stamps the route on the tag while the label prints
    const ok = await busy('print', async () => {
      const kase = c, r = run, to = R.ROUTES[route.id];
      log.add('RCIP', `disposition_decided ${to.name}${route.overridden ? `, override reason: ${route.reason}` : ', recommendation accepted'}`);
      await sim.printLabel(store(), to, priceTag(route.id));
      if (!isCurrent(kase, r)) return;
      await sim.createTask(store(), to);
    });
    if (ok) go('W7');
  }

  function priceTag(routeId) {
    const rec = recommendation();
    return routeId === 'asis' && rec.id === 'asis' ? rec.price : null;
  }

  /* ---------- Customer screens (phone) ---------- */

  const phoneBar = (title, backTo) => `
    <div class="p-bar">${backTo ? `<button type="button" class="icon-btn" data-act="back" aria-label="Back">${icon('back')}</button>` : ''}<span>${title}</span></div>`;

  function C1() {
    const it = item();
    const line = (o, sel) => `
      <div class="line ${sel ? '' : 'is-off'}">
        <span class="thumb">${art(o.art)}</span>
        <span class="line-text"><b>${o.name}</b><span>1 × ${eur(o.price)}</span>${o.note ? `<span>${o.note}</span>` : ''}</span>
        ${sel ? `<span class="box" aria-hidden="true">${icon('check')}</span>` : `<span class="tagline">${o.tag}</span>`}
      </div>`;
    return `${phoneBar('My purchases')}
      <div class="p-body">
        <h1 tabindex="-1">Start a return</h1>
        <p class="sub">Order ${R.ORDER.id}, delivered ${R.ORDER.delivered}</p>
        <div class="lines" role="group" aria-label="Items in this order">
          <label class="pick"><input type="checkbox" class="sr" id="pick" data-change="pick" ${c.picked ? 'checked' : ''}>${line({ ...it }, true)}</label>
          ${R.ORDER.others.map(o => line(o, false)).join('')}
        </div>
        ${c.error === 'item' ? `<p class="error" role="alert">${icon('alert')}Select the item you want to return.</p>` : ''}
        <div class="reasons" role="radiogroup" aria-labelledby="why-label"><p id="why-label">Why are you returning it?</p>
          ${R.REASONS.map((r, i) => `<label><input type="radio" class="sr" name="reason" id="reason-${i}" value="${r}" data-change="reason" ${c.reason === r ? 'checked' : ''}><span class="chip">${r}</span></label>`).join('')}
        </div>
        ${c.error === 'reason' ? `<p class="error" role="alert">${icon('alert')}Choose a reason.</p>` : ''}
        <label class="field"><span>Tell us more (optional)</span><textarea id="note" rows="2" maxlength="200" data-input="note" placeholder="Up to 200 characters">${esc(c.note)}</textarea></label>
      </div>
      <div class="p-foot"><button type="button" class="primary" data-act="check">${c.busy === 'check' ? `<span class="spin"></span>Checking` : 'Check eligibility'}</button></div>`;
  }

  function C2() {
    return `${phoneBar('Return preview', true)}
      <div class="p-body">
        <div class="hero-item">${art(item().art)}</div>
        <h1 tabindex="-1">You can return the ${item().name}</h1>
        <p>${status('ok', 'Eligible')}</p>
        <section class="block">
          <h2>Why</h2>
          <p>Opened items are accepted with the original packaging and tags, within 365 days of delivery. Today is day 98.</p>
          <p class="fine">${R.POLICY}</p>
        </section>
        <section class="block">
          <h2>Your refund</h2>
          <p class="money">${eur(item().price)}</p>
          <p>Back to your original card ${R.CARD}</p>
          <p class="fine">Final amount after the item is checked in store. Opened items with damage may be refunded partially.</p>
        </section>
      </div>
      <div class="p-foot"><button type="button" class="primary" data-act="toDropoff">Choose drop-off</button></div>`;
  }

  function qrSvg() {
    const n = 25; let d = '';
    for (let y = 0; y < n; y++) {
      const row = parseInt(R.QR.slice(y * 8, y * 8 + 8), 16);
      for (let x = 0; x < n; x++) if ((row >>> (31 - x)) & 1) d += `M${x} ${y}h1v1h-1z`;
    }
    return `<svg class="qr" viewBox="-2 -2 29 29" role="img" aria-label="Return QR code" shape-rendering="crispEdges"><path fill="#fff" d="M-2-2h29v29H-2z"/><path d="${d}"/></svg>`;
  }

  function C3() {
    return `${phoneBar('Drop-off', true)}
      <div class="p-body">
        <h1 tabindex="-1">Bring it to the store</h1>
        <div class="options" role="group" aria-label="Drop-off options">
          <div class="option is-on"><span class="dot"></span><span><b>In store, Madrid region</b><span>Returns desk open 10:00–21:00</span></span></div>
          <div class="option"><span class="dot"></span><span><b>Parcel</b><span>Up to 10 kg, not for this item</span></span></div>
          <div class="option"><span class="dot"></span><span><b>Collection from home</b><span>For a fee, not in the pilot yet</span></span></div>
        </div>
        <div class="pass">
          ${qrSvg()}
          <p><b>Show this at the returns desk</b></p>
          <p class="fine">Valid 14 days, until 4 Jan 2027. Also sent by e-mail.</p>
        </div>
        <section class="block">
          <h2>Before you go</h2>
          <ul class="tips"><li>Keep all parts and instructions</li><li>Repack in the original box if you can</li><li>Bring the card you paid with</li></ul>
        </section>
      </div>
      <div class="p-foot"><button type="button" class="primary" data-act="toStore">Go to the store</button></div>`;
  }

  function T() {
    return `<div class="arrive">
        <div class="arrive-text">
          <h1 tabindex="-1">Next morning, at the store</h1>
          <p>Lucía T. brings the ${item().name} back. The box is open and torn, and there is a scratch on the ${item().art === 'chair' ? 'armrest' : 'front'}.</p>
          <p>Marta works at the returns desk of store ${store().number}. Eight people are waiting.</p>
          <button type="button" class="primary" data-act="startDesk">Start at the desk</button>
        </div>
        <div class="arrive-art">${art(item().art)}<svg class="hang" viewBox="0 0 90 150" aria-hidden="true"><path d="M46 0q-6 16 0 34" fill="none" stroke="#6d5a3c" stroke-width="2"/><path d="M22 26h48l14 18v98H8V44z" fill="#dcc9ab"/><circle cx="46" cy="42" r="6" fill="#d5dbda"/><path d="M20 72h52M20 90h52M20 108h34" stroke="#b7a07a" stroke-width="3"/></svg></div>
      </div>`;
  }

  /* ---------- Desk screens (tablet) ---------- */

  function tabHead() {
    const running = c.clock.step || c.clock.done !== null;
    return `<div class="t-head">
        <span class="t-place"><b>Returns desk</b> Store ${store().number}</span>
        <span class="t-clock ${running ? '' : 'is-idle'}" id="clock-box"><span>Desk time</span><b id="clock">${mmss(clockNow())}</b><span>target 5:00, simulated clock</span></span>
        <span class="t-user"><span class="online"><i></i>Online</span> Marta</span>
      </div>`;
  }

  function steps() {
    const now = STEPS.findIndex(s => s[0] === c.screen);
    const canBack = back[c.screen] && c.refund.status === 'none' && !c.busy;
    return `<div class="t-steps">
        ${canBack ? `<button type="button" class="back" data-act="back">${icon('back')}Back</button>` : '<span class="back-space"></span>'}
        <ol>${STEPS.map((s, i) => {
          const skipped = c.sealed && (s[0] === 'W3' || s[0] === 'W4');
          const cls = skipped ? 'skipped' : i < now || c.screen === 'W7' ? 'done' : i === now ? 'now' : '';
          return `<li class="${cls}" ${i === now ? 'aria-current="step"' : ''}><span class="n">${cls === 'done' ? icon('check') : i + 1}</span>${s[1]}${skipped ? '<span class="sr"> skipped</span>' : ''}</li>`;
        }).join('')}</ol>
      </div>`;
  }

  /* The swing tag: fills in as the case moves on. */
  let stamped = {};
  function tag() {
    const g = c.sealed !== null ? grade() : null;
    const f = c.refund;
    const refundText = { none: '', sending: 'Sending', queued: 'Queued', retrying: 'Retrying', issued: 'Initiated' }[f.status];
    const rows = [
      ['Item', item().name],
      ['Grade', g ? `<b class="tag-grade">${g.grade}</b>` : ''],
      ['Refund', refundText ? `${eur(item().price)}<small class="${f.status === 'issued' ? '' : 'is-wait'}">${refundText}</small>` : ''],
      ['Route', c.route ? R.ROUTES[c.route.id].name : '']
    ];
    const html = `<aside class="rail" aria-label="Item tag"><div class="tag">
        <span class="hole"></span>
        <p class="tag-id"><span>Item ID</span>${store().slid.replace(/-(\d+)$/, '-<b>$1</b>')}</p>
        <dl>${rows.map(([k, v]) => {
          const fresh = v && stamped[k] !== v;
          stamped[k] = v;
          return `<div><dt>${k}</dt><dd class="${v ? (fresh && k !== 'Item' ? 'stamp' : '') : 'empty'}">${v || '<span class="sr">not set yet</span>'}</dd></div>`;
        }).join('')}</dl>
      </div></aside>`;
    return html;
  }

  const desk = (main, foot, rail) => `${tabHead()}${steps()}<div class="t-body"><div class="work"><div class="scroll">${main}</div>${foot ? `<div class="t-foot">${foot}</div>` : ''}</div>${rail || tag()}</div>`;

  function W1() {
    const scanning = c.busy === 'scan';
    return `${tabHead()}
      <div class="t-body home">
        <div class="work"><div class="scroll">
          <h1 tabindex="-1">Scan to open a return</h1>
          <button type="button" class="scanner ${scanning ? 'is-reading' : ''}" data-act="scan" aria-label="Simulate scan of the customer’s QR code">
            <span class="finder">${scanning ? qrSvg() : icon('camera')}<i class="beam"></i></span>
            <span class="scan-text">${scanning ? 'Reading QR code' : 'Scan QR or receipt barcode'}</span>
            <span class="scan-cta">${scanning ? '<span class="spin"></span>Opening case' : 'Simulate scan'}</span>
          </button>
        </div></div>
        <div class="side">
          <section>
            <h2>Queue</h2>
            <dl class="queue">
              <div><dt>Pre-registered<span>Fast lane</span></dt><dd>${3 - (served % 3)}<span>waiting</span></dd></div>
              <div><dt>Walk-in<span>Average wait 6 min</span></dt><dd>5<span>waiting</span></dd></div>
            </dl>
          </section>
          <section>
            <h2>No QR code?</h2>
            <div class="seg wide" role="group" aria-label="Find by">
              <button type="button" data-act="lookupTab" data-v="order" aria-pressed="${c.lookup === 'order'}">Order number</button>
              <button type="button" data-act="lookupTab" data-v="card" aria-pressed="${c.lookup === 'card'}">Card</button>
            </div>
            <form data-submit="find" novalidate>
              ${c.lookup === 'order'
                ? `<label class="field"><span>Order number</span><input id="order-no" inputmode="numeric" autocomplete="off" placeholder="4501-7723"></label>`
                : `<div class="pair"><label class="field"><span>Amount, EUR</span><input id="card-amount" inputmode="decimal" autocomplete="off" placeholder="${item().price}"></label><label class="field"><span>Last 4 digits</span><input id="card-last4" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="4417"></label></div>`}
              ${c.lookupError ? `<p class="error" role="alert">${icon('alert')}${c.lookupError}</p>` : ''}
              <button type="submit" class="secondary">Find purchase</button>
            </form>
          </section>
        </div>
      </div>`;
  }

  function W2() {
    return desk(`
      <h1 tabindex="-1">Case ${R.CASE_ID}</h1>
      <p class="sub">Lucía T., pre-registered online</p>
      <div class="case-line">
        <span class="thumb big">${art(item().art)}</span>
        <div><b>${item().name}</b><p>${eur(item().price)}, bought ${R.ORDER.bought}, delivered ${R.ORDER.delivered}</p><p>Reason: ${esc(c.reason || R.REASONS[0])}</p></div>
        ${status('ok', 'Eligible')}
      </div>
      <p class="why">Checked again today with the ${R.POLICY}. Day 99 of 365, proof of purchase found, packaging and tags brought back.</p>
      <h2 class="ask">Is the packaging sealed?</h2>
      <div class="choices">
        <button type="button" class="choice" data-act="sealed" data-v="yes"><b>Yes, sealed</b><span>Grade A. Skips checklist and photos</span></button>
        <button type="button" class="choice" data-act="sealed" data-v="no"><b>No, opened</b><span>Short checklist, then photos</span></button>
      </div>`);
  }

  function W3() {
    const g = grade();
    const qs = R.QUESTIONS.concat(R.needsRepairQuestion(c.answers) ? [R.REPAIR_QUESTION] : []);
    const answered = qs.filter(q => c.answers[q.id]).length;
    const need = g && R.photosRequired(g.grade);
    return desk(`
      <h1 tabindex="-1">Grade the ${item().name}</h1>
      <p class="sub">${item().checklist}</p>
      <div class="checks">
        ${qs.map(q => `<div class="check" role="radiogroup" aria-labelledby="t-${q.id}"><p id="t-${q.id}">${q.text || item().parts}${q.hint ? `<span>${q.hint}</span>` : ''}</p>
          <div class="seg">${['yes', 'no'].map(v => `<label><input type="radio" class="sr" name="${q.id}" id="q-${q.id}-${v}" value="${v}" data-change="answer" ${c.answers[q.id] === v ? 'checked' : ''}><span>${v === 'yes' ? 'Yes' : 'No'}</span></label>`).join('')}</div></div>`).join('')}
      </div>
      <div class="grade ${g ? 'is-set' : ''}">
        <span class="letter">${g ? g.grade : '?'}</span>
        ${g ? `<div><b>${R.GRADES[g.grade]}</b><p>Because: ${g.because}.</p></div>` : `<div><b>No grade yet</b><p>${answered} of ${qs.length} questions answered</p></div>`}
      </div>`,
      `<button type="button" class="primary" data-act="gradeNext" ${g ? '' : 'disabled'}>${need || !g ? 'Add photos (2 required)' : 'Continue to refund'}</button>`);
  }

  function W4() {
    const g = grade().grade;
    const left = c.photos.filter(p => !p).length;
    const slot = (n, name, hint) => {
      const taken = c.photos[n], taking = c.busy === 'photo' + n;
      return `<button type="button" class="shot ${taken ? 'is-taken' : ''} ${taking ? 'is-taking' : ''}" data-act="photo" data-v="${n}">
          <span class="shot-view ${n ? 'detail' : ''}">${taken ? `${art(item().art)}${n ? '<svg class="scratch" viewBox="0 0 100 40" aria-hidden="true"><path d="M4 26l38-9 14 3 40-12M22 30l24-6"/></svg>' : ''}` : icon('camera')}</span>
          <span class="shot-text"><b>${name}</b>${taken ? status('ok', 'Saved') : `<span>${hint}</span>`}</span>
        </button>`;
    };
    return desk(`
      <h1 tabindex="-1">Take 2 photos</h1>
      <p class="sub">Required for grade ${g}. ${left ? `${left} left` : 'Both saved, tap a photo to retake it'}</p>
      <div class="shots">${slot(0, 'Overall', 'Whole item in the frame')}${slot(1, 'Detail', 'Close-up of the damage')}</div>
      <p class="why">No people in photos. Faces are blurred automatically. Photos are deleted after 90 days.</p>
      <p class="later">AI grade hint comes in a later release. In the pilot it runs in the background only, and co-workers don’t see it.</p>`,
      `<button type="button" class="primary" data-act="toRefund" ${left ? 'disabled' : ''}>Continue to refund</button>`);
  }

  function attemptsList(f) {
    const text = a => ({ sending: 'Sending', timeout: 'No answer from the payment provider', ok: a.existing ? `Provider found the same refund, ref ${f.ref}` : `Accepted, ref ${f.ref}` }[a.status]);
    const tone = { sending: 'wait', timeout: 'bad', ok: 'ok' };
    return `<ol class="attempts">
        ${f.attempts.map(a => `<li class="${tone[a.status]}">${a.status === 'sending' ? '<span class="spin"></span>' : icon({ timeout: 'close', ok: 'check' }[a.status])}<b>Attempt ${a.n}</b><span>${text(a)}</span></li>`).join('')}
        ${f.status === 'queued' ? `<li class="wait">${icon('clock')}<b>Attempt ${f.attempts.length + 1}</b><span>Automatic retry in <b id="retry-in">${retryIn(f)}</b> s</span></li>` : ''}
      </ol>`;
  }
  const retryIn = f => Math.max(0, Math.ceil((f.retryAt - Date.now()) / 1000));

  function W5() {
    const f = c.refund, price = eur(item().price);
    if (f.status === 'queued' || f.attempts.length > 1) {
      const done = f.status === 'issued';
      return desk(`
        <h1 tabindex="-1">${done ? 'Refund initiated after 1 retry' : 'Refund queued'}</h1>
        <p class="lead">${done
          ? `The customer gets ${price} once. Both attempts used the same key, so the provider kept one refund.`
          : 'The payment provider did not answer. RCIP will try again by itself. You can carry on with the item.'}</p>
        <div class="ticket ${done ? 'ok' : 'wait'}">
          <dl class="facts">
            <div><dt>Amount</dt><dd>${price}</dd></div>
            <div><dt>Card</dt><dd>${R.CARD}</dd></div>
            <div><dt>Refund key</dt><dd class="mono">${f.key}</dd></div>
            <div><dt>Attempts</dt><dd>${f.attempts.length}</dd></div>
          </dl>
          ${attemptsList(f)}
        </div>
        ${done ? '' : `<p class="why">Don’t refund at the till now. If the refund is not sent in 10 min, on-call support and Finance get an alert, and a supervisor refunds by hand at the till, following the written steps.</p>`}
        <p><button type="button" class="text-btn" data-act="openLog">Show integration log</button></p>`,
        `<button type="button" class="primary" data-act="toRoute">Continue to route</button>
         ${done ? '' : `<button type="button" class="secondary" data-act="retry" ${f.status === 'queued' ? '' : 'disabled'}>${f.status === 'retrying' ? 'Retrying' : 'Retry now'}</button>`}`);
    }
    const sending = f.status === 'sending', done = f.status === 'issued';
    return desk(`
      <h1 tabindex="-1" class="total">Refund ${price}</h1>
      <p class="lead">Refund via payment provider to the original card ${R.CARD}</p>
      <dl class="sum">
        <div><dt>Price paid</dt><dd>${price}</dd></div>
        <div><dt>Reduction for lost resale value<span>Not applied in Spain</span></dt><dd>EUR 0.00</dd></div>
      </dl>
      <ul class="reasons-list">
        <li>${icon('check')}<span><b>No supervisor approval needed.</b> EUR 500 or less, no reduction, proof of purchase found</span></li>
        <li>${icon('check')}<span><b>No active recall</b> for this item</span></li>
        <li>${icon('clock')}<span><b>Refund issued within 14 business days.</b> Printed on the receipt</span></li>
      </ul>
      ${c.disputed ? `<p class="hold" role="status">${icon('alert')}<span><b>If the customer disputes the amount:</b> the item goes on hold and a supervisor decides within 2 business days. This branch is not built in the prototype.</span></p>` : ''}`,
      done ? `<p class="result">${icon('check')}<span><b>Refund initiated</b>, ref ${f.ref}. Opening the route</span></p>`
        : `<button type="button" class="primary" data-act="confirmRefund" ${sending ? 'disabled' : ''}>${sending ? '<span class="spin"></span>Sending refund' : `Confirm refund ${price}`}</button>
           <button type="button" class="secondary" data-act="dispute" aria-expanded="${c.disputed}" ${sending ? 'disabled' : ''}>Customer disputes</button>`);
  }

  function refundStrip() {
    const f = c.refund, p = eur(item().price);
    if (f.status === 'issued') return `<p class="strip-line ok">${icon('check')}<span><b>${p} refund initiated${f.attempts.length > 1 ? ' after 1 retry' : ''}</b>, ref ${f.ref}</span></p>`;
    return `<p class="strip-line wait">${icon('clock')}<span><b>${p} refund queued.</b> RCIP retries by itself, the route does not wait for it</span></p>`;
  }

  function W6() {
    const rec = recommendation(), to = R.ROUTES[rec.id], g = grade(), o = c.override;
    const printing = c.busy === 'print';
    const parts = [];
    if (rec.price !== null) {
      parts.push(`<div><b>${eur(rec.price)}</b><span>${rec.factor ? `price, ${rec.factor.toFixed(2)} of ${eur(item().price)}` : 'full price'}</span></div><i>×</i><div><b>${Math.round(rec.rate * 100)}%</b><span>chance to sell</span></div><i>−</i><div><b>${eur(R.HANDLING + rec.extra)}</b><span>handling and transport</span></div><i>=</i>`);
    }
    parts.push(`<div class="net"><b>${eur(rec.net)}</b><span>expected net value</span></div>`);
    const lv = rec.lowValue;
    const d11 = !lv ? '' : lv.fired
      ? `<li class="fired">${icon('alert')}<span><b>Low-value rule applied.</b> The expected loss is ${eur(lv.loss)}. Up to EUR 5 per unit, the item keeps its circular route instead of recycling.</span></li>`
      : `<li>${icon('check')}<span><b>Low-value rule not needed.</b> The value is positive. A loss of up to EUR 5 would also keep this route.</span></li>`;
    const canOverride = rec.alternatives.filter(a => a.possible);
    return desk(`
      ${refundStrip()}
      <p class="sub">Recommended route</p>
      <h1 tabindex="-1" class="route-name">${to.name}</h1>
      <div class="equation">${parts.join('')}</div>
      <ul class="reasons-list">
        <li>${icon('check')}<span><b>Grade ${g.grade}</b>, ${R.GRADES[g.grade].toLowerCase()}. Not safety-critical, no recall.</span></li>
        ${d11}
      </ul>
      ${o.open ? `
      <div class="override">
        <fieldset><legend>Send it to</legend>${canOverride.map(a => `<label><input type="radio" class="sr" name="or" id="or-${a.id}" value="${a.id}" data-change="overrideRoute" ${o.route === a.id ? 'checked' : ''}><span class="chip">${R.ROUTES[a.id].name}, ${eur(a.value)}</span></label>`).join('') || '<p>No other route is possible for this item.</p>'}</fieldset>
        <fieldset><legend>Reason</legend>${R.OVERRIDE_REASONS.map((r, i) => `<label><input type="radio" class="sr" name="ov" id="ov-${i}" value="${r}" data-change="overrideReason" ${o.reason === r ? 'checked' : ''}><span class="chip">${r}</span></label>`).join('')}</fieldset>
        ${o.error ? `<p class="error" role="alert">${icon('alert')}${o.error}</p>` : ''}
      </div>` : `
      <table class="alts"><caption>Other routes</caption><tbody>${rec.alternatives.map(a => `<tr class="${a.possible ? '' : 'is-off'}"><th scope="row">${R.ROUTES[a.id].name}</th><td>${a.text}</td><td>${a.value === null ? '' : eur(a.value)}</td></tr>`).join('')}</tbody></table>`}`,
      o.open
        ? `<button type="button" class="primary" data-act="override" ${printing ? 'disabled' : ''}>${printing ? '<span class="spin"></span>Printing' : 'Override and print label'}</button><button type="button" class="secondary" data-act="overrideOpen" ${printing ? 'disabled' : ''}>Keep ${to.name}</button>`
        : `<button type="button" class="primary" data-act="accept" ${printing ? 'disabled' : ''}>${printing ? '<span class="spin"></span>Printing' : `Accept and print label${priceTag(rec.id) ? ' + price tag' : ''}`}</button><button type="button" class="secondary" data-act="overrideOpen" ${printing ? 'disabled' : ''}>Override</button>`);
  }

  function barcode() {
    const b = store().bars; let d = '';
    for (let i = 0; i < b.length; i++) if (b[i] === '1') d += `M${i} 0h1.02v30h-1.02z`;
    return `<svg class="bars" viewBox="0 0 ${b.length} 30" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>`;
  }

  function printed() {
    const to = R.ROUTES[c.route.id], price = priceTag(c.route.id);
    return `<aside class="rail" aria-label="Printed label"><div class="printer"><span class="slot"></span><div class="paper-out">
        <div class="label">
          <p class="to">${to.place.replace(', ', '<br>')}</p>
          ${barcode()}
          <p class="mono">${store().slid}</p>
          <p class="label-row"><span>${item().name}</span><b>Grade ${grade().grade}</b></p>
        </div>
        ${price ? `<div class="label price"><p>As-Is</p><p class="now">${eur(price)}</p><p class="was">New: ${eur(item().price)}</p></div>` : ''}
      </div></div></aside>`;
  }

  function W7() {
    const t = c.clock.done || 0, f = c.refund, to = R.ROUTES[c.route.id];
    const pct = s => (s / R.K1.today * 100).toFixed(2) + '%';
    const queued = f.status !== 'issued';
    return desk(`
      <h1 tabindex="-1">Case closed in <span class="nowrap">${words(t)}</span></h1>
      <figure class="k1" aria-label="Desk time ${words(t)}. Target 5 minutes. Today about 8 minutes.">
        <div class="k1-track"><i class="k1-bar" style="width:${pct(t)}"></i><i class="k1-target" style="left:${pct(R.K1.target)}"></i></div>
        <div class="k1-scale"><span style="left:${pct(R.K1.target)}">Target 5:00</span><span class="end">Today, about 8:00</span></div>
        <figcaption>Desk time from scan to label. Simulated clock based on step estimates, not a measurement.</figcaption>
      </figure>
      <ul class="outcomes">
        <li class="${queued ? 'wait' : 'ok'}">${icon(queued ? 'clock' : 'check')}<div><b>${queued ? 'Refund queued' : 'Refund initiated' + (f.attempts.length > 1 ? ' after 1 retry' : '')}, ${eur(item().price)}</b><p>${queued ? 'RCIP retries with the same key. The customer gets an e-mail when it is sent' : `Provider ref ${f.ref}. E-mail sent to customer`}</p></div></li>
        <li class="ok">${icon('check')}<div><b>Label printed, item ${shortSlid()}</b><p>${to.place}${c.route.overridden ? `. Override, reason: ${c.route.reason}` : ''}</p></div></li>
        <li class="ok">${icon('check')}<div><b>${store().wms ? 'Task created in the warehouse system' : 'Added to the hub task list'}</b><p>${store().wms ? `${to.task}, due today` : 'Store B has no warehouse system yet'}</p></div></li>
      </ul>
      ${store().wms ? '' : `<table class="hub"><caption>Hub task list, store B</caption><tbody>
        <tr class="is-new"><td class="mono">${shortSlid()}</td><td>${item().name}</td><td>${to.task}</td><td>Due today</td></tr>
        <tr><td class="mono">…98790</td><td>KALLAX shelf</td><td>Repack in the original box</td><td>Due today</td></tr>
      </tbody></table>`}`,
      `<button type="button" class="primary" data-act="next">Next customer</button>`, printed());
  }

  const views = { C1, C2, C3, T, W1, W2, W3, W4, W5, W6, W7 };

  /* ---------- Render ---------- */

  const SCENES = {
    C: () => 'Mon 21 Dec 2026, customer at home',
    T: () => 'Tue 22 Dec 2026',
    W: () => `Tue 22 Dec 2026, ${store().name}, returns desk`
  };
  const STORY = {
    C1: () => `<h2>Lucía wants to return an armchair</h2><p>She bought it in September. It doesn’t fit her living room. She has opened the box, and she wants to know if she can return it before she drives to the store.</p>`,
    C2: () => `<h2>She sees the answer and the rule</h2><p>No guessing and no useless trip. The same rules run again at the desk.</p>`,
    C3: () => `<h2>She gets one QR code</h2><p>The return is registered now, so the desk will not have to search for her order.</p>`
  };

  function render(entering) {
    const s = c.screen, active = document.activeElement;
    const focusId = active && active.id && $('#screen').contains(active) ? active.id : null;
    const focusAct = active && active.dataset && active.dataset.act && $('#screen').contains(active) ? [active.dataset.act, active.dataset.v] : null;
    const oldScroll = $('.scroll, .p-body') ? $('.scroll, .p-body').scrollTop : 0;
    if (s === 'W1' || s[0] === 'C') stamped = {};

    const kind = s === 'T' ? 'open' : s[0] === 'C' ? 'phone' : 'tablet';
    $('#device').className = `device ${kind}`;
    $('#stage').dataset.kind = kind;
    $('#screen').innerHTML = views[s]();
    $('#screen').classList.toggle('enter', !!entering);
    $('#screen').dataset.screen = s;
    $('#scene').textContent = SCENES[s[0]]();
    $('#story').innerHTML = STORY[s] ? STORY[s]() : '';

    if (entering) {
      const h = $('#screen h1');
      if (h) h.focus({ preventScroll: true });
    } else {
      const sc = $('.scroll, .p-body');
      if (sc) sc.scrollTop = oldScroll;
      let el = focusId && document.getElementById(focusId);
      if (!el && focusAct) el = [...document.querySelectorAll(`#screen [data-act="${focusAct[0]}"]`)].find(e => e.dataset.v === focusAct[1]);
      if (el && !el.disabled) el.focus({ preventScroll: true });
      const err = $('#screen .error');
      if (err) err.scrollIntoView({ block: 'nearest' });
    }
    fit();
    renderDock();
  }

  /* Scale the device to the free space of the stage. */
  function fit() {
    const box = $('#fit'), dev = $('#device');
    const w = dev.offsetWidth, h = dev.offsetHeight;
    const scale = Math.max(0.3, Math.min(box.clientWidth / w, box.clientHeight / h, 1.35));
    dev.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(4)})`;
  }

  /* ---------- Presenter dock ---------- */

  const dock = { demo: false, log: false };

  function renderDock() {
    const open = dock.demo || dock.log;
    $('#dock').hidden = !open;
    document.body.classList.toggle('has-dock', open);
    $('#demo-panel').hidden = !dock.demo;
    $('#log-panel').hidden = !dock.log;
    $('#toggle-demo').setAttribute('aria-expanded', dock.demo);
    $('#toggle-log').setAttribute('aria-expanded', dock.log);
    $('#toggle-demo').classList.toggle('is-armed', settings.failNext);
    if (dock.demo) {
      const a = document.activeElement, keep = a && $('#demo-panel').contains(a) ? a.dataset.demo + '|' + (a.dataset.v || '') : null;
      const opt = (act, v, text, on) => `<button type="button" data-demo="${act}" data-v="${v}" aria-pressed="${on}">${text}</button>`;
      $('#demo-panel').innerHTML = `
        <div class="panel-head"><h2>Demo controls</h2><button type="button" class="icon-btn" data-demo="close" data-v="demo" aria-label="Close demo controls">${icon('close')}</button></div>
        <button type="button" class="wide-btn" data-demo="reset">Reset demo</button>
        <button type="button" class="wide-btn switch" role="switch" data-demo="fail" aria-checked="${settings.failNext}"><span>Payment fails on next refund</span><i></i></button>
        <h3>Store</h3><div class="seg wide small">${opt('store', 'A', 'A, warehouse', settings.store === 'A')}${opt('store', 'B', 'B, task list', settings.store === 'B')}</div>
        <h3>Item</h3><div class="seg wide small">${opt('item', 'poang', 'Armchair', settings.item === 'poang')}${opt('item', 'knagglig', 'Low value', settings.item === 'knagglig')}</div>
        <h3>Jump to</h3><div class="jumps">${SCREENS.map(s => opt('jump', s, NAMES[s], c.screen === s)).join('')}</div>
        <p class="fine">D opens this panel, L opens the log.</p>`;
      if (keep) { const [d, v] = keep.split('|'); const el = [...$('#demo-panel').querySelectorAll('[data-demo]')].find(e => e.dataset.demo === d && (e.dataset.v || '') === v); if (el) el.focus(); }
    }
    if (dock.log) renderLog();
  }

  function renderLog() {
    if (!dock.log) return;
    $('#log-panel').innerHTML = `
      <div class="panel-head"><h2>Integration log</h2><span class="sim">Simulated</span><button type="button" class="icon-btn" data-demo="close" data-v="log" aria-label="Close log">${icon('close')}</button></div>
      <ol class="log-lines" tabindex="0" aria-label="Log lines">${log.lines.length ? log.lines.map(l => `<li class="${l.tone}"><span>${l.time} ${l.system}</span>${esc(l.text)}</li>`).join('') : '<li class="none">Nothing yet. Every simulated call appears here.</li>'}</ol>`;
    const ol = $('.log-lines');
    ol.scrollTop = ol.scrollHeight;
  }
  log.onchange = renderLog;

  const demo = {
    reset,
    fail() { settings.failNext = !settings.failNext; renderDock(); },
    store(v) {
      if (settings.store === v) return;
      settings.store = v;
      log.add('Demo', `switched to ${store().name}, ${store().wms ? 'warehouse system live' : 'no warehouse system yet'}`);
      if (c.screen === 'W7') sim.createTask(store(), R.ROUTES[c.route.id]);
      render();
    },
    item(v) { if (settings.item !== v) { settings.item = v; jump(c.screen); } },
    jump(v) { jump(v); },
    close(v) { dock[v] = false; renderDock(); fit(); $('#toggle-' + v).focus(); }
  };
  const toggle = name => { dock[name] = !dock[name]; renderDock(); fit(); };

  /* ---------- Events ---------- */

  document.addEventListener('click', e => {
    const a = e.target.closest('[data-act]');
    if (a && !a.disabled) return void actions[a.dataset.act](a.dataset.v);
    const d = e.target.closest('[data-demo]');
    if (d) return void demo[d.dataset.demo](d.dataset.v);
  });
  document.addEventListener('change', e => {
    const k = e.target.dataset.change, v = e.target.value;
    if (!k) return;
    if (k === 'pick') c.picked = e.target.checked;
    if (k === 'reason') c.reason = v;
    if (k === 'answer') { c.answers[e.target.name] = v; if (!R.needsRepairQuestion(c.answers)) delete c.answers.repairable; }
    if (k === 'overrideRoute' || k === 'overrideReason') return actions[k](v);
    c.error = null;
    render();
    if (k === 'answer' && grade()) say(`Grade ${grade().grade}. Because ${grade().because}`);
  });
  document.addEventListener('input', e => { if (e.target.dataset.input === 'note') c.note = e.target.value; });
  document.addEventListener('submit', e => { e.preventDefault(); if (e.target.dataset.submit) actions[e.target.dataset.submit](); });
  document.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || (e.target.matches('input:not([type=radio]):not([type=checkbox]), textarea'))) return;
    if (e.code === 'KeyD') toggle('demo');
    if (e.code === 'KeyL') toggle('log');
  });
  $('#toggle-demo').addEventListener('click', () => toggle('demo'));
  $('#toggle-log').addEventListener('click', () => toggle('log'));

  setInterval(() => {
    const k = $('#clock');
    if (k) { const t = mmss(clockNow()); if (k.textContent !== t) k.textContent = t; }
    const r = $('#retry-in');
    if (r) { const t = String(retryIn(c.refund)); if (r.textContent !== t) r.textContent = t; }
  }, 200);

  new ResizeObserver(fit).observe($('#fit'));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);

  /* ---------- Start ---------- */

  const params = new URLSearchParams(location.search);
  if (params.get('frame') === '1024') document.body.classList.add('frame-1024');
  if ((params.get('store') || '').toUpperCase() === 'B') settings.store = 'B';
  const want = (params.get('screen') || '').toUpperCase();
  if (SCREENS.includes(want) && want !== 'C1') jump(want); else render(true);
})();
