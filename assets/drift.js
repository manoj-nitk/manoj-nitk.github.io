// Live concept drift demo on the home page.
// Points arrive over time. The model learns their level, then trusts it. When the data moves,
// a two-sided Page-Hinkley test collects evidence until it is sure, and the model learns again.
(function () {
  var fig = document.getElementById('drift');
  if (!fig || !window.requestAnimationFrame) return;

  var EVERY = 90, NOISE = 0.045, LEARN = 30, SLACK = 0.02, LIMIT = 5;
  var still = matchMedia('(prefers-reduced-motion: reduce)');
  var plot = fig.querySelector('.plot'), status = document.getElementById('drift-status');
  var change = document.getElementById('drift-change'), pause = document.getElementById('drift-pause');
  var canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Simulated data points arriving over time, with a line showing the level the model has learned.');

  var pts = [], marks = [], t = 0, source = 0.36, level = 0.36, learned = [], state = 'learning';
  var ph, changedAt = -1, lag = 0, rounds = 0, calm = 0, W = 0, H = 0, dx = 6, col = {};

  function resetTest() { ph = { n: 0, mean: 0, up: 0, upMin: 0, down: 0, downMax: 0 }; }
  function noise() { return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()) * NOISE; }

  function pageHinkley(x) {
    ph.n++; ph.mean += (x - ph.mean) / ph.n;
    ph.up += x - ph.mean - SLACK;   ph.upMin = Math.min(ph.upMin, ph.up);
    ph.down += x - ph.mean + SLACK; ph.downMax = Math.max(ph.downMax, ph.down);
    return Math.max(ph.up - ph.upMin, ph.downMax - ph.down) > LIMIT;
  }

  function say(s) { if (status.textContent !== s) status.textContent = s; }

  function step() {
    var x = source + noise(), alarm = pageHinkley(x), off = state === 'drifted', soft = state === 'learning';
    if (state === 'learning') {
      learned.push(x);
      level = learned.reduce(function (a, b) { return a + b; }, 0) / learned.length;
      if (learned.length >= LEARN) {
        state = 'ready'; calm = 0; change.removeAttribute('aria-disabled');
        say(rounds ? 'Drift was detected after ' + lag + ' points. The model has adapted.' : 'The model fits the data.');
      }
    } else if (state === 'drifted' && alarm) {
      lag = t - changedAt; rounds++;
      marks.push({ from: changedAt, to: t });
      state = 'learning'; learned = pts.slice(-5).map(function (p) { return p.x; }); resetTest();
      say('Drift detected after ' + lag + ' points. The model is learning again.');
    } else if (state === 'ready') { calm++; }
    pts.push({ t: t, x: x, level: level, off: off, soft: soft });
    t++;
    if (pts.length > 260) pts.shift();
    if (marks.length > 6) marks.shift();
  }

  function drift() {
    if (state !== 'ready') return;
    var next; do { next = 0.18 + Math.random() * 0.64; } while (Math.abs(next - source) < 0.26);
    source = next; state = 'drifted'; changedAt = t;
    change.setAttribute('aria-disabled', 'true');
    say('The data has changed. The model has not noticed yet.');
  }

  function size() {
    W = plot.clientWidth; H = Math.round(Math.max(210, Math.min(320, W * 0.5)));
    var r = window.devicePixelRatio || 1;
    canvas.width = W * r; canvas.height = H * r; canvas.style.height = H + 'px';
    ctx.setTransform(r, 0, 0, r, 0, 0);
    dx = Math.max(5, W / 105);
    var c = getComputedStyle(fig);
    ['fit', 'off', 'model', 'text'].forEach(function (k) { col[k] = c.getPropertyValue('--d-' + k).trim(); });
  }

  function draw(frac) {
    var right = W - 12, last = t - 1;
    function px(i) { return right - (last - i + frac) * dx; }
    function py(v) { return H - 14 - v * (H - 44); }
    ctx.clearRect(0, 0, W, H);
    var open = state === 'drifted' ? [{ from: changedAt, to: last }] : [];
    ctx.font = '500 13px Archivo, "Segoe UI", sans-serif';
    marks.concat(open).forEach(function (m, i) {
      var a = px(m.from) - dx / 2, b = px(m.to) + dx / 2, done = i < marks.length;
      if (b < 0) return;
      ctx.globalAlpha = 0.16; ctx.fillStyle = col.off; ctx.fillRect(a, 24, Math.max(0, b - a), H - 24);
      ctx.globalAlpha = 1; ctx.fillStyle = col.text;
      if (a > 84) { ctx.textAlign = 'right'; ctx.fillText('data changes', a + 2, 15); }
      if (done) { ctx.textAlign = 'left'; ctx.fillText('drift detected', b - 2, 15); ctx.fillRect(b - 1, 24, 2, H - 24); }
    });
    pts.forEach(function (p) {
      var x = px(p.t); if (x < -5) return;
      ctx.globalAlpha = 0.9; ctx.fillStyle = p.off ? col.off : col.fit;
      ctx.beginPath(); ctx.arc(x, py(p.x), 4, 0, 6.2832); ctx.fill();
    });
    ctx.strokeStyle = col.model; ctx.lineWidth = 3; ctx.lineJoin = 'round';
    [false, true].forEach(function (soft) {
      ctx.globalAlpha = soft ? 0.5 : 1; ctx.beginPath();
      for (var i = 1; i < pts.length; i++) {
        if (pts[i].soft !== soft || pts[i - 1].soft !== soft) continue;
        ctx.moveTo(px(pts[i - 1].t), py(pts[i - 1].level)); ctx.lineTo(px(pts[i].t), py(pts[i].level));
      }
      ctx.stroke();
    });
    ctx.globalAlpha = 1;
  }

  // Without motion: jump to the moment after each change has been detected and learned.
  function finish() { var guard = 0; while (state !== 'ready' && guard++ < 400) step(); for (var i = 0; i < 12; i++) step(); draw(0); }

  var running = false, visible = false, paused = false, prev = 0, due = 0;
  function frame(now) {
    if (!running) return;
    due += Math.min(now - prev, 250); prev = now;
    while (due >= EVERY) { due -= EVERY; step(); }
    if (!rounds && calm > 35) drift();   // show one change unprompted, then wait for the visitor
    draw(due / EVERY - 1);
    requestAnimationFrame(frame);
  }
  function update() {
    var go = visible && !paused && !still.matches && !document.hidden;
    if (go && !running) { running = true; prev = performance.now(); requestAnimationFrame(frame); }
    if (!go) running = false;
  }

  change.addEventListener('click', function () {
    if (state !== 'ready') return;
    drift();
    if (still.matches) finish();
    else if (paused) { paused = false; pause.textContent = 'Pause'; update(); }
  });
  pause.addEventListener('click', function () { paused = !paused; pause.textContent = paused ? 'Resume' : 'Pause'; update(); });

  resetTest();
  plot.textContent = ''; plot.appendChild(canvas);
  fig.querySelector('.controls').hidden = false;
  change.setAttribute('aria-disabled', 'true');
  say('The model is learning what normal looks like.');
  size();
  for (var i = 0; i < 12; i++) step();
  if (still.matches) { pause.hidden = true; finish(); drift(); finish(); } else draw(0);

  new ResizeObserver(function () { size(); draw(0); }).observe(plot);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { size(); draw(0); });
  new IntersectionObserver(function (e) { visible = e[0].isIntersecting; update(); }).observe(fig);
  document.addEventListener('visibilitychange', update);
})();
