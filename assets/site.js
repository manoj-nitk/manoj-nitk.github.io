// Publication search and type filter. Without JavaScript the full list still shows.
(function () {
  var box = document.getElementById('filter');
  if (!box) return;
  var input = document.getElementById('q');
  var count = document.getElementById('count');
  var buttons = Array.prototype.slice.call(box.querySelectorAll('button'));
  var years = Array.prototype.map.call(document.querySelectorAll('.year'), function (section) {
    var year = section.querySelector('h2').textContent;
    return {
      section: section,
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
      var any = false;
      y.items.forEach(function (it) {
        var ok = (!type || it.type === type) && words.every(function (w) { return it.text.indexOf(w) > -1; });
        it.li.hidden = !ok;
        if (ok) { any = true; shown++; }
      });
      y.section.hidden = !any;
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
