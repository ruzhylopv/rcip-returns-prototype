/* RCIP prototype: sample data, business rules and simulated integrations.
   Nothing here talks to a real system. Every simulated call writes to the integration log. */
(function () {
  'use strict';

  /* ---------- Sample data ---------- */

  const CASE_ID = 'R-2026-118842';
  const CARD = '****4417';
  const PSP_REF = '7F3A-91C2';
  const POLICY = 'Spain returns policy, April 2026';

  const STORES = {
    A: {
      name: 'Store A', number: '0412', slid: '0412-26-0098812', wms: true,
      bars: '11010011100100100011001011001110011101011110100110111001100111001011001110100100110111001001110110010111011110110010010001111001001010110011100100010001101100011101011'
    },
    B: {
      name: 'Store B', number: '0498', slid: '0498-26-0098812', wms: false,
      bars: '11010011100100100011001111010001011101011110100110111001100111001011001110100100110111001001110110010111011110110010010001111001001010110011100110011011001100011101011'
    }
  };

  const ITEMS = {
    poang: { id: 'poang', name: 'POÄNG armchair', art: 'chair', price: 99, checklist: 'Seating checklist, version 1', parts: 'All parts and cushion present?', repair: 12 },
    // C-03: a cheap item where the best circular route makes a small loss
    knagglig: { id: 'knagglig', name: 'KNAGGLIG box', art: 'box', price: 7.99, checklist: 'Storage checklist, version 1', parts: 'All parts present?', repair: 6 }
  };

  const ORDER = {
    id: '4501-7723', bought: '12 Sep 2026', delivered: '14 Sep 2026',
    others: [
      { name: 'KALLAX shelf', art: 'shelf', price: 59, tag: 'Not in this demo' },
      { name: 'Mattress', art: 'mattress', price: 249, tag: 'Exchange only', note: '7-day window ended 21 Sep' }
    ]
  };

  const REASONS = ['Doesn’t fit', 'Changed my mind', 'Not as expected', 'Wrong item'];
  const OVERRIDE_REASONS = ['Space in hub full', 'Damage not in checklist', 'Customer kept part', 'Other'];

  // Real QR matrix (25 × 25), one 32-bit hex word per row. It encodes the sample case number.
  const QR = 'fe09bf8082f52080baaf2e80bacbae80ba112e8082742080feaabf8000ac000082c76700496b58803f44318050259500da99a3809c6190809378c580b9331a009ff4fe8000ac8980fe34ae80822f8d00ba29fa00ba223280ba7816808231b480fe8eec80';

  // K1: estimated desk seconds per step. They add up to 4 min 50 s for an opened item.
  const STEP_SECONDS = { W2: 35, W3: 85, W4: 55, W5: 50, W6: 65 };
  const STEP_SECONDS_SEALED = { W2: 20, W5: 40, W6: 40 };
  const K1 = { today: 480, target: 300, queuedExtra: 6 };

  /* ---------- Business rules ---------- */

  const QUESTIONS = [
    { id: 'parts', text: null },
    { id: 'stable', text: 'Frame stable, no cracks?' },
    { id: 'stains', text: 'Stains, odour or pet hair?' },
    { id: 'scratches', text: 'Visible scratches or dents?' },
    { id: 'box', text: 'Original box and instructions?', hint: 'No if the box is torn or can’t be reused' }
  ];
  const REPAIR_QUESTION = { id: 'repairable', text: 'Can it be repaired with parts in stock?' };

  const GRADES = {
    A: 'Sealed, never opened',
    B: 'Opened, complete, no visible wear',
    C: 'Complete and functional, minor cosmetic damage',
    D: 'Missing part or repairable defect',
    E: 'Unsafe, hygiene issue or not repairable'
  };

  function needsRepairQuestion(a) {
    return a.stains !== 'yes' && (a.parts === 'no' || a.stable === 'no');
  }

  // BR-08 as a decision table. Returns { grade, because } or null while answers are missing.
  function deriveGrade(sealed, a) {
    if (sealed) return { grade: 'A', because: 'Packaging sealed = Yes' };
    if (a.stains === 'yes') return { grade: 'E', because: 'Stains, odour or pet hair = Yes' };
    const all = QUESTIONS.every(q => a[q.id]);
    if (!all) return null;
    if (needsRepairQuestion(a)) {
      if (!a.repairable) return null;
      const what = a.parts === 'no' ? 'All parts present = No' : 'Frame stable = No';
      return a.repairable === 'yes'
        ? { grade: 'D', because: what + ', can be repaired' }
        : { grade: 'E', because: what + ', can’t be repaired' };
    }
    if (a.scratches === 'yes') return { grade: 'C', because: 'Visible scratches or dents = Yes' };
    return { grade: 'B', because: 'Complete, stable, no visible wear' };
  }

  const photosRequired = grade => 'CDE'.includes(grade);

  const FACTORS = { B: 0.8, C: 0.6, D: 0.5 };
  const SELL_THROUGH = 0.85;
  const HANDLING = 4.15; // sample: handling and transport per unit
  const LOSS_LIMIT = 5;  // D-11
  const cents = n => Math.round(n * 100) / 100;

  const ROUTES = {
    restock: { id: 'restock', name: 'Restock', place: 'Sales stock', task: 'Return to sales stock' },
    repack: { id: 'repack', name: 'Repack', place: 'Circular hub, repack bench', task: 'Repack in the original box' },
    asis: { id: 'asis', name: 'As-Is resale', place: 'Circular hub, As-Is zone B', task: 'Move to As-Is zone B' },
    repair: { id: 'repair', name: 'Repair', place: 'Circular hub, repair bench', task: 'Repair, then As-Is' },
    recycle: { id: 'recycle', name: 'Recycle', place: 'Circular hub, recycling batch', task: 'Add to recycling batch' }
  };

  // BR-10, BR-11, BR-14 and D-11 (C-03)
  function recommendRoute(item, grade, answers) {
    const asIsPrice = Math.max(1, Math.floor(item.price * (FACTORS[grade] || 0)));
    const net = (price, rate, extra) => cents(price * rate - HANDLING - (extra || 0));
    const value = {
      restock: net(item.price, 1), repack: net(item.price, SELL_THROUGH, 3),
      asis: net(asIsPrice, SELL_THROUGH), repair: net(asIsPrice, SELL_THROUGH, item.repair), recycle: 0
    };
    const out = { price: null, factor: null, rate: null, extra: 0, alternatives: [], lowValue: null };
    const alt = (id, text, possible) => out.alternatives.push({ id, text, possible, value: possible ? value[id] : null });

    if (grade === 'A') {
      out.id = 'restock'; out.price = item.price; out.rate = 1;
      alt('asis', 'Not needed, the item is as new', false);
      alt('recycle', 'Not needed', false);
    } else if (grade === 'B' && answers.box === 'yes') {
      out.id = 'repack'; out.price = item.price; out.rate = SELL_THROUGH; out.extra = 3;
      alt('asis', 'Possible, lower value', true);
      alt('recycle', 'No resale value', true);
    } else if (grade === 'B' || grade === 'C') {
      out.id = 'asis'; out.price = asIsPrice; out.factor = FACTORS[grade]; out.rate = SELL_THROUGH;
      alt('repack', grade === 'C' ? (answers.box === 'yes' ? 'Not possible, visible damage' : 'Not possible, no reusable box') : 'Not possible, no reusable box', false);
      alt('repair', 'Not needed, cosmetic damage only', false);
      alt('recycle', 'No resale value', true);
    } else if (grade === 'D' && item.repair <= 0.4 * asIsPrice) {
      out.id = 'repair'; out.price = asIsPrice; out.factor = FACTORS.D; out.rate = SELL_THROUGH; out.extra = item.repair;
      alt('asis', 'Not possible, needs repair first', false);
      alt('recycle', 'No resale value', true);
    } else {
      out.id = 'recycle';
      alt('asis', 'Not possible for this grade', false);
      alt('repair', grade === 'D' ? 'Costs more than 40% of the resale value' : 'Not repairable or not safe', false);
    }
    out.net = value[out.id];

    // D-11: a small loss keeps the circular route, a bigger one takes the least-loss route
    const circular = out.id !== 'recycle';
    if (circular && out.net < 0) {
      const loss = -out.net;
      if (loss <= LOSS_LIMIT) out.lowValue = { fired: true, loss };
      else { out.lowValue = { fired: true, loss, dropped: out.id }; out.id = 'recycle'; out.net = 0; out.price = null; }
    } else if (circular) out.lowValue = { fired: false };
    return out;
  }

  /* ---------- Integration log ---------- */

  const log = {
    lines: [], t0: Date.now(), onchange: () => {},
    add(system, text, tone) {
      const s = (Date.now() - this.t0) / 1000;
      const time = String(Math.floor(s / 60)).padStart(2, '0') + ':' + (s % 60).toFixed(1).padStart(4, '0');
      this.lines.push({ time, system, text, tone: tone || '' });
      this.onchange();
    },
    clear() { this.lines = []; this.t0 = Date.now(); this.onchange(); }
  };

  const wait = ms => new Promise(r => setTimeout(r, ms));

  /* ---------- Simulated integrations ---------- */

  const sim = {
    async checkEligibility(item) {
      await wait(500);
      log.add('Orders', `order ${ORDER.id} found, 3 lines`);
      log.add('RCIP', `eligibility ${item.name}: eligible, ${POLICY}`);
    },
    async scanReturn(store) {
      await wait(800);
      log.add('Orders', `lookup return=${CASE_ID} order=${ORDER.id} → 200 OK`);
      log.add('RCIP', `eligibility re-checked, ${POLICY} → eligible`);
      log.add('RCIP', `item ID ${store.slid} assigned`);
    },
    async takePhoto(n) {
      await wait(350);
      log.add('Camera', `photo ${n} stored, faces blurred, delete after 90 days`);
    },
    /* The provider keeps one refund per idempotency key. When `lostReply` is set, the first call
       reaches the provider but the answer never comes back. The retry then finds the same refund. */
    async refund(ledger, req, lostReply) {
      const call = `refund_requested key=${req.key} attempt=${req.attempt}`;
      await wait(lostReply ? 1500 : 800);
      const existing = ledger.get(req.key);
      if (!existing) ledger.set(req.key, { ref: PSP_REF, amount: req.amount });
      if (lostReply) {
        log.add('Payments', `${call} → timeout, no answer`, 'wait');
        throw new Error('timeout');
      }
      const r = ledger.get(req.key);
      log.add('Payments', `${call} → 200 OK (${existing ? 'existing' : 'new'} refund ${r.ref})`, 'ok');
      return { ref: r.ref, existing: !!existing };
    },
    async printLabel(store, route, priceTag) {
      await wait(600);
      log.add('Printer', `label ${store.slid} printed${priceTag ? ' with price tag EUR ' + priceTag : ''}`);
    },
    async createTask(store, route) {
      await wait(250);
      if (store.wms) log.add('Warehouse', `task created for ${store.slid}: ${route.task}`);
      else log.add('RCIP', `no warehouse system in store B yet, task added to the hub task list: ${route.task}`);
    }
  };

  window.RCIP = {
    CASE_ID, CARD, POLICY, PSP_REF, STORES, ITEMS, ORDER, REASONS, OVERRIDE_REASONS, QR, STEP_SECONDS, STEP_SECONDS_SEALED, K1,
    QUESTIONS, REPAIR_QUESTION, GRADES, ROUTES, HANDLING, needsRepairQuestion, deriveGrade, photosRequired, recommendRoute, log, sim, wait
  };
})();
