/**
 * Music Box 背景光 —— 在 YouTube 播放器的框裡執行。
 *
 * Music Box 的頁面讀不到 YouTube 框裡的畫面（瀏覽器的跨來源限制），擴充功能可以進到框裡。
 * 這支程式把影片畫面縮成 16×9 個色塊，定時交給外面的 Music Box 頁面（app.js 的「即時背景」段），
 * 由它畫成背景。只讀不改：不動播放器、不連網、不存任何東西。
 * 做法參考開源的 Ambient light for YouTube（MIT，github.com/WesselKroos/youtube-ambilight）。
 */
(() => {
  /** 只在本機開的 Music Box 與線上版裡生效；其他網站嵌的 YouTube 影片一律不碰。
   *  自己架線上版的話，把網址加在這裡，改完到 chrome://extensions 按重新載入 */
  const HOST_PAGE = /^(http:\/\/(localhost|127\.0\.0\.1)(:\d+)?|https:\/\/music-box-two-ecru\.vercel\.app)$/;
  const COLS = 16;
  const ROWS = 9;
  /** 播放中多久取一次畫面 */
  const TICK_MS = 100;
  /** 暫停時每幾次才送一次（畫面沒在變，只是讓對方知道還在） */
  const PAUSED_EVERY = 10;

  const hostOrigin = location.ancestorOrigins?.[0] ?? '';
  if (window.top === window || !HOST_PAGE.test(hostOrigin)) return;

  const ctx = new OffscreenCanvas(COLS, ROWS).getContext('2d', { willReadFrequently: true });
  let tick = 0;
  const timer = setInterval(() => {
    const video = document.querySelector('video');
    tick += 1;
    if (!video || video.readyState < 2 || !video.videoWidth) return;
    if (video.paused && tick % PAUSED_EVERY) return;
    try {
      ctx.drawImage(video, 0, 0, COLS, ROWS);
      const rgba = ctx.getImageData(0, 0, COLS, ROWS).data.buffer;
      window.parent.postMessage({ musicBoxAmbient: { w: COLS, h: ROWS, rgba } }, hostOrigin, [rgba]);
    } catch {
      // 這支影片的畫面瀏覽器不給讀（少數有版權保護的），停手，Music Box 會照舊用封面
      clearInterval(timer);
    }
  }, TICK_MS);
})();
