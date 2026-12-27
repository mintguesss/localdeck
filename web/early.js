// Before anything is drawn: which of the two styles, its colours and the size of
// the text, as they were last time, so that the page does not flash in others
// while the rest is on its way. look.js works them out again and keeps them.
(function () {
  var d = document.documentElement; var get = function (k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  var l = get('ld-look'); var k = get('ld-vars'); var fits = k && k.v && (!l || (l.style === 'rig') === (k.style === 'rig')); d.dataset.style = fits ? k.style : l && l.style !== 'rig' ? 'glass' : 'rig';
  if (fits) { d.dataset.mode = k.mode; d.dataset.motion = k.motion; Object.keys(k.v).forEach(function (n) { d.style.setProperty(n, k.v[n]); }); var m = document.querySelector('meta[name="theme-color"]'); if (m && k.meta) m.content = k.meta; }
  var z; try { z = localStorage.getItem('ld-size'); } catch (e) { /* private window */ } d.style.fontSize = ({ large: 16, larger: 18 }[z] || 14.5) + 'px';
}());
