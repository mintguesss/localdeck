// A small YAML reader for config-style files (.project.yml, repofolio.config.yml):
// nested maps by indentation, "- item" lists, inline [a, b] lists, scalars,
// quotes and comments. Anchors, multi-line strings and flow maps are not supported.
export function parseYaml(text) {
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n/)
    .map((raw) => ({ indent: raw.match(/^ */)[0].length, text: stripComment(raw).trimEnd().trim() }))
    .filter((l) => l.text && l.text !== '---');
  let i = 0;
  function block(indent) {
    if (i >= lines.length) return null;
    if (lines[i].text.startsWith('- ') || lines[i].text === '-') {
      const arr = [];
      while (i < lines.length && lines[i].indent === indent && (lines[i].text.startsWith('- ') || lines[i].text === '-')) {
        const rest = lines[i].text.slice(1).trim(); const myIndent = lines[i].indent; i++;
        if (!rest) { arr.push(i < lines.length && lines[i].indent > myIndent ? block(lines[i].indent) : null); continue; }
        const kv = splitKey(rest);
        if (kv && !rest.startsWith('[') && !rest.startsWith('{')) {
          // "- key: value" starts a map whose other keys sit 2 deeper
          const obj = {}; obj[kv[0]] = kv[1] === '' ? (i < lines.length && lines[i].indent > myIndent + 2 ? block(lines[i].indent) : null) : scalar(kv[1]);
          if (i < lines.length && lines[i].indent > myIndent) Object.assign(obj, block(lines[i].indent));
          arr.push(obj);
        } else arr.push(scalar(rest));
      }
      return arr;
    }
    const obj = {};
    while (i < lines.length && lines[i].indent === indent) {
      const kv = splitKey(lines[i].text); i++;
      if (!kv) continue;
      const [k, v] = kv;
      if (v === '') obj[k] = i < lines.length && lines[i].indent > indent ? block(lines[i].indent) : null;
      else obj[k] = scalar(v);
    }
    return obj;
  }
  return lines.length ? block(lines[0].indent) : {};
}

function stripComment(s) {
  let q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '#' && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i);
  }
  return s;
}

function splitKey(t) {
  const m = t.match(/^("[^"]*"|'[^']*'|[^:{}[\]]+?)\s*:(\s+|$)(.*)$/);
  return m ? [unquote(m[1].trim()), m[3].trim()] : null;
}

function unquote(s) { return /^(".*"|'.*')$/.test(s) ? s.slice(1, -1) : s; }

function scalar(v) {
  if (v.startsWith('[') && v.endsWith(']')) { const inner = v.slice(1, -1).trim(); return inner ? splitTop(inner).map((x) => scalar(x.trim())) : []; }
  if (v.startsWith('{') && v.endsWith('}')) {
    const o = {}; const inner = v.slice(1, -1).trim();
    if (inner) for (const part of splitTop(inner)) { const kv = splitKey(part.trim()); if (kv) o[kv[0]] = scalar(kv[1]); }
    return o;
  }
  if (/^(".*"|'.*')$/.test(v)) return v.slice(1, -1);
  if (v === 'true') return true; if (v === 'false') return false;
  if (v === 'null' || v === '~') return null;
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v;
}

function splitTop(s) {
  const out = []; let depth = 0; let q = null; let cur = '';
  for (const c of s) {
    if (q) { cur += c; if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    if (c === '[' || c === '{') depth++;
    if (c === ']' || c === '}') depth--;
    if (c === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out;
}
