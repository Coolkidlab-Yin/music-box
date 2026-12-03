'use strict';

/**
 * Music Box：用 YouTube 官方播放器播自己建的歌單。
 * 資料存在這個瀏覽器的 localStorage，沒有帳號、沒有雲端。
 *
 * 歌單另外同步一份到電腦上的 serve.pyw，手機和電腦共用；其餘設定（播到哪、隨機、循環）各台自己記。
 *
 * 段落順序：常數 → 小工具 → 狀態 → 畫面 → 歌單操作 → 播放 → YouTube 播放器 → 找歌
 *           → 拖曳 → 備份 → 睡眠定時 → 跨裝置同步 → 螢幕常亮 → 視窗配色 → 即時背景 → 歌詞 → 版面調整
 *           → iPod 模式 → 事件綁定與啟動
 *
 * @typedef {{id: string, title: string, channel: string}} Track  id 是 YouTube 影片代碼
 * @typedef {{id: string, name: string, tracks: Track[]}} Playlist
 * @typedef {{listId: string, vid: string}} Playing  哪個歌單的哪一首
 * @typedef {{playlists: Playlist[], current: ?string, shuffle?: boolean, repeat?: boolean, keepAwake?: boolean, last?: Playing, lyrics?: boolean, lyricOffsets?: Record<string, number>}} State
 */

/* ========== 常數 ========== */

// localStorage 的鍵名是使用者資料的契約，上線後不可改名
const STORE_KEY = 'musicbox.v1';
const API_KEY_STORE = 'musicbox.ytkey';
const SYNC_REV_STORE = 'musicbox.syncrev';
/** 這台裝置上自己排的版面（不跟別台同步，每台螢幕大小不同） */
const LAYOUT_STORE = 'musicbox.layout2';
/** 第一版的版面設定：格子的排法不同（上下疊的那欄在右邊），不沿用，讀到就清掉 */
const LAYOUT_STORE_OLD = 'musicbox.layout';
/** 這個瀏覽器的背景光擴充功能運作過（'1'）：頂列的安裝入口就不再顯示 */
const AMBIENT_SEEN_STORE = 'musicbox.ambient';

// 歌單在電腦上的共用存檔（serve.pyw 提供）
const SYNC_URL = 'api/playlists';
const SYNC_POLL_MS = 60_000;

// 停止播放多久之後才放掉「先別關螢幕」
const WAKE_RELEASE_MS = 10_000;

const VIDEO_ID = /^[\w-]{11}$/;
const VIDEO_ID_IN_URL = /(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})/;
const PLAYLIST_ID_IN_URL = /[?&]list=([\w-]+)/;
// 貼播放清單連結時最多列出幾首（每 50 首呼叫一次 YouTube API）
const PLAYLIST_MAX = 500;
const NAME_MAX = 40;
const IMPORT_MAX_BYTES = 20 * 1024 * 1024;
const SLEEP_TICK_MS = 15_000;

// 背景（#amb）的組成，算視窗配色時要照樣疊一次：這裡的數字要跟 style.css 的 #amb、#art 一致
const AMBIENT_BASE = '#080a18';
/** 由下往上疊的光暈：[圓心 x 比例, 圓心 y 比例, 半徑（vmax 的倍數）, 顏色 r,g,b] */
const AMBIENT_GLOWS = [
  [0.6, 1.05, 0.6, '14,154,168'],
  [0.92, 0.15, 0.5, '168,54,207'],
  [0.1, 0.05, 0.6, '56,72,214'],
];
const ART_OPACITY = 0.8;
const ART_OVERSCAN = 0.15;
/** 算配色用的小畫布相對於視窗縮小幾倍（只取平均色，不需要解析度） */
const TINT_SCALE = 8;
const TINT_DEBOUNCE_MS = 200;
// 即時背景：背景光擴充功能（ambient-extension 資料夾）從播放器的框裡傳畫面顏色出來
const LIVE_ORIGIN = 'https://www.youtube.com';
/** 一張畫面最多收幾個色塊，超過就當成不是擴充功能傳的 */
const LIVE_MAX_CELLS = 64 * 64;
/** 多久沒收到就當作斷了，退回用封面 */
const LIVE_STALE_MS = 3000;
/** 每張新畫面疊上去的比例；越小顏色變得越慢越滑順 */
const LIVE_BLEND = 0.35;
/** 視窗按鈕那一塊的顏色多久跟一次 */
const LIVE_TINT_MS = 400;
// 歌詞：LRCLIB 是社群維護的公開歌詞庫，不用金鑰
const LYRICS_API = 'https://lrclib.net/api/search';
/** 多久看一次現在唱到哪一句 */
const LYRICS_TICK_MS = 250;
/** 歌詞時間一次調幾秒 */
const LYRICS_OFFSET_STEP = 0.5;
/** 歌詞庫連不上或限流時，等多久再試一次 */
const LYRICS_RETRY_MS = 4000;
/** 歌詞時間軸的標記，像 [01:23.45] */
const LRC_STAMP = /\[(\d+):(\d+(?:\.\d+)?)\]/g;
/** 寬視窗的四個格子，依序是左欄上、左欄下、中欄、右欄（對應 style.css 的格線區域名） */
const SLOTS = ['a', 'b', 'c', 'd'];
/** 預設排法：照 SLOTS 的順序，各格放哪個面板 */
const DEFAULT_ORDER = ['lists', 'find', 'player', 'tracks'];
/** 用鍵盤左右鍵調欄寬時一次移幾 px */
const LAYOUT_KEY_STEP = 16;
// iPod 模式：視窗多窄才變身（要跟 style.css 的同一條媒體查詢一致）
const IPOD_MEDIA = '(max-width: 600px) and (min-height: 521px)';
// 外殼顏色存在這台（'silver'，沒存就是黑色）
const IPOD_SKIN_STORE = 'musicbox.ipod.skin';
// 手指在點按輪上繞幾度算往下（上）一列；在「歌詞」那頁轉一格調多少音量
const IPOD_STEP_DEG = 24;
const IPOD_VOLUME_STEP = 5;
// 螢幕上的每一頁：標題列的字（空的就用目前歌單的名字）、點按輪要選的是哪些列（空的代表這頁沒有清單）
const IPOD_PAGES = {
  menu: { title: 'Music Box', rows: '#ipodMenu .row' },
  queue: { title: '播放中', rows: '#queue .row' },
  lists: { title: '歌單', rows: '#lists .row' },
  tracks: { title: '', rows: '#tracks .row' },
  find: { title: '找歌', rows: '#results .row' },
  now: { title: '歌詞', rows: '' },
};

/* ========== 小工具 ========== */

const $ = (selector) => document.querySelector(selector);

/** 建一個元素：props 直接設成屬性，children 接在裡面。文字一律走 textContent，不碰 innerHTML。 */
const el = (tag, props, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const thumb = (videoId) => `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
const emptyRow = (text) => el('li', { className: 'empty', textContent: text });
const decodeEntities = (html) => new DOMParser().parseFromString(html, 'text/html').documentElement.textContent;

/** 在右側顯示一行訊息；不給文字就是清掉 */
function say(text) {
  $('#msg').textContent = text || '';
}

/* ========== 狀態 ========== */

/** @type {State} */
let state = loadState();
/** @type {?Playing} 正在播的那首 */
let now = null;
/** true 代表 now 是上次關掉前留下的，播放器只先備好、不自動出聲 */
let resumed = false;
/** @type {?{listId: string, ids: string[]}} 隨機播放時這一輪的順序 */
let shuffleOrder = null;
/** 歌單內找歌的關鍵字（已轉小寫） */
let filterText = '';
/** @type {?Playing} 正在拖的那首 */
let drag = null;
/** 睡眠定時的到期時間（毫秒時間戳），0 是沒開 */
let sleepAt = 0;

let player = null;
let playerReady = false;
let isPlaying = false;
let errorStreak = 0;

/** 同步工作排成一條隊伍，前一個做完才做下一個 */
let syncQueue = Promise.resolve();
/** 這台有修改還沒送到電腦上 */
let unsynced = false;
/** 電腦上的同步功能有回應過（舊版伺服器沒有這個功能） */
let syncSeen = false;
/** @type {?Promise<?WakeLockSentinel>} 已經跟系統要的「先別關螢幕」；null 是沒在要 */
let wakeLock = null;
let wakeReleaseTimer = 0;
/** @type {?Event} 瀏覽器通知「這一頁可以安裝成 App」時給的事件，按下安裝鈕才拿來用 */
let installPrompt = null;
/** 上次算視窗配色時的條件（哪首歌、視窗多大），一樣就不重算 */
let tintKey = '';
let tintTimer = 0;
/** 上次收到即時畫面的時間（performance.now()）；0 是沒在收 */
let liveAt = 0;
let liveTintAt = 0;
/** @type {?OffscreenCanvas} 剛收到的那張畫面，還沒跟背景混在一起 */
let liveFrame = null;
/**
 * @typedef {{t: number, text: string}} LyricLine t 是這一句從第幾秒開始唱
 * @typedef {{synced: boolean, lines: LyricLine[]}} Lyrics synced 是有沒有時間軸
 */
/** @type {?Lyrics} 目前顯示的歌詞；null 是沒有（查詢中、找不到或關掉了） */
let lyrics = null;
/** 歌詞是幫哪一首查的（查詢中也算）：避免重複查，也用來丟掉換歌前才回來的結果 */
let lyricsFor = '';
/** 現在亮的是第幾句；-1 是還沒唱到 */
let lyricsLine = -1;
/** iPod 螢幕從主選單一路點進來的路徑，最後一個是現在這頁；按 MENU 往回退一格 */
let ipodPath = ['menu'];
let ipodTitleTimer = 0;

/** @returns {State} */
function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY));
    if (saved && Array.isArray(saved.playlists)) return saved;
  } catch {
    // 存壞了就當作沒有資料
  }
  return { playlists: [], current: null };
}

function saveState() {
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
}

/** 歌單內容有變時用這個：存在這台，再同步到電腦上的共用存檔 */
function savePlaylists() {
  saveState();
  queueSync(true);
}

/** @returns {Playlist | undefined} */
function findList(id) {
  return state.playlists.find((p) => p.id === id);
}

/** @returns {Track | undefined} 正在播的那首的資料；歌被刪掉或還沒播就是 undefined */
function playingTrack() {
  return now ? findList(now.listId)?.tracks.find((t) => t.id === now.vid) : undefined;
}

/* ========== 畫面 ========== */

function render() {
  renderLists();
  renderTracks();
  renderNow();
  renderQueue();
}

function renderLists() {
  const current = findList(state.current);
  const rows = state.playlists.map((p) =>
    el(
      'li',
      { className: 'row' + (p === current ? ' on' : ''), ...listDropProps(p) },
      el(
        'button',
        { className: 'main', type: 'button', onclick: () => selectList(p.id) },
        el('span', { className: 't', textContent: p.name }),
        el('span', { className: 'c', textContent: p.tracks.length }),
      ),
      el('button', {
        className: 'x',
        type: 'button',
        ariaLabel: `刪除歌單 ${p.name}`,
        textContent: '✕',
        onclick: () => deleteList(p),
      }),
    ),
  );
  if (!rows.length) rows.push(emptyRow('還沒有歌單，上面輸入名稱建一個。'));
  $('#lists').replaceChildren(...rows);
}

function renderTracks() {
  const current = findList(state.current);
  const all = current ? current.tracks : [];
  const shown = filterText ? all.filter(matchesFilter) : all;

  const rows = shown.map((t) => trackRow(current, t));
  if (!current) rows.push(emptyRow('先選一個歌單。'));
  else if (!all.length) rows.push(emptyRow('這個歌單還是空的，從右邊找歌加進來。'));
  else if (!shown.length) rows.push(emptyRow('這個歌單裡沒有符合的歌。'));
  $('#tracks').replaceChildren(...rows);

  $('#listName').textContent = current ? current.name : '歌曲';
  $('#listMeta').textContent = !current ? '' : filterText ? `${shown.length} / ${all.length} 首` : `${all.length} 首`;
  $('#renameBtn').hidden = !current;
  $('#filter').disabled = !all.length;
  $('#playAll').disabled = !all.length;
  $('#playLabel').textContent = state.shuffle ? '隨機播放' : '播放';
}

function renderNow() {
  const track = playingTrack();
  $('#nowT').textContent = track ? track.title : '還沒播放';
  $('#nowC').textContent = track?.channel ?? '';
  document.title = track ? `${track.title} · Music Box` : 'Music Box';
  $('#art').style.backgroundImage = track ? `url("${thumb(track.id)}")` : 'none';
  // 留兩成讓底下的彩色光暈透出來，封面是灰白色時才不會整片發灰
  $('#art').style.opacity = track && !liveAt ? String(ART_OPACITY) : '0';
  $('#shuffleBtn').ariaPressed = String(Boolean(state.shuffle));
  $('#repeatBtn').ariaPressed = String(Boolean(state.repeat));
  $('#awake').checked = keepAwake();
  $('#lyricsOn').checked = lyricsOn();
  renderIpodMenu();
  syncWindowTint();
  syncLyrics();
}

/** 播放鍵的圖示跟著播放狀態換 */
function renderPlayState() {
  $('#toggleBtn').toggleAttribute('data-playing', isPlaying);
  $('#toggleBtn').ariaLabel = isPlaying ? '暫停' : '播放';
}

/** @param {Playlist} list @param {Track} track */
function trackRow(list, track) {
  const playing = now?.listId === list.id && now.vid === track.id;
  return el(
    'li',
    {
      className: 'row' + (playing ? ' on' : ''),
      draggable: true,
      title: '拖曳可以調整順序，拖到左邊的歌單可以搬過去',
      ...trackDragProps(list, track),
    },
    el(
      'button',
      { className: 'main', type: 'button', onclick: () => playFrom(list.id, track.id) },
      el('img', { src: thumb(track.id), alt: '', loading: 'lazy', width: 64, height: 36, draggable: false }),
      trackText(track),
    ),
    el('button', {
      className: 'x',
      type: 'button',
      ariaLabel: `移除 ${track.title}`,
      textContent: '✕',
      onclick: () => removeTrack(list, track),
    }),
  );
}

/** @param {Track} track 歌名加上傳者兩行字 */
function trackText(track) {
  return el(
    'div',
    { className: 'txt' },
    el('div', { className: 't', textContent: track.title }),
    el('div', { className: 't c', textContent: track.channel || '' }),
  );
}

/** @param {Track} track */
function matchesFilter(track) {
  return `${track.title} ${track.channel}`.toLowerCase().includes(filterText);
}

/** 歌曲清單自己會捲時，把正在播的那首捲進來。窄視窗是整頁在捲，硬捲會把播放器推出畫面，所以不動。 */
function revealPlaying(block = 'nearest') {
  const box = $('#tracks');
  if (box.scrollHeight > box.clientHeight) box.querySelector('.on')?.scrollIntoView({ block });
}

/* ========== 歌單操作 ========== */

function selectList(id) {
  state.current = id;
  filterText = '';
  $('#filter').value = '';
  saveState();
  render();
}

/** 歌單名稱不能重複：跨裝置同步和備份匯入都是用名稱認歌單 */
function nameTaken(name, except) {
  return state.playlists.some((p) => p.name === name && p !== except);
}

function createList(name) {
  if (nameTaken(name)) {
    say('已經有同名的歌單。');
    return;
  }
  const list = { id: crypto.randomUUID(), name, tracks: [] };
  state.playlists.push(list);
  selectList(list.id);
  queueSync(true);
}

/** @param {Playlist} list */
function deleteList(list) {
  if (!confirm(`刪除歌單「${list.name}」？裡面 ${list.tracks.length} 首歌會一起移除。`)) return;
  state.playlists = state.playlists.filter((p) => p !== list);
  if (state.current === list.id) state.current = state.playlists[0]?.id ?? null;
  savePlaylists();
  render();
}

function renameCurrentList(name) {
  const list = findList(state.current);
  if (!list || !name) return;
  if (nameTaken(name, list)) {
    say('已經有同名的歌單，名稱沒有改。');
    return;
  }
  list.name = name;
  savePlaylists();
  render();
}

/** @param {Playlist} list @param {Track} track */
function addTrack(list, track) {
  list.tracks.push(track);
  savePlaylists();
  render();
}

/** @param {Playlist} list @param {Track} track */
function removeTrack(list, track) {
  list.tracks = list.tracks.filter((t) => t !== track);
  savePlaylists();
  render();
}

/** 在同一個歌單裡把一首歌搬到另一首的前面或後面 */
function reorderTrack(list, vid, targetVid, after) {
  if (vid === targetVid) return;
  const from = list.tracks.findIndex((t) => t.id === vid);
  if (from < 0) return;
  const [track] = list.tracks.splice(from, 1);
  const to = list.tracks.findIndex((t) => t.id === targetVid) + (after ? 1 : 0);
  list.tracks.splice(to, 0, track);
  savePlaylists();
  render();
}

/** 把一首歌從一個歌單搬到另一個歌單的最後面 */
function moveTrack(fromId, vid, toId) {
  const from = findList(fromId);
  const to = findList(toId);
  const track = from?.tracks.find((t) => t.id === vid);
  if (!track || !to || from === to) return;
  if (to.tracks.some((t) => t.id === vid)) {
    say(`「${to.name}」裡已經有這首，沒有搬動。`);
    return;
  }
  from.tracks = from.tracks.filter((t) => t !== track);
  to.tracks.push(track);
  if (now?.listId === fromId && now.vid === vid) {
    // 正在播的歌被搬走，播放進度跟著它到新歌單
    now.listId = toId;
    state.last = { ...now };
  }
  savePlaylists();
  render();
  say(`已搬到「${to.name}」。`);
}

/* ========== 播放 ========== */

function play(listId, vid) {
  now = { listId, vid };
  resumed = false;
  state.last = { listId, vid }; // 記下來，下次開啟接著這首
  saveState();
  if (playerReady) player.loadVideoById(vid);
  render();
  revealPlaying();
}

/** 使用者自己點了某一首：隨機播放從這首重新洗牌 */
function playFrom(listId, vid) {
  shuffleOrder = null;
  play(listId, vid);
}

/** 從頭播目前這個歌單（隨機播放開著就從隨機一首開始） */
function playAll() {
  const list = findList(state.current);
  if (!list?.tracks.length) return;
  now = null;
  shuffleOrder = null;
  play(list.id, playOrder(list)[0]);
}

/**
 * 這個歌單現在該照什麼順序播。
 * @param {Playlist} list
 * @returns {string[]} 影片代碼
 */
function playOrder(list) {
  const ids = list.tracks.map((t) => t.id);
  if (!state.shuffle) return ids;

  const shuffled = new Set(shuffleOrder?.ids);
  const stale =
    shuffleOrder?.listId !== list.id || shuffled.size !== ids.length || !ids.every((id) => shuffled.has(id));
  if (stale) {
    // 還沒洗過牌，或歌單內容變了：洗一次（Fisher–Yates）
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    // 正在播的那首排第一，這一輪其他歌各播一次
    const playingAt = ids.indexOf(now?.vid);
    if (playingAt > 0) [ids[0], ids[playingAt]] = [ids[playingAt], ids[0]];
    shuffleOrder = { listId: list.id, ids };
  }
  return shuffleOrder.ids;
}

/** 往後（+1）或往前（-1）換一首 */
function step(delta) {
  const list = now && findList(now.listId);
  if (!list?.tracks.length) return;
  let ids = playOrder(list);
  let index = ids.indexOf(now.vid) + delta;
  const count = ids.length;
  if (state.shuffle && index >= count) {
    // 整輪播完重新洗牌，接著播新順序的第二首（第一首是剛播完的）
    shuffleOrder = null;
    ids = playOrder(list);
    index = 1;
  }
  // 照順序播時，最後一首之後繞回第一首
  play(list.id, ids[((index % count) + count) % count]);
}

function togglePlay() {
  if (!now) {
    playAll();
    return;
  }
  if (!playerReady) return;
  const s = player.getPlayerState();
  if (s === YT.PlayerState.PLAYING || s === YT.PlayerState.BUFFERING) player.pauseVideo();
  else player.playVideo();
}

/* ========== YouTube 播放器 ========== */

// 官方播放器的程式載完會呼叫這個函式（名稱是 YouTube 規定的）
window.onYouTubeIframeAPIReady = () => {
  player = new YT.Player('player', {
    playerVars: { playsinline: 1, rel: 0 },
    events: { onReady: onPlayerReady, onStateChange: onPlayerStateChange, onError: onPlayerError },
  });
};

function onPlayerReady() {
  playerReady = true;
  if (!now) return;
  if (resumed) player.cueVideoById(now.vid);
  else player.loadVideoById(now.vid);
}

function onPlayerStateChange(event) {
  isPlaying = event.data === YT.PlayerState.PLAYING || event.data === YT.PlayerState.BUFFERING;
  renderPlayState();
  updateWakeLock();
  if (event.data === YT.PlayerState.PLAYING) {
    errorStreak = 0;
    say('');
  }
  if (event.data === YT.PlayerState.ENDED) {
    if (state.repeat) {
      player.seekTo(0, true);
      player.playVideo();
    } else {
      step(1);
    }
  }
}

function onPlayerError() {
  const count = (now && findList(now.listId)?.tracks.length) || 0;
  say('這首無法在這裡播放（上傳者不開放嵌入或已下架），跳下一首。');
  // 整個歌單都壞時停下來，不無限跳
  if (++errorStreak < count) step(1);
}

/* ========== 找歌 ========== */

/** 貼連結時用 oEmbed 抓標題，不用金鑰也不扣搜尋額度 */
async function lookupVideo(id) {
  try {
    const watchUrl = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`);
    const response = await fetch(`https://www.youtube.com/oembed?format=json&url=${watchUrl}`);
    if (response.ok) {
      const info = await response.json();
      return { id, title: info.title, channel: info.author_name };
    }
  } catch {
    // 抓不到標題不影響加歌，下面用影片代碼頂著
  }
  return { id, title: id, channel: '' };
}

/**
 * 呼叫 YouTube Data API。失敗時把原因顯示出來並回傳 null。
 * @param {string} resource 例如 'search'、'playlistItems'
 * @param {Record<string, string>} params
 * @param {string} key
 */
async function youtubeApi(resource, params, key) {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${resource}`);
  url.search = new URLSearchParams(params);
  // 金鑰走標頭，不放在網址裡
  const response = await fetch(url, { headers: { 'X-Goog-Api-Key': key } });
  const body = await response.json();
  if (response.ok) return body;
  const reason = body.error?.errors?.[0]?.reason;
  const known = {
    quotaExceeded: '今天的搜尋額度用完了，台灣時間下午 4 點左右重算。貼連結加歌不受影響。',
    playlistNotFound: '讀不到這份播放清單。只有公開或「不公開（有連結就能看）」的讀得到，私人的不行。',
  };
  say(known[reason] ?? `搜尋失敗：${body.error?.message || response.status}`);
  return null;
}

/**
 * 把一份播放清單裡的歌全部列出來。每 50 首呼叫一次 API，最多列 PLAYLIST_MAX 首。
 * @returns {Promise<Track[]>}
 */
async function fetchPlaylist(listId, key) {
  const tracks = [];
  let pageToken = '';
  do {
    const body = await youtubeApi(
      'playlistItems',
      { part: 'snippet', maxResults: '50', playlistId: listId, ...(pageToken && { pageToken }) },
      key,
    );
    if (!body) return [];
    for (const { snippet } of body.items) {
      // 被刪掉或設成私人的影片沒有上傳者欄位，播不了，跳過
      if (!snippet.videoOwnerChannelTitle) continue;
      tracks.push({ id: snippet.resourceId.videoId, title: snippet.title, channel: snippet.videoOwnerChannelTitle });
    }
    pageToken = body.nextPageToken ?? '';
  } while (pageToken && tracks.length < PLAYLIST_MAX);
  if (pageToken) say(`這份播放清單太長，只列出前 ${tracks.length} 首。`);
  else say(tracks.length ? `這份播放清單有 ${tracks.length} 首。` : '這份播放清單裡沒有可以播的歌。');
  return tracks;
}

/** @returns {Promise<Track[]>} */
async function searchVideos(query) {
  const id = query.match(VIDEO_ID_IN_URL)?.[1];
  const listId = query.match(PLAYLIST_ID_IN_URL)?.[1];
  const key = localStorage.getItem(API_KEY_STORE);

  // 連結裡帶播放清單就整份列出來。RD 開頭是 YouTube 自動產生的合輯，API 查不到，當成單支影片
  if (listId && !listId.startsWith('RD')) {
    if (key) {
      const tracks = await fetchPlaylist(listId, key);
      if (tracks.length || !id) return tracks;
    } else {
      say('要整份播放清單得先設定金鑰（右上角「⋯」裡的金鑰設定）。單支影片的連結不用金鑰。');
      if (!id) return [];
    }
  }
  if (id) return [await lookupVideo(id)];

  if (!key) {
    say('還沒設定金鑰，按右上角「⋯」裡的金鑰設定。貼 YouTube 連結則不用金鑰。');
    return [];
  }
  const body = await youtubeApi(
    'search',
    { part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: '12', q: query },
    key,
  );
  if (!body) return [];
  if (!body.items.length) say('找不到結果。');
  return body.items.map((item) => ({
    id: item.id.videoId,
    title: decodeEntities(item.snippet.title),
    channel: decodeEntities(item.snippet.channelTitle),
  }));
}

/** 把搜尋結果一次全加進目前的歌單，已經在歌單裡的（和結果裡重複的）不重複加 */
function addAllResults(tracks) {
  const list = findList(state.current);
  if (!list) return say('先在左邊建一個歌單。');
  const have = new Set(list.tracks.map((t) => t.id));
  const fresh = tracks.filter((t) => !have.has(t.id) && have.add(t.id));
  list.tracks.push(...fresh);
  savePlaylists();
  render();
  for (const button of document.querySelectorAll('#results button')) {
    button.disabled = true;
    if (button.className === 'add') button.textContent = '已加入';
  }
  const skipped = tracks.length - fresh.length;
  say(`加了 ${fresh.length} 首到「${list.name}」${skipped ? `，另外 ${skipped} 首本來就有` : ''}。`);
}

/**
 * @param {Track[]} tracks
 * @param {boolean} [bulk] 多一顆「全部加入」（貼播放清單連結時用）
 */
function showResults(tracks, bulk = false) {
  const rows = tracks.map((track) =>
    el(
      'li',
      { className: 'row' },
      el('img', { src: thumb(track.id), alt: '', loading: 'lazy', width: 64, height: 36 }),
      trackText(track),
      el('button', {
        className: 'add',
        type: 'button',
        textContent: '加入',
        onclick: (event) => {
          const list = findList(state.current);
          if (!list) return say('先在左邊建一個歌單。');
          if (list.tracks.some((t) => t.id === track.id)) return say('這首已經在歌單裡。');
          addTrack(list, track);
          event.target.textContent = '已加入';
          event.target.disabled = true;
          say('');
        },
      }),
    ),
  );
  if (bulk) {
    const all = el('button', {
      className: 'pri all',
      type: 'button',
      textContent: `全部加入（${tracks.length} 首）`,
      onclick: () => addAllResults(tracks),
    });
    rows.unshift(el('li', { className: 'row' }, all));
  }
  $('#results').replaceChildren(...rows);
}

/* ========== 拖曳（調整順序、搬到別的歌單） ========== */

const inLowerHalf = (event) => {
  const box = event.currentTarget.getBoundingClientRect();
  return event.clientY > box.top + box.height / 2;
};

function endDrag() {
  drag = null;
  document.body.classList.remove('dragging');
  for (const node of document.querySelectorAll('.drop-before, .drop-after, .drop-into')) {
    node.classList.remove('drop-before', 'drop-after', 'drop-into');
  }
}

/** 歌曲列：可以被拖，也可以當放下的位置 */
function trackDragProps(list, track) {
  return {
    ondragstart: (event) => {
      drag = { listId: list.id, vid: track.id };
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', track.title);
      // 等下一拍再加：在這裡馬上改樣式，瀏覽器會取消這次拖曳
      setTimeout(() => document.body.classList.add('dragging'));
    },
    ondragend: endDrag,
    ondragover: (event) => {
      // 找歌篩選中看到的不是完整順序，這時不給排
      if (!drag || filterText) return;
      event.preventDefault();
      const after = inLowerHalf(event);
      event.currentTarget.classList.toggle('drop-before', !after);
      event.currentTarget.classList.toggle('drop-after', after);
    },
    ondragleave: (event) => event.currentTarget.classList.remove('drop-before', 'drop-after'),
    ondrop: (event) => {
      event.preventDefault();
      const dropped = drag;
      const after = inLowerHalf(event);
      endDrag();
      if (dropped) reorderTrack(list, dropped.vid, track.id, after);
    },
  };
}

/** 歌單列：把歌拖上來就搬進這個歌單 */
function listDropProps(list) {
  return {
    ondragover: (event) => {
      if (!drag || drag.listId === list.id) return;
      event.preventDefault();
      event.currentTarget.classList.add('drop-into');
    },
    ondragleave: (event) => event.currentTarget.classList.remove('drop-into'),
    ondrop: (event) => {
      event.preventDefault();
      const dropped = drag;
      endDrag();
      if (dropped) moveTrack(dropped.listId, dropped.vid, list.id);
    },
  };
}

/* ========== 備份 ========== */

/** 把所有歌單存成一個檔下載。金鑰不放進備份。 */
function exportBackup() {
  if (!state.playlists.length) {
    say('還沒有歌單可以備份。');
    return;
  }
  const backup = {
    app: 'music-box',
    version: 1,
    exported: new Date().toISOString(),
    playlists: state.playlists.map(({ name, tracks }) => ({ name, tracks })),
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 1)], { type: 'application/json' }));
  const today = new Date().toLocaleDateString('sv'); // 瑞典格式剛好是 2026-11-29
  el('a', { href: url, download: `music-box-backup-${today}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  say('備份檔已下載，在瀏覽器的下載資料夾裡。');
}

/**
 * 把一批歌單合併進 target：同名歌單補上缺的歌，沒有的歌單新建，不會刪掉 target 原有的內容。
 * 來源可能是外來資料（備份檔、別台裝置），每個欄位都檢查過才收。
 * @param {Playlist[]} target 會被直接修改
 * @param {unknown[]} sourceLists
 * @returns {{newLists: number, newTracks: number}}
 */
function mergeLists(target, sourceLists) {
  let newLists = 0;
  let newTracks = 0;
  for (const source of sourceLists) {
    const name = typeof source?.name === 'string' ? source.name.trim().slice(0, NAME_MAX) : '';
    if (!name || !Array.isArray(source.tracks)) continue;

    let list = target.find((p) => p.name === name);
    if (!list) {
      // 來源帶著代碼就沿用（跨裝置時同一個歌單要是同一個代碼），沒有或撞號才發新的
      const idFree = typeof source.id === 'string' && source.id && !target.some((p) => p.id === source.id);
      list = { id: idFree ? source.id : crypto.randomUUID(), name, tracks: [] };
      target.push(list);
      newLists++;
    }
    const have = new Set(list.tracks.map((t) => t.id));
    for (const track of source.tracks) {
      if (typeof track?.id !== 'string' || !VIDEO_ID.test(track.id) || have.has(track.id)) continue;
      have.add(track.id);
      list.tracks.push({
        id: track.id,
        title: typeof track.title === 'string' ? track.title.slice(0, 300) : track.id,
        channel: typeof track.channel === 'string' ? track.channel.slice(0, 200) : '',
      });
      newTracks++;
    }
  }
  return { newLists, newTracks };
}

/**
 * 讀進備份檔，合併到現有歌單。也收匯入工具產生的格式（最外層直接是陣列）。
 * @param {File} file
 */
async function importBackup(file) {
  if (file.size > IMPORT_MAX_BYTES) {
    say('這個檔案太大，不像歌單備份。');
    return;
  }
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    say('讀不出這個檔案的內容，它不是歌單備份。');
    return;
  }
  const lists = Array.isArray(data) ? data : data?.playlists;
  if (!Array.isArray(lists)) {
    say('這個檔案不是歌單備份。');
    return;
  }

  const { newLists, newTracks } = mergeLists(state.playlists, lists);
  state.current ??= state.playlists[0]?.id ?? null;
  savePlaylists();
  render();
  say(`匯入完成：新建 ${newLists} 個歌單、加入 ${newTracks} 首歌。`);
}

/* ========== 睡眠定時 ========== */

function setSleep(minutes) {
  sleepAt = minutes ? Date.now() + minutes * 60_000 : 0;
  tickSleep();
}

/** 每隔一小段時間檢查一次：時間到就暫停，沒到就更新右上角的剩餘時間 */
function tickSleep() {
  if (sleepAt && Date.now() >= sleepAt) {
    sleepAt = 0;
    $('#sleep').value = '0';
    if (playerReady) player.pauseVideo();
    say('睡眠定時到了，已暫停播放。');
  }
  $('#sleepInfo').textContent = sleepAt ? `${Math.ceil((sleepAt - Date.now()) / 60_000)} 分鐘後停止` : '';
}

/* ========== 跨裝置同步 ========== */
// 歌單除了存在這台的瀏覽器，另外存一份在電腦上（serve.pyw），手機和電腦才看得到同一份。
// 那份存檔有版本號：送出修改時帶著「我上次看到的版本號」，對不上代表別台裝置先改過，
// 這時不覆蓋對方，改成載入對方的版本。

/** @returns {?number} 這台裝置上次跟電腦對齊時的版本號；null 是從沒同步過 */
function syncRev() {
  const saved = localStorage.getItem(SYNC_REV_STORE);
  return saved === null ? null : Number(saved);
}

/** 把歌單整理成標準樣子（只留認得的欄位），用來比對兩邊是否相同，也是送給電腦的內容 */
function canonical(lists) {
  const out = [];
  mergeLists(out, lists);
  return out;
}

async function fetchShared() {
  const response = await fetch(SYNC_URL, { cache: 'no-store' });
  if (!response.ok) throw new Error(`讀不到共用歌單（${response.status}）`);
  const body = await response.json();
  syncSeen = true;
  return { rev: body.rev, playlists: canonical(body.playlists) };
}

/** @returns {Promise<boolean>} false 代表版本號對不上（別台裝置先改過），什麼都沒寫入 */
async function pushShared(baseRev) {
  const response = await fetch(SYNC_URL, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'If-Match': String(baseRev) },
    body: JSON.stringify(canonical(state.playlists)),
  });
  if (response.status === 409) return false;
  if (!response.ok) throw new Error(`共用歌單存不進去（${response.status}）`);
  const { rev } = await response.json();
  localStorage.setItem(SYNC_REV_STORE, String(rev));
  unsynced = false;
  return true;
}

/** 這台的歌單整份換成電腦上的版本 */
function adoptShared(shared) {
  state.playlists = shared.playlists;
  if (!findList(state.current)) state.current = state.playlists[0]?.id ?? null;
  localStorage.setItem(SYNC_REV_STORE, String(shared.rev));
  unsynced = false;
  saveState();
  render();
}

/** @param {boolean} afterEdit 這次同步是不是因為使用者剛改了歌單 */
async function syncNow(afterEdit) {
  try {
    const rev = syncRev();
    if (afterEdit && rev !== null && (await pushShared(rev))) return;

    const shared = await fetchShared();
    const sharedJson = JSON.stringify(shared.playlists);
    if (rev === null || shared.rev < rev) {
      // 這台第一次同步，或電腦上的版本號比這台記得的還小（版本號只會增加，變小代表存檔被刪掉或重置過）：
      // 兩邊合併再送回去，誰的歌都不丟
      const mine = state.playlists;
      state.playlists = shared.playlists;
      mergeLists(state.playlists, mine);
      if (!findList(state.current)) state.current = state.playlists[0]?.id ?? null;
      saveState();
      render();
      if (JSON.stringify(state.playlists) === sharedJson) localStorage.setItem(SYNC_REV_STORE, String(shared.rev));
      else await pushShared(shared.rev);
      // 合併只會補歌不會刪歌，所以剛才如果是刪除或搬動，可能被合併回原樣
      if (afterEdit && rev !== null)
        say('電腦上的歌單存檔被重置過，已和這台的合併。剛才的修改如果沒生效，請再做一次。');
    } else if (shared.rev !== rev) {
      // 別台裝置改過：以電腦上的為準
      const lostEdit = afterEdit || unsynced;
      adoptShared(shared);
      if (lostEdit) say('另一台裝置剛改過歌單，已換成最新版。這台剛才的修改沒有存進去，請再做一次。');
    } else if (JSON.stringify(canonical(state.playlists)) !== sharedJson) {
      // 版本號一樣但內容不同：這台有還沒送出去的修改，補送
      await pushShared(rev);
    }
  } catch {
    if (!afterEdit) return;
    unsynced = true;
    // 伺服器從來沒回應過同步（例如還是舊版）就不吵使用者
    if (syncSeen) say('歌單暫時沒同步到電腦，連上後會自動補送。');
  }
}

/** 排隊同步，一次只跑一個，版本號才不會互相踩到 */
function queueSync(afterEdit = false) {
  syncQueue = syncQueue.then(() => syncNow(afterEdit));
  return syncQueue;
}

/* ========== 螢幕常亮 ========== */
// 手機螢幕一關，瀏覽器就會把 YouTube 播放器停下來，所以播放中請系統先別關螢幕。
// 瀏覽器只在加密連線（https）或 localhost 才提供這個功能。

const canKeepAwake = 'wakeLock' in navigator;

/** 這台裝置播放時要不要保持螢幕亮著：沒設定過的話，觸控裝置預設開、電腦預設關 */
function keepAwake() {
  return state.keepAwake ?? matchMedia('(pointer: coarse)').matches;
}

function updateWakeLock() {
  if (!canKeepAwake) return;
  clearTimeout(wakeReleaseTimer);
  const allowed = keepAwake() && !document.hidden;
  if (allowed && isPlaying) {
    if (!wakeLock) requestWakeLock();
  } else if (wakeLock) {
    // 換歌的空檔播放器會短暫回報「沒在播」。這時就放掉的話，手機可能馬上關螢幕、音樂跟著停，
    // 所以等一下，確定真的停了才放。選項被關掉或頁面被切走則立刻放。
    wakeReleaseTimer = setTimeout(releaseWakeLock, allowed ? WAKE_RELEASE_MS : 0);
  }
}

function requestWakeLock() {
  const request = navigator.wakeLock.request('screen').then(
    (lock) => {
      // 切到別的分頁或 app 時系統會自己收回；記下來，回到這頁才會重新要
      lock.addEventListener('release', () => {
        if (wakeLock === request) wakeLock = null;
      });
      return lock;
    },
    () => {
      // 省電模式等情況系統會拒絕，照常播放
      if (wakeLock === request) wakeLock = null;
      return null;
    },
  );
  wakeLock = request;
}

function releaseWakeLock() {
  if (!wakeLock || (isPlaying && keepAwake() && !document.hidden)) return;
  const request = wakeLock;
  wakeLock = null;
  request.then((lock) => lock?.release());
}

/* ========== 視窗配色 ==========
   安裝成 App 後，右上角視窗按鈕那一塊（沒收標題列時是整條標題列）由瀏覽器照 theme-color 塗成單一顏色。
   背景會跟著封面變色，所以把背景那幾層在小畫布上照樣疊一次，取那一塊的平均色交給瀏覽器。 */

/**
 * @param {string} videoId
 * @returns {Promise<?HTMLImageElement>} 可以讀像素的封面；載不到就是 null
 */
function loadCover(videoId) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = thumb(videoId);
  });
}

/** @param {?HTMLCanvasElement} live 即時背景的畫布；有給就照它算，沒給照目前這首的封面算 */
async function syncWindowTint(live = null) {
  const overlay = navigator.windowControlsOverlay;
  const bar = overlay?.visible ? overlay.getTitlebarAreaRect() : null;
  const w = innerWidth;
  const h = innerHeight;
  // 要對色的那一塊：收了標題列就是視窗按鈕佔的右上角，否則取整條頂邊
  const left = bar ? bar.x + bar.width : 0;
  const stripH = bar?.height || 32;
  const track = playingTrack();
  if (w - left < 1) return;
  let cover = live;
  if (!live) {
    // 即時背景在跑的時候由它負責，這裡不插手
    const key = `${track?.id ?? ''}|${w}x${h}|${left}`;
    if (liveAt || key === tintKey) return;
    tintKey = key;
    cover = track ? await loadCover(track.id) : null;
    if (liveAt || key !== tintKey) return; // 等封面的時候又換歌、改了視窗大小，或即時背景開始了
  }

  const k = 1 / TINT_SCALE;
  const ctx = new OffscreenCanvas(Math.ceil(w * k), Math.ceil(h * k)).getContext('2d', { willReadFrequently: true });
  if (!('filter' in ctx)) return; // 這個瀏覽器的畫布不會模糊，算出來的顏色不對，維持預設色
  ctx.fillStyle = AMBIENT_BASE;
  ctx.fillRect(0, 0, w * k, h * k);
  const vmax = Math.max(w, h) * k;
  for (const [cx, cy, radius, rgb] of AMBIENT_GLOWS) {
    const glow = ctx.createRadialGradient(cx * w * k, cy * h * k, 0, cx * w * k, cy * h * k, radius * vmax);
    glow.addColorStop(0, `rgb(${rgb})`);
    glow.addColorStop(0.6, `rgba(${rgb},0)`);
    glow.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w * k, h * k);
  }
  if (cover) {
    // 跟 #art 一樣：比視窗大一圈、封面等比填滿置中，再套同一組濾鏡（模糊半徑跟著畫布縮小）
    const boxW = w * (1 + ART_OVERSCAN * 2);
    const boxH = h * (1 + ART_OVERSCAN * 2);
    const coverW = cover.naturalWidth ?? cover.width;
    const coverH = cover.naturalHeight ?? cover.height;
    const fit = Math.max(boxW / coverW, boxH / coverH);
    const srcW = boxW / fit;
    const srcH = boxH / fit;
    ctx.globalAlpha = ART_OPACITY;
    ctx.filter = getComputedStyle($('#art')).filter.replace(/blur\(([\d.]+)px\)/, (_, px) => `blur(${px * k}px)`);
    ctx.drawImage(
      cover,
      (coverW - srcW) / 2,
      (coverH - srcH) / 2,
      srcW,
      srcH,
      -ART_OVERSCAN * w * k,
      -ART_OVERSCAN * h * k,
      boxW * k,
      boxH * k,
    );
  }
  const x0 = Math.floor(left * k);
  const { data } = ctx.getImageData(x0, 0, Math.max(1, Math.ceil(w * k) - x0), Math.max(1, Math.round(stripH * k)));
  const sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += data[i + c];
  const hex = sum
    .map((v) =>
      Math.round(v / (data.length / 4))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
  $('meta[name="theme-color"]').content = `#${hex}`;
  // 樣式那邊會在視窗按鈕周圍鋪一片同色再淡出（見 style.css 的 #amb::after），需要顏色和那一塊的大小
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty('--tint', `#${hex}`);
  rootStyle.setProperty('--wco-w', `${w - left}px`);
  rootStyle.setProperty('--wco-h', `${stripH}px`);
}

function queueWindowTint() {
  clearTimeout(tintTimer);
  tintTimer = setTimeout(syncWindowTint, TINT_DEBOUNCE_MS);
}

/** 視窗收掉標題列、只剩右上角視窗按鈕時，在 <html> 掛 .wco：樣式靠它把頂列變成拖曳把手並讓出按鈕的位置 */
function syncOverlayMode() {
  document.documentElement.classList.toggle('wco', Boolean(navigator.windowControlsOverlay?.visible));
  queueWindowTint();
}

/* ========== 即時背景 ==========
   YouTube 的畫面在它自己的框裡，這一頁讀不到。瀏覽器裝了 ambient-extension 資料夾裡的小擴充功能時，
   它會在播放器的框裡把畫面縮成幾十個色塊傳出來；這裡收到就畫到背景上，顏色就即時跟著影片走。
   沒裝（例如手機）什麼都不會收到，背景照舊用封面。 */

/** @param {boolean} on */
function setLive(on) {
  $('#live').style.opacity = on ? String(ART_OPACITY) : '0';
  if (!on) {
    liveAt = 0;
    tintKey = '';
  }
  renderNow();
}

/** @param {MessageEvent} event */
function onLiveFrame(event) {
  const frame = event.data?.musicBoxAmbient;
  // 只收自己那個播放器的框傳來的；格式不對的一律丟掉
  if (!frame || event.origin !== LIVE_ORIGIN || event.source !== player?.getIframe?.().contentWindow) return;
  const { w, h, rgba } = frame;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w * h > LIVE_MAX_CELLS) return;
  if (!(rgba instanceof ArrayBuffer) || rgba.byteLength !== w * h * 4) return;

  const canvas = $('#live');
  const fresh = !liveAt || canvas.width !== w || canvas.height !== h;
  if (fresh) {
    canvas.width = w;
    canvas.height = h;
    liveFrame = new OffscreenCanvas(w, h);
  }
  liveFrame.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0);
  // 新畫面只疊上去一部分，顏色是滑過去的，不會一格一格跳
  const ctx = canvas.getContext('2d');
  ctx.globalAlpha = fresh ? 1 : LIVE_BLEND;
  ctx.drawImage(liveFrame, 0, 0);

  const started = !liveAt;
  liveAt = performance.now();
  if (started) {
    setLive(true);
    localStorage.setItem(AMBIENT_SEEN_STORE, '1');
    $('#ambBtn').hidden = true;
  }
  if (liveAt - liveTintAt > LIVE_TINT_MS) {
    liveTintAt = liveAt;
    syncWindowTint(canvas);
  }
}

function checkLiveStale() {
  if (liveAt && performance.now() - liveAt > LIVE_STALE_MS) setLive(false);
}

/* ========== 歌詞 ==========
   用歌名和歌手名去 LRCLIB（社群維護的公開歌詞庫，不用金鑰）查歌詞；有帶時間軸的就跟著播放進度一句一句亮。
   每播一首歌會把歌名和歌手名傳給 lrclib.net；選單的「顯示歌詞」關掉就不查。 */

function lyricsOn() {
  return state.lyrics ?? true;
}

/**
 * YouTube 的標題常帶「(Official Video)」「(feat. X)」這類附註，歌詞庫的歌名沒有，查之前拿掉。
 * @param {string} title
 * @returns {string}
 */
function cleanTitle(title) {
  return (
    title
      .replace(/\s*[([（【［][^)\]）】］]*[)\]）】］]/g, '')
      // 結尾的版本註記，像「 - Dark Version」「 - 2011 Remaster」「 - Live」
      .replace(/\s+-\s+[^-]*\b(version|remaster(ed)?|edit|mix|live|acoustic|demo)\b[^-]*$/i, '')
      .trim() || title
  );
}

/**
 * 頻道名當歌手名用：拿掉「- Topic」「VEVO」，多位歌手只取第一位。
 * @param {string} channel
 * @returns {string}
 */
function cleanArtist(channel) {
  return channel
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .split(/\s*[,，、]\s*/)[0]
    .trim();
}

/**
 * @param {string} lrc 帶時間軸的歌詞，每行像「[01:23.45] 歌詞」
 * @returns {LyricLine[]}
 */
function parseLrc(lrc) {
  const lines = [];
  for (const raw of lrc.split('\n')) {
    const text = raw.replace(LRC_STAMP, '').trim();
    for (const [, min, sec] of raw.matchAll(LRC_STAMP)) lines.push({ t: Number(min) * 60 + Number(sec), text });
  }
  return lines.sort((a, b) => a.t - b.t);
}

/**
 * @param {Record<string, string>} params
 * @param {boolean} [retry] 連不上或被限流時要不要等一下再試一次
 * @returns {Promise<object[]>} 歌詞庫查到的幾筆
 */
async function searchLyrics(params, retry = true) {
  const res = await fetch(`${LYRICS_API}?${new URLSearchParams(params)}`).catch(() => null);
  if (!res?.ok) {
    if (!retry) throw new Error(`lyrics ${res?.status ?? 'offline'}`);
    await new Promise((resolve) => setTimeout(resolve, LYRICS_RETRY_MS));
    return searchLyrics(params, false);
  }
  const list = await res.json();
  return Array.isArray(list) ? list : [];
}

/**
 * 從查到的幾筆裡挑一筆：先要有時間軸的，再挑長度最接近這支影片的。
 * @param {object[]} list
 * @param {number} duration 影片長度（秒）；還不知道就給 0
 * @returns {?Lyrics}
 */
function pickLyrics(list, duration) {
  const having = (field) => list.filter((item) => typeof item?.[field] === 'string' && item[field].trim());
  const synced = having('syncedLyrics');
  const pool = synced.length ? synced : having('plainLyrics');
  if (!pool.length) return null;
  if (duration > 0) pool.sort((a, b) => Math.abs(a.duration - duration) - Math.abs(b.duration - duration));
  const [best] = pool;
  if (synced.length) return { synced: true, lines: parseLrc(best.syncedLyrics) };
  return { synced: false, lines: best.plainLyrics.split('\n').map((text) => ({ t: 0, text: text.trim() })) };
}

/**
 * @param {Track} track
 * @returns {Promise<?Lyrics>} 歌詞庫沒有這首是 null；連不上歌詞庫會丟出錯誤
 */
async function findLyrics(track) {
  const artist = cleanArtist(track.channel ?? '');
  let list = await searchLyrics({ track_name: cleanTitle(track.title), ...(artist && { artist_name: artist }) });
  // 拿掉附註後查不到，再用原本的標題整句找一次
  if (!list.length) list = await searchLyrics({ q: `${track.title} ${artist}`.trim() });
  return pickLyrics(list, (playerReady && player.getDuration?.()) || 0);
}

/** @param {Track} track */
async function loadLyrics(track) {
  lyricsFor = track.id;
  lyrics = null;
  renderLyrics('歌詞查詢中…');
  try {
    const found = await findLyrics(track);
    if (lyricsFor !== track.id) return; // 查的時候已經換歌
    lyrics = found;
    renderLyrics('找不到這首歌的歌詞（純音樂不會有）');
  } catch {
    if (lyricsFor === track.id) renderLyrics('現在連不上歌詞庫');
  }
}

/** 換歌或開關歌詞時叫這個：需要就去查，不需要就收起來 */
function syncLyrics() {
  const track = playingTrack();
  if (lyricsOn() && track) {
    if (track.id !== lyricsFor) loadLyrics(track);
    return;
  }
  lyricsFor = '';
  lyrics = null;
  renderLyrics();
}

/** @param {string} note 沒有歌詞時顯示的那句話 */
function renderLyrics(note = '') {
  const box = $('#lyrics');
  const bar = $('#lyricsBar');
  lyricsLine = -1;
  setLyricsAlign(false);
  box.hidden = !lyricsOn() || !playingTrack();
  bar.hidden = box.hidden || !lyrics;
  if (box.hidden) return;
  box.classList.toggle('plain', !lyrics?.synced);
  bar.classList.toggle('plain', !lyrics?.synced);
  if (lyrics) box.replaceChildren(...lyrics.lines.map((line) => el('p', { textContent: line.text || '♪' })));
  else box.replaceChildren(el('p', { className: 'note', textContent: note }));
  box.scrollTop = 0;
  renderLyricsOffset();
  tickLyrics();
}

/** @returns {number} 這首歌的歌詞要比影片時間快幾秒（負的是慢） */
function lyricsOffset() {
  return state.lyricOffsets?.[lyricsFor] ?? 0;
}

/** @param {number} seconds */
function setLyricsOffset(seconds) {
  const offsets = (state.lyricOffsets ??= {});
  const rounded = Math.round(seconds * 10) / 10;
  if (rounded) offsets[lyricsFor] = rounded;
  else delete offsets[lyricsFor];
  saveState();
  renderLyricsOffset();
  tickLyrics();
}

function renderLyricsOffset() {
  const offset = lyricsOffset();
  $('#lyricsReset').textContent = `歌詞時間 ${offset > 0 ? '+' : ''}${offset} 秒`;
}

/** @param {boolean} on 「對時」模式：下一次點歌詞是把那一句對到現在，不是跳過去 */
function setLyricsAlign(on) {
  $('#lyricsAlign').ariaPressed = String(on);
  $('#lyricsAlign').classList.toggle('pri', on);
}

/** 定時叫：看現在唱到哪一句，把那一句亮起來並捲到中間 */
function tickLyrics() {
  if (!lyrics?.synced || !playerReady) return;
  const at = (player.getCurrentTime?.() ?? 0) + lyricsOffset();
  let index = lyrics.lines.length - 1;
  while (index >= 0 && lyrics.lines[index].t > at) index -= 1;
  if (index === lyricsLine) return;
  const box = $('#lyrics');
  box.children[lyricsLine]?.classList.remove('on');
  lyricsLine = index;
  const line = box.children[index];
  if (!line) return;
  line.classList.add('on');
  box.scrollTo({ top: line.offsetTop - (box.clientHeight - line.clientHeight) / 2, behavior: 'smooth' });
}

/** @param {MouseEvent} event 點了歌詞裡的某一句 */
function onLyricsClick(event) {
  const index = [...$('#lyrics').children].indexOf(event.target);
  if (index < 0 || !lyrics?.synced || !playerReady) return;
  const { t } = lyrics.lines[index];
  if ($('#lyricsAlign').ariaPressed === 'true') {
    setLyricsAlign(false);
    setLyricsOffset(t - (player.getCurrentTime?.() ?? 0));
  } else {
    player.seekTo(Math.max(0, t - lyricsOffset()), true);
  }
}

/* ========== 版面調整 ==========
   寬視窗時可以自己排：欄與欄中間的空隙拖了調左欄、右欄的寬度（中欄吃剩下的）；
   面板頂端的把手拖到另一個面板上，兩個交換位置。只記在這台裝置。 */

/**
 * @typedef {{lists?: number, side?: number, order?: string[]}} Layout
 * lists、side 是左欄與右欄的寬度（px），沒調過就沒有值；order 是四個格子各放哪個面板
 */

/** @returns {Layout} 這台裝置存下來的版面 */
function loadLayout() {
  localStorage.removeItem(LAYOUT_STORE_OLD);
  try {
    const saved = JSON.parse(localStorage.getItem(LAYOUT_STORE));
    if (saved && typeof saved === 'object') return saved;
  } catch {
    // 存壞了就當作沒調過
  }
  return {};
}

/**
 * @param {Layout} layout
 * @returns {string[]} 四個格子各放哪個面板；存的資料不完整就用預設排法
 */
function panelOrder(layout) {
  const order = layout.order;
  const complete =
    Array.isArray(order) && order.length === SLOTS.length && DEFAULT_ORDER.every((name) => order.includes(name));
  return complete ? order : DEFAULT_ORDER;
}

/** @param {Layout} layout */
function applyLayout(layout) {
  for (const col of ['lists', 'side']) {
    const px = Number(layout[col]);
    if (px > 0) $('main').style.setProperty(`--col-${col}`, `${Math.round(px)}px`);
    else $('main').style.removeProperty(`--col-${col}`);
  }
  const order = panelOrder(layout);
  order.forEach((name, i) => {
    $(`#${name}Panel`).dataset.slot = SLOTS[i];
  });
  // 左欄上下兩格怎麼分高度：播放器的高度跟著畫面走，其他面板吃剩下的；兩格都不是播放器就上面四成、下面六成
  const [top, bottom] = order;
  const rows =
    top === 'player'
      ? 'auto minmax(0, 1fr)'
      : bottom === 'player'
        ? 'minmax(0, 1fr) auto'
        : 'minmax(0, 2fr) minmax(0, 3fr)';
  $('main').style.setProperty('--rows', rows);
}

/**
 * 拖把手的期間讓 YouTube 的框暫時不接滑鼠（見 style.css 的 .layout-drag）：
 * 滑鼠一經過影片，移動和放開的事件會被那個框吃掉，拖到一半就卡住。
 * @param {boolean} on
 */
function setLayoutDrag(on) {
  document.body.classList.toggle('layout-drag', on);
}

/**
 * 欄與欄中間的把手：拖它調整左欄、右欄的寬度。
 * @param {Layout} layout
 * @param {() => void} save
 */
function bindSplitters(layout, save) {
  for (const handle of document.querySelectorAll('.split')) {
    const col = handle.dataset.col;
    // 量寬度要量「現在排在那一欄」的面板（面板可以換位置）
    const columnWidth = () =>
      $(`main > section[data-slot="${col === 'lists' ? 'a' : 'd'}"]`).getBoundingClientRect().width;
    // 右邊那欄的把手在它左側，往左拖是變寬
    const sign = col === 'lists' ? 1 : -1;
    const resize = (px) => {
      layout[col] = Math.max(1, px);
      applyLayout(layout);
      // 記實際排出來的寬度：拖過頭會被樣式的上下限擋住，存擋住之後的值
      layout[col] = Math.round(columnWidth());
    };
    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      handle.classList.add('dragging');
      setLayoutDrag(true);
      const startX = event.clientX;
      const startWidth = columnWidth();
      const onMove = (e) => resize(startWidth + sign * (e.clientX - startX));
      handle.addEventListener('pointermove', onMove);
      handle.addEventListener(
        'lostpointercapture',
        () => {
          handle.removeEventListener('pointermove', onMove);
          handle.classList.remove('dragging');
          setLayoutDrag(false);
          save();
        },
        { once: true },
      );
    });
    handle.addEventListener('dblclick', () => {
      delete layout[col];
      applyLayout(layout);
      save();
    });
    handle.addEventListener('keydown', (event) => {
      const dir = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!dir) return;
      event.preventDefault();
      resize(columnWidth() + sign * dir * LAYOUT_KEY_STEP);
      save();
    });
  }
}

/**
 * 面板頂端的把手：按住拖到另一個面板上放開，兩個面板交換位置。
 * @param {Layout} layout
 * @param {() => void} save
 */
function bindGrips(layout, save) {
  const nameOf = (panel) => panel.id.replace('Panel', '');
  for (const grip of document.querySelectorAll('.grip')) {
    const from = grip.closest('section');
    grip.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      grip.setPointerCapture(event.pointerId);
      from.classList.add('swap-from');
      setLayoutDrag(true);
      let target = null;
      const onMove = (e) => {
        const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('main > section');
        const next = over && over !== from ? over : null;
        if (next === target) return;
        target?.classList.remove('swap-to');
        target = next;
        target?.classList.add('swap-to');
      };
      grip.addEventListener('pointermove', onMove);
      grip.addEventListener(
        'lostpointercapture',
        () => {
          grip.removeEventListener('pointermove', onMove);
          from.classList.remove('swap-from');
          setLayoutDrag(false);
          target?.classList.remove('swap-to');
          if (!target) return;
          const order = [...panelOrder(layout)];
          const i = order.indexOf(nameOf(from));
          const j = order.indexOf(nameOf(target));
          [order[i], order[j]] = [order[j], order[i]];
          layout.order = order;
          applyLayout(layout);
          save();
        },
        { once: true },
      );
    });
  }
}

function bindLayout() {
  const layout = loadLayout();
  const save = () => localStorage.setItem(LAYOUT_STORE, JSON.stringify(layout));
  applyLayout(layout);
  bindSplitters(layout, save);
  bindGrips(layout, save);
  $('#layoutResetBtn').onclick = () => {
    $('#menu').hidePopover();
    for (const key of Object.keys(layout)) delete layout[key];
    applyLayout(layout);
    save();
  };
}

/* ========== iPod 模式 ==========
   視窗窄的時候整頁變成一台 iPod（外觀在 style.css）。螢幕上面固定是 MV，下面一次顯示一頁，頁面就是原本那幾個面板，
   裡面的按鈕照舊能直接點；這一段只管「現在看哪一頁」和點按輪。 */

const ipodMedia = matchMedia(IPOD_MEDIA);

function ipodShow() {
  const page = ipodPath.at(-1);
  $('main').dataset.ipod = page;
  $('main').dataset.title = IPOD_PAGES[page].title || $('#listName').textContent;
  ipodMove(0);
}

/** 進到某一頁；那一頁已經在路徑上就退回去，不重複疊 */
function ipodGo(page) {
  const at = ipodPath.indexOf(page);
  ipodPath = at < 0 ? [...ipodPath, page] : ipodPath.slice(0, at + 1);
  ipodShow();
}

function ipodBack() {
  if (ipodPath.length > 1) ipodPath.pop();
  ipodShow();
}

/**
 * 「播放中」那一頁：照實際會播的順序（隨機播放就是洗過的那一輪）列出上一首、正在播的、下一首。
 * 點上一首、下一首就是換歌，點正在播的那首是播放或暫停。
 */
function renderQueue() {
  const list = now && findList(now.listId);
  const ids = list ? playOrder(list) : [];
  const at = ids.indexOf(now?.vid);
  const last = ids.length - 1;
  const row = (label, vid, delta) => {
    const track = list.tracks.find((t) => t.id === vid);
    return el(
      'li',
      { className: 'row' + (delta ? '' : ' on') },
      el(
        'button',
        { className: 'main', type: 'button', onclick: () => (delta ? step(delta) : togglePlay()) },
        el('img', { src: thumb(vid), alt: '', width: 64, height: 36 }),
        trackText(track),
      ),
      el('span', { className: 'c', textContent: label }),
    );
  };
  const rows = [];
  if (at < 0) rows.push(emptyRow('還沒播放，按 MENU 到歌單選一首。'));
  else {
    if (last > 0) rows.push(row('上一首', ids[at ? at - 1 : last], -1));
    rows.push(row('播放中', ids[at], 0));
    // 隨機播放整輪的最後一首之後會重新洗牌，下一首是哪首要到時候才知道
    if (last > 0 && !(state.shuffle && at === last)) rows.push(row('下一首', ids[at < last ? at + 1 : 0], 1));
  }
  $('#queue').replaceChildren(...rows);
  if (ipodPath.at(-1) === 'queue') ipodMove(0);
}

/**
 * 點按輪轉了 delta 格：反白往下（正）或往上（負）移；「歌詞」那頁沒有清單，改成調音量。
 * 清單重畫之後反白會不見，這時先落在正在播的那首（或目前的歌單）上，沒有就第一列。
 */
function ipodMove(delta) {
  const { rows: selector } = IPOD_PAGES[ipodPath.at(-1)];
  if (!selector) {
    if (delta) ipodVolume(delta);
    return;
  }
  const rows = [...document.querySelectorAll(selector)];
  const at = rows.findIndex((row) => row.classList.contains('sel'));
  const to =
    at < 0
      ? Math.max(
          0,
          rows.findIndex((row) => row.classList.contains('on')),
        )
      : Math.min(rows.length - 1, Math.max(0, at + delta));
  rows[at]?.classList.remove('sel');
  rows[to]?.classList.add('sel');
  rows[to]?.scrollIntoView({ block: 'nearest' });
}

/** 音量顯示在標題列上，停手一下子就換回頁名。iPhone 的網頁不能調音量，那裡轉了沒有作用 */
function ipodVolume(delta) {
  if (!playerReady) return;
  const volume = Math.min(100, Math.max(0, player.getVolume() + delta * IPOD_VOLUME_STEP));
  player.unMute();
  player.setVolume(volume);
  $('main').dataset.title = `音量 ${volume}`;
  clearTimeout(ipodTitleTimer);
  ipodTitleTimer = setTimeout(ipodShow, 1200);
}

/** 中間那顆鍵：按下反白那一列的第一顆按鈕（進歌單、播這首、加入）；「歌詞」那頁是播放或暫停 */
function ipodSelect() {
  const { rows: selector } = IPOD_PAGES[ipodPath.at(-1)];
  if (!selector) togglePlay();
  else document.querySelector(`${selector}.sel button:not(:disabled)`)?.click();
}

/** 主選單上「隨機播放、單曲循環、外殼顏色」右邊那個字 */
function renderIpodMenu() {
  for (const button of document.querySelectorAll('#ipodMenu [data-press]')) {
    button.lastElementChild.textContent = $(`#${button.dataset.press}`).ariaPressed === 'true' ? '開' : '關';
  }
  $('#ipodSkin').lastElementChild.textContent = document.documentElement.dataset.skin === 'silver' ? '銀' : '黑';
}

/** 手指（或滑鼠）按著點按輪繞圈：每繞 IPOD_STEP_DEG 度移一列 */
function bindWheel() {
  const wheel = $('#wheel');
  let last = 0; // 上一次量到的角度
  let pending = 0; // 轉了但還不滿一格的角度
  let turned = false; // 這次按下之後有沒有轉到

  const angleOf = (event) => {
    const box = wheel.getBoundingClientRect();
    const x = event.clientX - box.left - box.width / 2;
    const y = event.clientY - box.top - box.height / 2;
    return (Math.atan2(y, x) * 180) / Math.PI;
  };
  const onMove = (event) => {
    const angle = angleOf(event);
    // 角度在正左方會從 180 跳到 -180，補回一圈
    pending += ((angle - last + 540) % 360) - 180;
    last = angle;
    const steps = Math.trunc(pending / IPOD_STEP_DEG);
    if (!steps) return;
    pending -= steps * IPOD_STEP_DEG;
    turned = true;
    ipodMove(steps);
    navigator.vibrate?.(5);
  };
  const onUp = () => {
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', onUp);
    removeEventListener('pointercancel', onUp);
  };

  wheel.addEventListener('pointerdown', (event) => {
    if (event.target.id === 'whOk') return;
    last = angleOf(event);
    pending = 0;
    turned = false;
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', onUp);
    addEventListener('pointercancel', onUp);
  });
  // 轉完放開的那一下不算按鍵，不然手指停在 MENU 上就會被當成按了 MENU
  wheel.addEventListener(
    'click',
    (event) => {
      if (!turned) return;
      turned = false;
      event.stopPropagation();
    },
    true,
  );
  // 電腦上用滑鼠滾輪比較順手
  wheel.addEventListener('wheel', (event) => ipodMove(Math.sign(event.deltaY)), { passive: true });
}

/** 鍵盤：上下鍵選、Enter 選取、Esc 回上一頁 */
function onIpodKey(event) {
  if (!ipodMedia.matches || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.closest?.('input, select, textarea')) return;
  if (document.querySelector('dialog[open], [popover]:popover-open')) return;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    ipodMove(event.key === 'ArrowDown' ? 1 : -1);
  } else if (event.key === 'Enter' && !event.target.closest?.('button')) {
    ipodSelect();
  } else if (event.key === 'Escape') {
    ipodBack();
  }
}

function bindIpod() {
  document.documentElement.dataset.skin = localStorage.getItem(IPOD_SKIN_STORE) === 'silver' ? 'silver' : 'black';

  $('#ipodMenu').onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.go) ipodGo(button.dataset.go);
    if (button.dataset.press) $(`#${button.dataset.press}`).click();
    if (button.id === 'ipodSkin') {
      const skin = document.documentElement.dataset.skin === 'silver' ? 'black' : 'silver';
      document.documentElement.dataset.skin = skin;
      localStorage.setItem(IPOD_SKIN_STORE, skin);
      renderIpodMenu();
    }
  };
  // 跟 iPod 一樣：選了歌單就進那個歌單的歌，選了歌就進「播放中」（MV 下面是上一首、這一首、下一首）
  $('#lists').addEventListener('click', (event) => {
    if (ipodMedia.matches && event.target.closest('.main')) ipodGo('tracks');
  });
  $('#tracks').addEventListener('click', (event) => {
    if (ipodMedia.matches && event.target.closest('.main')) ipodGo('queue');
  });

  $('#whMenu').onclick = ipodBack;
  $('#whOk').onclick = ipodSelect;
  $('#whPrev').onclick = () => step(-1);
  $('#whNext').onclick = () => step(1);
  $('#whPlay').onclick = togglePlay;
  bindWheel();
  document.addEventListener('keydown', onIpodKey);
}

/* ========== 事件綁定與啟動 ========== */

function onSpaceKey(event) {
  if (event.code !== 'Space') return;
  // 打字中、對話框或選單開著時，空白鍵照原本的用途
  if (event.target.closest?.('input, select, textarea')) return;
  if (document.querySelector('dialog[open], [popover]:popover-open')) return;
  // 按下和放開都攔，焦點停在某顆按鈕上時才不會順便按到它
  event.preventDefault();
  if (event.type === 'keydown' && !event.repeat) togglePlay();
}

// 影片全螢幕：放大的是頁面自己的 #playerBox，不是 YouTube 的框，換歌時不會掉出全螢幕
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else
    $('#playerBox')
      .requestFullscreen()
      .catch(() => say('這裡不能把影片放到全螢幕。'));
}

function onFullscreenKey(event) {
  if (event.code !== 'KeyF' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.closest?.('input, select, textarea')) return;
  if (document.querySelector('dialog[open], [popover]:popover-open')) return;
  toggleFullscreen();
}

function bindEvents() {
  $('#newList').onsubmit = (event) => {
    event.preventDefault();
    const name = event.target.n.value.trim();
    if (name) createList(name);
    event.target.reset();
  };

  $('#search').onsubmit = async (event) => {
    event.preventDefault();
    say('搜尋中…');
    showResults([]);
    try {
      const query = event.target.q.value.trim();
      const tracks = await searchVideos(query);
      if ($('#msg').textContent === '搜尋中…') say('');
      showResults(tracks, tracks.length > 1 && PLAYLIST_ID_IN_URL.test(query));
    } catch {
      say('連不上 YouTube，檢查網路後再試。');
    }
  };

  $('#filter').oninput = (event) => {
    filterText = event.target.value.trim().toLowerCase();
    renderTracks();
  };

  $('#playAll').onclick = playAll;
  $('#toggleBtn').onclick = togglePlay;
  $('#prevBtn').onclick = () => step(-1);
  $('#nextBtn').onclick = () => step(1);
  $('#shuffleBtn').onclick = () => {
    state.shuffle = !state.shuffle;
    shuffleOrder = null;
    saveState();
    render();
  };
  $('#repeatBtn').onclick = () => {
    state.repeat = !state.repeat;
    saveState();
    render();
  };

  bindIpod();
  // 右上角選單
  bindLayout();
  window.addEventListener('message', onLiveFrame);
  setInterval(checkLiveStale, 1000);
  // 視窗大小變了、或收起/展開標題列時，要對色的那一塊也跟著變
  window.addEventListener('resize', queueWindowTint);
  navigator.windowControlsOverlay?.addEventListener('geometrychange', syncOverlayMode);
  syncOverlayMode();
  // 安裝成獨立 App：瀏覽器判斷可以安裝（且還沒裝）才會發這個事件，這時才把安裝鈕秀出來
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
    $('#installBtn').hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    $('#installBtn').hidden = true;
    say('已安裝成 App，之後從桌面或工作列的 Music Box 圖示開啟。');
  });
  $('#installBtn').onclick = () => {
    $('#menu').hidePopover();
    installPrompt?.prompt();
  };
  $('#exportBtn').onclick = () => {
    $('#menu').hidePopover();
    exportBackup();
  };
  $('#importBtn').onclick = () => {
    $('#menu').hidePopover();
    $('#importFile').click();
  };
  $('#importFile').onchange = (event) => {
    const file = event.target.files[0];
    event.target.value = ''; // 清掉才能連續選同一個檔
    if (file) importBackup(file);
  };
  $('#sleep').onchange = (event) => setSleep(Number(event.target.value));
  $('#awake').onchange = (event) => {
    state.keepAwake = event.target.checked;
    saveState();
    updateWakeLock();
  };
  $('#lyricsOn').onchange = (event) => {
    state.lyrics = event.target.checked;
    saveState();
    syncLyrics();
  };
  $('#lyrics').onclick = onLyricsClick;
  $('#lyricsSlower').onclick = () => setLyricsOffset(lyricsOffset() - LYRICS_OFFSET_STEP);
  $('#lyricsFaster').onclick = () => setLyricsOffset(lyricsOffset() + LYRICS_OFFSET_STEP);
  $('#lyricsReset').onclick = () => setLyricsOffset(0);
  $('#lyricsAlign').onclick = () => setLyricsAlign($('#lyricsAlign').ariaPressed !== 'true');
  setInterval(tickLyrics, LYRICS_TICK_MS);
  $('#ambBtn').hidden = localStorage.getItem(AMBIENT_SEEN_STORE) === '1';
  $('#ambBtn').onclick = () => $('#ambDlg').showModal();
  $('#keyBtn').onclick = () => {
    $('#menu').hidePopover();
    $('#keyIn').value = localStorage.getItem(API_KEY_STORE) || '';
    $('#keyDlg').showModal();
  };

  // 對話框：按了「儲存」才動資料
  $('#keyDlg').onclose = () => {
    if ($('#keyDlg').returnValue !== 'save') return;
    const key = $('#keyIn').value.trim();
    if (key) localStorage.setItem(API_KEY_STORE, key);
    else localStorage.removeItem(API_KEY_STORE);
    say(key ? '金鑰已儲存。' : '金鑰已清除。');
  };
  $('#renameBtn').onclick = () => {
    $('#nameIn').value = findList(state.current)?.name ?? '';
    $('#nameDlg').showModal();
  };
  $('#nameDlg').onclose = () => {
    if ($('#nameDlg').returnValue === 'save') renameCurrentList($('#nameIn').value.trim());
  };

  // iPhone 的瀏覽器不給網頁元素全螢幕，那裡就不顯示這顆
  $('#fsBtn').hidden = !document.fullscreenEnabled;
  $('#fsBtn').onclick = toggleFullscreen;
  document.addEventListener('keydown', onFullscreenKey);
  document.addEventListener('keydown', onSpaceKey);
  document.addEventListener('keyup', onSpaceKey);

  // 回到這一頁時：補要「別關螢幕」（離開時系統會收回），順便看別台裝置有沒有改歌單
  document.addEventListener('visibilitychange', () => {
    updateWakeLock();
    if (!document.hidden) queueSync();
  });

  // 另一個視窗改了歌單就重新讀進來，避免兩個視窗互相蓋掉對方的修改
  window.addEventListener('storage', (event) => {
    if (event.key !== STORE_KEY) return;
    state = loadState();
    render();
  });
}

function start() {
  // 接回上次播到的那首（只先備好，等使用者按播放）
  const last = state.last;
  if (last && findList(last.listId)?.tracks.some((t) => t.id === last.vid)) {
    now = { ...last };
    resumed = true;
  }
  bindEvents();
  render();
  // 有上次播到的歌就從「播放中」開始，沒有就從主選單開始
  if (now) ipodPath.push('queue');
  ipodShow();
  revealPlaying('center');
  $('#awake').disabled = !canKeepAwake;
  $('#awakeNote').hidden = canKeepAwake;
  setInterval(tickSleep, SLEEP_TICK_MS);

  queueSync();
  setInterval(() => {
    if (!document.hidden) queueSync();
  }, SYNC_POLL_MS);
}

start();
