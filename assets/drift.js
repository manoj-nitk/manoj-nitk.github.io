// Concept drift playground on the home page.
// A linear model separates genuine payments (0) from fraud (1). The visitor changes the data and sees how
// soon a drift detector notices, how the model recovers, and what happens to a model that never updates.
(function () {
  // --- simulation: no page access in this part ---

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function side(w, p) { return w[0] * p.x + w[1] * p.y + w[2] > 0 ? 1 : 0; }

  // Logistic regression by gradient descent with a little weight decay.
  function fit(w, pts, rounds) {
    for (var r = 0; r < rounds; r++) {
      var gx = 0, gy = 0, gb = 0, k = 4 / pts.length;
      for (var i = 0; i < pts.length; i++) {
        var p = pts[i], e = 1 / (1 + Math.exp(-(w[0] * p.x + w[1] * p.y + w[2]))) - p.label;
        gx += e * p.x; gy += e * p.y; gb += e;
      }
      w[0] -= k * gx + 0.002 * w[0]; w[1] -= k * gy + 0.002 * w[1]; w[2] -= k * gb + 0.002 * w[2];
    }
    return w;
  }

  // Each detector reads one mistake flag (0 or 1) at a time and returns its evidence as a share of its
  // alarm limit, so 1 means alarm. `back` is how many payments ago the evidence began.
  var DETECTORS = {
    // Page-Hinkley (Page, 1954): running sum of the rise above the mean, minus its lowest value.
    ph: {
      limit: function (s) { return 20 * Math.pow(0.1, s / 100); },
      show: function (v) { return '\u03bb = ' + v.toFixed(1); },
      make: function (limit) {
        var n = 0, mean = 0, sum = 0, low = 0, at = 0;
        return function (x) {
          n++; mean += (x - mean) / n; sum += x - mean - 0.05;
          if (sum <= low) { low = sum; at = n; }
          return { ratio: n < 20 ? 0 : (sum - low) / limit, back: n - at };
        };
      }
    },
    // Drift Detection Method (Gama et al., 2004): mistake rate against the lowest rate seen so far.
    ddm: {
      limit: function (s) { return 4.5 - 0.03 * s; },
      show: function (v) { return v.toFixed(1) + ' \u03c3'; },
      make: function (limit) {
        var n = 0, wrong = 0, pMin = 1, sMin = 1, warned = 0;
        return function (x) {
          n++; wrong += x;
          var p = (wrong + 1) / (n + 2), s = Math.sqrt(p * (1 - p) / n);   // smoothed, so 0 mistakes is not certainty
          if (n < 30) return { ratio: 0, back: 0 };
          if (p + s < pMin + sMin) { pMin = p; sMin = s; }
          var ratio = (p + s - pMin - sMin) / ((limit - 1) * sMin);
          if (ratio < 0.5) warned = n;
          return { ratio: ratio, back: n - warned };
        };
      }
    },
    // ADWIN (Bifet and Gavalda, 2007): compares the older and newer part of a window at every cut point.
    adwin: {
      limit: function (s) { return Math.pow(10, -4.7 + 0.04 * s); },
      show: function (v) { return '\u03b4 = ' + (v < 0.001 ? v.toFixed(5) : v.toFixed(3)); },
      make: function (delta) {
        var win = [];
        return function (x) {
          win.push(x); if (win.length > 400) win.shift();
          var n = win.length, total = 0, left = 0, best = 0, cut = 0, drop = 0, dropAt = 0, i;
          if (n < 20) return { ratio: 0, back: 0 };
          for (i = 0; i < n; i++) total += win[i];
          var mean = total / n, spread = mean * (1 - mean), ln = Math.log(2 * Math.log(n) / delta);
          for (i = 1; i < n; i++) {
            left += win[i - 1];
            if (i < 5 || n - i < 5) continue;
            var m = 1 / (1 / i + 1 / (n - i)), eps = Math.sqrt(2 / m * spread * ln) + 2 / (3 * m) * ln;
            var r = ((total - left) / (n - i) - left / i) / eps;
            if (r > best) { best = r; cut = i; }
            if (-r > drop) { drop = -r; dropAt = i; }
          }
          if (drop >= 1) win = win.slice(dropAt);   // fewer mistakes than before: forget the older part
          return { ratio: best, back: n - cut };
        };
      }
    }
  };

  function Sim(tell) {
    this.tell = tell || function () {};
    this.set = { kind: 'sudden', size: 55, length: 120, noise: 5, detector: 'ph', sense: 50, adapt: 'alarm', memory: 50 };
    this.restart();
  }

  Sim.prototype.restart = function () {
    // A clean start: the first model is trained, works, and has settled. Retry if chance spoiled any of that.
    var tell = this.tell, tries = 0; this.tell = function () {};
    do {
      this.t = 0; this.angle = 0.75; this.centre = { x: 0, y: 0, spread: 1 };
      this.move = null; this.returns = null; this.open = null; this.movedAt = this.inputsAt = -1e9; this.settleAt = 0;
      this.pts = []; this.marks = []; this.right = []; this.rightOld = [];
      this.model = [0, 0, 0]; this.old = null; this.buffer = []; this.learning = true; this.learnFrom = 0; this.test = null;
      this.lag = null; this.falseAlarms = 0; this.wrong = 0; this.wrongOld = 0; this.unnoticed = false;
      for (var i = 0; i < this.set.memory + 130; i++) this.step();
      var tail = this.pts.slice(-80), good = tail.filter(function (p) { return !p.bad; }).length / tail.length;
    } while ((this.marks.length || good < 0.9 - this.set.noise / 100) && ++tries < 30);
    this.marks = []; this.falseAlarms = 0; this.wrong = 0; this.wrongOld = 0; this.lag = null;
    this.tell = tell;
  };

  Sim.prototype.newTest = function () {
    var d = DETECTORS[this.set.detector]; this.test = d.make(d.limit(this.set.sense));
  };

  Sim.prototype.busy = function () { return !!(this.move || this.returns); };

  Sim.prototype.change = function () {
    if (this.busy()) return false;
    var s = this.set, turn = (Math.random() < 0.5 ? -1 : 1) * Math.PI * s.size / 100;
    if (s.kind === 'virtual') {
      // Only the inputs move, along the dividing line, so both groups still appear and the rule still holds.
      var way = this.centre.way ? -this.centre.way : 1, far = 0.5 * s.size / 100;
      this.centre = { x: -Math.sin(this.angle) * far * way, y: Math.cos(this.angle) * far * way, spread: 1 - far, way: way };
      this.inputsAt = this.t; this.marks.push({ t: this.t, what: 'inputs' });
      this.tell('change', { kind: 'virtual' });
      return true;
    }
    this.begin(this.angle, this.angle + turn, s.kind);
    this.tell('change', { kind: s.kind });
    return true;
  };

  Sim.prototype.begin = function (from, to, kind) {
    var gradual = kind === 'gradual' || kind === 'incremental';
    this.open = { start: this.t }; this.unnoticed = false; this.movedAt = this.t; this.lag = null;
    this.marks.push({ t: this.t, what: 'change' });
    if (gradual) this.move = { from: from, to: to, start: this.t, length: this.set.length, kind: kind };
    else { this.angle = to; if (kind === 'recurring') this.returns = { at: this.t + this.set.length, to: from }; }
    this.settleAt = this.t + (gradual ? this.set.length : 0) + this.set.memory + 25;
  };

  Sim.prototype.sample = function () {
    var angle = this.angle, m = this.move, c = this.centre;
    if (this.returns && this.t >= this.returns.at) {
      var to = this.returns.to; this.returns = null; this.begin(angle, to, 'sudden'); angle = to; this.tell('back');
    }
    if (m) {
      var share = clamp((this.t - m.start) / m.length, 0, 1);
      if (m.kind === 'gradual') angle = Math.random() < share ? m.to : m.from;
      else angle = m.from + (m.to - m.from) * share;
      this.movedAt = this.t;
      if (share >= 1) {
        this.angle = m.to; this.move = null;
        if (!this.learning && this.set.adapt !== 'always') this.tell('ended', { open: !!this.open, fits: this.fits() });
      }
      else if (m.kind === 'incremental') this.angle = angle;
    }
    var p = { t: this.t, x: c.x + (2 * Math.random() - 1) * c.spread, y: c.y + (2 * Math.random() - 1) * c.spread };
    p.label = p.x * Math.cos(angle) + p.y * Math.sin(angle) > 0 ? 1 : 0;
    if (Math.random() * 100 < this.set.noise) p.label = 1 - p.label;
    return p;
  };

  function rolling(list, ok) { list.push(ok); if (list.length > 40) list.shift(); return list.reduce(function (a, b) { return a + b; }, 0) / list.length; }

  Sim.prototype.step = function () {
    var s = this.set, p = this.sample(), passive = s.adapt === 'always';
    p.bad = side(this.model, p) !== p.label;
    p.badOld = side(this.old || this.model, p) !== p.label;
    if (this.old) { this.wrong += p.bad; this.wrongOld += p.badOld; }
    p.acc = rolling(this.right, p.bad ? 0 : 1); p.accOld = rolling(this.rightOld, p.badOld ? 0 : 1); p.evidence = 0;
    this.pts.push(p); if (this.pts.length > 420) this.pts.shift();
    while (this.marks.length && this.marks[0].t < this.t - 420) this.marks.shift();

    if (!this.old) {                                     // first training
      this.buffer.push(p); fit(this.model, this.buffer, 30);
      if (this.buffer.length >= s.memory) { this.old = this.model.slice(); this.learning = false; this.right = []; this.rightOld = []; this.newTest(); }
    } else if (passive) {                                // keeps learning from a sliding window, no detector
      this.learning = false; this.learnFrom = this.t - s.memory;
      this.model = fit(this.model, this.pts.slice(-s.memory), 12);
      if (this.open && this.t >= this.settleAt) { this.open = null; this.tell('followed', { fits: this.fits() }); }
    } else if (this.learning) {                          // relearning after an alarm
      this.buffer.push(p); this.relearn();
    } else {
      var found = this.test(p.bad ? 1 : 0);
      p.evidence = found.ratio;
      if (found.ratio >= 1) this.alarm(found.back);
      else if (this.open && !this.unnoticed && !this.move && this.t - this.settleAt > 110) { this.unnoticed = true; this.tell('unnoticed'); }
    }
    this.t++;
  };

  Sim.prototype.alarm = function (back) {
    // False when the rule has not moved since the current model was trained.
    var wasFalse = !this.open && this.movedAt <= this.learnFrom + this.set.memory / 4;
    if (this.open) { this.lag = this.t - this.open.start + 1; this.open = null; }
    if (wasFalse) this.falseAlarms++;
    this.marks.push({ t: this.t, what: wasFalse ? 'false' : 'alarm' });
    var inputs = wasFalse && this.inputsAt > this.learnFrom;
    this.wasFalse = wasFalse; this.learning = true;
    // A head start from the payments that raised the evidence; they drop out as new ones arrive.
    this.buffer = this.pts.slice(-Math.round(clamp(back, 1, this.set.memory / 4)));
    this.learnFrom = this.t;
    this.tell('alarm', { lag: this.lag, wasFalse: wasFalse, inputs: inputs });
    this.relearn();
  };

  Sim.prototype.relearn = function () {
    this.buffer = this.buffer.slice(-this.set.memory);
    if (this.buffer.length >= 8) this.model = fit([0, 0, 0], this.buffer, 90);
    if (this.t - this.learnFrom >= this.set.memory) { this.learning = false; this.newTest(); this.tell('adapted', { wasFalse: this.wasFalse, fits: this.fits(), mixed: this.movedAt > this.learnFrom + this.set.memory / 4 }); }
  };

  // Does the model agree with the true rule on at least 9 in 10 payments?
  Sim.prototype.fits = function () {
    for (var i = 0, same = 0, c = this.centre; i < 400; i++) {
      var p = { x: c.x + (2 * Math.random() - 1) * c.spread, y: c.y + (2 * Math.random() - 1) * c.spread };
      same += side(this.model, p) === (p.x * Math.cos(this.angle) + p.y * Math.sin(this.angle) > 0 ? 1 : 0);
    }
    return same >= 360;
  };

  // --- interface ---

  var fig = document.getElementById('drift');
  if (!fig || !window.requestAnimationFrame) return;

  var KINDS = {
    sudden: ['Sudden', 'Sudden drift: a new scam appears overnight.'],
    gradual: ['Gradual', 'Gradual drift: old and new scams overlap until the new one takes over.'],
    incremental: ['Incremental', 'Incremental drift: fraud shifts a little with every payment.'],
    recurring: ['Recurring', 'Recurring drift: a new pattern appears, then the old one returns.'],
    virtual: ['Inputs only', 'Virtual drift: different customers arrive, but fraud looks the same as before.']
  };
  var TESTS = {
    ph: ['Page-Hinkley', 'Adds up how far recent mistakes rise above their average.'],
    ddm: ['DDM', 'Compares the mistake rate with the lowest rate it has seen.'],
    adwin: ['ADWIN', 'Checks whether newer payments go wrong more often than older ones.']
  };
  var WAYS = {
    alarm: ['After an alarm', 'The model stays as it is until the detector raises the alarm, then relearns.'],
    always: ['All the time', 'The model keeps relearning from the latest payments, so it needs no detector but never stops training.']
  };
  var TRY = [
    ['Too small to notice', { kind: 'sudden', size: 10, noise: 15, detector: 'ph', sense: 20, adapt: 'alarm', memory: 40 }, true,
      'Only about 10% of payments switch sides, and the detector is cautious. Will it notice?'],
    ['Too many false alarms', { kind: 'sudden', size: 55, noise: 20, detector: 'ph', sense: 100, adapt: 'alarm', memory: 40 }, false,
      'Nothing is changing here. Watch how often a jumpy detector raises the alarm anyway.'],
    ['Slow, steady change', { kind: 'incremental', size: 80, length: 300, noise: 5, detector: 'ph', sense: 50, adapt: 'alarm', memory: 40 }, true,
      'Fraud shifts a little with every payment. One alarm is not enough, because the data keeps moving.'],
    ['Harmless change', { kind: 'virtual', size: 80, noise: 5, detector: 'ph', sense: 40, adapt: 'alarm', memory: 100 }, true,
      'Different customers arrive, but fraud looks the same. The model\u2019s line still works, so silence is the right answer.']
  ];

  function chips(name, options) {
    return '<div class="chips">' + Object.keys(options).map(function (k) {
      return '<label><input type="radio" name="drift-' + name + '" value="' + k + '"><span>' + options[k][0] + '</span></label>';
    }).join('') + '</div><p class="hint" data-hint="' + name + '"></p>';
  }
  function slider(name, label, min, max, step) {
    return '<div class="slide" data-row="' + name + '"><label for="drift-' + name + '">' + label + '</label><output for="drift-' + name + '"></output>' +
      '<input type="range" id="drift-' + name + '" min="' + min + '" max="' + max + '" step="' + step + '"></div>';
  }

  var panel = document.createElement('div');
  panel.className = 'stage';
  panel.innerHTML =
    '<div class="view"><p class="story" role="status"></p><div class="charts">' +
    '<div><p class="cap">Latest payments</p><canvas role="img" aria-label="Simulated payments as dots, genuine and fraud, with the line the model draws between them."></canvas></div>' +
    '<div class="trend"><p class="cap"><span class="l-now">This model <b></b></span><span class="l-old">Never updated <b></b></span></p>' +
    '<canvas role="img" aria-label="Share of right answers over time for this model and for one that never updates, and below it the evidence of change the detector has collected."></canvas><p class="tip" hidden></p></div></div>' +
    '<ul class="key"><li class="k-good">Genuine</li><li class="k-fraud">Fraud</li><li class="k-bad">Wrong answer</li></ul>' +
    '<div class="controls"><button type="button" data-do="change">Change the data</button><button type="button" data-do="pause" class="quiet">Pause</button><button type="button" data-do="restart" class="quiet">Start again</button>' +
    slider('speed', 'Speed', 4, 60, 1) + '</div>' +
    '<dl class="tally"><div><dt>Change noticed after</dt><dd></dd></div><div><dt>False alarms</dt><dd></dd></div><div><dt>Mistakes, this model</dt><dd></dd></div><div><dt>Mistakes, never updated</dt><dd></dd></div></dl>' +
    '<div class="try"><p>Things to try</p>' + TRY.map(function (p, i) { return '<button type="button" data-try="' + i + '">' + p[0] + '</button>'; }).join('') + '</div></div>' +
    '<details class="settings" open><summary>Settings</summary>' +
    '<fieldset><legend>What changes</legend>' + chips('kind', KINDS) + slider('size', 'Size of the change', 5, 100, 5) + slider('length', '', 40, 400, 20) + slider('noise', 'Mislabelled payments', 0, 30, 1) + '</fieldset>' +
    '<fieldset><legend>How the model adapts</legend>' + chips('adapt', WAYS) + slider('memory', 'Payments it learns from', 10, 150, 5) + '</fieldset>' +
    '<fieldset data-group="detector"><legend>How the change is noticed</legend>' + chips('detector', TESTS) + slider('sense', 'Sensitivity', 0, 100, 5) + '</fieldset></details>';

  function $(q) { return panel.querySelector(q); }
  var story = $('.story'), dots = panel.querySelectorAll('canvas')[0], trend = panel.querySelectorAll('canvas')[1];
  var tip = $('.tip'), tally = panel.querySelectorAll('.tally dd'), nowText = $('.l-now b'), oldText = $('.l-old b');
  var btnChange = $('[data-do=change]'), btnPause = $('[data-do=pause]');
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var speed = 14, col = {}, line = null, lineOld = null, hover = null, touched = false;

  function say(s) { if (story.textContent !== s) story.textContent = s; }
  var sim = new Sim(function (what, d) {
    if (what === 'change') {
      var passive = sim.set.adapt === 'always';
      if (d.kind === 'virtual') say('Different customers are paying now, but fraud looks the same. The model\u2019s line still works.');
      else if (passive) say('Fraud looks different now. The model is adjusting payment by payment.');
      else if (d.kind === 'gradual' || d.kind === 'incremental') say('Fraud is starting to look different. The model has not noticed yet.');
      else say('Fraud looks different now. The model has not noticed, so its mistakes pile up.');
    }
    if (what === 'back') say('The old pattern is back. What the model has just learned is out of date again.');
    if (what === 'alarm') say(d.inputs ? 'False alarm: the customers changed, but what fraud looks like did not.' : d.wasFalse ? 'False alarm: the data had not changed. The model relearns for nothing.'
      : d.lag === null ? 'Another alarm. The data has moved on since the model last learned.'
      : 'Alarm after ' + d.lag + ' payments. The model is relearning from the latest ones.');
    if (what === 'adapted') say(d.wasFalse ? 'The model has relearned, although its old line still worked.' : sim.move ? 'The model has a new line, but the data is still moving.'
      : d.fits ? 'The model has adapted. Its new line fits the new data.' : d.mixed ? 'The model has relearned, but the data was still moving, so its new line is rough.' : 'The model has relearned, but its new line is still rough. More payments to learn from would help.');
    if (what === 'ended') say(d.open ? 'The change is complete, and the model still has not noticed it.' : d.fits ? 'The change is complete, and the model has kept up with it.'
      : 'The change is complete. The model is slightly out of date again, but not enough for another alarm yet.');
    if (what === 'followed') say(d.fits ? 'The model has followed the change on its own, without an alarm.' : 'The model is following the change, but its line is still rough.');
    if (what === 'unnoticed') say('The change went unnoticed, and the extra mistakes go on. A more sensitive detector might catch it.');
  });

  // Settings: show the current values, and only the controls that apply.
  function show() {
    var s = sim.set, d = DETECTORS[s.detector], passive = s.adapt === 'always';
    [['kind', KINDS], ['adapt', WAYS], ['detector', TESTS]].forEach(function (g) {
      $('input[name=drift-' + g[0] + '][value=' + s[g[0]] + ']').checked = true;
      $('[data-hint=' + g[0] + ']').textContent = g[1][s[g[0]]][1];
    });
    var text = {
      size: s.kind === 'virtual' ? s.size + '%' : 'about ' + s.size + '%', length: s.length + ' payments', noise: s.noise + '%',
      memory: 'last ' + s.memory, sense: d.show(d.limit(s.sense)), speed: speed + ' a second'
    };
    Object.keys(text).forEach(function (k) {
      var row = $('[data-row=' + k + ']'), input = row.querySelector('input');
      input.value = k === 'speed' ? speed : s[k];
      input.setAttribute('aria-valuetext', text[k]); row.querySelector('output').textContent = text[k];
    });
    $('[data-row=length]').hidden = s.kind === 'sudden' || s.kind === 'virtual';
    $('[data-row=length] label').textContent = s.kind === 'recurring' ? 'How long it stays' : 'How long the change takes';
    $('[data-group=detector]').disabled = passive;
  }

  panel.addEventListener('input', function (e) {
    var k = e.target.id ? e.target.id.slice(6) : e.target.name.slice(6), v = e.target.type === 'range' ? +e.target.value : e.target.value;
    touched = true;
    if (k === 'speed') speed = v;
    else {
      sim.set[k] = v;
      if (k === 'detector' || k === 'sense' || k === 'adapt') { sim.learning = false; sim.newTest(); }
      if (k === 'noise') sim.movedAt = sim.t;                     // the data did change, so an alarm is not false
      if (k === 'kind' && v !== 'virtual') sim.centre = { x: 0, y: 0, spread: 1 };
    }
    show(); draw(0);
  });

  // The visible lines glide towards the models instead of jumping.
  function glide(shown, w, amount) {
    var n = Math.sqrt(w[0] * w[0] + w[1] * w[1]) || 1, u = [w[0] / n, w[1] / n, w[2] / n];
    return shown ? shown.map(function (v, i) { return v + (u[i] - v) * amount; }) : u;
  }

  function prepare(canvas, height) {
    var w = canvas.clientWidth, r = window.devicePixelRatio || 1, c = canvas.getContext('2d');
    canvas.style.height = height + 'px'; canvas.width = Math.round(w * r); canvas.height = Math.round(height * r);
    c.setTransform(r, 0, 0, r, 0, 0);
    return { c: c, w: w, h: height };
  }
  var A, B;
  function size() {
    var w = dots.clientWidth, h = Math.round(clamp(w, 230, window.innerWidth < 736 ? 260 : 340));
    A = prepare(dots, h); B = prepare(trend, h);
    var css = getComputedStyle(fig);
    ['good', 'fraud', 'model', 'text', 'grid', 'back'].forEach(function (k) { col[k] = css.getPropertyValue('--d-' + k).trim(); });
  }

  var EDGE = 1.06;
  function cutBox(w, sign) {   // the part of the plot on one side of a line, and where the line crosses the edge
    var box = [[-EDGE, -EDGE], [EDGE, -EDGE], [EDGE, EDGE], [-EDGE, EDGE]], area = [], cross = [];
    for (var i = 0; i < 4; i++) {
      var a = box[i], b = box[(i + 1) % 4], da = sign * (w[0] * a[0] + w[1] * a[1] + w[2]), db = sign * (w[0] * b[0] + w[1] * b[1] + w[2]);
      if (da >= 0) area.push(a);
      if (da * db < 0) { var k = da / (da - db), q = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; area.push(q); cross.push(q); }
    }
    return { area: area, cross: cross };
  }

  function drawDots() {
    var c = A.c, W = A.w, H = A.h;
    function X(v) { return (v + EDGE) / (2 * EDGE) * W; } function Y(v) { return H - (v + EDGE) / (2 * EDGE) * H; }
    function path(list) { c.beginPath(); list.forEach(function (q, i) { c[i ? 'lineTo' : 'moveTo'](X(q[0]), Y(q[1])); }); }
    c.clearRect(0, 0, W, H);
    [[1, col.fraud], [-1, col.good]].forEach(function (s) {
      c.globalAlpha = 0.17; c.fillStyle = s[1]; path(cutBox(line, s[0]).area); c.closePath(); c.fill();
    });
    var last = sim.t - 1;
    sim.pts.slice(-110).forEach(function (p) {
      var age = last - p.t, x = X(p.x), y = Y(p.y), r = age < 3 ? 6.5 - age * 0.7 : 4.4;
      c.globalAlpha = clamp(1.1 - age / 115, 0.12, 1);
      c.fillStyle = p.label ? col.fraud : col.good; c.beginPath();
      if (p.label) { c.moveTo(x, y - r * 1.25); c.lineTo(x + r * 1.25, y); c.lineTo(x, y + r * 1.25); c.lineTo(x - r * 1.25, y); c.closePath(); }
      else c.arc(x, y, r, 0, 6.2832);
      c.fill();
      if (p.bad) { c.strokeStyle = col.model; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, r + 4, 0, 6.2832); c.stroke(); }
    });
    c.globalAlpha = 1;
    c.strokeStyle = col.text; c.lineWidth = 2; c.setLineDash([5, 5]); path(cutBox(lineOld, 1).cross); c.stroke(); c.setLineDash([]);
    c.strokeStyle = col.back; c.lineWidth = 6; path(cutBox(line, 1).cross); c.stroke();
    c.strokeStyle = col.model; c.lineWidth = 3; c.stroke();
  }

  function drawTrend(frac) {
    var c = B.c, W = B.w, H = B.h, left = 40, right = W - 4, top = 24, mid = Math.round(H * 0.6), low = mid + 38, end = H - 4;
    var gap = Math.max(2.4, (right - left) / 170), last = sim.t - 1, passive = sim.set.adapt === 'always';
    function X(t) { return right - (last - t + frac) * gap; }
    function P(v) { return mid - v * (mid - top); }
    function E(v) { return end - clamp(v, 0, 1.2) / 1.2 * (end - low); }
    c.clearRect(0, 0, W, H); c.font = '500 13px Archivo, "Segoe UI", sans-serif'; c.lineWidth = 1; c.textBaseline = 'middle';
    [1, 0.5, 0].forEach(function (v) {
      c.strokeStyle = col.grid; c.beginPath(); c.moveTo(left, P(v)); c.lineTo(right, P(v)); c.stroke();
      c.fillStyle = col.text; c.textAlign = 'right'; c.fillText(v * 100 + '%', left - 6, P(v));
    });
    c.textAlign = 'left'; c.fillText(passive ? 'No detector in use' : 'Evidence of change', left, low - 14);
    c.strokeStyle = col.grid; c.beginPath(); c.moveTo(left, end); c.lineTo(right, end); c.stroke();
    if (!passive) {
      c.strokeStyle = col.text; c.setLineDash([2, 4]); c.beginPath(); c.moveTo(left, E(1)); c.lineTo(right, E(1)); c.stroke(); c.setLineDash([]);
      c.textAlign = 'right'; c.fillText('alarm limit', right, low - 14);
    }

    c.save(); c.beginPath(); c.rect(left, 0, W - left, H); c.clip();
    var pts = sim.pts.filter(function (p) { return X(p.t) > left - gap && p.t >= sim.set.memory; });
    var free = left;
    sim.marks.forEach(function (m, i) {
      var x = X(m.t), next = sim.marks[i + 1];
      if (m.what === 'change') {   // shade the time in which the change goes unnoticed
        var stop = next ? X(next.t) : sim.open ? right : x;
        if (stop > left && (!next || next.what !== 'change')) { c.globalAlpha = 0.1; c.fillStyle = col.model; c.fillRect(x, top, stop - x, mid - top); c.fillRect(x, low, stop - x, end - low); c.globalAlpha = 1; }
      }
      if (x < left) return;
      var alarm = m.what === 'alarm' || m.what === 'false', word = { change: 'data changes', inputs: 'customers change', alarm: 'alarm', 'false': 'false alarm' }[m.what];
      c.strokeStyle = alarm ? col.model : col.text; c.lineWidth = alarm ? 2 : 1; c.setLineDash(alarm ? [] : [3, 3]);
      c.beginPath(); c.moveTo(x, top - 4); c.lineTo(x, mid); c.moveTo(x, low); c.lineTo(x, end); c.stroke(); c.setLineDash([]);
      var w = c.measureText(word).width, from = alarm || x - w < free ? x : x - w;
      var crowded = !alarm && from === x && next && X(next.t) < x + w + 8;   // leave room for the alarm's label
      if (!crowded && from >= free - 1 && from + w <= W) { c.fillStyle = col.text; c.textAlign = 'left'; c.fillText(word, from, 10); free = from + w + 8; }
    });
    function trace(value, colour, width, dash) {
      c.strokeStyle = colour; c.lineWidth = width; c.lineJoin = 'round'; c.setLineDash(dash); c.beginPath();
      pts.forEach(function (p, i) { c[i ? 'lineTo' : 'moveTo'](X(p.t), value(p)); }); c.stroke(); c.setLineDash([]);
    }
    if (!passive && pts.length) {
      c.beginPath(); c.moveTo(X(pts[0].t), end); pts.forEach(function (p) { c.lineTo(X(p.t), E(p.evidence)); }); c.lineTo(X(pts[pts.length - 1].t), end); c.closePath();
      c.globalAlpha = 0.28; c.fillStyle = col.text; c.fill(); c.globalAlpha = 1;
      trace(function (p) { return E(p.evidence); }, col.text, 1.5, []);
    }
    trace(function (p) { return P(p.accOld); }, col.text, 2, [5, 5]);
    trace(function (p) { return P(p.acc); }, col.model, 3, []);
    c.restore();

    tip.hidden = true;
    if (hover !== null && pts.length) {
      var best = pts.reduce(function (a, p) { return Math.abs(X(p.t) - hover) < Math.abs(X(a.t) - hover) ? p : a; }), hx = X(best.t);
      c.strokeStyle = col.model; c.lineWidth = 1; c.beginPath(); c.moveTo(hx, top); c.lineTo(hx, mid); c.moveTo(hx, low); c.lineTo(hx, end); c.stroke();
      tip.hidden = false;
      tip.textContent = 'This model ' + Math.round(best.acc * 100) + '%, never updated ' + Math.round(best.accOld * 100) + '%' + (passive ? '' : ', evidence ' + Math.round(Math.min(best.evidence, 1) * 100) + '% of limit');
      tip.style.top = trend.offsetTop + mid + 10 + 'px';   // in the gap between the charts, so it hides no line
      tip.style.left = clamp(hx - tip.offsetWidth / 2, 0, W - tip.offsetWidth) + 'px';
    }
  }

  function put(el, s) { s = String(s); if (el.textContent !== s) el.textContent = s; }
  function draw(frac, amount) {
    if (!A) return;
    line = glide(line, sim.model, amount || 1); lineOld = glide(lineOld, sim.old, 1);
    drawDots(); drawTrend(frac);
    var p = sim.pts[sim.pts.length - 1];
    put(nowText, Math.round(p.acc * 100) + '% right'); put(oldText, Math.round(p.accOld * 100) + '% right');
    put(tally[0], sim.lag !== null ? sim.lag + ' payments' : sim.open && sim.set.adapt !== 'always' ? 'not yet' : '\u2013');
    put(tally[1], sim.falseAlarms); put(tally[2], sim.wrong); put(tally[3], sim.wrongOld);
    btnChange.setAttribute('aria-disabled', String(sim.busy()));
  }

  var running = false, visible = false, paused = still, prev = 0, due = 0, seen = 0;
  function frame(now) {
    if (!running) return;
    var ms = Math.min(now - prev, 250); prev = now; due += ms * speed / 1000;
    for (; due >= 1; due--) { sim.step(); seen++; }
    if (!touched && seen > 32) { touched = true; sim.change(); }   // show one change unprompted
    draw(due - 1, 1 - Math.pow(0.004, ms / 1000));
    requestAnimationFrame(frame);
  }
  function update() {
    var go = visible && !paused && !document.hidden;
    if (go && !running) { running = true; prev = performance.now(); requestAnimationFrame(frame); }
    if (!go) running = false;
    put(btnPause, paused ? 'Play' : 'Pause');
  }
  // Without motion: jump to the moment the change has been dealt with, or clearly has not.
  function skip() { for (var i = 0; i < 700; i++) { sim.step(); if (i > 120 && !sim.busy() && !sim.learning && (!sim.open || sim.unnoticed)) break; } draw(0); }
  function go() { if (still && paused) skip(); else { paused = false; update(); draw(0); } }

  panel.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    touched = true;
    if (b.dataset.do === 'change') { if (sim.change()) go(); }
    else if (b.dataset.do === 'pause') { paused = !paused; update(); }
    else if (b.dataset.do === 'restart') { sim.restart(); line = lineOld = null; say('A fresh start. The model has just learned what fraud looks like.'); draw(0); }
    else {
      var t = TRY[b.dataset.try];
      Object.keys(t[1]).forEach(function (k) { sim.set[k] = t[1][k]; });
      sim.restart(); line = lineOld = null; show();
      if (t[2]) sim.change();
      say(t[3]); go();
      if (panel.getBoundingClientRect().top < 0) panel.scrollIntoView();   // on a phone the charts are above this button
      if (still && paused) say(t[3] + ' ' + (sim.unnoticed ? 'It did not.' : ''));
    }
  });
  trend.addEventListener('pointermove', function (e) { hover = e.offsetX; if (!running) draw(0); });
  trend.addEventListener('pointerleave', function () { hover = null; if (!running) draw(0); });

  fig.replaceChild(panel, fig.querySelector('.plot'));
  var narrow = matchMedia('(max-width: 46rem)'), settings = $('.settings');
  function fold() { settings.open = !narrow.matches; }
  fold(); narrow.addEventListener('change', fold);

  show(); size();
  say('The model has learned a line that separates genuine payments from fraud.');
  if (still) { touched = true; sim.change(); skip(); } else draw(0);
  update();

  new ResizeObserver(function () { size(); draw(0); }).observe(dots);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { size(); draw(0); });
  new IntersectionObserver(function (e) { visible = e[e.length - 1].isIntersecting; update(); }).observe($('.charts'));
  document.addEventListener('visibilitychange', update);
})();
