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
