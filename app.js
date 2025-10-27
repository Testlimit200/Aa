\
    // Loopify v3.2 Stable Preview Fix
    const fileInput = document.getElementById('fileInput');
    const previewBtn = document.getElementById('previewBtn');
    const renderBtn = document.getElementById('renderBtn');
    const statusEl = document.getElementById('status');
    const notifyEl = document.getElementById('notify');
    const canvas = document.getElementById('previewCanvas');
    const previewHint = document.getElementById('previewHint');
    const downloadArea = document.getElementById('downloadArea');
    const presetSelect = document.getElementById('presetSelect');
    const manualSec = document.getElementById('manualSec');
    const crossfadeInput = document.getElementById('crossfade');
    const formatSelect = document.getElementById('formatSelect');
    const spinnerOverlay = document.getElementById('spinnerOverlay');
    const spinnerText = document.getElementById('spinnerText');
    const spinnerPct = document.getElementById('spinnerPct');
    const spinnerETA = document.getElementById('spinnerETA');
    const cancelBtn = document.getElementById('cancelBtn');
    const fastToggle = document.getElementById('fastToggle');
    fastToggle.checked = true;

    let fileUrl = null;
    let fileName = '';
    let videoA = document.createElement('video');
    let videoB = document.createElement('video');
    videoA.playsInline = videoB.playsInline = true;
    videoA.muted = videoB.muted = true;
    videoA.crossOrigin = videoB.crossOrigin = 'anonymous';

    let isPreviewing = false;
    let isRecording = false;
    let ffmpegInstance = null;
    let ffmpegAbort = false;

    // small helper for notifications
    function notify(msg, timeout=3000) {
      notifyEl.textContent = msg;
      notifyEl.classList.remove('hidden');
      setTimeout(()=>{ notifyEl.classList.add('hidden'); }, timeout);
    }

    fileInput.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      if (fileUrl) URL.revokeObjectURL(fileUrl);
      fileUrl = URL.createObjectURL(f);
      fileName = f.name.replace(/\.[^/.]+$/, '');
      status('File siap: ' + f.name);
      notify('File berhasil dimuat!');
      clearDownload();
    });

    function clearDownload() {
      downloadArea.innerHTML = '';
      if (window._loopify_download_url) { URL.revokeObjectURL(window._loopify_download_url); window._loopify_download_url = null; }
    }

    function effectiveDuration() {
      const preset = Number(presetSelect.value) * 60;
      const manual = Number(manualSec.value);
      return manual > 0 ? manual : preset;
    }

    function status(s) { statusEl.textContent = s; }

    // Safe load: attach handlers BEFORE setting src
    function makeSafeLoader(videoEl, src) {
      return new Promise((res, rej) => {
        let timeout = setTimeout(()=>{ /* no-op */ }, 0);
        function cleanup() {
          clearTimeout(timeout);
          videoEl.onloadedmetadata = null;
          videoEl.onloadeddata = null;
          videoEl.onerror = null;
        }
        videoEl.onloadedmetadata = () => {
          // wait for at least one data frame (readyState >= 3)
          if (videoEl.readyState >= 3) {
            cleanup();
            res();
          } else {
            videoEl.onloadeddata = () => { cleanup(); res(); };
          }
        };
        videoEl.onerror = (e) => { cleanup(); rej(new Error('Failed to load media')); };
        // set src after handlers attached
        videoEl.src = src;
        // safety timeout (if nothing happens within 10s, reject)
        timeout = setTimeout(()=>{ cleanup(); rej(new Error('Load timeout')); }, 10000);
      });
    }

    // retry helper (used for draw readiness)
    async function waitForVideoReady(videoEl, attempts=25, delay=200) {
      for (let i=0;i<attempts;i++) {
        if (videoEl.readyState >= 3) return true;
        await new Promise(r => setTimeout(r, delay));
      }
      return false;
    }

    previewBtn.addEventListener('click', async () => {
      if (!fileUrl) { status('Pilih file dulu'); notify('Pilih file dari galeri.'); return; }
      if (!isPreviewing) {
        status('Menyiapkan pratinjau...');
        notify('Menyiapkan pratinjau...');
        try {
          // attach handlers and set src safely
          await makeSafeLoader(videoA, fileUrl).catch(e=>{throw e});
          await makeSafeLoader(videoB, fileUrl).catch(e=>{throw e});

          // autoresize canvas to match aspect ratio (max 1280x720 but scale down)
          const w = videoA.videoWidth || 1280;
          const h = videoA.videoHeight || 720;
          const scale = Math.min(1, 1280 / Math.max(w, h));
          canvas.width = Math.min(Math.floor(w * scale), 1280);
          canvas.height = Math.min(Math.floor(h * scale), 720);

          // ensure readyState >= 3; otherwise retry a few times
          const ready = await waitForVideoReady(videoA, 50, 200);
          if (!ready) {
            // fallback message
            status('Preview tidak didukung di perangkat ini.');
            notify('Preview tidak didukung. Gunakan Render Loop untuk hasil akhir.');
            return;
          }

          // start playback in gesture context
          videoA.currentTime = 0; videoB.currentTime = 0;
          videoA.muted = false; videoB.muted = false;
          await Promise.all([videoA.play().catch(()=>{}), videoB.play().catch(()=>{})]);

          isPreviewing = true;
          previewBtn.textContent = 'Hentikan Pratinjau';
          previewHint.classList.add('hidden');
          status('Pratinjau dimulai.');
          notify('Pratinjau dimulai.');
          drawPreviewLoop();
        } catch (err) {
          console.error('Preview error', err);
          status('Gagal menyiapkan pratinjau');
          notify('Pratinjau gagal: ' + (err.message||'unknown'),5000);
        }
      } else {
        // stop preview
        isPreviewing = false;
        previewBtn.textContent = 'Mulai Pratinjau';
        previewHint.classList.remove('hidden');
        try { videoA.pause(); videoB.pause(); } catch(e){}
        status('Pratinjau dihentikan.');
        notify('Pratinjau dihentikan.');
      }
    });

    // preview drawing loop (safe try/catch)
    function drawPreviewLoop() {
      if (!isPreviewing) return;
      try {
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0,0,canvas.width,canvas.height);
        // draw frame from videoA; if not ready, will be ignored and retried
        ctx.drawImage(videoA, 0, 0, canvas.width, canvas.height);
      } catch (e) {
        // ignore and retry next frame
      }
      requestAnimationFrame(drawPreviewLoop);
    }

    // --- The export/render logic (fastRender + ffmpeg worker) is kept similar to v3.1 ---
    function easeSin2(t){ const s=Math.sin((t*Math.PI)/2); return s*s; }
    function showSpinner(text){ spinnerText.textContent=text||'Memproses...'; spinnerPct.textContent='0%'; spinnerETA.textContent='Estimasi: —'; spinnerOverlay.classList.remove('hidden'); }
    function hideSpinner(){ spinnerOverlay.classList.add('hidden'); spinnerPct.textContent='0%'; spinnerETA.textContent='Estimasi: —'; }
    cancelBtn.addEventListener('click', ()=>{ ffmpegAbort = true; if (ffmpegInstance && ffmpegInstance.isLoaded) try { ffmpegInstance.exit(); } catch(e){} hideSpinner(); status('Dibatalkan oleh pengguna'); notify('Dibatalkan.'); });

    async function fastRenderFrames(videoEl, canvas, fps, durationSec, drawFrameFn, progressCb) {
      const frameCount = Math.max(1, Math.floor(durationSec * fps));
      const ctx = canvas.getContext('2d');
      const step = 1 / fps;
      for (let i = 0; i < frameCount; i++) {
        if (ffmpegAbort) throw new Error('Aborted');
        const t = (i * step) % Math.max(0.0001, videoEl.duration || 1);
        try { videoEl.currentTime = t; } catch(e) {}
        try { ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height); } catch(e) {}
        if (drawFrameFn) drawFrameFn(i, ctx);
        if (progressCb) progressCb((i+1)/frameCount);
      }
      return { rendered: frameCount };
    }

    async function exportLoop() {
      if (!fileUrl) { status('Pilih file dulu'); notify('Pilih file dari galeri.'); return; }
      if (isRecording) return;
      const duration = effectiveDuration();
      if (duration <= 0) { status('Set durasi > 0'); notify('Atur durasi.'); return; }
      const maxHours = 24;
      const targetSeconds = Math.min(duration, maxHours * 3600);
      status('Mempersiapkan render...');
      isRecording = true; ffmpegAbort = false; clearDownload();

      // ensure metadata loaded and resize canvas
      await Promise.all([makeSafeLoader(videoA, fileUrl), makeSafeLoader(videoB, fileUrl)].map(p=>p.catch(e=>e)));
      const w = videoA.videoWidth || 1280;
      const h = videoA.videoHeight || 720;
      const scale = Math.min(1, 1280 / Math.max(w, h));
      canvas.width = Math.min(Math.floor(w * scale), 1280);
      canvas.height = Math.min(Math.floor(h * scale), 720);

      // audio setup
      const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      let srcA, srcB;
      try { srcA = audioCtx.createMediaElementSource(videoA); } catch(e){ srcA=null; }
      try { srcB = audioCtx.createMediaElementSource(videoB); } catch(e){ srcB=null; }
      const gainA = audioCtx.createGain(), gainB = audioCtx.createGain(), dest = audioCtx.createMediaStreamDestination();
      try { if (srcA) srcA.connect(gainA); } catch(e) {}
      try { if (srcB) srcB.connect(gainB); } catch(e) {}
      try { gainA.connect(audioCtx.destination); gainB.connect(audioCtx.destination); } catch(e){}
      try { gainA.connect(dest); gainB.connect(dest); } catch(e){}
      gainA.gain.value = 1; gainB.gain.value = 0;

      // capture stream
      const fps = 60;
      const stream = canvas.captureStream ? canvas.captureStream(fps) : null;
      if (!stream) {
        status('Preview tidak didukung di perangkat ini.');
        notify('Preview tidak didukung. Gunakan Render Loop untuk hasil akhir.');
      }
      if (stream && dest.stream) dest.stream.getAudioTracks().forEach(t => stream.addTrack(t));

      let chunks = [];
      const mime = 'video/webm;codecs=vp9,opus';
      let recorder;
      try { if (stream) recorder = new MediaRecorder(stream, { mimeType: mime }); else recorder = null; } catch(e){ recorder = null; }
      if (!recorder) { status('MediaRecorder tidak tersedia — hanya konversi audio mungkin'); notify('MediaRecorder tidak tersedia.'); }
      if (recorder) recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };

      if (recorder) {
        recorder.onstop = async () => {
          status('Finalizing...');
          const webmBlob = new Blob(chunks, { type: chunks[0]?.type || 'video/webm' });
          if (formatSelect.value === 'webm') {
            const url = URL.createObjectURL(webmBlob);
            window._loopify_download_url = url;
            downloadArea.innerHTML = `<a href="${url}" download="${fileName||'loop'}_${targetSeconds}s.webm" class="btn">Download WebM</a>`;
            status('Selesai — WebM ready');
            isRecording = false; hideSpinner(); return;
          }
          try {
            showSpinner('Memuat ffmpeg (worker)...');
            status('Memuat ffmpeg (worker)...');
            const { createFFmpeg, fetchFile } = await import('https://unpkg.com/@ffmpeg/ffmpeg@0.12.0/dist/ffmpeg.min.js');
            const ffmpeg = createFFmpeg({ log: false, corePath: 'https://unpkg.com/@ffmpeg/core@0.12.0/dist/ffmpeg-core.js' });
            ffmpegInstance = ffmpeg;
            let progStart = performance.now();
            ffmpeg.setProgress(({ ratio }) => {
              const pct = Math.floor(ratio * 100);
              spinnerPct.textContent = pct + '%';
              spinnerText.textContent = 'Transcoding ffmpeg: ' + pct + '%';
              if (ratio > 0.01) {
                const elapsed = (performance.now() - progStart)/1000;
                const estTotal = elapsed / ratio;
                const eta = Math.max(0, Math.round(estTotal - elapsed));
                spinnerETA.textContent = 'Estimasi: ' + eta + 's';
              }
            });
            await ffmpeg.load();
            if (ffmpegAbort) throw new Error('Aborted');
            ffmpeg.FS('writeFile', 'input.webm', await fetchFile(webmBlob));
            if (formatSelect.value === 'mp4') {
              showSpinner('Mengonversi ke MP4 (worker)...');
              status('Mengonversi ke MP4...');
              await ffmpeg.run('-i','input.webm','-vf','scale=1280:-2','-c:v','libx264','-preset','ultrafast','-crf','23','-c:a','aac','-b:a','128k','output.mp4');
              const mp4Data = ffmpeg.FS('readFile','output.mp4');
              const mp4Blob = new Blob([mp4Data.buffer], { type: 'video/mp4' });
              const url = URL.createObjectURL(mp4Blob);
              window._loopify_download_url = url;
              downloadArea.innerHTML = `<a href="${url}" download="${fileName||'loop'}_${targetSeconds}s.mp4" class="btn">Download MP4</a>`;
              status('Selesai — MP4 ready');
            } else if (formatSelect.value === 'mp3') {
              showSpinner('Mengonversi ke MP3 (worker)...');
              status('Mengonversi ke MP3...');
              await ffmpeg.run('-i','input.webm','-vn','-c:a','libmp3lame','-b:a','128k','output.mp3');
              const mp3Data = ffmpeg.FS('readFile','output.mp3');
              const mp3Blob = new Blob([mp3Data.buffer], { type: 'audio/mpeg' });
              const url = URL.createObjectURL(mp3Blob);
              window._loopify_download_url = url;
              downloadArea.innerHTML = `<a href="${url}" download="${fileName||'loop'}_${targetSeconds}s.mp3" class="btn">Download MP3</a>`;
              status('Selesai — MP3 ready');
            } else if (formatSelect.value === 'audio') {
              showSpinner('Mengonversi ke Audio WebM (worker)...');
              status('Mengonversi ke Audio WebM...');
              await ffmpeg.run('-i','input.webm','-vn','-c:a','libopus','-b:a','128k','output.webm');
              const aData = ffmpeg.FS('readFile','output.webm');
              const aBlob = new Blob([aData.buffer], { type: 'audio/webm' });
              const url = URL.createObjectURL(aBlob);
              window._loopify_download_url = url;
              downloadArea.innerHTML = `<a href="${url}" download="${fileName||'loop'}_${targetSeconds}s.webm" class="btn">Download Audio WebM</a>`;
              status('Selesai — Audio WebM ready');
            }
            try { ffmpeg.FS('unlink','input.webm'); ffmpeg.FS('unlink','output.mp4'); ffmpeg.FS('unlink','output.mp3'); ffmpeg.FS('unlink','output.webm'); } catch(e) {}
            isRecording = false; hideSpinner();
          } catch (err) {
            console.error(err);
            status('Konversi gagal atau dibatalkan. Menyediakan WebM sebagai fallback.');
            const url = URL.createObjectURL(webmBlob);
            downloadArea.innerHTML = `<a href="${url}" download="${fileName||'loop'}_${targetSeconds}s.webm" class="btn">Download WebM</a>`;
            isRecording = false; hideSpinner();
          }
        };
      }

      videoA.currentTime = 0; videoB.currentTime = 0;
      videoA.muted = true; videoB.muted = true;
      await Promise.all([videoA.play().catch(()=>{}), videoB.play().catch(()=>{})]);

      const fastMode = fastToggle.checked;
      if (fastMode) {
        showSpinner('Rendering cepat (non-real-time)...');
        status('Rendering cepat (non-real-time)...');
        const startTime = performance.now();
        try {
          await fastRenderFrames(videoA, canvas, 60, targetSeconds, null, (p) => {
            spinnerPct.textContent = Math.floor(p * 100) + '%';
            const elapsed = (performance.now() - startTime) / 1000;
            const estTotal = elapsed / Math.max(0.0001, p);
            const eta = Math.max(0, Math.round(estTotal - elapsed));
            spinnerETA.textContent = 'Estimasi: ' + eta + 's';
          });
        } catch (e) {
          console.warn('Fast render interrupted', e);
        }
      } else {
        showSpinner('Merekam (real-time)...');
        status('Merekam (real-time)...');
      }

      if (recorder) recorder.start(1000);
      status('Recording...');

      const cross = Math.max(0, Number(crossfadeInput.value) || 0);
      const sourceDur = videoA.duration || 0;
      const crossLimited = Math.min(cross, sourceDur / 2 || cross);

      let lead = { el: videoA, gain: gainA };
      let trail = { el: videoB, gain: gainB };
      let start = performance.now();

      function frame(now) {
        const elapsed = (now - start) / 1000;
        try { const ctx = canvas.getContext('2d'); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.drawImage(lead.el, 0, 0, canvas.width, canvas.height); } catch (e) {}
        const leadTime = lead.el.currentTime || 0;
        const timeUntilEnd = (lead.el.duration || sourceDur) - leadTime;
        if (crossLimited > 0 && timeUntilEnd <= crossLimited && trail.el.paused) {
          try { trail.el.currentTime = 0; trail.el.play().catch(() => {}); } catch (e) {}
        }
        if (crossLimited > 0 && (lead.el.duration || sourceDur) - leadTime <= crossLimited) {
          const progress = (crossLimited - timeUntilEnd) / crossLimited;
          const eased = easeSin2(Math.min(Math.max(progress, 0), 1));
          const alpha = eased;
          try { const ctx = canvas.getContext('2d'); ctx.globalAlpha = alpha; ctx.drawImage(trail.el, 0, 0, canvas.width, canvas.height); } catch (e) {}
          try { lead.gain.gain.linearRampToValueAtTime(1 - alpha, audioCtx.currentTime + 0.01); trail.gain.gain.linearRampToValueAtTime(alpha, audioCtx.currentTime + 0.01); } catch (e) {}
          if (alpha >= 0.999) {
            try { lead.el.pause(); lead.el.currentTime = 0; } catch (e) {}
            const tmp = lead; lead = trail; trail = tmp; try { trail.el.pause(); } catch (e) {}
          }
        }
        if (elapsed < targetSeconds && (!recorder || recorder.state !== 'inactive')) requestAnimationFrame(frame);
        else { if (recorder && recorder.state !== 'inactive') recorder.stop(); }
      }

      requestAnimationFrame(frame);
    }

    // small helpers used in multiple places
    function effectiveDuration() { const preset = Number(presetSelect.value) * 60; const manual = Number(manualSec.value); return manual > 0 ? manual : preset; }
