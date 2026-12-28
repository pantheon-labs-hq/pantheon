// A short video made on this PC from a drawing that moves (2026-12-27, the owner: players need "a place to see the last
// week's worth of map replays, and to be able to export them"). The browser's own recorder (MediaRecorder) films a canvas
// while it is drawn; nothing is fetched, sent or installed. MP4 (H.264) where the browser has it, as Edge does, since
// phones and chat programs play it; else WebM. The film takes as long to make as it runs. While Pantheon's window can't be
// seen the browser stops drawing, so the film waits and goes on when it is back.
const PantheonClip = (() => {
  const TYPES = ['video/mp4;codecs=avc1.4D401F', 'video/mp4;codecs=avc1.42E01F', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  // The kind of film this browser can make: { type, mime, ext }, or null for none.
  function kind() {
    if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined' || !HTMLCanvasElement.prototype.captureStream) return null;
    const type = TYPES.find(t => MediaRecorder.isTypeSupported(t)); if (!type) return null;
    const mime = type.split(';')[0]; return { type, mime, ext: mime === 'video/mp4' ? '.mp4' : '.webm' };
  }
  // Films canvas for ms. draw(at): draws the moment (ms from the start); told(share): how far it is (0 to 1); bits: a second.
  // { done: a promise of { blob, mime, ext }, or null when stopped or when it could not be made; stop() }
  function film(canvas, ms, draw, told, bits) {
    const k = kind(); if (!k) return { done: Promise.resolve(null), stop() { } };
    let stop = () => { };
    const done = new Promise(over => {
      const parts = [], tracks = () => stream.getTracks().forEach(t => t.stop());
      let rec, stream, at = 0, was = 0, frame = 0, ended = false;
      const end = good => {
        if (ended) return; ended = true; cancelAnimationFrame(frame); document.removeEventListener('visibilitychange', seen);
        const give = () => { tracks(); const blob = good && parts.length ? new Blob(parts, { type: k.mime }) : null; over(blob && blob.size ? { blob, mime: k.mime, ext: k.ext } : null); };
        if (rec && rec.state !== 'inactive') { rec.onstop = give; try { rec.stop(); } catch (e) { give(); } } else if (stream) give(); else over(null);
      };
      const step = t => {
        if (ended) return;
        // (at most a quarter second a picture: a busy PC gets a slower film, not one with leaps)
        if (was) at += Math.min(250, t - was); was = t;
        try { draw(Math.min(at, ms)); } catch (e) { end(false); return; }
        if (told) told(Math.min(1, at / ms));
        if (at >= ms) { setTimeout(() => end(true), 100); return; }
        frame = requestAnimationFrame(step);
      };
      const seen = () => {
        if (ended) return; cancelAnimationFrame(frame); was = 0;
        try { if (document.hidden) { if (rec.state === 'recording') rec.pause(); } else { if (rec.state === 'paused') rec.resume(); frame = requestAnimationFrame(step); } } catch (e) { end(false); }
      };
      stop = () => end(false);
      try {
        draw(0); stream = canvas.captureStream(30);
        rec = new MediaRecorder(stream, { mimeType: k.type, videoBitsPerSecond: bits || 2500000 });
        rec.ondataavailable = e => { if (e.data && e.data.size) parts.push(e.data); }; rec.onerror = () => end(false);
        rec.start(1000); document.addEventListener('visibilitychange', seen); frame = requestAnimationFrame(step);
      } catch (e) { end(false); }
    });
    return { done, stop: () => stop() };
  }
  return { kind, film };
})();
