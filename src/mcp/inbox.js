// Handing waiting work to the conversation this server runs in. Claude Code gives
// every program it starts for a conversation the address of that conversation's
// inbox; a message posted there starts a new turn when the conversation rests,
// with the permissions it has. See "The session's inbox socket" in
// code.claude.com/docs/en/cross-session-messaging. The address and its token stay
// in this process: LocalDeck only learns which conversation is listening.
import net from 'node:net';

const pause = (ms, signal) => new Promise((r) => { const t = setTimeout(r, ms); signal?.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); });

export function post({ socket, token, text, connect = net.connect, timeout = 10000 }) {
  return new Promise((resolve) => {
    let over = false; const end = (r) => { if (over) return; over = true; clearTimeout(t); try { c?.destroy(); } catch { /* closed */ } resolve(r); }; const t = setTimeout(() => end({ ok: false, error: 'no answer from the inbox' }), timeout); let c;
    try { c = connect(socket.replace(/^uds:/, '')); } catch (e) { return end({ ok: false, error: e.message }); }
    c.on('error', (e) => end({ ok: false, error: e.message })); c.on('data', () => {}); c.on('close', () => end({ ok: true }));
    c.on('connect', () => c.end(`${JSON.stringify({ type: 'auth', token })}\n${JSON.stringify({ type: 'user', message: { role: 'user', content: text } })}\n`, () => setTimeout(() => end({ ok: true }), 1500)));
  });
}

// asks LocalDeck for work again and again, and gives up quietly when it cannot
export async function listen(api, { env = process.env, pid = process.ppid, signal, send = post, rest = pause } = {}) {
  const socket = env.CLAUDE_CODE_MESSAGING_SOCKET; const token = env.CLAUDE_CODE_MESSAGING_TOKEN; const session = env.CLAUDE_CODE_SESSION_ID; if (!socket || !token || !session) return false;
  while (!signal?.aborted) {
    try {
      const { status, data } = await api('GET', `/api/agents/inbox?session=${encodeURIComponent(session)}&pid=${pid}`, null, signal);
      if (status !== 200) { await rest(status === 404 ? 300000 : 30000, signal); continue; }
      if (data.id && data.text) { const r = await send({ socket, token, text: data.text }); await api('POST', '/api/agents/inbox', { id: data.id, ok: r.ok, error: r.error || '' }, signal); }
    } catch { await rest(10000, signal); }
  }
  return true;
}
