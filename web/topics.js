// What the guide teaches, and where on the screen each step is. A step is
// [page, what to light up, a panel to open first, when it is shown]; of several
// places split by " | " the first one that is there. A step without a place shows
// the film. "When": rig or glass (the two styles), repo (there is a portfolio),
// project (there is one; the * in a page is the first of them), ? (only if it is on
// the page at the moment), or tab (only for somebody who asks on that very tab).
// "tab" of a topic: the tab it is all about, so it is the answer there.
export const GROUPS = ['first', 'page', 'many', 'calm'];
export const TOPICS = [
  { id: 'start', g: 0, ic: 'home', tour: [['overview', '.top .tabs | .bottomnav'], ['overview', '.cl-stage .cl-pic | .hero-card'], ['overview', '#aiBar | #modeBar | #leadBox'], ['computer', '.card:has(#slowGo)'], ['services', '#svcCards article'], ['gpu', '.card:has(#schedBox) | .hero-card'], ['ai', '#tkQuota'], ['projects', '#pjSplit'], ['', '.top-right']] },
  { id: 'phone', g: 0, ic: 'phone', tour: [['settings', '#pairing'], ['settings', '#pairGo'], [], []], more: 3 },
  { id: 'find', g: 0, ic: 'search', tour: [['', '#findBtn'], ['', '#findBox', 'find'], ['', '#findBox', 'type']] },
  { id: 'look', g: 0, ic: 'palette', tour: [['', '#lookBtn'], ['', '#lookPanel .lk-st', 'look'], ['', '#lookPanel .lk-p', 'look'], ['', '#lookPanel .lk-c', 'look']] },
  { id: 'p_home', g: 1, ic: 'home', page: 'overview', tour: [['overview', '.cl-stage .cl-pic', '', 'rig'], ['overview', '.cl-tags [data-tag]', '', 'rig'], ['overview', '.hero-card', '', 'glass'], ['overview', '#nowBox', '', 'glass'], ['overview', '#leadBox', '', '?'], ['overview', '#aiBar', '', '?'], ['overview', '#modeBar', '', '?'], ['overview', '.card:has(#svcList)'], ['overview', '.card:has(#nextBox)']] },
  { id: 'p_computer', g: 1, ic: 'screen', page: 'computer', tour: [['computer', '#pcTabs'], ['computer', '#pcTop'], ['computer', '#upChecks'], ['computer', '.card:has(#slowGo)'], ['computer/space', '.card:has(#scanGo)'], ['computer/space', '.card:has(#clBox)'], ['computer/memory', '.card:has(.bb)'], ['computer/history', '#pcBody .card'], ['computer/startup', '#pcBody .card'], ['computer/auto', '#ruForm'], ['computer/updates', '#pcBody .card', '', 'tab'], ['computer/network', '#pcBody .rd-w', '', 'tab'], ['computer/backup', '.card:has(#cpForm)', '', 'tab'], ['computer/backup', '#pcBody .card + .card', '', 'tab'], ['computer/power', '.card:has(#pwIn)', '', 'tab'], ['computer/power', '.card:has([name=aw])', '', 'tab'], ['computer/power', '.card:has(#slForm)', '', 'tab']] },
  { id: 'p_services', g: 1, ic: 'server', page: 'services', tour: [['services', '.cl-stage .cl-pic', '', 'rig'], ['services', '#svcCards article'], ['services', '#svcCards .actions'], ['services', '#svcCards article .fold'], ['services', '#svcTools'], ['services', '#svcTips', '', '?'], ['services', '.card:has(#modeBox)']] },
  { id: 'p_gpu', g: 1, ic: 'chip', page: 'gpu', tour: [['gpu', '.cl-stage .cl-pic', '', 'rig'], ['gpu', '.hero-card'], ['gpu', '.card:has(#orderBox)'], ['gpu', '.card:has(#whenBox)'], ['gpu', '.card:has(#repBox)'], ['gpu', '.card:has(#oomBox)'], ['gpu', '.card:has(#weekBox)']] },
  { id: 'p_ai', g: 1, ic: 'chat', page: 'ai', tour: [['ai', '#view > .subtabs'], ['ai', '#tkQuota'], ['ai', '.card:has(#tkList)'], ['ai', '#wtNew'], ['ai/jobs', '#agAsk'], ['ai/jobs', '.card:has(#agJobs)'], ['ai/jobs', '.card:has(#agSch)'], ['ai/use', '.card:has(#aiNews)'], ['ai/keys', '.card:has(#agTools)']] },
  { id: 'p_projects', g: 1, ic: 'folder', page: 'projects', tour: [['projects', '.cl-stage .cl-pic', '', 'rig'], ['projects', '#pjSplit .side'], ['projects', '#pjMain .wh'], ['projects', '#pjMain .fo-strip', '', 'repo'], ['projects', '#pjToAll'], ['board', '#pjBoard .pb-g'], ['board', '#pjBoard .pb-m', '', 'project'], ['projects/*', '#pjMain .d-a', '', 'project'], ['projects/*', '#pjTree', '', 'project'], ['projects/*', '#pjTodo', '', 'project'], ['projects/*', '#pjMain aside .d-s', '', 'project'], ['github', '#ghBoard'], ['folio', '#foHero', '', 'repo'], ['folio', '#foBar', '', 'repo'], ['models', '#moMain']], more: 2 },
  { id: 'p_all', g: 1, ic: 'link', page: 'all', tour: [['all', '#alCards'], ['all', '.card:has(#alNeed)'], ['all/projects', '#shMap'], ['all/projects', '#shOne'], ['all/batch', '#bqForm'], ['all/files', '.fbx-d'], ['all/work', '.card:has(#alTalk)'], ['all/setup', '.card:has(#alSetupB)']], linked: true },
  { id: 'link', g: 2, ic: 'link', tour: [[], ['settings', '#pairing'], ['settings', '#lkUrl'], ['settings', '#lkCode'], ['settings', '#linkForm [type=submit]'], ['', '#hostBtn']], more: 2 },
  { id: 'files', g: 2, ic: 'file', tab: 'all/files', tour: [[], ['all/files', '.fbx-d'], ['all/files', '.fbx-t .fbx-p'], ['all/files', '.fbx-l']], more: 2, linked: true },
  { id: 'update', g: 2, ic: 'up', tour: [['all', '#alCards [data-up]'], [], ['all', '#alCards [data-au] | #alCards .au'], []], more: 2, linked: true },
  { id: 'batch', g: 2, ic: 'list', tab: 'all/batch', tour: [['all/batch', '#bqForm textarea'], ['all/batch', '#bqForm [data-bqp]'], ['all/batch', '#bqForm .btn.primary'], ['all/batch', '#bqList .bq-i | #bqList'], ['overview', '#leadBox | .top .tabs']], more: 3, linked: true },
  { id: 'ai', g: 3, ic: 'chat', tour: [['ai', '#tkQuota'], ['ai', '#tkList'], ['ai', '#wtNew'], ['ai', '#wtList']], more: 1 },
  { id: 'assist', g: 3, ic: 'spark', tour: [['', '#askBtn'], ['', '#askPanel .ak-f', 'ask'], ['', '#askPanel [data-ak="who"]', 'ask']], more: 2 },
  { id: 'ask', g: 3, ic: 'shield', tour: [['computer/space', '.card:has(#clBox)'], ['services', '#svcCards [data-act="stop"]'], []] },
  { id: 'bar', g: 3, ic: 'screen', tour: [[], [], []], more: 1 },
];
export const topicOf = (id) => TOPICS.find((x) => x.id === id) || TOPICS[0];
// the tour of the page that is open, if it has one; "at" is the address with its tab
export const topicOn = (view, at = '') => TOPICS.find((x) => x.tab && x.tab === at) || TOPICS.find((x) => x.page === ({ board: 'projects', github: 'projects', folio: 'projects', models: 'projects' }[view] || view)) || null;
// Asked for on a tab, only what is about that tab is told, and the tour never
// walks off to another one. The tab is the longest part of the address the topic knows.
export function tabOf(x, at) {
  for (let p = at.replace(/^ai\/job\//, 'ai/jobs/'); p; p = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '') { if (x.tour.some(([q]) => q === p)) return p; if (x.tour.some(([q = '']) => q.endsWith('/*') && p.startsWith(q.slice(0, -1)))) return p; }
  return '';
}
export const onTab = (page, tab) => !page || page === tab || (page.endsWith('/*') && (page.slice(0, -2) === tab || tab.startsWith(page.slice(0, -1))));
export const shows = (x) => x.tour.some((s) => s.length); // something of it can be lit up here
