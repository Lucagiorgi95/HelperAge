// Cattura leggera dello schermo: un solo flusso video a pochi fotogrammi al secondo (gestito dalla GPU da Windows)
// invece di uno screenshot completo a ogni lettura. Per ogni lettura si ritagliano solo le zone calibrate.
const video = document.getElementById('v');
const canvas = document.createElement('canvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });
let stream = null;

function stop() {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
}

api.on('capture:start', async ({ sourceId, width, height, fps }) => {
  stop();
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        mandatory: {
          chromeMediaSource: 'desktop',
          chromeMediaSourceId: sourceId,
          minWidth: width,
          maxWidth: width,
          minHeight: height,
          maxHeight: height,
          maxFrameRate: fps,
        },
      },
    });
    video.srcObject = stream;
    await video.play();
    // aspetta il primo fotogramma vero
    if (!video.videoWidth) await new Promise((r) => video.addEventListener('loadeddata', r, { once: true }));
    api.invoke('capture:ready', { ok: true, width: video.videoWidth, height: video.videoHeight });
  } catch (e) {
    stop();
    api.invoke('capture:ready', { ok: false, error: String(e?.message || e) });
  }
});

api.on('capture:stop', stop);

// rects: { key: {x, y, w, h} } in frazioni dello schermo → ritagli RGBA
api.on('capture:grab', ({ id, rects }) => {
  const W = video.videoWidth;
  const H = video.videoHeight;
  if (!stream || !W || !H) {
    api.invoke('capture:frame', { id, error: 'Flusso video non pronto' });
    return;
  }
  const crops = {};
  for (const [key, r] of Object.entries(rects)) {
    const x = Math.max(0, Math.round(r.x * W));
    const y = Math.max(0, Math.round(r.y * H));
    const w = Math.max(2, Math.min(Math.round(r.w * W), W - x));
    const h = Math.max(2, Math.min(Math.round(r.h * H), H - y));
    canvas.width = w;
    canvas.height = h;
    ctx.drawImage(video, x, y, w, h, 0, 0, w, h);
    crops[key] = { width: w, height: h, rgba: ctx.getImageData(0, 0, w, h).data };
  }
  api.invoke('capture:frame', { id, crops });
});
