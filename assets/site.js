// Publication search and type filter. Without JavaScript the full list still shows.
(function () {
  var box = document.getElementById('filter');
  if (!box) return;
  var input = document.getElementById('q');
  var count = document.getElementById('count');
  var buttons = Array.prototype.slice.call(box.querySelectorAll('button'));
  var years = Array.prototype.map.call(document.querySelectorAll('.year'), function (section) {
    var year = section.querySelector('h3').firstChild.textContent.trim();
    return {
      section: section,
      n: section.querySelector('.n'),
      bar: document.querySelector('.by-year a[data-year="' + year + '"]'),
      items: Array.prototype.map.call(section.querySelectorAll('li'), function (li) {
        return { li: li, type: li.dataset.type, text: (li.textContent + ' ' + year).toLowerCase() };
      })
    };
  });
  var type = '';

  function apply() {
    var words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    var shown = 0;
    years.forEach(function (y) {
      var n = 0;
      y.items.forEach(function (it) {
        var ok = (!type || it.type === type) && words.every(function (w) { return it.text.indexOf(w) > -1; });
        it.li.hidden = !ok;
        if (ok) { n++; shown++; }
      });
      y.section.hidden = !n;
      y.n.textContent = n;
      if (y.bar) {
        y.bar.style.setProperty('--n', n);
        y.bar.querySelector('b').textContent = n;
        y.bar.classList.toggle('empty', !n);
      }
    });
    count.textContent = shown === 0 ? 'No publications match. Try fewer words or another type.'
      : (words.length ? shown + (shown === 1 ? ' match' : ' matches') : '');
  }

  buttons.forEach(function (b) {
    b.addEventListener('click', function () {
      type = b.dataset.type;
      buttons.forEach(function (o) { o.setAttribute('aria-pressed', String(o === b)); });
      apply();
    });
  });
  input.addEventListener('input', apply);
  box.hidden = false;
  apply();
})();
