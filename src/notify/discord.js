// Discord webhook. Config: { type: 'discord', urlEnv: 'DISCORD_WEBHOOK_URL' }
import { secret, format } from './index.js';

export default {
  type: 'discord',
  async send(ch, msg) {
    const url = secret(ch, 'url'); if (!url) throw new Error('no webhook url');
    const { title, text } = format(msg);
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: `**${title}**\n${text}`.slice(0, 1900) }), signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
  },
};
