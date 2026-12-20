// UI strings. Add a language by adding a block with the same keys.
export const STRINGS = {
  'zh-TW': {
    overview: '總覽', services: '服務', gpu: '顯存排程', projects: '專案', maint: '維護', assistant: '助理',
    login_title: '登入 LocalDeck', login_hint: '輸入設定檔裡的 auth.token（跑 `localdeck token` 可以看到）', login: '登入', logout: '登出', wrong_token: 'Token 不對',
    vram: '顯存', gpu_util: 'GPU 使用率', temp: '溫度', power: '功耗', cpu: 'CPU', ram: '記憶體', disk: '磁碟', free: '剩', used: '已用',
    services_up: '服務運作中', alerts: '警報', no_alerts: '目前沒有警報', other: '其他程式', reserved: '保留',
    vram_history: '顯存使用（最近一小時）', scheduler: '顯存排程', mode_enforce: '自動處理', mode_advise: '只建議',
    demands: '需要顯存的', none: '沒有', last_actions: '最近動作', free_mb: '可用', needed: '需要', deficit: '不足',
    up: '運作中', down: '停止', partial: '部分運作', optional_down: '沒開（正常）', unhealthy: '健康檢查失敗',
    start: '啟動', stop: '停止', restart: '重新啟動', log: 'Log', open: '開啟', autostart: '開機自動啟動',
    autostart_managed: '由 {x} 管理', confirm_stop: '確定要停止 {x}？', confirm_restart: '確定要重新啟動 {x}？',
    blocked_title: '顯存不夠', force_start: '仍然啟動', cancel: '取消', ok: '確定', done: '完成', failed: '失敗',
    ports: '埠', vram_short: 'VRAM', mem_short: 'RAM', priority: '優先', peak: '峰值', preempt: '讓出方式',
    preempt_none: '不讓出', 'preempt_ollama-unload': '卸載模型', 'preempt_stop-service': '暫停服務',
    per_process: '各程式顯存', process: '程式', owner: '歸屬', dedicated: '專用', shared: '共用(系統記憶體)',
    workloads: '用顯存的服務', windows: '保留時段', suggestions: '從 nobook 上課紀錄推測的時段', add: '加入', remove: '移除',
    window_for: '保留給', days: '星期', start_time: '開始', end_time: '結束', label: '名稱', save: '儲存', saved: '已儲存',
    leases: '借用中', no_leases: '沒有程式在借用', sched_log: '排程紀錄', enabled: '啟用', seen_times: '出現 {n} 次',
    preempted: '被暫停、等待恢復', size: '大小', branch: '分支', last_commit: '最後 commit', remote: '遠端', status: '狀態',
    scanning: '還在計算大小…', changed: '{n} 個變更', ahead: '{n} 個沒推', behind: '落後 {n}', clean: '乾淨', no_git: '沒有 git',
    rules: '埠與公開規則', rules_ok: '規則都符合', drift: 'SERVERS.md 對照', cleanup: '可以清的空間', findings: 'Git 提醒',
    free_ports: '可用的埠', audit: '操作紀錄', nothing: '沒有',
    ask_placeholder: '問點什麼，例如「為什麼 Cabine 停了？」', send: '送出', assistant_off: '還沒設定 AI。設定 ANTHROPIC_API_KEY、OPENAI_API_KEY，或在 config 指定 Ollama 模型。',
    run_action: '執行', proposed: '助理建議的操作（要你確認）', thinking: '思考中…',
    connected: '即時', disconnected: '重新連線中', ago_s: '{n} 秒前', ago_m: '{n} 分鐘前', ago_h: '{n} 小時前', ago_d: '{n} 天前',
    sun: '日', mon: '一', tue: '二', wed: '三', thu: '四', fri: '五', sat: '六',
    table_view: '表格', chart_view: '圖表', time: '時間', total: '總計', tailnet: 'Tailscale', serve: 'serve',
    cat_models: '模型', cat_venv: '虛擬環境', cat_node_modules: 'node_modules', cat_data: '資料', cat_git: '.git', cat_cache: '快取', cat_build: '建置輸出', cat_other: '其他',
  },
  en: {
    overview: 'Overview', services: 'Services', gpu: 'VRAM', projects: 'Projects', maint: 'Upkeep', assistant: 'Assistant',
    login_title: 'Sign in to LocalDeck', login_hint: 'Enter auth.token from your config (`localdeck token` prints it)', login: 'Sign in', logout: 'Sign out', wrong_token: 'Wrong token',
    vram: 'VRAM', gpu_util: 'GPU load', temp: 'Temp', power: 'Power', cpu: 'CPU', ram: 'Memory', disk: 'Disk', free: 'free', used: 'used',
    services_up: 'Services up', alerts: 'Alerts', no_alerts: 'No alerts', other: 'Other apps', reserved: 'Reserved',
    vram_history: 'VRAM (last hour)', scheduler: 'VRAM scheduler', mode_enforce: 'Acts', mode_advise: 'Advises only',
    demands: 'Needs VRAM', none: 'Nothing', last_actions: 'Recent actions', free_mb: 'Free', needed: 'Needed', deficit: 'Short by',
    up: 'Running', down: 'Stopped', partial: 'Partly up', optional_down: 'Off (expected)', unhealthy: 'Health check failing',
    start: 'Start', stop: 'Stop', restart: 'Restart', log: 'Log', open: 'Open', autostart: 'Start at login',
    autostart_managed: 'Managed by {x}', confirm_stop: 'Stop {x}?', confirm_restart: 'Restart {x}?',
    blocked_title: 'Not enough VRAM', force_start: 'Start anyway', cancel: 'Cancel', ok: 'OK', done: 'Done', failed: 'Failed',
    ports: 'Ports', vram_short: 'VRAM', mem_short: 'RAM', priority: 'Priority', peak: 'Peak', preempt: 'Gives way by',
    preempt_none: 'Never', 'preempt_ollama-unload': 'Unloading models', 'preempt_stop-service': 'Pausing',
    per_process: 'VRAM by process', process: 'Process', owner: 'Owner', dedicated: 'Dedicated', shared: 'Shared (system RAM)',
    workloads: 'GPU workloads', windows: 'Reserved windows', suggestions: 'Windows suggested from nobook history', add: 'Add', remove: 'Remove',
    window_for: 'For', days: 'Days', start_time: 'Start', end_time: 'End', label: 'Label', save: 'Save', saved: 'Saved',
    leases: 'Leases', no_leases: 'No active leases', sched_log: 'Scheduler log', enabled: 'On', seen_times: 'seen {n}×',
    preempted: 'Paused, waiting to come back', size: 'Size', branch: 'Branch', last_commit: 'Last commit', remote: 'Remote', status: 'Status',
    scanning: 'Measuring…', changed: '{n} changed', ahead: '{n} unpushed', behind: '{n} behind', clean: 'Clean', no_git: 'No git',
    rules: 'Port & exposure rules', rules_ok: 'All rules hold', drift: 'Registry check', cleanup: 'Space you can win back', findings: 'Git reminders',
    free_ports: 'Free ports', audit: 'Audit log', nothing: 'Nothing',
    ask_placeholder: 'Ask something, e.g. "why did Cabine stop?"', send: 'Send', assistant_off: 'No AI provider yet. Set ANTHROPIC_API_KEY or OPENAI_API_KEY, or point the config at an Ollama model.',
    run_action: 'Run', proposed: 'Suggested action (needs your OK)', thinking: 'Thinking…',
    connected: 'Live', disconnected: 'Reconnecting', ago_s: '{n}s ago', ago_m: '{n}m ago', ago_h: '{n}h ago', ago_d: '{n}d ago',
    sun: 'Sun', mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat',
    table_view: 'Table', chart_view: 'Chart', time: 'Time', total: 'Total', tailnet: 'Tailscale', serve: 'serve',
    cat_models: 'Models', cat_venv: 'Virtual envs', cat_node_modules: 'node_modules', cat_data: 'Data', cat_git: '.git', cat_cache: 'Caches', cat_build: 'Build output', cat_other: 'Other',
  },
};

let lang = 'en';
export function setLang(l) {
  if (l === 'auto' || !STRINGS[l]) l = (navigator.language || '').toLowerCase().startsWith('zh') ? 'zh-TW' : 'en';
  lang = l; document.documentElement.lang = l;
}
export function getLang() { return lang; }
export function t(key, vars = {}) {
  let s = STRINGS[lang]?.[key] ?? STRINGS.en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}
