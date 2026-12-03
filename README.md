# Music Box：用 YouTube 播自己歌單的桌面播放器

> A small self-hosted playlist player for YouTube: glass UI, a background that follows the music video, time-synced lyrics. Three static files plus a tiny Python server. The interface is in Traditional Chinese.

自己建歌單、用 YouTube 播放的小播放器。裝好之後是一個獨立視窗，背景顏色會跟著 MV 即時變化，歌詞跟著唱到哪亮到哪。

整個程式只有三個檔（HTML、CSS、JS）加一支很小的 Python 程式，沒有框架、不用建置、不用註冊帳號，歌單存在你自己的電腦上。

## 線上版

不想安裝的話，可以直接開線上版：<https://music-box-two-ecru.vercel.app>

- 歌單只存在當下那個瀏覽器，清除瀏覽器資料會一起消失，建議按「⋯ → 匯出歌單備份」留一份
- 背景即時跟著 MV 變色要另外裝擴充功能：按頁面右上角的「安裝背景光」，照裡面的步驟做
- 手機和電腦共用歌單要照下面的步驟裝在自己電腦上才有
- 用歌名搜尋同樣要填自己的 YouTube 金鑰

想自己架一份線上版，可以把這個資料夾部署到 Vercel 這類靜態網站空間，`.vercelignore` 已經設定成只上傳網頁本體。背景光擴充功能只認寫在 `ambient-extension/ambient.js` 的 `HOST_PAGE` 裡的網址，要把你的網址加進去。

## 功能

- **歌單**：建立多個歌單，貼 YouTube 連結或搜尋歌名加歌，貼播放清單的連結可以整份匯入，拖曳排序，拖到別的歌單搬歌
- **播放**：隨機播放、單曲循環、播完自動下一首，重開後接回上次那首，空白鍵播放或暫停，F 鍵影片全螢幕
- **背景跟著 MV 變色**：平常用封面的顏色，載入附的小擴充功能後會即時跟著影片畫面變
- **同步歌詞**：正在唱的那句會亮起來，點一句就跳到那裡，歌詞和畫面對不上時可以手動對時
- **版面自己排**：四個面板可以互換位置，欄寬可以拖
- **獨立視窗**：可以安裝成 App，有自己的工作列圖示；把視窗壓矮會變成只剩播放器的迷你模式
- **iPod 模式**：把視窗縮窄，或用手機直向開，整頁會變成一台 iPod。螢幕上面是 MV，下面是上一首、正在播的、下一首，用點按輪選歌和換歌；外殼有黑、銀兩色
- **其他**：睡眠定時、歌單備份的匯出與匯入、手機和電腦共用同一份歌單（選配）

## 你需要什麼

| 要準備的 | 說明 |
|---|---|
| Windows 10 或 11 | 作者只在 Windows 11 上用過。macOS 和 Linux 的啟動方式寫在下面，但沒有實測 |
| [Python 3](https://www.python.org/downloads/) | 安裝時勾選「Add python.exe to PATH」。只用內建功能，不用另外裝套件。實測版本是 3.11 |
| Google Chrome | 安裝成 App 和背景光擴充功能都要用 Chrome |
| Google 帳號 | 只有「用歌名搜尋」和「整份匯入播放清單」需要，用來申請免費的 YouTube 金鑰。貼單支影片的連結加歌不需要 |

## 安裝

### 1. 下載

```powershell
git clone https://github.com/Coolkidlab-Yin/music-box.git
```

沒有 Git 的話，在 GitHub 頁面選 **Code → Download ZIP** 再解壓縮。資料夾放在哪裡都可以，之後不要搬動（歌單存在裡面的 `data` 資料夾）。日後下載新版本來更新時，記得保留原本的 `data` 資料夾。

### 2. 啟動

在資料夾裡的 `start-music-box.cmd` 上按兩下，會在背景啟動播放器程式，再用 Chrome 開一個獨立視窗，網址是 `http://localhost:8765`。

第一次啟動如果視窗顯示連不上，是背景程式還沒準備好，再按一次就可以。

之後每次要用，都是按這個檔。想放到桌面的話，對這個檔按右鍵建立捷徑，再把捷徑拖到桌面。

macOS 和 Linux（沒有實測）：在資料夾裡執行 `python3 serve.pyw`，再用 Chrome 開 `http://localhost:8765`。

### 3. 加第一首歌

1. 在「歌單」的輸入框打一個名稱，按「＋」
2. 到 YouTube 複製**單支影片**的網址，貼進「找歌」的輸入框，按「搜尋」（頻道的網址不行；播放清單的網址要先做完第 4 步）
3. 在結果上按「加入」，然後到歌曲清單點那首歌

貼連結加歌不需要金鑰，到這一步播放器已經可以用了。

### 4. 開啟歌名搜尋（選配，約 10 分鐘）

想直接打歌名搜尋，需要一把你自己的 YouTube 金鑰。金鑰免費，申請步驟照 [Google 官方說明](https://developers.google.com/youtube/registering_an_application)：

1. 開 [Google Cloud Console](https://console.cloud.google.com/)，用 Google 帳號登入，建立一個新專案（名稱隨意）
2. 到「API 和服務 → 程式庫」，搜尋 **YouTube Data API v3**，按「啟用」
3. 到「API 和服務 → 憑證」，按「建立憑證 → API 金鑰」，複製那串金鑰
4. 在金鑰的設定頁選「限制金鑰」，API 限制只勾 **YouTube Data API v3**。這樣金鑰就算外流，也只能拿去查 YouTube
5. 回到 Music Box，按右上角「⋯ → YouTube 金鑰設定」，貼上後儲存

金鑰只存在你這個瀏覽器裡，不會寫進任何檔案，匯出的歌單備份裡也沒有金鑰。

免費額度是每天 100 次搜尋（[官方文件](https://developers.google.com/youtube/v3/getting-started)註明這個數字可能調整）。貼連結加歌和播放都不算在裡面。

**整份匯入播放清單**：有了金鑰，把 YouTube 播放清單的網址（網址裡有 `list=`）貼進「找歌」按「搜尋」，整份清單會列出來，最上面的「全部加入」會把它們加進你目前選的歌單，已經有的不會重複加。一次最多列 500 首；公開和「不公開（有連結就能看）」的清單讀得到，私人的讀不到；被刪除或設成私人的影片會自動跳過。這個動作不算在每天 100 次搜尋裡，每 50 首用掉 1 單位的一般額度（[官方額度表](https://developers.google.com/youtube/v3/determine_quota_cost)，一般額度每天 10,000 單位）。

### 5. 安裝成獨立 App（選配）

1. 按右上角「⋯ → 安裝成獨立 App」，在 Chrome 跳出的確認框按「安裝」
2. 裝好後視窗最上面多了一條標題列，按上面的「^」箭頭可以收掉這條標題列
3. 想固定在工作列，對工作列上的圖示按右鍵選「釘選到工作列」

`start-music-box.cmd` 固定用 Chrome 的**預設設定檔**（第一個建立的那個使用者）開視窗，金鑰和各項設定都存在那裡。Chrome 裡有多個使用者的話，安裝 App 和下一步的擴充功能都要在預設那個使用者裡做。

安裝後的 App 圖示只負責開視窗，不會啟動背景的播放器程式。重開機後直接點圖示會連不上，請先按一次 `start-music-box.cmd`，或照下面「登入時自動啟動」設定。

### 6. 背景即時跟著 MV 變色（選配）

播放器的網頁讀不到 YouTube 影片的畫面，所以附了一個很小的 Chrome 擴充功能來讀：

1. 在 Chrome 網址列開 `chrome://extensions`
2. 打開右上角的「開發人員模式」
3. 按「載入未封裝項目」，選這個專案裡的 `ambient-extension` 資料夾
4. 回到 Music Box 重新整理，播一首歌

擴充功能的頁面會標示它可以讀取 youtube.com 的資料，實際做的事只有一件：播放器嵌在本機（`localhost`）或上面那個線上版的頁面裡時，把畫面縮成 16×9 個色塊交給那個頁面。別的網站上的 YouTube 影片它不處理，也不連網、不儲存任何東西。沒載入的話，背景會用歌曲封面的顏色。

## 選配設定

### 登入時自動啟動

讓播放器程式在登入 Windows 時自己在背景啟動，之後點 App 圖示就一定開得起來：

在專案裡的 `install-autostart.cmd` 上按兩下，看到「Done」就設定好了。這個檔只做一件事：在 Windows 的「啟動」資料夾放一個捷徑。

想取消的話，按 `Win + R` 輸入 `shell:startup`，把裡面的「Music Box server」刪掉。資料夾搬過位置的話，要再執行一次。

### 手機也用同一份歌單

播放器程式只接受來自這台電腦的連線。想從手機連進來，要用 [Tailscale](https://tailscale.com/) 這類私人網路。電腦和手機都裝好 Tailscale 並登入同一個帳號後，在電腦上執行：

```powershell
tailscale serve --bg --http=8765 http://127.0.0.1:8765
```

然後在手機瀏覽器開 `http://<電腦的 Tailscale 名稱>:8765`。歌單會跟電腦同步；播到哪一首、隨機與循環這些設定是每台裝置各自的。

要關掉就執行 `tailscale serve --http=8765 off`。這支程式沒有登入機制，連得到的人就能改你的歌單：同一個 Tailscale 網路裡的裝置（包含你分享進來的人）都連得到，也不要用 Tailscale Funnel 或通訊埠轉發把播放器公開到網際網路上。

## 怎麼用

| 想做的事 | 做法 |
|---|---|
| 換面板位置 | 滑鼠移到面板上，頂端中間會出現一條短橫線，按住拖到另一個面板上放開。視窗寬度要超過 900 像素才有 |
| 調欄寬 | 拖兩欄中間的空隙，按兩下還原。同樣要寬視窗才有 |
| 整個版面還原 | 「⋯ → 還原版面」 |
| 歌詞對不上畫面 | 按「對時」，再點現在正在唱的那一句；差一點點就用「慢 0.5 秒」「快 0.5 秒」 |
| 不想顯示歌詞 | 「⋯」裡取消勾選「顯示歌詞」 |
| 影片全螢幕 | 按歌名右邊的全螢幕鍵，或按 F；再按一次 F 或 Esc 離開。換下一首時仍留在全螢幕。iPhone 不支援 |
| 迷你模式 | 把視窗高度壓到 520 像素以下 |
| iPod 模式 | 把視窗寬度縮到 600 像素以下（高度要超過 520 像素），或用手機直向開。手指或滑鼠在輪子上繞圈是上下選，中間的圓鍵是選取，MENU 回上一頁，左右是上一首、下一首，下面是播放或暫停；滑鼠滾輪、上下鍵、Enter、Esc 也可以。主選單可以進歌單、看歌詞、找歌，「外殼顏色」換黑或銀 |
| 換電腦 | 「⋯ → 匯出歌單備份」，到新電腦「匯入歌單備份」。匯入是合併，不會蓋掉現有的 |

## 資料存在哪、會連到哪

- **歌單**：存在專案資料夾的 `data/playlists.json`，瀏覽器裡另有一份。沒有雲端、沒有帳號
- **金鑰與各項設定**：只存在瀏覽器裡
- **會連到的外部服務**：
  - YouTube：播放影片、抓封面、貼連結時查標題
  - Google 的 YouTube Data API：用歌名搜尋、匯入播放清單時，用你自己的金鑰
  - [LRCLIB](https://lrclib.net)：開著歌詞功能時，每播一首歌會把歌名和歌手名傳過去查歌詞。這是社群維護的免費歌詞庫，不用登入

除此之外沒有任何統計或追蹤。

## 已知限制

- **手機鎖定螢幕會停止播放**。YouTube 的嵌入播放器在背景不播，YouTube 的開發者政策也不允許做背景播放，所以沒有做
- **有些影片播不了**。上傳者關閉嵌入或影片下架時，播放器會跳到下一首
- **歌詞不是每首都有**。純音樂沒有歌詞；歌詞的時間是照專輯版本對的，MV 前面有劇情時要自己對時；內容由社群上傳，偶爾有錯
- **一定要用 `localhost` 開**。改用 `127.0.0.1` 開，瀏覽器會當成另一個網站，看不到原本的金鑰和設定
- **沒有實測的環境**：macOS、Linux、iPhone

## 遇到問題

| 狀況 | 處理 |
|---|---|
| 按兩下啟動檔，跳出「找不到 pythonw」 | Python 沒裝，或安裝時沒勾「Add python.exe to PATH」。重跑安裝程式選 Modify 補勾 |
| 視窗打開顯示連不上 | 背景的播放器程式沒有啟動。再按一次 `start-music-box.cmd` |
| 搜尋時顯示還沒設定金鑰 | 照安裝第 4 步申請，或改用貼連結的方式加歌 |
| 貼播放清單的連結，顯示「讀不到這份播放清單」 | 那份清單是私人的。到 YouTube 把它改成「不公開」或「公開」再貼一次 |
| 背景沒有跟著影片變 | 到 `chrome://extensions` 確認「Music Box 背景光」有開啟，再回播放器重新整理。Chrome 有多個使用者時，確認是裝在預設那個使用者 |
| 金鑰或設定不見了 | 多半是用了不同的 Chrome 使用者，或網址從 `localhost` 換成了 `127.0.0.1` |
| 「⋯」裡沒有「安裝成獨立 App」 | 已經裝過了，或不是用 Chrome 開的 |

## 想改程式

沒有建置步驟，改完存檔、重新整理視窗就生效。

- `index.html`、`style.css`、`app.js`：整個介面。`app.js` 開頭列了段落順序
- `serve.pyw`：供應上面三個檔，並保管共用的歌單存檔
- `start-music-box.cmd`、`install-autostart.cmd`：Windows 的啟動檔與自動啟動設定
- `ambient-extension/`：背景光擴充功能，改了之後要到 `chrome://extensions` 按重新載入

排版用 Prettier：`npx prettier@3 --write index.html style.css app.js`。

想測試又不想動到自己的歌單，可以另外起一份用別的通訊埠和資料夾的程式：`python serve.pyw 8771 測試用資料夾`，然後開 `http://localhost:8771`。

## 致謝

- 背景光的做法參考了 [Ambient light for YouTube](https://github.com/WesselKroos/youtube-ambilight)（MIT 授權）：由擴充功能在播放器的框裡讀取畫面
- 歌詞來自 [LRCLIB](https://lrclib.net)
- 播放使用 YouTube 官方的 IFrame Player API

這個專案和 YouTube、Google 沒有關係，使用時請遵守 [YouTube 服務條款](https://www.youtube.com/t/terms)。

## License

[MIT](LICENSE)

作者：[coolkid Lab](https://www.coolkidlab.com)
