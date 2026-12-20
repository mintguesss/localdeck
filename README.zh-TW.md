# LocalDeck

**一個儀表板管理你在自己電腦上跑的所有服務，再加上顯存排程，讓本機模型不再搶同一張顯卡。**

[English](README.md) · 繁體中文

一台桌機、一張 12 GB 顯卡，上面跑著逐字稿服務、圖片工具、Ollama，還有幾個 side project。
三不五時就有兩個同時載模型，然後某個 `CUDA out of memory` 掛掉，通常掛的就是你正需要的那個。
LocalDeck 會盯著全部服務，並決定顯卡給誰用：

- **顯存按優先順序分配**：每個服務設定優先度、峰值用量，以及騰出空間的方式（`ollama-unload`、`stop-service` 或 `none`）。重要的服務要用顯存時，先卸 Ollama 模型，再停低優先的服務；用完再自動放回去。
- **時段保留**：例如「週一、三 09:00–12:00 上課」，提前 10 分鐘清出顯存。服務若有提供歷史 session，也能自動推出時段。
- **給自己腳本用的租約 API**：載模型前先問。不是拿到顯存，就是收到「等一下，還差多少」。
- **服務一覽**：上線/離線、埠、健康檢查、各程式顯存（Windows 上 `nvidia-smi` 顯示 N/A 也查得到）、啟動/停止/重啟、開機自動啟動開關、日誌。支援工作排程器、啟動資料夾、pm2、systemd `--user`、launchd。
- **專案空間**：按類別算大小（venv、node_modules、模型、資料、.git）、git 狀態、可以清的舊快取。
- **自家規則**：把埠的登記表、Tailscale `serve`/`funnel` 設定拿來和實際監聽的埠比對，不該公開的東西公開了就警告。
- **手機好用**：深色液態玻璃介面，手機版有底部導覽列。透過 tailnet 連線，不對外公開。
- **AI 助理**：可接 Claude、任何 OpenAI 相容 API，或本機 Ollama（會先申請顯存租約）。助理看得到同一份狀態，但只會*提議*動作，按鈕由你決定按不按。
- **MCP 伺服器**：`localdeck mcp` 讓 Claude Code、Claude Desktop 或任何 MCP 客戶端用同一組工具，包含 `localdeck_request_vram`。
- **通知**：可發到 ntfy、Telegram、Discord 或任何 webhook。通知管道是外掛。

不用資料庫，不用建置。只有一個選用依賴（助理接 Claude 時才用到的 Anthropic SDK）。需要 Node 20+。

## 快速開始

```bash
npm install                      # 選用：只有助理接 Claude 時需要
node bin/localdeck.js init       # 產生 config.local.json 並印出登入 token
node bin/localdeck.js check      # 跑一次並以文字列出結果
node bin/localdeck.js serve      # http://127.0.0.1:8800
```

Windows 上可以用 `scripts/install-windows.ps1` 註冊登入時自動啟動的排程工作。加上 `-Tailscale` 只會發布到自己的 tailnet（`tailscale serve`，絕不用 Funnel）。

設定欄位、排程邏輯、租約 API 與 MCP 的說明請見 [README.md](README.md) 與 [docs/architecture.md](docs/architecture.md)。

## 授權

MIT
