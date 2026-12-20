// Telegram bot. Config: { type: 'telegram', botTokenEnv: 'TELEGRAM_BOT_TOKEN', chatId }
import { secret, format } from './index.js';

export default {
  type: 'telegram',
  async send(ch, msg) {
    const token = secret(ch, 'botToken'); if (!token) throw new Error('no bot token');
    const { title, text } = format(msg);
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: ch.chatId, text: `${title}\n${text}`, disable_web_page_preview: true }), signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
  },
};
