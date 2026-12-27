(() => {
  const canvas = document.getElementById('hourglass');
  const ctx = canvas.getContext('2d');
  const clockEl = document.getElementById('clock');
  const statusEl = document.getElementById('status');

  const inH = document.getElementById('in-h');
  const inM = document.getElementById('in-m');
  const inS = document.getElementById('in-s');
  const btnSet = document.getElementById('btn-set');
  const btnStart = document.getElementById('btn-start');
  const btnReset = document.getElementById('btn-reset');
  const btnSpeed = document.getElementById('btn-speed');
  const btnMute = document.getElementById('btn-mute');
  const iconSoundOff = document.getElementById('icon-sound-off');
  const iconSoundOn = document.getElementById('icon-sound-on');
  const presetBtns = Array.from(document.querySelectorAll('#presets button'));
  const themeBtns = Array.from(document.querySelectorAll('#themes button'));

  const SPEEDS = [1, 10, 60];
  const AUTO_FLIP_DURATION = 0.9;
  let speedIdx = 0;

  let totalDuration = 3600;
  let remaining = 3600;
  let running = false;
  let autoFlipping = false;
  let autoFlipElapsed = 0;
  let lastTime = null;

  const LW = 360;
  const LH = 480;
  const CAP_W = 246;
  const CAP_H = 30;
  const CAP_TOP_Y = -205;
  const CAP_BOT_Y = 205;
  const PILLAR_X = 104;

  const BULB_TOP_Y = -175;
  const BULB_BOT_Y = 175;
  const BULB_MAX_R = 72;
  const NECK_R = 4.5;
  const BULB_CONTROL_X = 80;
  const TOP_SAND_FILL_RATIO = 0.65;
  const BOTTOM_SAND_FILL_RATIO = 0.5;

  function getThemeColors() {
    const cs = getComputedStyle(document.body);
    return {
      sandHi: cs.getPropertyValue('--sand-hi').trim() || '#f2cfa9',
      sandMid: cs.getPropertyValue('--sand-mid').trim() || '#d99b66',
      sandLo: cs.getPropertyValue('--sand-lo').trim() || '#9c6338',
      metalHi: cs.getPropertyValue('--metal-hi').trim() || '#d8c8b4',
      metalMid: cs.getPropertyValue('--metal-mid').trim() || '#8f8273',
      metalLo: cs.getPropertyValue('--metal-lo').trim() || '#3c3630'
    };
  }

  let palette = getThemeColors();

  // Brushed metal grain texture
  const metalGrain = document.createElement('canvas');
  metalGrain.width = 256;
  metalGrain.height = 64;
  const mgCtx = metalGrain.getContext('2d');
  for (let y = 0; y < 64; y++) {
    const tone = 195 + Math.floor(Math.random() * 55);
    const alpha = 0.04 + Math.random() * 0.08;
    mgCtx.fillStyle = `rgba(${tone}, ${tone - 6}, ${tone - 14}, ${alpha})`;
    mgCtx.fillRect(0, y, 256, 1);
  }

  // Fine sand grain texture
  const grainTile = document.createElement('canvas');
  grainTile.width = 128;
  grainTile.height = 128;
  const gtCtx = grainTile.getContext('2d');
  const gtImg = gtCtx.createImageData(128, 128);
  for (let i = 0; i < gtImg.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 38;
    gtImg.data[i] = Math.max(0, Math.min(255, 240 + n));
    gtImg.data[i + 1] = Math.max(0, Math.min(255, 235 + n));
    gtImg.data[i + 2] = Math.max(0, Math.min(255, 228 + n));
    gtImg.data[i + 3] = 52;
  }
  gtCtx.putImageData(gtImg, 0, 0);
  const grainPattern = ctx.createPattern(grainTile, 'repeat');

  const streamGrains = Array.from({ length: 40 }, () => ({
    t: Math.random(),
    speed: 1.6 + Math.random() * 1.5,
    drift: (Math.random() - 0.5) * 3,
    phase: Math.random() * Math.PI * 2,
    size: 1.2 + Math.random() * 1.2
  }));
  const bounceGrains = [];

  // Subtle Web Audio sand trickle
  let audioCtx = null;
  let noiseGain = null;
  let soundEnabled = false;

  function initAudio() {
    if (audioCtx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = new AC();
    const bufSize = audioCtx.sampleRate * 2;
    const buffer = audioCtx.createBuffer(1, bufSize, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (0.4 + Math.random() * 0.6);
    }
    const src = audioCtx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const bp = audioCtx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3200;
    bp.Q.value = 1.5;

    noiseGain = audioCtx.createGain();
    noiseGain.gain.value = 0;

    src.connect(bp);
    bp.connect(noiseGain);
    noiseGain.connect(audioCtx.destination);
    src.start();
  }

  function updateAudio(active) {
    if (!audioCtx || !noiseGain) return;
    if (soundEnabled && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    const target = soundEnabled && active ? 0.02 : 0;
    noiseGain.gain.setTargetAtTime(target, audioCtx.currentTime, 0.08);
  }

  function traceGlassBulbPath() {
    ctx.beginPath();
    ctx.moveTo(-42, BULB_TOP_Y);
    ctx.bezierCurveTo(-BULB_CONTROL_X, BULB_TOP_Y + 6, -BULB_CONTROL_X, -68, -NECK_R, 0);
    ctx.bezierCurveTo(-BULB_CONTROL_X, 68, -BULB_CONTROL_X, BULB_BOT_Y - 6, -42, BULB_BOT_Y);
    ctx.lineTo(42, BULB_BOT_Y);
    ctx.bezierCurveTo(BULB_CONTROL_X, BULB_BOT_Y - 6, BULB_CONTROL_X, 68, NECK_R, 0);
    ctx.bezierCurveTo(BULB_CONTROL_X, -68, BULB_CONTROL_X, BULB_TOP_Y + 6, 42, BULB_TOP_Y);
    ctx.closePath();
  }

  function drawSandVolume(progress, dt, isFlowing) {
    const p = Math.max(0, Math.min(1, progress));
    const topFrac = (1 - p) * TOP_SAND_FILL_RATIO;
    const botFrac = p * BOTTOM_SAND_FILL_RATIO;

    ctx.save();
    traceGlassBulbPath();
    ctx.clip();

    // 1. TOP BULB SAND: fills from neck (0) upward to surfaceY (never leaves bottom gap)
    if (topFrac > 0.001) {
      const topH = Math.pow(topFrac, 0.92) * (Math.abs(BULB_TOP_Y) - 6);
      const surfaceY = -topH;
      const dip = Math.min(14, topH * 0.14);

      ctx.beginPath();
      ctx.moveTo(-BULB_MAX_R - 20, 2);
      ctx.lineTo(-BULB_MAX_R - 20, surfaceY);
      ctx.quadraticCurveTo(0, surfaceY + dip, BULB_MAX_R + 20, surfaceY);
      ctx.lineTo(BULB_MAX_R + 20, 2);
      ctx.closePath();

      const grad = ctx.createLinearGradient(-BULB_MAX_R, surfaceY, BULB_MAX_R, 0);
      grad.addColorStop(0, palette.sandLo);
      grad.addColorStop(0.35, palette.sandHi);
      grad.addColorStop(0.75, palette.sandMid);
      grad.addColorStop(1, palette.sandLo);
      ctx.fillStyle = grad;
      ctx.fill();

      if (grainPattern) {
        ctx.fillStyle = grainPattern;
        ctx.fill();
      }
    }

    // 2. BOTTOM BULB SAND: fills from BULB_BOT_Y upward to rimY with a centered cone peak
    if (botFrac > 0.001) {
      const botH = Math.pow(botFrac, 0.9) * (BULB_BOT_Y - 8);
      const rimY = BULB_BOT_Y - botH;
      const coneH = Math.min(28, botH * 0.28);
      const peakY = Math.max(8, rimY - coneH);
      const span = Math.min(BULB_MAX_R, 28 + botH * 0.48);

      ctx.beginPath();
      ctx.moveTo(-BULB_MAX_R - 20, BULB_BOT_Y + 6);
      ctx.lineTo(-BULB_MAX_R - 20, rimY);
      ctx.lineTo(-span, rimY);
      ctx.lineTo(0, peakY);
      ctx.lineTo(span, rimY);
      ctx.lineTo(BULB_MAX_R + 20, rimY);
      ctx.lineTo(BULB_MAX_R + 20, BULB_BOT_Y + 6);
      ctx.closePath();

      const grad = ctx.createLinearGradient(-BULB_MAX_R, peakY, BULB_MAX_R, BULB_BOT_Y);
      grad.addColorStop(0, palette.sandMid);
      grad.addColorStop(0.45, palette.sandHi);
      grad.addColorStop(0.85, palette.sandMid);
      grad.addColorStop(1, palette.sandLo);
      ctx.fillStyle = grad;
      ctx.fill();

      if (grainPattern) {
        ctx.fillStyle = grainPattern;
        ctx.fill();
      }
    }

    // 3. FALLING STREAM (only when running and sand remains in top bulb)
    if (isFlowing && topFrac > 0.001) {
      const botH = Math.pow(botFrac, 0.9) * (BULB_BOT_Y - 8);
      const targetY = Math.max(12, BULB_BOT_Y - botH - 12);
      const streamStartY = -2;
      const streamEndY = targetY;
      const streamLength = streamEndY - streamStartY;

      const streamGrad = ctx.createLinearGradient(0, streamStartY, 0, streamEndY);
      streamGrad.addColorStop(0, palette.sandHi);
      streamGrad.addColorStop(1, 'rgba(255,255,255,0.08)');
      ctx.fillStyle = streamGrad;
      ctx.fillRect(-1.8, streamStartY, 3.6, streamLength);

      ctx.fillStyle = palette.sandHi;
      for (const g of streamGrains) {
        g.t = (g.t + g.speed * dt) % 1;
        const y = streamStartY + g.t * streamLength;
        const x = g.drift * g.t + Math.sin(g.t * 8 + g.phase) * 0.6;
        ctx.fillRect(x, y, g.size, g.size);
      }

      if (Math.random() < 0.45 && bounceGrains.length < 20) {
        bounceGrains.push({
          x: (Math.random() - 0.5) * 6,
          y: targetY - 2,
          vx: (Math.random() - 0.5) * 26,
          vy: -(10 + Math.random() * 16),
          life: 0.35 + Math.random() * 0.2
        });
      }
    }

    // Bouncing grains
    ctx.fillStyle = palette.sandHi;
    for (let i = bounceGrains.length - 1; i >= 0; i--) {
      const b = bounceGrains[i];
      b.life -= dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vy += 90 * dt;
      if (b.life <= 0) {
        bounceGrains.splice(i, 1);
        continue;
      }
      ctx.fillRect(b.x, b.y, 1.7, 1.7);
    }

    ctx.restore();
  }

  function drawMetalPillar(x, width, refracted) {
    ctx.save();
    ctx.globalAlpha = refracted ? 0.32 : 1;

    const y0 = CAP_TOP_Y + CAP_H * 0.5;
    const y1 = CAP_BOT_Y - CAP_H * 0.5;
    const grad = ctx.createLinearGradient(x - width / 2, 0, x + width / 2, 0);
    grad.addColorStop(0.0, palette.metalLo);
    grad.addColorStop(0.25, palette.metalMid);
    grad.addColorStop(0.48, palette.metalHi);
    grad.addColorStop(0.75, palette.metalMid);
    grad.addColorStop(1.0, palette.metalLo);

    ctx.fillStyle = grad;
    ctx.fillRect(x - width / 2, y0, width, y1 - y0);

    const collars = [y0 + 14, y0 + 26, y1 - 26, y1 - 14];
    for (const cy of collars) {
      const cw = width + 9;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(x - cw / 2, cy - 3.5, cw, 7, 3);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawMetalCap(isTop) {
    const yOuter = isTop ? CAP_TOP_Y : CAP_BOT_Y;
    const yInner = isTop ? CAP_TOP_Y + CAP_H : CAP_BOT_Y - CAP_H;
    const yMin = Math.min(yOuter, yInner);
    const h = Math.abs(yInner - yOuter);

    const grad = ctx.createLinearGradient(-CAP_W / 2, 0, CAP_W / 2, 0);
    grad.addColorStop(0.0, palette.metalLo);
    grad.addColorStop(0.2, palette.metalMid);
    grad.addColorStop(0.45, palette.metalHi);
    grad.addColorStop(0.78, palette.metalMid);
    grad.addColorStop(1.0, palette.metalLo);

    const topW = isTop ? CAP_W : CAP_W - 14;
    const botW = isTop ? CAP_W - 14 : CAP_W;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-topW / 2, yMin);
    ctx.lineTo(topW / 2, yMin);
    ctx.lineTo(botW / 2, yMin + h);
    ctx.lineTo(-botW / 2, yMin + h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.clip();
    ctx.drawImage(metalGrain, -CAP_W / 2, yMin, CAP_W, h);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.fillRect(-CAP_W / 2, isTop ? yMin + 1 : yMin + h - 3, CAP_W, 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fillRect(-CAP_W / 2, isTop ? yMin + h - 2 : yMin, CAP_W, 2);
    ctx.restore();

    const screwXs = [-PILLAR_X, 0, PILLAR_X];
    const screwY = isTop ? yMin - 2 : yMin + h + 2;
    for (const sx of screwXs) {
      ctx.beginPath();
      ctx.ellipse(sx, screwY, 7.5, 3.2, 0, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
    }
  }

  function drawGlassOptics() {
    ctx.save();
    traceGlassBulbPath();

    const tint = ctx.createLinearGradient(-BULB_MAX_R, 0, BULB_MAX_R, 0);
    tint.addColorStop(0, 'rgba(210, 224, 236, 0.08)');
    tint.addColorStop(0.35, 'rgba(255, 255, 255, 0.01)');
    tint.addColorStop(0.65, 'rgba(255, 255, 255, 0.01)');
    tint.addColorStop(1, 'rgba(210, 224, 236, 0.08)');
    ctx.fillStyle = tint;
    ctx.fill();

    ctx.clip();

    ctx.beginPath();
    ctx.ellipse(-46, -104, 11, 46, -0.26, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(46, 104, 11, 46, -0.26, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fill();

    ctx.restore();

    ctx.save();
    traceGlassBulbPath();
    ctx.strokeStyle = 'rgba(235, 242, 248, 0.34)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.restore();
  }

  let dpr = 1;
  let scaleFactor = 1;

  function resize() {
    const stage = canvas.parentElement;
    const rect = stage.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(200, Math.floor(rect.width));
    const h = Math.max(240, Math.floor(rect.height));
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;

    scaleFactor = Math.min((w * 0.88) / LW, (h * 0.94) / LH);
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.ceil(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return [h, m, r].map((v) => String(v).padStart(2, '0')).join(':');
  }

  function setStatus(label) {
    statusEl.textContent = label;
    statusEl.dataset.state = label.toLowerCase();
  }

  function syncInputs(sec) {
    inH.value = Math.floor(sec / 3600);
    inM.value = Math.floor((sec % 3600) / 60);
    inS.value = sec % 60;
  }

  function setDuration(sec) {
    totalDuration = Math.max(1, sec);
    remaining = totalDuration;
    running = false;
    autoFlipping = false;
    autoFlipElapsed = 0;
    btnStart.disabled = false;
    btnStart.textContent = 'Start';
    setStatus('Ready');
    clockEl.textContent = formatTime(remaining);
    syncInputs(totalDuration);
    bounceGrains.length = 0;
  }

  function render(now) {
    if (lastTime === null) lastTime = now;
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    if (running) {
      remaining = Math.max(0, remaining - dt * SPEEDS[speedIdx]);
      clockEl.textContent = formatTime(remaining);
      if (remaining <= 0) {
        running = false;
        remaining = totalDuration;
        clockEl.textContent = formatTime(remaining);
        autoFlipping = true;
        autoFlipElapsed = 0;
        btnStart.disabled = true;
        btnStart.textContent = 'Start';
        bounceGrains.length = 0;
        for (const grain of streamGrains) {
          grain.t = Math.random();
        }
        setStatus('Flipping');
      }
    }

    let flipAngle = 0;
    if (autoFlipping) {
      autoFlipElapsed = Math.min(AUTO_FLIP_DURATION, autoFlipElapsed + dt);
      const t = autoFlipElapsed / AUTO_FLIP_DURATION;
      const eased = t * t * (3 - 2 * t);
      flipAngle = Math.PI * eased;

      if (autoFlipElapsed >= AUTO_FLIP_DURATION) {
        autoFlipping = false;
        autoFlipElapsed = 0;
        flipAngle = 0;
        btnStart.disabled = false;
        setStatus('Ready');
      }
    }

    const progress = autoFlipping ? 1 : (totalDuration > 0 ? 1 - remaining / totalDuration : 1);
    const isFlowing = running && !autoFlipping && remaining > 0;
    updateAudio(isFlowing);

    const cw = canvas.width / dpr;
    const ch = canvas.height / dpr;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cw, ch);

    const cx = cw / 2;
    const cy = ch / 2;

    ctx.save();
    ctx.translate(cx, cy + (CAP_BOT_Y + 6) * scaleFactor);
    ctx.scale(1, 0.2);
    const shadowR = 148 * scaleFactor;
    const sh = ctx.createRadialGradient(0, 0, 8 * scaleFactor, 0, 0, shadowR);
    sh.addColorStop(0, 'rgba(0, 0, 0, 0.68)');
    sh.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
    sh.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = sh;
    ctx.beginPath();
    ctx.arc(0, 0, shadowR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scaleFactor, scaleFactor);
    ctx.rotate(flipAngle);

    drawMetalPillar(0, 8.5, true);
    drawSandVolume(progress, dt, isFlowing);
    drawGlassOptics();
    drawMetalPillar(-PILLAR_X, 9, false);
    drawMetalPillar(PILLAR_X, 9, false);
    drawMetalCap(true);
    drawMetalCap(false);

    ctx.restore();
    ctx.restore();
    requestAnimationFrame(render);
  }

  presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      presetBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      setDuration(Number(btn.dataset.sec));
    });
  });

  themeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      themeBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      document.body.dataset.theme = btn.dataset.theme;
      palette = getThemeColors();
    });
  });

  btnSet.addEventListener('click', () => {
    const h = Math.max(0, Math.min(99, parseInt(inH.value, 10) || 0));
    const m = Math.max(0, Math.min(59, parseInt(inM.value, 10) || 0));
    const s = Math.max(0, Math.min(59, parseInt(inS.value, 10) || 0));
    presetBtns.forEach((b) => b.classList.remove('active'));
    setDuration(h * 3600 + m * 60 + s);
  });

  btnStart.addEventListener('click', () => {
    if (autoFlipping) return;
    initAudio();
    if (remaining <= 0) {
      remaining = totalDuration;
    }
    running = !running;
    btnStart.textContent = running ? 'Pause' : 'Start';
    setStatus(running ? 'Flowing' : 'Paused');
  });

  btnReset.addEventListener('click', () => {
    setDuration(totalDuration);
  });

  btnSpeed.addEventListener('click', () => {
    speedIdx = (speedIdx + 1) % SPEEDS.length;
    btnSpeed.textContent = `${SPEEDS[speedIdx]}x`;
    btnSpeed.classList.toggle('active', speedIdx > 0);
  });

  btnMute.addEventListener('click', () => {
    initAudio();
    soundEnabled = !soundEnabled;
    btnMute.classList.toggle('on', soundEnabled);
    iconSoundOff.style.display = soundEnabled ? 'none' : 'block';
    iconSoundOn.style.display = soundEnabled ? 'block' : 'none';
    updateAudio(running && remaining > 0);
  });

  window.addEventListener('resize', resize);
  resize();
  clockEl.textContent = formatTime(remaining);
  requestAnimationFrame(render);
})();