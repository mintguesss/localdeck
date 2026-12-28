<p align="center"><img src="web/icon.svg" width="88" alt=""></p>
<h1 align="center">LocalDeck</h1>
<p align="center"><b>你電腦上跑的所有東西，一頁看完。</b><br>服務、顯存、專案、你在用的 AI，還有其他幾台電腦。</p>
<p align="center">
  <a href="https://github.com/mintguesss/localdeck/actions/workflows/test.yml"><img src="https://github.com/mintguesss/localdeck/actions/workflows/test.yml/badge.svg" alt="測試"></a>
  <img src="https://img.shields.io/github/package-json/v/mintguesss/localdeck?label=version&color=8b6fd6" alt="版本">
  <img src="https://img.shields.io/badge/node-20%2B-8b6fd6" alt="Node 20+">
  <img src="https://img.shields.io/badge/Windows%20%C2%B7%20Linux%20%C2%B7%20macOS-3a3450" alt="Windows、Linux、macOS">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-3a3450" alt="MIT"></a>
</p>
<p align="center"><b>繁體中文</b> · <a href="README.en.md">English</a> · <a href="#安裝">安裝</a> · <a href="docs/reference.zh-TW.md">完整說明</a></p>

<p align="center"><a href="https://cdn.jsdelivr.net/gh/mintguesss/localdeck@media/film-zh.mp4"><img src="https://raw.githubusercontent.com/mintguesss/localdeck/media/film-zh.webp" width="100%" alt="影片片段：主機拆開後，零件旁邊標出誰在用；一個程式退出顯存，讓另一個先跑；三台電腦分到不同的工作"></a><br><sub><a href="https://cdn.jsdelivr.net/gh/mintguesss/localdeck@media/film-zh.mp4">看完整影片（1 分鐘，1080p，有聲音）</a></sub></p>

## 它能幫你什麼

### 一眼看懂電腦現在怎樣

處理器、顯示卡、記憶體、硬碟各用了多少、是誰在用，都標在零件旁邊，處理器和顯示卡還有溫度。（Windows 不提供處理器溫度，另外開著免費的 [LibreHardwareMonitor](docs/reference.zh-TW.md) 就會出現。）點一個，鏡頭會靠過去，列出最近一小時的變化和可以怎麼處理。電腦變慢時，按一個按鈕就會找出原因。硬碟快滿時，會列出可以清掉的檔案；清理看得到進度，中途也能停。

![黑色舞台上拆開的電腦，發光的零件顯示記憶體、硬碟和顯示卡用了多少，旁邊寫著是誰在用](docs/screenshots/rig.zh-TW.jpg)

### 不再 `CUDA out of memory`

兩個本機模型同時載入，就會互相擠爆。LocalDeck 讓每個服務有優先順序，重要的要跑之前先騰出空間：把其他服務的模型退出顯存，程式不用關；正在算的圖會等它算完；用完再放回去。支援 ComfyUI、Stable Diffusion WebUI、Ollama、vLLM、LM Studio、llama-swap、text-generation-webui，自己寫的程式也能透過[簡單的 API](docs/reference.md#leases-from-any-language) 先要空間。

![鏡頭靠近顯示卡，旁邊是誰在用顯存、最近一小時和可以按的按鈕](docs/screenshots/rig-part.zh-TW.jpg)

### 每個服務是誰在用

打開一個服務，就會看到哪些程式連著它、最後一次是什麼時候，其他裝置連進來也會標出來。Ollama 還會列出程式碼裡有用到它的專案。要關掉之前可以先看一下。

![點開機櫃裡的 Ollama，旁邊列出現在連著它的程式和之前用過的程式](docs/screenshots/users.zh-TW.jpg)

### 好幾台電腦一起管

![三台連在一起的電腦並排，各自顯示自己的狀態](docs/screenshots/rig-all.zh-TW.jpg)

<table>
  <tr>
    <td width="33%" align="center" valign="top"><img src="docs/films/link.svg" alt=""><br><b>用一組配對碼連起來</b><br>之後點名字就能切換</td>
    <td width="33%" align="center" valign="top"><img src="docs/films/files.svg" alt=""><br><b>把檔案拖進來</b><br>就出現在另一台的桌面</td>
    <td width="33%" align="center" valign="top"><img src="docs/films/update.svg" alt=""><br><b>一次更新</b><br>所有電腦</td>
  </tr>
</table>

全部走你自己的網路或 tailnet，不經過雲端。[多台電腦的完整說明](docs/reference.zh-TW.md#連接另一台電腦)

### AI 做事，你來決定

用的是你已經登入的 AI 工具（Claude Code、Codex、Grok、Antigravity、Gemini CLI），不用另外付 API 的錢。

- **先排著**：額度用完時先寫好，一恢復就自動送出去。
- **一次交代一串**：每一件會交給有那個專案、比較閒、額度還夠的電腦。
- **你同意兩次**：先看計畫，再收下修改。修改都在專案的副本裡做。
- **點一下就回到對話**：不管它開在桌面版、終端機還是編輯器。

![額度還剩多少、開著的對話、排好要送的話](docs/screenshots/talk.zh-TW.jpg)

### 請助理整理電腦

在任何一頁按 `Ctrl+J` 就會打開。可以說「幫我整理這台電腦」，或「電腦有點慢，幫我找原因」。

- **先看再列出來**：可以清的暫存、可以先關的程式、不用跟著開機的項目、軟體更新和備份。
- **由你決定**：每一項都有按鈕，按下去先看會動到什麼，確認了才開始。
- **該留的不動**：Windows 本身和使用中的檔案會略過；你自己的檔案會移到資源回收筒。

![首頁旁邊的助理：列出 19.8 GB 可以清的暫存、可以先關掉的程式和不用跟著開機啟動的項目，各有按鈕](docs/screenshots/assistant.zh-TW.jpg)

### 隔很久也接得回來的專案

接下來要做什麼、還有什麼沒推上去、網站正不正常，都寫在一頁。可以直接推送、更新、用編輯器打開，或在這台電腦跑起來看看。

[repofolio](https://github.com/mintguesss/repofolio) 作品集自己有一頁：每件作品一張大圖，看得到網站通不通，也能直接回到這台電腦上的那個資料夾。

這台電腦、GitHub 和作品集是三個分頁，私有的 repo 也列得出來，哪些還沒有第二份一看就知道。

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/projects.zh-TW.jpg" alt="專案：待辦、commit 與同步狀態"></td>
    <td width="50%"><img src="docs/screenshots/folio.zh-TW.jpg" alt="作品集：一件放大，其他排在下面"></td>
  </tr>
</table>

### 教學直接帶著你做

十九支小影片，也能在真的畫面上帶路：只有一個地方亮著，旁邊說明它是做什麼的。每一頁都有「怎麼用？」，只講你正在看的那個分頁，每一步都能結束。

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/tour.zh-TW.jpg" alt="整頁變暗，只有一張卡片亮著，旁邊有說明"></td>
    <td width="50%"><img src="docs/screenshots/guide.zh-TW.jpg" alt="教學總覽，每個功能一支小影片"></td>
  </tr>
</table>

### 外觀隨你調

預設是用 WebGL2 直接畫出來的電競主機，也有完全沒有模型的安靜玻璃。顏色、背景、圓角、字型都能改，選什麼顏色字都看得清楚。

<table>
  <tr>
    <td width="33%"><img src="docs/screenshots/look-glass.zh-TW.jpg" alt="玻璃"></td>
    <td width="33%"><img src="docs/screenshots/look-paper.zh-TW.jpg" alt="淺色紙張"></td>
    <td width="33%"><img src="docs/screenshots/look-white.zh-TW.jpg" alt="白色主機"></td>
  </tr>
</table>

<p align="center"><img src="docs/screenshots/mobile.zh-TW.jpg" width="240" alt="手機上的首頁"> &nbsp; <img src="docs/screenshots/mobile-files.zh-TW.jpg" width="240" alt="從手機傳檔案"> &nbsp; <img src="docs/screenshots/mobile-tour.zh-TW.jpg" width="240" alt="手機上的帶路教學"></p>

### 其他還有

<table>
  <tr><td nowrap><b>服務</b></td><td>啟動、停止、紀錄、上線率、開機自動啟動、相依順序、當機自動重啟、一鍵部署。支援工作排程器、pm2、Docker、systemd、launchd 或一般指令</td></tr>
  <tr><td nowrap><b>電腦</b></td><td>什麼占空間、哪些可以放心清、開機啟動項目、軟體更新、對外開放的埠、備份、「發生什麼就做什麼」的規則</td></tr>
  <tr><td nowrap><b>模型</b></td><td>硬碟上所有模型、哪個專案在用、現在跑不跑得動</td></tr>
  <tr><td nowrap><b>串接</b></td><td>MCP 伺服器、Prometheus、Homepage、Homarr、Uptime Kuma、Windows 系統匣、外掛，以及作品集工具 <a href="https://github.com/mintguesss/repofolio">repofolio</a></td></tr>
</table>

全部功能和設定都在[完整說明](docs/reference.zh-TW.md)。

## 安裝

需要 [Node.js](https://nodejs.org) 20 以上和 [Git](https://git-scm.com)。

```bash
git clone https://github.com/mintguesss/localdeck && cd localdeck
node bin/localdeck.js serve
```

第一次執行會寫好設定，並印出登入 token。打開 http://127.0.0.1:8800 登入，三個步驟就設好：確認顯示卡、選專案資料夾、勾選找到的服務。不用資料庫，也不用建置。

**開機自動啟動**（先在終端機按 Ctrl+C 結束，設定和 token 會沿用）

<table>
  <tr><td nowrap>Windows</td><td><code>powershell -ExecutionPolicy Bypass -File scripts\install-windows.ps1</code></td></tr>
  <tr><td nowrap>Linux、macOS</td><td><code>sh scripts/install-unix.sh</code></td></tr>
  <tr><td nowrap>Docker（Linux）</td><td><code>docker compose up -d</code>，登入 token 在 <code>docker compose logs localdeck</code> 裡</td></tr>
</table>

加上 `-Tailscale` 或 `--tailscale`，手機和其他電腦就能透過你自己的 tailnet 連進來。

**在其他裝置登入**：「設定」→「登入其他裝置」，手機掃 QR code，電腦輸入短短的配對碼。

## 預設就安全

- 只有這台電腦連得到，要你自己發布到 tailnet 才能從別台連。永遠不對外公開。
- 刪檔案一定先問，你自己的檔案會進資源回收筒。停止服務、結束程式、重新開機也都會先問。
- 金鑰留在這台電腦，不會傳回瀏覽器；也不會打開真正的 `.env`。
- 不蒐集任何使用資料，每個動作都寫進你看得到的紀錄。

[安全性細節（英文）](docs/reference.md#security)

## 補充

每天實際在用的是 Windows 加 NVIDIA。每次推送也會在真的 Linux 和 macOS 機器上跑一遍。AMD 顯卡、多張顯卡和 Apple 晶片的顯示數字目前是用替身或範例輸出測的，還沒在真的硬體上試過，[歡迎回報](https://github.com/mintguesss/localdeck/issues)。

- [完整說明](docs/reference.zh-TW.md)：每個功能怎麼運作
- [Reference（英文）](docs/reference.md)：所有設定欄位和 API
- [Architecture（英文）](docs/architecture.md)：怎麼做的、為什麼這樣做

`npm test` 跑單元測試；`npm run e2e` 會在暫存資料夾啟動真的 LocalDeck 走一遍。CI 在 Windows、Linux、macOS 都會跑。

## 授權

[MIT](LICENSE)
