// What starts with the computer: every program under its own name and picture,
// what it is for, and a switch. Above that it stands on a shelf (usual style) or
// is plugged into a power strip (rig/scenes.js); both take their list from here.
import { $, S, html, raw, gb, svcName } from './app.js';
import { t } from './i18n.js';
import { aboutSvc, fold } from './pages.js';
import { rig } from './scene.js';

// the usual ones, so that a name nobody remembers says what it does
const WHAT = [['folio', /^localdeck-repofolio/], ['guard', /securityhealth/], ['update', /updat(e|er)\b/], ['browser', /\b(chrome|msedge|firefox|brave|opera|vivaldi)\.exe/], ['chat', /discord|slack|teams|telegram|whatsapp|\bline(launcher)?\.exe|zoom|skype|signal|chatty/], ['game', /steam|epicgames|battle\.net|riotclient|galaxyclient|ubisoft|eadesktop/], ['android', /bluestacks|hd-player|ldplayer|\bnox/], ['cloud', /onedrive|dropbox|googledrive|icloud|nextcloud/], ['model', /ollama|lm.?studio/], ['net', /tailscale|zerotier|wireguard|\bmesh/], ['box', /docker|podman|rancher/], ['pm2', /\bpm2\b/], ['music', /spotify|itunes|\bmusic\.exe/], ['gear', /logi(tech|options|bolt)|lghub|razer|corsair|icue|steelseries|realtek|rtkaud|nvidia|nvcontainer|synaptics|elgato|armoury/], ['ai', /\b(claude|chatgpt|copilot|cursor)\b/]];
const svcOf = (e) => S.cfg?.services.find((s) => s.id === e.service); const guard = (e) => /^securityhealth$/i.test(e.title);
export const bootName = (e) => (svcOf(e) ? svcName(e.service) : guard(e) ? t('st_guard') : e.title);
export function bootWhat(e) {
  if (e.gone) return t('st_gone'); if (e.self) return t('sk_self'); const own = aboutSvc(svcOf(e)); if (own) return own;
  const s = `${e.title} ${e.exe || ''}`.toLowerCase(); const k = WHAT.find(([, re]) => re.test(s))?.[0]; if (k) return t(`sk_${k}`); if (e.runs) return t('st_run', { x: e.runs }); return e.desc && e.desc !== e.title ? e.desc : '';
}
// its own picture, or its first letter
export const bootFace = (e, cls = '') => (e.icon || e.self ? html`<img class="bo-i ${cls}" src="${e.icon || 'icon-180.png'}" alt="">` : html`<span class="bo-i no ${cls}" aria-hidden="true">${e.rest ? `+${e.rest}` : [...bootName(e)][0]?.toUpperCase() || ''}</span>`);

// the ones that take most, and one place for all the others: nobody has to read what is too small to read
export const bootOn = () => (S.boot || []).filter((e) => e.enabled && !e.gone).sort((a, b) => (b.nowMB || 0) - (a.nowMB || 0));
export const bootSum = (l) => l.reduce((a, e) => a + (e.twice ? 0 : e.nowMB || 0), 0); // two entries of one program are one amount
export function bootList(n) {
  const on = bootOn(); const show = on.length > n ? on.slice(0, n - 1) : on; const rest = on.slice(show.length);
  return [...show.map((e) => ({ id: e.id, name: bootName(e), mb: e.nowMB, e })), ...(rest.length ? [{ id: '_rest', name: t('pi_rest_n', { n: rest.length }), mb: bootSum(rest) || null, e: { rest: rest.length } }] : [])];
}
export const bootSays = (mb) => (mb ? gb(mb) : mb === 0 ? t('st_idle') : '');
const tall = (mb, max) => (mb ? mb / max : 0);
function shelf() {
  const l = bootList(innerWidth < 760 ? 6 : 10); if (!l.length) return ''; const max = Math.max(1, ...l.map((x) => x.mb || 0)); const on = bootOn(); const all = bootSum(on);
  return html`<p class="sf-t">${t(all ? 'pi_boot' : 'pi_boot_0', { n: on.length, x: gb(all) })}</p><div class="sf" style="--n:${l.length}">${l.map((x) => html`<button type="button" class="sf-i" data-bootgo="${x.id}" title="${t('bt_go', { x: x.name })}"><span class="sf-c">${bootFace(x.e)}<i style="--h:${tall(x.mb, max).toFixed(3)}"></i></span><b>${x.name}</b><small class="num">${bootSays(x.mb)}</small></button>`)}</div>`;
}

// ---------- the switches ----------
const tile = (e) => html`<div class="bo ${e.enabled ? '' : 'off'}" data-bt="${e.id}" title="${e.command}">${bootFace(e)}<div class="bo-t"><b class="ellipsis">${bootName(e)}</b><p>${bootWhat(e)}</p>${e.gone || !bootSays(e.nowMB) ? '' : html`<small class="num ${e.nowMB ? '' : 'faint'}">${e.nowMB ? t('uses_now', { x: gb(e.nowMB) }) : t('st_idle')}</small>`}</div><span class="switch"><input type="checkbox" data-st="${e.id}" ${e.enabled ? raw('checked') : ''} ${e.admin || (e.self && e.enabled) ? raw('disabled') : ''} aria-label="${bootName(e)}"><i></i></span></div>`;
const kind = (e) => (e.admin ? 'all' : e.service || e.source === 'task' ? 'own' : 'app');
export function bootBody(items) {
  S.boot = items; const on = items.filter((e) => e.enabled); const off = items.filter((e) => !e.enabled);
  return html`${rig() ? '' : shelf()}<p class="muted small" style="margin-top:0">${t('startup_hint')}</p>${['app', 'own', 'all'].map((k) => { const l = on.filter((e) => kind(e) === k); return l.length ? html`<h3 class="bo-h">${t(`st_${k}`)}<span class="num">${l.length}</span></h3>${k === 'all' ? html`<p class="muted small bo-n">${t('st_all_s')}</p>` : ''}<div class="bo-g">${l.map(tile)}</div>` : ''; })}${off.length ? fold('st-off', t('startup_off'), html`<div class="bo-g">${off.map(tile)}</div>`, { note: String(off.length) }) : ''}`;
}
// from the picture to the switch
export function bootGo(id) {
  const e = id === '_rest' ? $('#pcBody .bo-h') : [...document.querySelectorAll('[data-bt]')].find((x) => x.dataset.bt === id); if (!e) return; e.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: id === '_rest' ? 'start' : 'center' });
  if (id !== '_rest') { e.classList.remove('hit'); requestAnimationFrame(() => e.classList.add('hit')); setTimeout(() => e.classList.remove('hit'), 2600); e.querySelector('input:not(:disabled)')?.focus({ preventScroll: true }); }
}
