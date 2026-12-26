// What the guide teaches, and where on the screen each step is. A step is
// [page, what to light up, a panel to open first]; of several places split by
// " | " the first one that is there. A step without a place shows the film.
export const GROUPS = ['first', 'many', 'calm'];
export const TOPICS = [
  { id: 'start', g: 0, ic: 'home', tour: [['overview', '.top .tabs | .bottomnav'], ['overview', '.cl-stage .cl-pic | .hero-card'], ['overview', '#aiBar | #modeBar | #leadBox'], ['computer', '.card:has(#slowGo)'], ['services', '#svcCards article'], ['gpu', '.card:has(#schedBox) | .hero-card'], ['ai', '#tkQuota'], ['projects', '#pjSplit'], ['', '.top-right']] },
  { id: 'phone', g: 0, ic: 'phone', tour: [['settings', '#pairing'], ['settings', '#pairGo'], [], []], more: 3 },
  { id: 'find', g: 0, ic: 'search', tour: [['', '#findBtn'], ['', '#findBox', 'find'], ['', '#findBox', 'type']] },
  { id: 'look', g: 0, ic: 'palette', tour: [['', '#lookBtn'], ['', '#lookPanel .lk-st', 'look'], ['', '#lookPanel .lk-p', 'look'], ['', '#lookPanel .lk-c', 'look']] },
  { id: 'link', g: 1, ic: 'link', tour: [[], ['settings', '#pairing'], ['settings', '#lkUrl'], ['settings', '#lkCode'], ['settings', '#linkForm [type=submit]'], ['', '#hostBtn']], more: 2 },
  { id: 'files', g: 1, ic: 'file', tour: [[], ['all/files', '.fbx-d'], ['all/files', '.fbx-t .fbx-p'], ['all/files', '.fbx-l']], more: 2, linked: true },
  { id: 'update', g: 1, ic: 'up', tour: [['all', '#alCards [data-up]'], [], []], more: 2, linked: true },
  { id: 'batch', g: 1, ic: 'list', tour: [['all/batch', '#bqForm textarea'], ['all/batch', '#bqForm [data-bqp]'], ['all/batch', '#bqForm .btn.primary'], ['all/batch', '#bqList .bq-i | #bqList'], ['overview', '#leadBox | .top .tabs']], more: 3, linked: true },
  { id: 'ai', g: 2, ic: 'chat', tour: [['ai', '#tkQuota'], ['ai', '#tkList'], ['ai', '#wtNew'], ['ai', '#wtList']], more: 1 },
  { id: 'assist', g: 2, ic: 'spark', tour: [['', '#askBtn'], ['', '#askPanel .ak-f', 'ask'], ['', '#askPanel [data-ak="who"]', 'ask']], more: 1 },
  { id: 'ask', g: 2, ic: 'shield', tour: [['computer/space', '.card:has(#clBox)'], ['services', '#svcCards [data-act="stop"]'], []] },
  { id: 'bar', g: 2, ic: 'screen', tour: [[], [], []], more: 1 },
];
export const topicOf = (id) => TOPICS.find((x) => x.id === id) || TOPICS[0];
export const shows = (x) => x.tour.some((s) => s.length); // something of it can be lit up here
