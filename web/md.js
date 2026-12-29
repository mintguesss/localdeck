// The little Markdown an AI answers in, as safe HTML: everything is escaped
// first, links are shown as text, and nothing is loaded from elsewhere.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inline = (s) => esc(s).split(/(`[^`]+`)/).map((x) => (/^`[^`]+`$/.test(x) ? `<code>${x.slice(1, -1)}</code>` : x.replace(/\[([^\]]+)\]\((?:https?:\/\/)?([^)\s]+)\)/g, '$1 ($2)').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\w)/g, '$1<i>$2</i>'))).join('');

export function md(text) {
  const out = []; const lists = []; let para = []; let code = null;
  const flush = () => { if (para.length) { out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; } };
  const shut = (n = 0) => { while (lists.length > n) out.push(`</li></${lists.pop().tag}>`); };
  for (const l of String(text ?? '').replace(/\r/g, '').split('\n')) {
    if (code) { if (/^\s*```\s*$/.test(l)) { out.push(`<pre>${esc(code.join('\n'))}</pre>`); code = null; } else code.push(l); continue; }
    if (/^\s*```/.test(l)) { flush(); code = []; continue; }
    if (!l.trim()) { flush(); continue; }
    const h = l.match(/^(#{1,4})\s+(.*)$/); if (h) { flush(); shut(); out.push(`<h4>${inline(h[2])}</h4>`); continue; }
    if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(l)) { flush(); shut(); out.push('<hr>'); continue; }
    const m = l.match(/^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/);
    if (m) {
      flush(); const pad = m[1].replace(/\t/g, '  ').length; const tag = /\d/.test(m[2]) ? 'ol' : 'ul';
      while (lists.length && lists.at(-1).pad > pad) out.push(`</li></${lists.pop().tag}>`);
      const top = lists.at(-1);
      if (top && top.pad === pad && top.tag === tag) out.push('</li>');
      else { if (top && top.pad === pad) out.push(`</li></${lists.pop().tag}>`); lists.push({ pad, tag }); const n = parseInt(m[2], 10); out.push(tag === 'ol' && n > 1 ? `<ol start="${n}">` : `<${tag}>`); }
      out.push(`<li>${inline(m[3])}`); continue;
    }
    if (lists.length && /^\s{2,}/.test(l)) { out.push(`<br>${inline(l.trim())}`); continue; }
    if (lists.length) shut();
    para.push(l.trim());
  }
  if (code) out.push(`<pre>${esc(code.join('\n'))}</pre>`);
  flush(); shut(); return out.join('');
}

// A README for reading in a narrow place, still Markdown.
// Pictures, badges and HTML are left out and links keep their words; a table becomes a list.
export function tidy(text, name = '') {
  let code = false; const out = []; for (const l of String(text).replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    if (/^\s*```/.test(l)) { code = !code; out.push(l); continue; } if (code) { out.push(l); continue; }
    let x = l.replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)|!\[[^\]]*\]\([^)]*\)/g, '').replace(/<\/?[a-z][^>]*>/gi, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/^\s*>\s?(\[!\w+\])?/, '').replace(/\s+·\s*$/, '');
    if (/^\s*\|?[\s:|-]*-{3,}[\s:|-]*\|[\s:|-]*$/.test(x)) { const head = out.at(-1); if (/^- /.test(head || '')) out.pop(); continue; } // the line under a table's head, and the head itself
    if (/^\s*\|.*\|\s*$/.test(x)) { const c = x.trim().slice(1, -1).split('|').map((y) => y.trim()).filter(Boolean); if (!c.length) continue; x = `- ${c.length > 1 ? `**${c[0].replace(/\*\*/g, '')}**${c.slice(1).map((y) => ` · ${y}`).join('')}` : c[0]}`; }
    if (l.trim() && !x.replace(/[\s·|/•-]/g, '')) continue; out.push(x);
  }
  if (code) out.push('```'); const s = out.join('\n').replace(/^\s+/, ''); const h = s.match(/^(?:#\s+)?(.+)\n/); return (h && h[1].trim().toLowerCase() === name.toLowerCase() ? s.slice(h[0].length) : s).trim();
}

// A patch, cut into files: [{ path, kind, lines: [{ c: '+' | '-' | ' ' | '@', t }] }]
export function patchFiles(patch, max = 1200) {
  const out = []; let f = null; let n = 0;
  for (const l of String(patch || '').split('\n')) {
    const m = l.match(/^diff --git a\/(.*) b\/(.*)$/); if (m) { f = { path: m[2], kind: 'changed', lines: [] }; out.push(f); n = 0; continue; }
    if (!f) continue;
    if (/^new file/.test(l)) f.kind = 'new'; else if (/^deleted file/.test(l)) f.kind = 'deleted'; else if (/^(GIT binary patch|Binary files)/.test(l)) f.binary = true;
    // the lines between "diff" and the first "@@" are git's own notes
    if (f.binary || (!n && !l.startsWith('@@')) || /^\\ No newline/.test(l)) continue;
    if (++n > max) { f.more = (f.more || 0) + 1; continue; }
    if (l.startsWith('@@')) f.lines.push({ c: '@', t: l.replace(/^@@ -\d+(?:,\d+)? \+(\d+).*?@@ ?(.*)$/, (_, a, b) => `${a}${b ? `  ${b}` : ''}`) });
    else if (/^[+\- ]/.test(l)) f.lines.push({ c: l[0], t: l.slice(1).replace(/\r$/, '') });
  }
  return out;
}
