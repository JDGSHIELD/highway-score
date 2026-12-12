// Pinned copy of feverdream's shared/rec.js (JDGSHIELD/feverdream, commit cc1249c, 2026-12-12).
// Don't edit it here: change it in feverdream and copy it across, so both houses record the same way.

// shared/rec.js: record one or more canvases, with one audio stream, into files, then offer them.
// Lifted from booyah (where one take becomes a TikTok, an Instagram and a YouTube file at once).
// Used by a piece's keep (what a visitor takes away) and by the house stage (/stage).
//
//   import { record, offer, canRecord } from '/_shared/rec.js';
//   const take = record([{ canvas, key: 'tiktok', ... }], audioStream);   // starts now
//   const files = await take.stop();     // [{ item, blob, type }] for each canvas that recorded
//   offer(listEl, files, { name: (f) => `piece-${f.item.key}-${stamp()}.${ext(f.type)}` });
//
// The item objects you pass in come back on each file as `item`, so a piece can keep its own
// fields (labels, ratios) on them. Nothing here touches the page except offer().

// mp4 first (it posts everywhere and plays on iPhones), then webm.
export const MIME = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
  .find((m) => globalThis.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
export const AUDIO_MIME = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm']
  .find((m) => globalThis.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';

export const canRecord = () => !!globalThis.MediaRecorder;
export const ext = (type = MIME) => (/^video\/mp4/.test(type) ? 'mp4' : /^audio\/mp4/.test(type) ? 'm4a' : 'webm');
export const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');

// items: [{ canvas, ... }] (a canvas of null records audio only). audio: a MediaStream or null.
export function record(items, audio, { fps = 30, videoBitsPerSecond = 9e6, audioBitsPerSecond = 128000, timeslice = 1000 } = {}) {
  const recs = [];
  if (globalThis.MediaRecorder) {
    for (const item of items) {
      const video = item.canvas ? item.canvas.captureStream(fps).getVideoTracks() : [];
      const sound = audio ? audio.getAudioTracks().map((x) => x.clone()) : [];
      if (!video.length && !sound.length) continue;
      const s = new MediaStream([...video, ...sound]);
      const mimeType = item.canvas ? MIME : AUDIO_MIME;
      let r;
      try { r = new MediaRecorder(s, { mimeType: mimeType || undefined, ...(item.canvas ? { videoBitsPerSecond } : {}), audioBitsPerSecond }); }
      catch { try { r = new MediaRecorder(s); } catch { continue; } }
      const chunks = [];
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recs.push({ item, r, s, chunks, fallback: mimeType, stopped: new Promise((res) => (r.onstop = res)) });
      r.start(timeslice);
    }
  }
  return {
    count: recs.length,
    async stop() {
      for (const x of recs) if (x.r.state !== 'inactive') x.r.stop();
      await Promise.all(recs.map((x) => x.stopped));
      for (const x of recs) for (const t of x.s.getTracks()) t.stop();
      return recs.filter((x) => x.chunks.length).map(({ item, chunks, fallback }) => {
        const type = chunks[0].type || fallback || 'video/webm';
        return { item, type, blob: new Blob(chunks, { type }) };
      });
    },
  };
}

// Fills `list` with one figure per file: a looping preview, a caption, and the two ways out:
// share (the phone's own share sheet, where the browser can share files) and keep (a download).
// Returns how many it showed. Labels and markup are the piece's to choose.
export function offer(list, files, {
  name = (f, i) => `take-${i + 1}-${stamp()}.${ext(f.type)}`,
  caption = () => '',
  aspect = (f) => (f.item.W && f.item.H ? `${f.item.W} / ${f.item.H}` : ''),
  share = 'share',
  keep = 'keep it',
  text = '',          // words to go with a share (e.g. the piece's address), where the platform takes them
} = {}) {
  list.replaceChildren();
  files.forEach((f, i) => {
    const n = name(f, i);
    const url = URL.createObjectURL(f.blob);
    const fig = document.createElement('figure');
    const ar = aspect(f); if (ar) fig.style.setProperty('--ar', ar);
    const media = document.createElement(/^audio/.test(f.type) ? 'audio' : 'video');
    media.src = url;
    if (media.tagName === 'VIDEO') { media.muted = true; media.loop = true; media.autoplay = true; media.playsInline = true; media.setAttribute('playsinline', ''); }
    else media.controls = true;
    const cap = document.createElement('figcaption');
    cap.innerHTML = caption(f, i);
    const row = document.createElement('div'); row.className = 'row';
    const file = new File([f.blob], n, { type: f.type });
    if (share && navigator.canShare && navigator.canShare({ files: [file] })) {
      const sh = document.createElement('button'); sh.textContent = share;
      sh.onclick = (e) => { e.stopPropagation(); navigator.share(text ? { files: [file], text } : { files: [file] }).catch(() => {}); };
      row.append(sh);
    }
    const a = document.createElement('a'); a.href = url; a.download = n; a.textContent = keep;
    a.onclick = (e) => e.stopPropagation();
    row.append(a);
    fig.append(media, cap, row); list.append(fig);
  });
  return list.children.length;
}
