// Before anything is drawn: which of the two styles, so the page does not flash
// in the other one while the rest is on its way. The full look follows in look.js.
(function () { var l = null; try { l = JSON.parse(localStorage.getItem('ld-look')); } catch (e) { /* private window */ } document.documentElement.dataset.style = l && l.style !== 'rig' ? 'glass' : 'rig'; }());
