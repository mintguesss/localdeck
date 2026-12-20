// Generic JSON webhook. Config: { type: 'webhook', url | urlEnv, headers? }
import { secret } from './index.js';

export default {
  type: 'webhook',
  async send(ch, msg) {
    const url = secret(ch, 'url'); if (!url) throw new Error('no url');
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(ch.headers || {}) }, body: JSON.stringify({ source: 'localdeck', ...msg }), signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
  },
};
