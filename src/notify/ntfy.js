// ntfy (self-hosted or ntfy.sh). Config: { type: 'ntfy', url: 'http://host:port', topic, token? | tokenEnv? }
import { secret, format } from './index.js';

export default {
  type: 'ntfy',
  async send(ch, msg) {
    const { title, text } = format(msg);
    const headers = { Title: encodeURIComponent(title), Priority: msg.level === 'error' ? 'high' : 'default', Tags: msg.state === 'resolved' ? 'white_check_mark' : 'warning' };
    const token = secret(ch, 'token'); if (token) headers.Authorization = `Bearer ${token}`;
    // ntfy decodes RFC 2047 / percent-encoded titles poorly across versions; send UTF-8 in the body.
    headers.Title = title.replace(/[^\x20-\x7e]/g, '').trim() || 'LocalDeck';
    const r = await fetch(`${String(ch.url).replace(/\/$/, '')}/${encodeURIComponent(ch.topic)}`, { method: 'POST', headers, body: `${title}\n${text}`, signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
  },
};
