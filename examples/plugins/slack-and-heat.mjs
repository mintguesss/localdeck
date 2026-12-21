// Example plugin. Copy it to <config folder>/plugins/ and press "reload" in
// Settings → Plugins. It adds a Slack channel, a way to free a made-up program,
// and an alert when the GPU runs hot.
export default {
  name: 'slack-and-heat',
  version: '1.0.0',

  // Appears in Settings → Notifications; fields become inputs.
  channels: [{
    type: 'slack',
    fields: ['url'],
    async send(channel, msg) {
      const r = await fetch(channel.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: `*${msg.title}*\n${msg.body || ''}` }) });
      if (!r.ok) throw new Error(`Slack answered ${r.status}`);
    },
  }],

  // Appears in the service editor under "how to unload". http, argv or run(service).
  unload: {
    'my-app': { label: 'My app', port: 9000, http: { method: 'POST', path: '/free' }, busy: { path: '/status', test: (j) => j.jobs > 0 } },
  },

  // Called on every update with the same state the dashboard gets.
  alerts(state) {
    return (state.gpus || []).filter((g) => g.tempC >= 85).map((g) => ({ key: `hot-${g.index}`, level: 'warn', after: 3, title: `${g.name} is at ${g.tempC} °C`, body: 'Check the fans or lower the power limit.' }));
  },
};
