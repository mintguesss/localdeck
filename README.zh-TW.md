# LocalDeck

**一個儀表板管理你在自己電腦上跑的所有東西：服務、顯存、專案，以及它們用的 AI。還有顯存排程，讓本機模型不再搶同一張顯卡。**

[English](README.md) · 繁體中文

![總覽](docs/screenshots/overview.zh-TW.jpg)

一台桌機、一張 12 GB 顯卡，上面跑著逐字稿服務、圖片工具、Ollama，還有幾個 side project。
三不五時就有兩個同時載模型，然後某個 `CUDA out of memory` 掛掉，通常掛的就是你正需要的那個。
而且哪個專案接了哪家 AI、金鑰放在哪裡，早就記不清了。
LocalDeck 會盯著這些：

- **顯存按優先順序分配**：每個服務設定優先度、峰值用量，以及騰出空間的方式：卸載模型、停掉服務，或永遠不動它。重要的服務要用顯存時，先卸 Ollama，再處理低優先的工作；用完再自動放回去。
- **卸載而不是關掉**：內建預設可以只釋放顯存、不關程式：ComfyUI、Stable Diffusion WebUI（A1111／Forge）、text-generation-webui、vLLM（睡眠模式）、LM Studio、llama-swap、Ollama。
- **等工作做完再動手**：ComfyUI、SD WebUI 佇列裡還有圖在算時不會被中途卸載，排程器最多等 5 分鐘，期間租約會回「等待」。
- **顯存不足的事後分析**：從日誌抓出 `CUDA out of memory`，記下當時誰占了多少，並告訴你該改什麼：尖峰設太低、某個服務不能卸載，或程式沒有先要空間。有些可以一鍵套用。
- **一個月的顯存歷史**：誰在用、什麼時段最忙、多常接近滿載，可以匯出 CSV。某個服務實際用量遠超過設定時也會提醒。
- **「這個模型現在跑得動嗎」**：模型庫直接回答：可以載入、要先卸載誰，或放不下。模型第一次載入時會量實際大小，並用來校正其他模型的估計。
- **情境模式**：「上課」「出圖」各一個按鈕：清出顯存、停掉用不到的、依相依順序啟動需要的，並保留顯存。結束後可以全部恢復。
- **多張顯卡**：每張卡都會顯示，各自規劃；服務可以指定用哪張，或設 `auto` 自動選。
- **閒置自動釋放**：例如「ComfyUI 20 分鐘沒人用就釋放顯存」，程式照跑，只是模型退出顯存。
- **會先問的模型代理**：程式改連 11435 埠（取代 Ollama 的 11434），或 8091 埠（取代 llama-swap／llama.cpp 的 8080）。載入模型前，代理會先向排程器要顯存。顯卡被保留時，它會等待或回 503。
- **模型庫**：硬碟上所有模型一張表：Ollama、Hugging Face 快取、ComfyUI／SD WebUI 模型資料夾、LM Studio。看得到大小、是否在顯存、最近一次被呼叫的時間，半年沒碰的 60 GB 可以直接刪。
- **時段保留**：例如「週一、三 09:00–12:00 上課」，會提前 10 分鐘清出顯存。也可以直接打一句話，例如「週三下午兩點到五點 nobook」，就會變成一個時段。
- **各專案用哪些 AI**：從 SDK、環境變數名稱、模型 id 和 import 看出來，旁邊列出最近實際呼叫過的模型。
- **AI 呼叫紀錄**：經過 LocalDeck 的呼叫（助理、Ollama 代理、自行回報的程式）會記下哪個程式、哪個模型、成功與否。不存提示詞和回答。
- **API 金鑰放本機**：可以新增、測試、移除 Anthropic、OpenAI、Gemini、xAI、OpenRouter、Groq、DeepSeek、Mistral、Hugging Face 的金鑰。金鑰存在這台電腦，不會傳回瀏覽器。
- **服務一覽**：
  - 上線／離線、埠、健康檢查。
  - 各程式顯存：Windows 上 `nvidia-smi` 顯示 N/A 也查得到。
  - 啟動／停止／重啟、開機自動啟動開關、日誌。
  - **24 小時／7 天上線率**。
  - 啟動方式支援工作排程器、啟動資料夾、pm2、Docker、systemd `--user`、launchd，或一般指令。
- **偵測並加入**：找出有在監聽、但還沒加進來的程式，包括 pm2、Docker 容器、排程工作、捷徑和 `.project.yml`。按一下就開啟已填好的表單。
- **服務相依**：「網站需要資料庫」：啟動網站會先啟動資料庫，等它有回應才繼續；要停掉別人需要的服務時會先問你。
- **當機自動重啟、一鍵部署**：每個服務可以選擇當機時自動重啟，每小時有次數上限。部署會跑 `git pull`、你的建置步驟，再重新啟動。
- **AI 解釋錯誤**：日誌視窗有 AI 按鈕，會讀最後幾行，告訴你哪裡壞了、可以試什麼。
- **每日摘要**：每天早上一則通知，內容是誰掛過、當機次數、顯存高峰、AI 呼叫、磁碟空間。
- **多台電腦，一個地方管**：用一組配對碼把兩台 LocalDeck 互相連接，之後點左上角的電腦名字，就會整個切到另一台，停在同一頁、同一個網址，也不用再登入。見[連接另一台電腦](#連接另一台電腦)。
- **誰在用什麼**：總覽直接標出 CPU、顯示卡（Windows，和工作管理員同一種算法）、記憶體和每顆硬碟是誰在用、各用多少。模型頁把檔案整理成一個個模型，說明用途、是哪個專案的哪個檔案在用。
- **能拿來做事的專案頁**：每個專案有待辦、最近的 commit、還沒提交的檔案和 GitHub 檢查結果，可以直接推上 GitHub、更新、打開資料夾、終端機或 VS Code。第一頁把所有待辦和需要處理的事集中在一起。推送前會先列出要送出的 commit；更新只做快轉，不會替你提交、合併或重設。
- **還沒部署也能先看**：「在本機開啟」會找出專案怎麼跑（npm script、FastAPI、Flask、Streamlit、Django，或直接是網頁檔），在這台電腦啟動並打開 localhost。同一個 tailnet 的其他裝置會拿到專屬網址，要有連結裡的金鑰才進得去，停止時一起關閉。4 小時後自動停止。你在 LocalDeck 輸入的金鑰不會傳給它。
- **把事情交給 AI**：Claude Code、Codex、Grok、Antigravity 或 Gemini CLI 先看當機紀錄、待辦或過時的模型，給你計畫。你同意後才在副本裡改，每一行都看過再放進專案，之後還能復原。見 [AI 幫手](#ai-幫手)。
- **點一下就回到那個對話**：列出所有開著的 AI 對話，在忙、閒著，還是在等你回覆。點了會直接跳過去，不管是 Claude 桌面版、VS Code 的那個視窗，還是終端機的那個分頁；從手機點則會在 claude.ai 打開。
- **額度用完時的待送清單**：先替每個對話寫好要改什麼，5 小時額度一恢復就依序送出去。見[對話與待送清單](#對話與待送清單)。
- **AI 一次看懂**：每個專案用哪些模型、寫在哪個檔案；哪些 Claude、GPT、Gemini、Grok 模型過時或快停用（讀各家官方清單）；供應商現在正不正常；這台電腦有哪些 AI 工具和 MCP（只讀名稱）；也能拿同一個問題問兩個本機模型比較。
- **外觀自己調**：顏色、深淺、五種背景或自己的圖片、玻璃感、圓角和字體，另有八種現成樣式。選什麼顏色，文字都看得清楚。樣式可以複製成一小段代碼。
- **[repofolio](https://github.com/mintguesss/repofolio) 串接**：
  - LocalDeck 讀 repofolio 的 `inventory.json`，在專案頁顯示星數、版本、部署和健康狀態。
  - 作品集網站有發布的話，把網址填進 `"repofolio": { "site": "https://你.github.io/hub/" }`，公開 repo 的狀態和星數就會跟著網站更新。
  - LocalDeck 也會輸出 `localdeck.json`（這台跑了哪些 repo、上線率、用哪些 AI），讓 repofolio 顯示。
  - repofolio 若在公開 repo 的 GitHub Actions 跑，用 `scripts/sync-repofolio-secret.ps1 -Repo 你/hub -Install` 把它放進 Actions secret，每 3 小時更新，不必 commit 檔案。
- **專案空間**：按類別算大小（venv、node_modules、模型、資料、.git）、git 狀態，以及可以清的舊快取。
- **自家規則**：把埠的登記表、Tailscale `serve`／`funnel` 設定拿來和實際監聽的埠比對，不該公開的東西公開了就警告。
- **手機好用**：液態玻璃介面（淡紫或石墨主題），英文與繁體中文，手機版有底部導覽列，可以加到主畫面當 App。透過 tailnet 連線，不對外公開。
- **和其他 homelab 工具接得起來**：給 Prometheus／Grafana 的 `/metrics`，給 Homepage、Homarr、Uptime Kuma 和手機小工具的 JSON 與可嵌入狀態卡，全部用獨立的唯讀 token。Windows 上還有系統匣圖示，在時鐘旁顯示顯存。
- **AI 助理**：可以用你已登入的 AI 工具（不用 API 金鑰），或接 Claude、Gemini、Grok、任何 OpenAI 相容 API，或本機 Ollama（會先申請顯存租約）。助理看得到同一份狀態，但只會*提議*動作，按鈕由你決定按不按。
- **MCP 伺服器**：`localdeck mcp` 讓 Claude Code、Codex、Claude Desktop 或任何 MCP 客戶端用同一組工具，包含 `localdeck_request_vram` 和你的待辦。在 AI 頁按「接上」就好，會先給你看要改哪個檔案。
- **管整台電腦，不只顯卡**：現在為什麼慢、什麼東西占空間（用白話說明）、哪些快取可以放心清、誰在吃記憶體、什麼跟著開機啟動、軟體更新、對外開放的埠、資料夾備份、從手機睡眠或關機，還有「發生什麼就做什麼」的規則。
- **通知**：可發到 ntfy、Telegram、Discord 或任何 webhook。
- **外掛**：把 `.mjs` 檔放進資料夾，就能加通知管道、卸載方式或警報規則。
- **設定可以復原**：每次改設定都會保留前一版，可以比較、還原，匯出時不含金鑰。

不用資料庫，不用建置。只有一個選用依賴（助理接 Claude 時才用到的 Anthropic SDK）。需要 Node 20+。支援 Windows、Linux、macOS，以及 NVIDIA、AMD（ROCm）、Apple silicon。

| 專案 | 模型 |
|---|---|
| ![專案：待辦、commit 與同步狀態](docs/screenshots/projects.zh-TW.jpg) | ![模型：用在哪、跑不跑得動](docs/screenshots/models.zh-TW.jpg) |
| **顯存用量報告** | **每家 AI 是誰在用** |
| ![用量報告](docs/screenshots/report.zh-TW.jpg) | ![AI 對照表](docs/screenshots/ai.zh-TW.jpg) |
| **把事情交給 AI** | **外觀自己調** |
| ![AI 改了哪些地方，看過才放進專案](docs/screenshots/helpers.zh-TW.jpg) | ![淺色紙張樣式的總覽](docs/screenshots/looks.zh-TW.jpg) |

## 10 秒試玩

```bash
npx github:mintguesss/localdeck demo
```

或在 clone 下來的資料夾跑 `node bin/localdeck.js demo`。示範模式在 http://127.0.0.1:8899 用假資料開出完整儀表板，不會讀取或動到你的電腦。

## 快速開始

```bash
npx github:mintguesss/localdeck serve   # 第一次會寫好 ~/.localdeck/config.json 並印出登入 token
```

打開 http://127.0.0.1:8800 登入，會有三個步驟的首次設定：確認顯卡、選專案資料夾、勾選要管理的服務。想長期用的話改成 clone：

```bash
git clone https://github.com/mintguesss/localdeck && cd localdeck
npm install                      # 選用：只有助理接 Claude 時需要
node bin/localdeck.js serve      # 第一次一樣自動產生設定
```

開機自動啟動：

- Windows：`scripts/install-windows.ps1`。
- Linux／macOS：`sh scripts/install-unix.sh`（systemd 使用者服務或 launchd）。

加上 `-Tailscale`／`--tailscale` 只會發布到自己的 tailnet（`tailscale serve`，絕不用 Funnel）。

**在其他裝置登入**：在已經登入的裝置打開「設定 → 登入其他裝置」。手機掃 QR code，另一台電腦打開同一個網址、輸入 8 碼配對碼。每組只能登入一台，三分鐘後失效。
如果在別台電腦貼 token 被拒絕，先按「顯示」看看：密碼管理工具只看主機名稱、不看埠，可能填成同一台機器上其他服務的密碼。

Docker（Linux）：`docker compose up -d`，登入 token 在 `docker compose logs localdeck` 裡。映像檔每次發版會推到 `ghcr.io/mintguesss/localdeck`。

## 專案從哪裡來、多久更新一次

**設定 → 專案來源**：可以自己選要掃描的資料夾（可設往下幾層，`~/code/github.com/org/repo` 這種深層結構也找得到）。另外會建議常見位置（`~/code`、`~/source/repos`、`D:\projects` 等），也會讀 VS Code、Cursor、Windsurf、JetBrains、Claude Code、Codex 最近開過的資料夾（只讀），以及服務所在的資料夾。可以手動加入專案、隱藏不想看到的專案，每個來源都能關掉。認得 19 種技術（Node、Python、Rust、Go、Java、.NET、Godot、Unreal、Docker 等），也認得 monorepo。

**設定 → 更新頻率**：列出每一項多久更新一次、上次什麼時候跑、實際花多久，可以改，也可以立即更新。預設：程式、埠、GPU、健康檢查每 8 秒；GPU 使用率每秒取樣並在每次更新時取平均，同時記錄尖峰；其他電腦每 15 秒；Tailscale 每 64 秒；專案清單每 5 分鐘；repofolio 每 10 分鐘；顯存預約建議每小時；AI 使用與模型庫每 12 小時；專案磁碟用量每 24 小時。

**顯示卡**：NVIDIA 用 `nvidia-smi`；Windows 上的 AMD、Intel 改用 Windows 效能計數器；Linux AMD 用 `rocm-smi`；Apple 晶片用 `ioreg`。多張顯卡都會顯示並各自排程，`gpu.device` 是預設用哪一張。多顯卡排程有自動測試，也可以用 `localdeck demo --gpus 2` 試玩，但還沒在真的多顯卡機器上跑過。

## 顯存不足時

LocalDeck 會看每個服務的 `log`，發現顯存不足就記在「顯存排程 → 顯存不足紀錄」。沒有日誌的程式可以自己回報（同一台電腦不用 token）：

```bash
curl -X POST localhost:8800/api/gpu/oom -H 'content-type: application/json' -d '{"client":"train.py","triedMB":2048}'
```

用量是每次更新（8 秒）時的讀數，不是連續追蹤，中間的瞬間尖峰可能更高。

## AI 幫手

LocalDeck 可以把事情交給你電腦上已經有的 AI 工具。它啟動的是你自己安裝、自己登入的程式，用的是你自己的訂閱或金鑰；LocalDeck 不會經手登入，也不會替你安裝。

| 工具 | 指令 | 在 LocalDeck 上的驗證 |
|---|---|---|
| Claude Code（VS Code 擴充功能裡附的也可以） | `claude` | 在 Windows 上實際跑過 |
| Codex（GPT） | `codex` | 照官方文件做，用模擬程式測過 |
| Grok Build | `grok` | 照官方文件做，用模擬程式測過 |
| Antigravity CLI（Gemini） | `agy` | 照官方文件做，用模擬程式測過 |
| Gemini CLI（公司帳號或 API 金鑰） | `gemini` | 照官方文件做，用模擬程式測過 |

後四個如果用起來不一樣，歡迎開 issue。

**一件事的流程**

1. **先看**：只能讀專案和 LocalDeck 給的資料，然後告訴你發現什麼、打算怎麼做。送出前看得到完整內容，像金鑰或密碼的字會先遮掉。
2. **你同意**：可以補充意見，也可以換另一個 AI 來做。
3. **改副本**：副本有自己的 git 資料夾，從你現在的檔案開始（包含還沒提交的，不含 `.env`），碰不到原本的專案。
4. **你看過每一行再決定**：「放進專案」只寫入檔案，不會替你提交。這段時間你也改過同一個檔案的話，兩邊會合併；合不起來就什麼都不寫。「復原」會還原到一模一樣。

可以從出問題的地方直接交代：當掉的服務、待辦、過時的模型、沒有 `CLAUDE.md` 的專案，或自己寫。**定時做**可以每天檢查電腦（有問題才叫 AI）、每週整理專案進度，或固定問一件事；定時工作只看不改。

每件事都有上限（AI 頁的「上限」）：每次幾分鐘、幾步、每天幾次、同時幾件。對應設定是 `agents`。

### 對話與待送清單

![左邊是開著的對話，右邊是等著送給它們的事](docs/screenshots/talk.zh-TW.jpg)

AI 頁會列出開著的對話、在哪個專案、哪個在等你，以及最近兩週關掉的。Claude Code 直接問得到（`claude agents --json`），其他工具按「接上」後會自己回報。只保留工具、資料夾、標題和狀態，不會記錄對話內容。

**打開對話**：在那台電腦上點一下，會跳到 Claude 桌面版、開著那個資料夾的 VS Code（或 Cursor、Windsurf）視窗，或把終端機的視窗和分頁叫到前面。從別的裝置點，會在 claude.ai 打開，前提是那個對話有開遠端控制（Remote Control）。其他工具會給你接續用的指令。

**待送清單**：替某個對話寫下要做的事，或在某個專案開新對話。額度夠了就自動送，一次一件；也可以先記著，等你按「現在送」。實際怎麼送，看那個對話的狀態：

| 對話的狀態 | 會怎麼做 |
|---|---|
| 開著，而且已經接上 LocalDeck | 文字直接送進那個對話，用它原本的權限做，該問你的地方一樣會問。Claude 會知道這是從 LocalDeck 清單送來的，所以不會當成你按了同意。 |
| 關著 | 在背景接續，做完打開就看得到。 |
| 開著，但在按「接上」之前就開了 | 在一份副本裡做，副本知道整段對話。把 Claude 重新開啟一次，之後就能直接送進原本的對話。 |

在背景做的時候可以選做到哪裡：改檔案和跑測試、由 Claude 判斷能不能做（自動模式），或只看不改。刪除檔案、`git reset --hard` 和強制推送一律擋下。做到一半額度用完，會等恢復後在同一個對話接著做完。同一件事不會送兩次；LocalDeck 中途停掉的話，會停下來等你決定。

**怎麼知道額度夠不夠**：Claude Code 的 `/usage` 不花額度就能回答，Codex 則從它的 app server 取得。有事在排隊或頁面開著時才會每幾分鐘問一次，並顯示 5 小時和每週額度用了多少。用到多少就停可以自己設（預設 80%），剩下的留給你用。Grok、Antigravity 和 Gemini CLI 不會說，所以直接試，被擋下來就等。

實際跑過的：Windows 上的 Claude Code，三種送法都試過，也試過打開桌面版、VS Code 和 Windows Terminal。其他工具，以及在 macOS（終端機、iTerm2）和 Linux（`wmctrl`）把終端機叫到前面，是照文件做的，還沒實際跑過。

## 電腦

| ![電腦為什麼慢](docs/screenshots/computer.zh-TW.jpg) | ![什麼占了空間](docs/screenshots/space.zh-TW.jpg) |
|---|---|

**沒有你確認，不會做任何破壞性的事。** 刪除、清理、關閉程式、更新和關機都是兩步：先列出到底會動到什麼，你確認的就是那一份，只能用一次，5 分鐘後失效。沒有任何 API 可以跳過第一步。

- 刪除會進資源回收筒。太大放不下的（Windows 會不提示就永久刪除）會先停下來問你；永久刪除要多勾一次。
- Windows、已安裝的程式、遊戲、虛擬硬碟、其他程式的資料、重要的個人資料夾、金鑰、使用中的東西和 LocalDeck 自己，都不能從這裡刪。還沒推上去的專案、服務需要的檔案會先警告。
- 真正刪除前會再檢查一次，你看過之後有變動的就不動它。
- 備份只增不減：不會刪掉備份裡的檔案，被取代的舊版會保留。
- 自動化規則只能通知、卸載顯存、啟動或停止服務、切換模式，不能刪除、關程式、安裝或關機。
- 不需要系統管理員權限。少數資料（SSD 磨損、部分溫度）和所有使用者共用的開機項目讀不到或改不了，留給 Windows 處理。

把 `computer.enabled` 設成 `false` 可以整個關掉。要喚醒其他電腦，在 `peers` 的項目加上 `mac`。

## 接到其他工具與手機

先拿唯讀 token：`localdeck token --read`，或到「設定 → 連到其他工具與手機」。它只能讀狀態，不能操作。

- **Prometheus／Grafana**：抓 `http://主機:8800/metrics`，`bearer_token` 填唯讀 token。
- **Homepage**：`customapi` 小工具接 `/api/widget?key=<唯讀 token>`，欄位用 `vram`、`services`、`alerts`。
- **Homarr、Dashy 或任何能放 iframe 的地方**：`/widget?key=<唯讀 token>`（加 `&bg=1` 有背景）。
- **Uptime Kuma**：HTTP(s) - Json Query，運算式 `status`，期望值 `ok`。
- **手機**：打開 `/widget?key=…` 加到主畫面，或用小工具 App（iOS 的 Scriptable、Android 的 KWGT／HTTP Shortcuts）讀 `/api/widget`。
- **Windows 系統匣**：`node bin/localdeck.js tray`；開機自動啟動用 `scripts\tray-windows.ps1 -Install`。

## 連接另一台電腦

兩台互相連接後，點左上角的電腦名字就能切換。整個儀表板會換成另一台，並停在同一頁。網址也不變，所以裝成 App 或用只連得到其中一台的手機也能切。

![點左上角的電腦名字切換](docs/screenshots/switch.zh-TW.jpg)

1. 兩台都裝好 LocalDeck，加上 `-Tailscale`／`--tailscale`，讓它們在自己的 tailnet 裡連得到對方。
2. 在另一台打開「設定 → 登入其他裝置」，按「產生配對碼」。
3. 在這台打開「設定 → 其他電腦」，填那裡顯示的網址和配對碼，按「互相連接」。

這樣兩邊就都設好了。每台的名字可以在同一個地方改。總覽也會顯示另一台的顯存、CPU、服務和警報。

**全部電腦**：連接後，LocalDeck 會先打開「全部電腦」，把每台要處理的事、開著的 AI 對話、待辦和用量放在一起。
- *同一個專案放在兩台*：哪一份比較舊、哪一份有還沒提交的修改，比較舊的可以直接按「更新」。
- *更新 LocalDeck*：按「檢查更新」會看 GitHub 上的改動，確認後更新那台並重新啟動。只適用用 git 安裝、沒有自己改過、由安裝腳本啟動的 LocalDeck。
- *斷線紀錄*：電腦斷線時沒辦法自己說，所以由另一台記下從幾點到幾點，以及是整台不見，還是只有 LocalDeck 沒回應。沒有電池的電腦還會發出警報，每台可以自己選。
- *搜尋*：按 `Ctrl+K` 或 `/`，一次找所有電腦的頁面、專案、服務、對話、待辦和模型。

關機的電腦會留在頁面上，顯示它最後的資料。每一台都還是能獨立運作。

![全部電腦在同一頁](docs/screenshots/all.zh-TW.jpg)

**工作帶著走**
- *還沒提交的修改*：按「帶到…」會先給你看差異，確認後放進另一台的同一個專案，一樣是還沒提交的狀態。兩邊改到不同地方會合併，改到同一處就完全不動。之後可以按「收回」拿掉。看起來像金鑰的檔案不會帶，原本那台的修改也不會動。
- *對話接力*：按「接力」，Claude 會在唯讀的副本裡把目前進度寫成交接摘要。你看過、改過，再用它在另一台開新對話。
- *一份待送清單*：可以寫給任何一台，或交給比較閒的那台。兩台用同一個 Claude 訂閱時會輪流送，先寫的先做。
- *AI 設定對照*：哪台少了哪個技能、外掛或 MCP 工具，`CLAUDE.md` 是否不同。通用指示和技能看過後可以帶過去；可能含有金鑰的設定只比較名稱。

**互相幫忙**
- *比較閒的那台*：看記憶體、顯示卡、處理器、專案是不是最新，以及還沒提交的修改在哪一台，決定交給誰。
- *借用模型*：透過 Ollama 代理，這台沒有空間或沒有那個模型時，可以用另一台的 Ollama。兩邊都要在「設定 → 模型顯存代理」打開，而且只在那台顯存有空時才會跑。
- *情境和規則*可以包含另一台：一個按鈕準備好兩台，或筆電開遊戲時自動清出桌機的顯存。另一台只接受規則本來就能做的事：卸載顯存、啟動或停止服務、切換情境。

**互相連接代表什麼**：能用其中一台的人，兩台都能用。兩邊各拿到一把只給這一對用的金鑰，只能看狀態，以及換一次性的登入（一分鐘內有效、只能用一次）。切換時，由你連著的那台用它登入另一台，再把畫面轉給你，所以兩台都要開著。登入 token 不會交給對方，接受的那邊只存金鑰的雜湊值。把電腦從清單移除，金鑰立刻失效。每次連接和切換都會記在操作紀錄裡。

**只想看狀態**：用「只想看狀態，不互相操作」，填那台的唯讀 token（在那台執行 `localdeck token --read`），這台就看得到、但不能操作。

設定欄位（含 `gpu.idleUnloadMin` 閒置釋放）、排程邏輯、租約 API、Ollama／llama-swap 代理、模型庫、AI 呼叫紀錄、多台電腦與 MCP 的完整說明，請見 [README.md](README.md) 和 [docs/architecture.md](docs/architecture.md)。

## 授權

MIT
