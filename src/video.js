import Hls from 'hls.js';

// Plays a Caltrans HLS stream into a hidden <video>. Caltrans sends open CORS
// headers, so frames can be drawn to a canvas and read pixel by pixel.
export function playStream(url, { onReady, onFail }) {
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;

  let hls = null;
  let done = false;
  const fail = (why) => { if (!done) { done = true; onFail?.(why); } };
  const timeout = setTimeout(() => fail('timeout'), 15000);

  video.addEventListener('playing', () => { clearTimeout(timeout); onReady?.(video); }, { once: true });
  video.addEventListener('error', () => fail('video error'));

  if (Hls.isSupported()) {
    hls = new Hls({ maxBufferLength: 20, liveSyncDurationCount: 2 });
    hls.on(Hls.Events.ERROR, (_e, data) => {
      if (!data.fatal) return;
      if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
      else fail(data.details);
    });
    hls.loadSource(url);
    hls.attachMedia(video);
  } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
    video.src = url; // Safari plays HLS natively
  } else {
    fail('no HLS support');
  }
  video.play().catch(() => { /* autoplay of muted video normally succeeds */ });

  return {
    video,
    stop() {
      done = true;
      clearTimeout(timeout);
      hls?.destroy();
      video.removeAttribute('src');
      video.load();
    },
  };
}
