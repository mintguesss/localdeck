// Compact status card for other dashboards (Homarr/Homepage iframe) and phones.
// /widget?key=<readToken>[&bg=1][&lang=zh-TW]
const q = new URLSearchParams(location.search);
const key = q.get('key') || '';
const zh = (q.get('lang') || navigator.language || '').toLowerCase().startsWith('zh');
const T = zh
  ? { vram: '顯存', services: '服務', alerts: '警報', util: 'GPU', down: '停止', nogpu: '沒有 GPU 資料', err: '讀不到 LocalDeck（檢查 key）' }
  : { vram: 'VRAM', services: 'Services', alerts: 'Alerts', util: 'GPU', down: 'Down', nogpu: 'No GPU data', err: 'Cannot reach LocalDeck (check the key)' };
if (q.get('bg') === '1') document.body.classList.add('bg');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)'];

async function load() {
  const el = document.getElementById('w');
  try {
    const r = await fetch(`/api/widget${key ? `?key=${encodeURIComponent(key)}` : ''}`, { credentials: 'same-origin', cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    const d = await r.json();
    const total = d.vramTotalMB || 1;
    const bar = (d.holders || []).map((h, i) => `<i style="width:${(h.mb / total * 100).toFixed(2)}%;background:${COLORS[i] || 'var(--s-other)'}" title="${esc(h.name)}"></i>`).join('');
    el.innerHTML = `<div class="row"><span class="dot ${esc(d.status)}"></span><span class="host grow">${esc(d.host)}</span><span class="muted">${esc(d.gpu || '')}</span></div>
      ${d.vramTotalMB ? `<div class="big">${(d.vramUsedMB / 1024).toFixed(1)}<small>/ ${(d.vramTotalMB / 1024).toFixed(1).replace(/\.0$/, "")} GB ${T.vram}</small></div><div class="bar">${bar}</div>` : `<div class="muted">${T.nogpu}</div>`}
      <div class="stats"><div><span class="muted">${T.services}</span><b>${esc(d.services)}</b></div><div><span class="muted">${T.alerts}</span><b>${d.alerts}</b></div><div><span class="muted">${T.util}</span><b>${d.gpuUtilPct ?? '–'}%</b></div></div>
      ${d.down?.length ? `<div class="down">${T.down}: ${d.down.map(esc).join(', ')}</div>` : ''}`;
  } catch {
    el.innerHTML = `<div class="err">${T.err}</div>`;
  }
}
load();
setInterval(load, 10000);
