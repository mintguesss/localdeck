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

// ---- added with discovery, uptime, AI calls & keys, settings, peers, digest ----
Object.assign(STRINGS['zh-TW'], {
  ai: 'AI 與 API', settings: '設定', machines: '其他電腦', digest: '每日摘要', notifications: '通知',  ollama_proxy: 'Ollama 顯存代理',
  uptime: '上線率', crashes_n: '{n} 次當機', auto_restart: '當機自動重啟', add_service: '新增服務', discover: '偵測服務', discover_hint: '找出在跑但還沒加進來的程式',
  discover_none: '沒有找到新的服務', review_add: '檢查並加入', edit_service: '編輯服務', name: '名稱', health_url: '健康檢查網址', project_dir: '專案資料夾', log_file: 'Log 檔',
  open_url: '開啟網址', optional: '可選', optional_hint: '沒開不算錯', how_started: '怎麼啟動', startup_type: '啟動方式', startup_ref: '名稱（工作 / 捷徑 / pm2 / 容器）',
  command: '指令', workdir: '工作資料夾', uses_gpu: '會用 GPU', preempt_unload: '卸載模型（不關服務）', unload_how: '卸載方式', reliability: '可靠度', max_per_hour: '每小時最多重啟',
  deploy_steps: '部署步驟（一行一個指令，git pull 之後執行）', confirm_remove: '要從 LocalDeck 移除 {x}？', remove_hint: '只是不再管理它，程式本身不會被刪除或停止。',
  'st_scheduled-task': '工作排程器', 'st_startup-folder': '啟動資料夾捷徑', st_pm2: 'pm2', st_docker: 'Docker 容器', st_command: '指令（由 LocalDeck 啟動）', 'st_systemd-user': 'systemd（使用者）', st_launchd: 'launchd', 'st_on-demand': '別的程式需要時才開', st_none: '不管理',
  explain: 'AI 解釋', needs_look: '需要看一下', unreachable: '連不到', digest_none: '還沒有摘要', digest_send: '現在產生並傳送', digest_settings: '摘要設定', sent: '已送出',
  nl_placeholder: '用一句話新增時段，例如「週三下午兩點到五點 nobook」', nl_missing: '看不懂，缺少', miss_service: '服務', miss_days: '星期', miss_time: '時間', nl_added: '已加到下面的表格，記得按儲存',
  local_models: '本機模型',       
         
     
  'src_localdeck-assistant': 'LocalDeck 助理', 'src_ollama-proxy': 'Ollama 代理', src_api: '其他程式回報', source: '來源', model: '模型', project: '專案',
    provider: '供應商', key_source: '來源', key_ok: '可用', key_set: '已設定',
  key_none: '沒有', from_env: '系統環境變數', from_localdeck: 'LocalDeck 保管', test: '測試', replace: '更換', set_key: '設定', get_key: '取得金鑰',
  keys_note: '金鑰存在本機 .state/secrets.json，不會寫進設定檔，也不會傳回瀏覽器；系統環境變數優先。', confirm_key_remove: '要移除這把金鑰？', key_paste_hint: '貼上金鑰。只存在這台電腦。',
  ai_used: '用到的 AI', models_seen: '程式裡出現的模型', no_ai_n: '另外 {n} 個專案沒看到 AI', ai_provider: '助理使用', prov_auto: '自動（有 Claude 金鑰就用 Claude，否則本機 Ollama）',
  prov_anthropic: 'Claude', prov_openai: 'OpenAI 相容 API', prov_ollama: '本機 Ollama', prov_off: '關閉', ai_keys_where: '金鑰在「AI 與 API」頁管理', min_level: '最低等級',
  lvl_info: '全部', lvl_warn: '警告以上', lvl_error: '只有錯誤', send_test: '傳測試訊息', notify_note: '密碼類欄位只顯示末四碼，不改就保留原值。', send_at: '傳送時間',
  digest_ai: '用 AI 改寫', digest_note: '每天把服務狀態、當機、顯存高峰、AI 呼叫和磁碟空間整理成一則通知。',  
   peers_note: '另一台電腦也裝 LocalDeck，填它的網址和 token，總覽就會顯示它。', port: '連接埠',
  proxy_note: '把程式的 Ollama 位址改成 {port} 埠：載入模型前會先跟排程器要顯存，GPU 被佔用時會等待或回 503，並寫進呼叫紀錄。上游是 {up}。改完要重新啟動 LocalDeck。',
  export_note: 'LocalDeck 輸出 localdeck.json（哪些 repo 在這台跑、上線率、用哪些 AI），repofolio 讀它就能在私人管理頁顯示；反過來 LocalDeck 會讀 repofolio 的 inventory.json，在專案頁顯示部署狀態與健康度。',
  saved_restart: '已儲存，重新啟動 LocalDeck 後生效', rescan: '重新掃描',   api_keys: 'API 金鑰', ai_per_project: '每個專案用的 AI',
   deploy: '部署', deploy_hint: 'git pull，跑部署步驟，再重新啟動', confirm_deploy: '要部署 {x}？', 
  demo_banner: '示範模式：資料是假的，按任何按鈕都不會動到這台電腦',
  keys_ready: '已設定金鑰', projects_with_ai: '用到 AI 的專案', calls_7d: '近 7 天呼叫', failed_n: '{n} 次失敗', local_models_loaded: '已載入的本機模型',
  calls_note: '呼叫紀錄只記經過 LocalDeck 的呼叫（助理、Ollama 代理、自行回報的程式）：哪個程式、哪個模型、成功與否。不存內容。',
  call_ok: '成功', call_log: '呼叫紀錄', calls_none: '還沒有經過 LocalDeck 的呼叫', duration: '耗時', called_recently: '最近實際呼叫',
});
Object.assign(STRINGS.en, {
  ai: 'AI & API', settings: 'Settings', machines: 'Other machines', digest: 'Daily digest', notifications: 'Notifications',  ollama_proxy: 'Ollama VRAM proxy',
  uptime: 'Uptime', crashes_n: '{n} crash(es)', auto_restart: 'Restart on crash', add_service: 'Add service', discover: 'Discover', discover_hint: 'Find running programs that aren\'t listed yet',
  discover_none: 'Nothing new found', review_add: 'Review & add', edit_service: 'Edit service', name: 'Name', health_url: 'Health check URL', project_dir: 'Project folder', log_file: 'Log file',
  open_url: 'Open URL', optional: 'Optional', optional_hint: 'Down is fine', how_started: 'How it starts', startup_type: 'Start method', startup_ref: 'Name (task / shortcut / pm2 / container)',
  command: 'Command', workdir: 'Working folder', uses_gpu: 'Uses the GPU', preempt_unload: 'Unload models (keep running)', unload_how: 'How to unload', reliability: 'Reliability', max_per_hour: 'Max restarts per hour',
  deploy_steps: 'Deploy steps (one command per line, run after git pull)', confirm_remove: 'Remove {x} from LocalDeck?', remove_hint: 'LocalDeck stops managing it; the program itself is not deleted or stopped.',
  'st_scheduled-task': 'Task Scheduler', 'st_startup-folder': 'Startup folder shortcut', st_pm2: 'pm2', st_docker: 'Docker container', st_command: 'Command (started by LocalDeck)', 'st_systemd-user': 'systemd (user)', st_launchd: 'launchd', 'st_on-demand': 'Started by another program', st_none: 'Not managed',
  explain: 'Explain with AI', needs_look: 'Needs a look', unreachable: 'Unreachable', digest_none: 'No digest yet', digest_send: 'Build and send now', digest_settings: 'Digest settings', sent: 'Sent',
  nl_placeholder: 'Add a window in words, e.g. "weekdays 9-11am transcriber"', nl_missing: 'Couldn\'t read it, missing', miss_service: 'service', miss_days: 'days', miss_time: 'time', nl_added: 'Added to the table below; remember to save',
  local_models: 'Local models',       
         
     
  'src_localdeck-assistant': 'LocalDeck assistant', 'src_ollama-proxy': 'Ollama proxy', src_api: 'Reported by apps', source: 'Source', model: 'Model', project: 'Project',
    provider: 'Provider', key_source: 'From', key_ok: 'Works', key_set: 'Set',
  key_none: 'None', from_env: 'Environment variable', from_localdeck: 'Kept by LocalDeck', test: 'Test', replace: 'Replace', set_key: 'Set', get_key: 'Get a key',
  keys_note: 'Keys are kept in .state/secrets.json on this machine, never in the config and never sent back to the browser. Environment variables win.', confirm_key_remove: 'Remove this key?', key_paste_hint: 'Paste the key. It stays on this machine.',
  ai_used: 'AI used', models_seen: 'Models in the code', no_ai_n: '{n} more projects use no AI', ai_provider: 'Assistant uses', prov_auto: 'Auto (Claude if a key is set, else local Ollama)',
  prov_anthropic: 'Claude', prov_openai: 'OpenAI-compatible API', prov_ollama: 'Local Ollama', prov_off: 'Off', ai_keys_where: 'Keys live on the AI & API page', min_level: 'Minimum level',
  lvl_info: 'Everything', lvl_warn: 'Warnings and up', lvl_error: 'Errors only', send_test: 'Send a test', notify_note: 'Secret fields show their last 4 characters; leave them as is to keep them.', send_at: 'Send at',
  digest_ai: 'Rewrite with AI', digest_note: 'One message a day: services, crashes, VRAM peak, AI calls and disk space.',  
   peers_note: 'Another computer running LocalDeck: add its URL and token and it shows up on the overview.', port: 'Port',
  proxy_note: 'Point a program\'s Ollama URL at port {port}: before a model loads it asks the scheduler for VRAM, waits or answers 503 while the GPU is taken, and writes each call to the call log. Upstream is {up}. Restart LocalDeck after changing this.',
  export_note: 'LocalDeck publishes localdeck.json (which repos run here, their uptime, which AI they use) for repofolio\'s private admin page; and it reads repofolio\'s inventory.json to show deployments and health on the Projects page.',
  saved_restart: 'Saved; takes effect after LocalDeck restarts', rescan: 'Rescan',   api_keys: 'API keys', ai_per_project: 'AI used by each project',
   deploy: 'Deploy', deploy_hint: 'git pull, run the deploy steps, restart', confirm_deploy: 'Deploy {x}?', 
  demo_banner: 'Demo mode: made-up data; no button here touches this computer',
  keys_ready: 'Keys set', projects_with_ai: 'Projects using AI', calls_7d: 'Calls, last 7 days', failed_n: '{n} failed', local_models_loaded: 'Local models loaded',
  calls_note: 'The call log only covers calls that pass through LocalDeck (the assistant, the Ollama proxy, apps that report in): which program, which model, and whether it worked. No content is kept.',
  call_ok: 'OK', call_log: 'Call log', calls_none: 'No calls through LocalDeck yet', duration: 'Time', called_recently: 'Called recently',
});

// 0.3: themes, model library, read-only connections, llama-swap, idle unloading
Object.assign(STRINGS['zh-TW'], {
  models: '模型', model_library: '模型庫', appearance: '外觀', connect: '連到其他工具與手機', model_proxies: '模型顯存代理',
  idle_unload_min: '閒置幾分鐘後釋放顯存', off: '關閉', idle_unload_hint: '沒人用（顯存沒變化、GPU 幾乎沒在算）超過這個時間，就用上面的方式釋放顯存；程式本身不會關。正在出圖的 ComfyUI 不會被打斷。',
  upstream: '上游位址', default_mb: '預設模型大小（MB）',
  llamaswap_note: '程式改連 {port} 埠（OpenAI 相容 API）。llama-swap 換模型之前會先向排程器要顯存，顯卡被保留時會等待或回 503。上游是 {up}。改完要重新啟動 LocalDeck。',
  theme_violet: '紫羅蘭', theme_graphite: '石墨', theme_note: '每台裝置各自記住，也會存成預設值。',
  connect_note: '唯讀 token 只能看狀態（顯存、服務、警報），不能操作。給 Homepage、Homarr、Prometheus、Uptime Kuma、系統匣圖示和手機小工具用。',
  read_token: '唯讀 token', show: '顯示', phone_widget: '手機或其他儀表板用的狀態卡', kuma_note: '監控類型選 HTTP(s) - Json Query：',
  tray: 'Windows 系統匣圖示', tray_note: '在時鐘旁顯示顯存和服務狀態，服務掛掉時跳出通知。',
  scanned: '掃描於', model_disk: '佔用空間', model_count: '模型數', model_loaded: '目前載入', model_stale: '90 天沒用到', model_stale_n: ' · {n} 個',
  model_files: '模型檔', all: '全部', last_used: '最近使用', model_in_vram: '在顯存', model_unused: '久未使用', called: '呼叫於', added: '加入於',
  unload_first: '先卸載才能刪除', models_note: '「最近使用」來自經過 LocalDeck 的呼叫紀錄；沒有紀錄的顯示檔案時間。刪除只會動到這次掃描列出的項目。',
  confirm_model_delete: '刪除 {x}？', model_delete_hint: '會釋放 {size}。來源：{src}。刪除後無法復原，需要時得重新下載。',
});
Object.assign(STRINGS.en, {
  models: 'Models', model_library: 'Model library', appearance: 'Appearance', connect: 'Other tools and phones', model_proxies: 'Model VRAM proxies',
  idle_unload_min: 'Free VRAM after idle (minutes)', off: 'Off', idle_unload_hint: 'When nothing uses it for this long (its VRAM doesn\'t move, the GPU is quiet), its memory is freed the way chosen above; the program keeps running. A ComfyUI that is rendering is left alone.',
  upstream: 'Upstream', default_mb: 'Default model size (MB)',
  llamaswap_note: 'Point programs at port {port} (OpenAI-compatible). Before llama-swap swaps in a model it asks the scheduler for VRAM, and waits or answers 503 while the GPU is taken. Upstream is {up}. Restart LocalDeck after changing this.',
  theme_violet: 'Violet', theme_graphite: 'Graphite', theme_note: 'Each device remembers its own choice; it is also saved as the default.',
  connect_note: 'The read-only token can see status (VRAM, services, alerts) and change nothing. Use it for Homepage, Homarr, Prometheus, Uptime Kuma, the tray icon and phone widgets.',
  read_token: 'Read-only token', show: 'Show', phone_widget: 'Status card for phones and other dashboards', kuma_note: 'Monitor type HTTP(s) - Json Query:',
  tray: 'Windows tray icon', tray_note: 'Shows VRAM and services next to the clock and pops up a notification when a service goes down.',
  scanned: 'Scanned', model_disk: 'Disk used', model_count: 'Models', model_loaded: 'Loaded now', model_stale: 'Unused for 90 days', model_stale_n: ' · {n}',
  model_files: 'Model files', all: 'All', last_used: 'Last used', model_in_vram: 'In VRAM', model_unused: 'Unused', called: 'Called', added: 'Added',
  unload_first: 'Unload it before deleting', models_note: '"Last used" comes from calls that went through LocalDeck; without one, the file date is shown. Deleting only touches entries this scan listed.',
  confirm_model_delete: 'Delete {x}?', model_delete_hint: 'Frees {size}. Source: {src}. This cannot be undone; you would have to download it again.',
});

// ---- 0.4: project sources, refresh rates, model folders ----
Object.assign(STRINGS['zh-TW'], {
  project_sources: '專案來源', scan_folders: '掃描的資料夾', depth: '往下幾層', found_n: '找到 {n} 個', add_folder_ph: '資料夾路徑，例如 D:\\code 或 ~/code',
  auto_scanning: '還沒設定資料夾，目前自動掃描這些位置：', suggested_folders: '建議的資料夾', no_suggestions: '沒有其他建議', n_projects: '{n} 個專案',
  why_common: '常見的程式碼資料夾', why_recent: '你最近開過的專案在這裡', other_sources: '其他來源',
  src_editors: '編輯器與 AI 工具最近開啟的專案', src_services: '服務所在的資料夾', src_autoRoots: '沒設定資料夾時，自動掃描建議的位置',
  manual_projects: '手動加入的專案', hidden_projects: '已隱藏的專案', restore: '恢復', hide: '隱藏', add_project_ph: '專案資料夾路徑',
  sources_note: '資料夾裡有 .git、package.json、pyproject.toml、Cargo.toml、go.mod、pom.xml、.sln、Dockerfile 等檔案就算一個專案；只有 README 的資料夾如果裡面還有專案，就當成群組。編輯器來源會讀 VS Code、Cursor、Windsurf、JetBrains、Claude Code、Codex 最近開過的資料夾，只讀不改。',
  manage_sources: '管理來源', src_folder: '資料夾', src_manual: '手動', src_service: '服務', monorepo: 'monorepo', confirm_hide: '隱藏「{x}」？', hide_hint: '之後可以在 設定 → 專案來源 恢復。',
  refresh_rates: '更新頻率', rf_tickSec: '程式、埠、GPU、健康檢查、顯存排程', rf_gpuSampleMs: 'GPU 使用率取樣（每次更新取平均）', rf_tailscaleSec: 'Tailscale 狀態',
  rf_peersSec: '其他電腦', rf_projectsMin: '專案清單與 git 狀態', rf_repofolioMin: 'repofolio', rf_inferMin: '顯存預約建議', rf_aiScanHours: '專案用了哪些 AI',
  rf_modelsHours: '模型庫', rf_sizesHours: '專案磁碟用量', unit_sec: '秒', unit_min: '分鐘', unit_hours: '小時', unit_ms: '毫秒', last_run: '上次', run_now: '立即更新',
  tick_took: '實際每次花 {s} 秒', sampler_off: '讀不到 nvidia-smi，使用率是單次讀數', refresh_note: '數字越小越即時，但越耗資源。留空就用預設值。', gpu_device: '顯存排程管理哪張顯卡',
  model_dirs: '模型資料夾', model_dirs_auto: '自動找到', model_dirs_mine: '自己加的', model_project_dirs: '包含專案裡的 models 資料夾', model_dirs_note: 'Ollama 和 Hugging Face 快取會另外讀，不用加。存檔後會重新掃描。',
  path: '路徑', missing: '不存在', default_v: '預設 {v}', util_peak: '尖峰', not_yet: '還沒跑過',
});
Object.assign(STRINGS.en, {
  project_sources: 'Project sources', scan_folders: 'Folders to scan', depth: 'Levels deep', found_n: '{n} found', add_folder_ph: 'Folder path, e.g. ~/code or D:\\code',
  auto_scanning: 'No folders set yet; scanning these automatically:', suggested_folders: 'Suggested folders', no_suggestions: 'No other suggestions', n_projects: '{n} projects',
  why_common: 'A common place for code', why_recent: 'Where your recent projects live', other_sources: 'Other sources',
  src_editors: 'Projects recently opened in editors and AI tools', src_services: 'Folders of your services', src_autoRoots: 'With no folders set, scan the suggested ones',
  manual_projects: 'Projects added by hand', hidden_projects: 'Hidden projects', restore: 'Restore', hide: 'Hide', add_project_ph: 'Project folder path',
  sources_note: 'A folder with .git, package.json, pyproject.toml, Cargo.toml, go.mod, pom.xml, .sln, a Dockerfile and similar is a project; a folder with only a README that holds projects becomes a group. Editor sources read the recent folders of VS Code, Cursor, Windsurf, JetBrains IDEs, Claude Code and Codex, read-only.',
  manage_sources: 'Manage sources', src_folder: 'Folder', src_manual: 'Manual', src_service: 'Service', monorepo: 'monorepo', confirm_hide: 'Hide "{x}"?', hide_hint: 'You can bring it back in Settings → Project sources.',
  refresh_rates: 'Refresh rates', rf_tickSec: 'Processes, ports, GPU, health checks, VRAM scheduler', rf_gpuSampleMs: 'GPU utilization sampling (averaged per update)', rf_tailscaleSec: 'Tailscale status',
  rf_peersSec: 'Other machines', rf_projectsMin: 'Project list and git state', rf_repofolioMin: 'repofolio', rf_inferMin: 'Reservation suggestions', rf_aiScanHours: 'AI used per project',
  rf_modelsHours: 'Model library', rf_sizesHours: 'Project disk usage', unit_sec: 's', unit_min: 'min', unit_hours: 'h', unit_ms: 'ms', last_run: 'Last', run_now: 'Run now',
  tick_took: 'each run takes {s} s', sampler_off: 'nvidia-smi not available; utilization is a single reading', refresh_note: 'Smaller is fresher but costs more. Leave empty for the default.', gpu_device: 'GPU the scheduler manages',
  model_dirs: 'Model folders', model_dirs_auto: 'Found automatically', model_dirs_mine: 'Added by you', model_project_dirs: 'Include "models" folders inside projects', model_dirs_note: 'Ollama and the Hugging Face cache are read separately. Saving rescans.',
  path: 'Path', missing: 'missing', default_v: 'default {v}', util_peak: 'peak', not_yet: 'not yet',
});
