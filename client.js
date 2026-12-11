let ALL_CHARS = [];
let ALL_STAGES = [];
let songQueue = [];
let currentSongIndex = 0;
let zipCatalog = { charts: [], oggs: [] };

let instAudio = new Audio();
let voiceElements = [];
let isPlayingAudio = false;

const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');
const logBox = document.getElementById('log-box');
const buildBtns = document.querySelectorAll('.build-trigger');
const songTabs = document.getElementById('song-tabs');
const tabsContainer = document.getElementById('song-tabs-container');
const playPauseBtn = document.getElementById('play-pause-btn');
const audioSeek = document.getElementById('audio-seek');
const timeReadout = document.getElementById('time-readout');
const swapListEl = document.getElementById('swap-list');
const fxListEl = document.getElementById('fx-list');
const jogIds = ['jog-m5', 'jog-m1', 'jog-m01', 'jog-p01', 'jog-p1', 'jog-p5'];

async function initApp() {
  const res = await fetch('/api/init');
  const data = await res.json();
  ALL_CHARS = data.charList || [];
  ALL_STAGES = data.stageList || [];

  document.getElementById('map-select').innerHTML = ALL_STAGES.map(s => `<option value="${s}" ${s === 'kills' ? 'selected' : ''}>${s}</option>`).join('');
  document.getElementById('opp-select').innerHTML = ALL_CHARS.map(c => `<option value="${c}" ${c === 'redOW' ? 'selected' : ''}>${c}</option>`).join('');
  document.getElementById('p1-select').innerHTML = ALL_CHARS.map(c => `<option value="${c}" ${c === 'blue-ow' ? 'selected' : ''}>${c}</option>`).join('');
  document.getElementById('gf-select').innerHTML = ALL_CHARS.map(c => `<option value="${c}" ${c === 'gf' ? 'selected' : ''}>${c}</option>`).join('');
  document.getElementById('icon-select').innerHTML = data.sortedIcons.map(ic => `<option value="${ic}" ${ic === 'redkill' ? 'selected' : ''}>${ic}</option>`).join('');
  document.getElementById('portrait-select').innerHTML = data.sortedPortraits.map(pt => `<option value="${pt}" ${pt === 'ow' ? 'selected' : ''}>${pt}</option>`).join('');
  document.getElementById('preset-selector').innerHTML = '<option value="">-- Tap to Choose an Official Impostor Legacy Song Preset --</option>' +
    data.songPresets.map(s => `<option value="${s.id}" data-stage="${s.stage}" data-p1="${s.p1}" data-p2="${s.p2}" data-gf="${s.gf}">[${s.stage}] ${s.title} (${s.p2} vs ${s.p1})</option>`).join('');

  updateVisualPreviews(false, true);
}
initApp();

function setBuildDisabled(state, text) {
  buildBtns.forEach(b => { b.disabled = state; if (text) b.textContent = text; });
}
function setAudioControlsDisabled(state) {
  playPauseBtn.disabled = state;
  audioSeek.disabled = state;
  jogIds.forEach(id => { document.getElementById(id).disabled = state; });
}
function log(msg) { logBox.textContent += msg + '\n'; logBox.scrollTop = logBox.scrollHeight; }
function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, '0');
  return String(m).padStart(2, '0') + ':' + s;
}

function seekBy(deltaSec) {
  if (!instAudio.src) return;
  const maxDur = instAudio.duration || 300;
  const nextT = Math.max(0, Math.min(maxDur, (instAudio.currentTime || 0) + deltaSec));
  instAudio.currentTime = nextT;
  voiceElements.forEach(v => { v.currentTime = nextT; });
  updateAudioTimelineUI();
}
document.getElementById('jog-m5').onclick  = () => seekBy(-5);
document.getElementById('jog-m1').onclick  = () => seekBy(-1);
document.getElementById('jog-m01').onclick = () => seekBy(-0.1);
document.getElementById('jog-p01').onclick = () => seekBy(0.1);
document.getElementById('jog-p1').onclick  = () => seekBy(1);
document.getElementById('jog-p5').onclick  = () => seekBy(5);

async function setupBrowserAudioForSong(songItem) {
  pauseBrowserAudio();
  voiceElements = [];
  if (!songItem || !songItem.instEntry) { setAudioControlsDisabled(true); return; }
  try {
    const instBlob = new Blob([await songItem.instEntry.async('uint8array')], { type: 'audio/ogg' });
    instAudio.src = URL.createObjectURL(instBlob);
    for (const v of (songItem.voiceEntries || [])) {
      const vBlob = new Blob([await v.file.async('uint8array')], { type: 'audio/ogg' });
      voiceElements.push(new Audio(URL.createObjectURL(vBlob)));
    }
    setAudioControlsDisabled(false);
    instAudio.onloadedmetadata = () => { audioSeek.max = instAudio.duration || 100; };
  } catch (e) { log('⚠️ Audio preview error: ' + e.message); }
}

function pauseBrowserAudio() {
  isPlayingAudio = false;
  instAudio.pause();
  voiceElements.forEach(v => v.pause());
  playPauseBtn.textContent = '▶ Play';
}

playPauseBtn.addEventListener('click', () => {
  if (!instAudio.src) return;
  if (isPlayingAudio) {
    pauseBrowserAudio();
  } else {
    isPlayingAudio = true;
    const t = instAudio.currentTime;
    instAudio.play();
    voiceElements.forEach(v => { v.currentTime = t; v.play(); });
    playPauseBtn.textContent = '⏸ Pause';
  }
});

audioSeek.addEventListener('input', () => {
  const t = parseFloat(audioSeek.value) || 0;
  instAudio.currentTime = t;
  voiceElements.forEach(v => { v.currentTime = t; });
  updateAudioTimelineUI();
});

instAudio.addEventListener('timeupdate', updateAudioTimelineUI);
instAudio.addEventListener('ended', pauseBrowserAudio);

let lastPreviewedOpp = '', lastPreviewedP1 = '', lastPreviewedStage = '';

async function updateAudioTimelineUI() {
  const curSec = instAudio.currentTime || 0;
  audioSeek.value = curSec;
  const s = songQueue[currentSongIndex];
  const bpm = (s && s.bpm) || 120;
  const curSection = Math.floor(curSec / ((60 / bpm) * 4)) + 1;
  timeReadout.textContent = formatTime(curSec) + ' / Sec #' + curSection;
  if (!s) return;

  let activeOpp = s.p2, activeP1 = s.p1, activeStage = s.stage, isBlackout = false, isFlashingWhite = false;
  const sortedSwaps = [...(s.swaps || [])].sort((a, b) => a.timeSec - b.timeSec);
  for (const sw of sortedSwaps) {
    const t = Number(sw.timeSec) || 0;
    const preBlack = Number(sw.blackoutBeforeSec) || 0;
    if (preBlack > 0 && curSec >= (t - preBlack) && curSec < t) isBlackout = true;
    if (curSec >= t) {
      if (sw.char) {
        if (sw.target === 'dad') activeOpp = sw.char;
        if (sw.target === 'bf') activeP1 = sw.char;
      }
      if (sw.stage) activeStage = (sw.stage === '__orig__') ? s.stage : sw.stage;
      if (sw.flashOnSwap && curSec <= t + (Number(sw.flashDur) || 0.5)) isFlashingWhite = true;
    }
  }

  const sortedFx = [...(s.fxTriggers || [])].sort((a, b) => a.timeSec - b.timeSec);
  for (const fx of sortedFx) {
    const t = Number(fx.timeSec) || 0, dur = Number(fx.duration) || 0.6;
    if (fx.type === 'flash' && curSec >= t && curSec <= t + dur) isFlashingWhite = true;
    else if (fx.type === 'blackout_timed' && curSec >= t && curSec <= t + dur) isBlackout = true;
    else if (fx.type === 'blackout_on' && curSec >= t) isBlackout = true;
    else if (fx.type === 'blackout_off' && curSec >= t) {
      isBlackout = false;
      if (curSec <= t + dur) isFlashingWhite = true;
    }
  }

  const fxOverlay = document.getElementById('fp-fx-overlay');
  const stripEl = document.getElementById('stage-preview-strip');
  if (isFlashingWhite) {
    fxOverlay.style.background = '#ffffff'; fxOverlay.style.opacity = '0.85'; stripEl.style.filter = 'brightness(2.5)';
  } else if (isBlackout) {
    fxOverlay.style.background = '#000000'; fxOverlay.style.opacity = '0.96'; stripEl.style.filter = 'brightness(0.05)';
  } else {
    fxOverlay.style.opacity = '0'; stripEl.style.filter = 'none';
  }

  document.getElementById('opp-preview-label').textContent = '🔪 Opponent: ' + activeOpp;
  document.getElementById('p1-preview-label').textContent = '🎤 Player: ' + activeP1;

  if (activeOpp !== lastPreviewedOpp) {
    lastPreviewedOpp = activeOpp;
    fetch('/api/char?name=' + encodeURIComponent(activeOpp)).then(r => r.json()).then(d => {
      if (d.found && d.spriteUrl) document.getElementById('prev-opp').innerHTML = '<img class="sheet" src="' + d.spriteUrl + '">';
    }).catch(() => {});
  }
  if (activeP1 !== lastPreviewedP1) {
    lastPreviewedP1 = activeP1;
    fetch('/api/char?name=' + encodeURIComponent(activeP1)).then(r => r.json()).then(d => {
      if (d.found && d.spriteUrl) document.getElementById('prev-p1').innerHTML = '<img class="sheet" src="' + d.spriteUrl + '">';
    }).catch(() => {});
  }
  if (activeStage !== lastPreviewedStage) {
    lastPreviewedStage = activeStage;
    fetch('/api/stage?name=' + encodeURIComponent(activeStage)).then(r => r.json()).then(d => {
      if (d.previewUrls && d.previewUrls[0]) document.getElementById('prev-stage').innerHTML = '<img class="sheet" src="' + d.previewUrls[0] + '">';
    }).catch(() => {});
  }
}

document.getElementById('add-swap-btn').addEventListener('click', () => {
  const s = songQueue[currentSongIndex];
  if (!s) return alert('Upload a .ZIP song first!');
  s.swaps.push({ timeSec: Number((instAudio.currentTime || 5).toFixed(2)), target: 'dad', char: '', stage: '', blackoutBeforeSec: 0, flashOnSwap: true, flashDur: 0.5 });
  renderSwapsForCurrentSong();
});

document.getElementById('add-fx-btn').addEventListener('click', () => {
  const s = songQueue[currentSongIndex];
  if (!s) return alert('Upload a .ZIP song first!');
  if (!s.fxTriggers) s.fxTriggers = [];
  s.fxTriggers.push({ timeSec: Number((instAudio.currentTime || 5).toFixed(2)), type: 'flash', duration: 0.6 });
  renderFxTriggersForCurrentSong();
});

function renderSwapsForCurrentSong() {
  swapListEl.innerHTML = '';
  const s = songQueue[currentSongIndex];
  if (!s || !s.swaps) return;
  s.swaps.forEach((sw, idx) => {
    const card = document.createElement('div');
    card.className = 'swap-card';
    const charOpts = '<option value="">-- Keep Character --</option>' + ALL_CHARS.map(c => '<option value="' + c + '" ' + (sw.char === c ? 'selected' : '') + '>' + c + '</option>').join('');
    const stageOpts = '<option value="">-- Keep Current Map --</option><option value="__orig__" ' + (sw.stage === '__orig__' ? 'selected' : '') + '>🔄 Restore 00:00 Map</option>' +
      ALL_STAGES.map(st => '<option value="' + st + '" ' + (sw.stage === st ? 'selected' : '') + '>🗺️ Map: ' + st + '</option>').join('');

    card.innerHTML = '<div class="swap-thumb" id="swap-thumb-' + idx + '"><span>Empty<br>(Pick)</span></div>' +
      '<div><div class="swap-fields" style="grid-template-columns:0.75fr 0.9fr 1.15fr 1.15fr;">' +
      '<div><label style="margin-top:0;">Time (s)</label><input type="number" step="0.1" min="0" class="sw-time" value="' + sw.timeSec + '"></div>' +
      '<div><label style="margin-top:0;">Side</label><select class="sw-target"><option value="dad" ' + (sw.target === 'dad' ? 'selected' : '') + '>Opponent (Left)</option><option value="bf" ' + (sw.target === 'bf' ? 'selected' : '') + '>Player (Right)</option><option value="gf" ' + (sw.target === 'gf' ? 'selected' : '') + '>GF (Center)</option></select></div>' +
      '<div><label style="margin-top:0;">Character Swap</label><select class="sw-char">' + charOpts + '</select></div>' +
      '<div><label style="margin-top:0;color:var(--cyan);">🗺️ Map Swap</label><select class="sw-stage">' + stageOpts + '</select></div>' +
      '</div><div class="swap-fx-inline">' +
      '<label>🌑 Blackout Before (s): <input type="number" step="0.1" min="0" max="10" class="sw-blackout" value="' + (sw.blackoutBeforeSec || 0) + '" style="width:62px;padding:2px 5px;font-size:14px;"></label>' +
      '<label><input type="checkbox" class="sw-flash" ' + (sw.flashOnSwap ? 'checked' : '') + '> ⚡ Flash White</label>' +
      '</div></div><button type="button" class="del-swap-btn" style="background:#21262d;color:#ff6b6b;border:1px solid var(--border);border-radius:6px;padding:7px 9px;cursor:pointer;">✕</button>';

    const thumbBox = card.querySelector('#swap-thumb-' + idx);
    async function refreshThumb() {
      if (sw.char) {
        try {
          const d = await (await fetch('/api/char?name=' + encodeURIComponent(sw.char))).json();
          thumbBox.innerHTML = (d.found && d.spriteUrl) ? '<img src="' + d.spriteUrl + '">' : '<span>' + sw.char + '</span>';
          return;
        } catch (e) {}
      }
      if (sw.stage && sw.stage !== '__orig__') {
        try {
          const st = await (await fetch('/api/stage?name=' + encodeURIComponent(sw.stage))).json();
          if (st.previewUrls && st.previewUrls[0]) { thumbBox.innerHTML = '<img src="' + st.previewUrls[0] + '">'; return; }
        } catch (e) {}
      }
      thumbBox.innerHTML = '<span>Empty<br>(Pick)</span>';
    }
    refreshThumb();
    card.querySelector('.sw-time').oninput = (e) => { sw.timeSec = parseFloat(e.target.value) || 0; };
    card.querySelector('.sw-target').onchange = (e) => { sw.target = e.target.value; };
    card.querySelector('.sw-char').onchange = (e) => { sw.char = e.target.value; refreshThumb(); };
    card.querySelector('.sw-stage').onchange = (e) => { sw.stage = e.target.value; refreshThumb(); };
    card.querySelector('.sw-blackout').oninput = (e) => { sw.blackoutBeforeSec = parseFloat(e.target.value) || 0; };
    card.querySelector('.sw-flash').onchange = (e) => { sw.flashOnSwap = e.target.checked; };
    card.querySelector('.del-swap-btn').onclick = () => { s.swaps.splice(idx, 1); renderSwapsForCurrentSong(); };
    swapListEl.appendChild(card);
  });
}

function renderFxTriggersForCurrentSong() {
  fxListEl.innerHTML = '';
  const s = songQueue[currentSongIndex];
  if (!s || !s.fxTriggers) return;
  s.fxTriggers.forEach((fx, idx) => {
    const card = document.createElement('div');
    card.className = 'swap-card fx-card';
    card.innerHTML = '<div style="font-size:1.3rem;text-align:center;">✨</div><div class="swap-fields">' +
      '<div><label style="margin-top:0;">Time (s)</label><input type="number" step="0.1" min="0" class="fx-time" value="' + fx.timeSec + '"></div>' +
      '<div><label style="margin-top:0;">Effect Type</label><select class="fx-type">' +
      '<option value="flash" ' + (fx.type === 'flash' ? 'selected' : '') + '>⚡ Flash Screen White</option>' +
      '<option value="blackout_timed" ' + (fx.type === 'blackout_timed' ? 'selected' : '') + '>🌑 Blackout Screen & UI (Timed)</option>' +
      '<option value="blackout_on" ' + (fx.type === 'blackout_on' ? 'selected' : '') + '>🌑 Blackout Screen & UI (Stay Black)</option>' +
      '<option value="blackout_off" ' + (fx.type === 'blackout_off' ? 'selected' : '') + '>☀️ Restore Screen & UI + Flash</option>' +
      '</select></div><div><label style="margin-top:0;">How Long (s)</label><input type="number" step="0.1" min="0.1" max="30" class="fx-dur" value="' + (fx.duration || 0.6) + '"></div></div>' +
      '<button type="button" class="del-fx-btn" style="background:#21262d;color:#ff6b6b;border:1px solid var(--border);border-radius:6px;padding:7px 9px;cursor:pointer;">✕</button>';
    card.querySelector('.fx-time').oninput = (e) => { fx.timeSec = parseFloat(e.target.value) || 0; };
    card.querySelector('.fx-type').onchange = (e) => { fx.type = e.target.value; };
    card.querySelector('.fx-dur').oninput = (e) => { fx.duration = parseFloat(e.target.value) || 0.6; };
    card.querySelector('.del-fx-btn').onclick = () => { s.fxTriggers.splice(idx, 1); renderFxTriggersForCurrentSong(); };
    fxListEl.appendChild(card);
  });
}

async function formatIconTo300x150(blob) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 300; canvas.height = 150;
      const ctx = canvas.getContext('2d');
      if (img.width >= img.height * 1.65) {
        ctx.drawImage(img, 0, 0, 300, 150);
      } else {
        const scale = Math.min(140 / img.width, 140 / img.height);
        const w = img.width * scale, h = img.height * scale, ox = (150 - w) / 2, oy = (150 - h) / 2;
        ctx.drawImage(img, ox, oy, w, h); ctx.drawImage(img, 150 + ox, oy, w, h);
      }
      canvas.toBlob(resolve, 'image/png');
    };
    img.onerror = reject; img.src = URL.createObjectURL(blob);
  });
}

async function ensurePngBlob(blob) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      c.getContext('2d').drawImage(img, 0, 0); c.toBlob(resolve, 'image/png');
    };
    img.onerror = reject; img.src = URL.createObjectURL(blob);
  });
}

function rgbToHex(rgbStr) {
  const p = (rgbStr || '255,0,0').split(',').map(n => Math.max(0, Math.min(255, parseInt(n.trim(), 10) || 0)));
  while (p.length < 3) p.push(0);
  return '#' + p.slice(0, 3).map(x => x.toString(16).padStart(2, '0')).join('');
}
function hexToRgb(hex) {
  const num = parseInt(hex.replace('#', ''), 16);
  return ((num >> 16) & 255) + ',' + ((num >> 8) & 255) + ',' + (num & 255);
}

const colorPicker = document.getElementById('color-picker');
const rgbInput = document.getElementById('rgb-input');
colorPicker.addEventListener('input', () => { rgbInput.value = hexToRgb(colorPicker.value); updateFreeplayMockup(); saveCurrentSongToQueue(); });
rgbInput.addEventListener('input', () => { colorPicker.value = rgbToHex(rgbInput.value); updateFreeplayMockup(); saveCurrentSongToQueue(); });

const iconSelect = document.getElementById('icon-select');
const iconInput = document.getElementById('icon-input');
iconSelect.addEventListener('change', () => {
  iconInput.value = iconSelect.value;
  if (songQueue[currentSongIndex]) { songQueue[currentSongIndex].customIconBlob = null; songQueue[currentSongIndex].customIconUrl = null; }
  updateFreeplayMockup(); saveCurrentSongToQueue();
});
iconInput.addEventListener('input', () => { iconSelect.value = iconInput.value; updateFreeplayMockup(); saveCurrentSongToQueue(); });

const portraitSelect = document.getElementById('portrait-select');
const portraitInput = document.getElementById('portrait-input');
portraitSelect.addEventListener('change', () => {
  portraitInput.value = portraitSelect.value;
  if (songQueue[currentSongIndex]) { songQueue[currentSongIndex].customPortraitBlob = null; songQueue[currentSongIndex].customPortraitUrl = null; }
  updateFreeplayMockup(); saveCurrentSongToQueue();
});
portraitInput.addEventListener('input', () => { portraitSelect.value = portraitInput.value; updateFreeplayMockup(); saveCurrentSongToQueue(); });

document.getElementById('custom-icon-file').addEventListener('change', async (e) => {
  const file = e.target.files[0]; if (!file) return;
  const formattedBlob = await formatIconTo300x150(file);
  const urlObj = URL.createObjectURL(formattedBlob);
  const cleanName = 'customicon_' + file.name.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 12);
  iconInput.value = cleanName;
  if (songQueue[currentSongIndex]) { songQueue[currentSongIndex].customIconBlob = formattedBlob; songQueue[currentSongIndex].customIconUrl = urlObj; }
  document.getElementById('fp-icon-img').src = urlObj; saveCurrentSongToQueue();
});

document.getElementById('custom-portrait-file').addEventListener('change', async (e) => {
  const file = e.target.files[0]; if (!file) return;
  const pngBlob = await ensurePngBlob(file);
  const urlObj = URL.createObjectURL(pngBlob);
  const cleanName = 'customport_' + file.name.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 12);
  portraitInput.value = cleanName;
  if (songQueue[currentSongIndex]) { songQueue[currentSongIndex].customPortraitBlob = pngBlob; songQueue[currentSongIndex].customPortraitUrl = urlObj; }
  document.getElementById('fp-portrait-img').src = urlObj; saveCurrentSongToQueue();
});

document.getElementById('custom-stage-file').addEventListener('change', async (e) => {
  const file = e.target.files[0]; if (!file) return;
  const pngBlob = await ensurePngBlob(file);
  const urlObj = URL.createObjectURL(pngBlob);
  const cleanStage = 'custombg_' + file.name.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 10);
  document.getElementById('stage-input').value = cleanStage;
  if (songQueue[currentSongIndex]) { songQueue[currentSongIndex].customStageBlob = pngBlob; songQueue[currentSongIndex].customStageUrl = urlObj; }
  document.getElementById('prev-stage').innerHTML = '<img class="sheet" src="' + urlObj + '">'; saveCurrentSongToQueue();
});

const stageLayerSelect = document.getElementById('stage-layer-select');
let currentStageUrls = [];
stageLayerSelect.addEventListener('change', () => {
  const idx = parseInt(stageLayerSelect.value, 10) || 0;
  if (currentStageUrls[idx]) {
    document.getElementById('prev-stage').innerHTML = '<img class="sheet" src="' + currentStageUrls[idx] + '">';
    if (songQueue[currentSongIndex]) songQueue[currentSongIndex].selectedLayerIdx = idx;
  }
});

async function updateFreeplayMockup() {
  document.getElementById('fp-header-text').textContent = document.getElementById('week-title').value.trim() || 'CUSTOM COVERS';
  document.getElementById('fp-title-text').textContent = document.getElementById('song-name').value.trim() || 'CUSTOM COVER';
  document.getElementById('fp-artist-text').textContent = '♪ ' + (document.getElementById('artist-name').value.trim() || 'Custom');
  const rgb = document.getElementById('rgb-input').value.trim() || '255,0,0';
  document.getElementById('fp-glow').style.background = 'linear-gradient(90deg, rgba(0,0,0,0) 20%, rgba(' + rgb + ', 0.65) 100%)';

  const curSong = songQueue[currentSongIndex];
  const iconName = document.getElementById('icon-input').value.trim() || 'redkill';
  document.getElementById('fp-icon-img').src = (curSong && curSong.customIconUrl) ? curSong.customIconUrl : ('/api/icon-img?name=' + encodeURIComponent(iconName));

  const portName = document.getElementById('portrait-input').value.trim() || 'ow';
  if (curSong && curSong.customPortraitUrl) {
    document.getElementById('fp-portrait-img').src = curSong.customPortraitUrl;
  } else {
    document.getElementById('fp-portrait-img').src = '/api/portrait-img?name=' + encodeURIComponent(portName);
  }
}

async function updateVisualPreviews(autoFillOpponentAppearance = false, loadStageCoords = false) {
  const opp = document.getElementById('p2-input').value.trim();
  const p1 = document.getElementById('p1-input').value.trim();
  const stage = document.getElementById('stage-input').value.trim();
  const curSong = songQueue[currentSongIndex];

  document.getElementById('opp-preview-label').textContent = '🔪 Opponent: ' + opp;
  document.getElementById('p1-preview-label').textContent = '🎤 Player: ' + p1;

  try {
    const d = await (await fetch('/api/char?name=' + encodeURIComponent(opp))).json();
    document.getElementById('prev-opp').innerHTML = (d.found && d.spriteUrl) ? '<img class="sheet" src="' + d.spriteUrl + '">' : '<span>' + opp + '</span>';
    if (d.found && autoFillOpponentAppearance && (!curSong || !curSong.customIconBlob)) {
      document.getElementById('icon-input').value = d.healthicon || opp;
      document.getElementById('icon-select').value = d.healthicon || opp;
      document.getElementById('rgb-input').value = d.rgb || '255,0,0';
      document.getElementById('color-picker').value = rgbToHex(d.rgb || '255,0,0');
    }
  } catch (e) {}

  try {
    const d = await (await fetch('/api/char?name=' + encodeURIComponent(p1))).json();
    document.getElementById('prev-p1').innerHTML = (d.found && d.spriteUrl) ? '<img class="sheet" src="' + d.spriteUrl + '">' : '<span>' + p1 + '</span>';
  } catch (e) {}

  const stageBox = document.getElementById('prev-stage');
  if (curSong && curSong.customStageUrl) {
    stageBox.innerHTML = '<img class="sheet" src="' + curSong.customStageUrl + '">';
  } else {
    try {
      const d = await (await fetch('/api/stage?name=' + encodeURIComponent(stage))).json();
      currentStageUrls = d.previewUrls || [];
      stageLayerSelect.innerHTML = '';
      if (d.layerNames && d.layerNames.length > 0) {
        d.layerNames.forEach((ln, idx) => {
          const opt = document.createElement('option'); opt.value = idx; opt.textContent = 'Layer ' + (idx + 1) + ': ' + ln;
          stageLayerSelect.appendChild(opt);
        });
        const selIdx = (curSong && curSong.selectedLayerIdx < currentStageUrls.length) ? curSong.selectedLayerIdx : 0;
        stageLayerSelect.value = selIdx;
        stageBox.innerHTML = '<img class="sheet" src="' + currentStageUrls[selIdx] + '">';
      } else {
        stageLayerSelect.innerHTML = '<option value="0">Built-in Stage</option>';
        stageBox.innerHTML = '<span style="font-size:0.7rem;color:var(--cyan);"><strong>' + stage + '</strong></span>';
      }
      if (loadStageCoords && d.stageData) {
        const sd = d.stageData;
        if (Array.isArray(sd.opponent)) document.getElementById('opp-xy').value = sd.opponent.join(', ');
        if (Array.isArray(sd.boyfriend)) document.getElementById('bf-xy').value = sd.boyfriend.join(', ');
        if (Array.isArray(sd.girlfriend)) document.getElementById('gf-xy').value = sd.girlfriend.join(', ');
        if (sd.defaultZoom) document.getElementById('stage-zoom').value = sd.defaultZoom;
      }
    } catch (e) {}
  }
  updateFreeplayMockup();
}

document.getElementById('clear-queue-btn').addEventListener('click', () => {
  pauseBrowserAudio(); songQueue = []; currentSongIndex = 0; updateTabs();
  swapListEl.innerHTML = ''; fxListEl.innerHTML = ''; setBuildDisabled(true);
  log('🗑️ Cleared song queue.');
});

document.getElementById('preset-selector').addEventListener('change', (e) => {
  const opt = e.target.selectedOptions[0]; if (!opt || !opt.value) return;
  if (songQueue[currentSongIndex]) { songQueue[currentSongIndex].customStageBlob = null; songQueue[currentSongIndex].selectedLayerIdx = 0; }
  document.getElementById('map-select').value = opt.dataset.stage; document.getElementById('stage-input').value = opt.dataset.stage;
  document.getElementById('opp-select').value = opt.dataset.p2; document.getElementById('p2-input').value = opt.dataset.p2;
  document.getElementById('p1-select').value = opt.dataset.p1; document.getElementById('p1-input').value = opt.dataset.p1;
  document.getElementById('gf-select').value = opt.dataset.gf; document.getElementById('gf-input').value = opt.dataset.gf;
  saveCurrentSongToQueue();
  updateVisualPreviews(true, true).then(saveCurrentSongToQueue);
});

['map', 'opp', 'p1', 'gf'].forEach(prefix => {
  const sel = document.getElementById(prefix + '-select');
  const inp = document.getElementById(prefix === 'map' ? 'stage-input' : (prefix === 'opp' ? 'p2-input' : prefix + '-input'));
  sel.addEventListener('change', () => {
    inp.value = sel.value;
    if (prefix === 'map' && songQueue[currentSongIndex]) { songQueue[currentSongIndex].customStageBlob = null; songQueue[currentSongIndex].customStageUrl = null; songQueue[currentSongIndex].selectedLayerIdx = 0; }
    saveCurrentSongToQueue();
    updateVisualPreviews(prefix === 'opp', prefix === 'map').then(saveCurrentSongToQueue);
  });
  inp.addEventListener('input', () => {
    sel.value = inp.value;
    saveCurrentSongToQueue();
    updateVisualPreviews(prefix === 'opp', prefix === 'map').then(saveCurrentSongToQueue);
  });
});

['week-title', 'song-name', 'artist-name', 'scroll-speed', 'diff-select', 'opp-xy', 'bf-xy', 'gf-xy', 'stage-zoom'].forEach(id => {
  document.getElementById(id).addEventListener('input', () => { updateFreeplayMockup(); saveCurrentSongToQueue(); });
});

dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('hover'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('hover'));
dropZone.addEventListener('drop', (e) => { e.preventDefault(); dropZone.classList.remove('hover'); if (e.dataTransfer.files.length) handleIncomingFiles(Array.from(e.dataTransfer.files)); });
fileInput.addEventListener('change', (e) => { if (e.target.files.length) handleIncomingFiles(Array.from(e.target.files)); });

async function handleIncomingFiles(files) {
  const jsonFiles = files.filter(f => f.name.toLowerCase().endsWith('.json'));
  const oggFiles = files.filter(f => f.name.toLowerCase().endsWith('.ogg'));
  for (const file of files) {
    if (file.name.toLowerCase().endsWith('.zip')) {
      await processZipMultiSong(file);
    }
  }
  if (jsonFiles.length > 0) {
    await processRawJsonAndOggFiles(jsonFiles, oggFiles);
  }
}

// Parse events array (from normal.json AND events.json) into editable Character Swaps, Map Swaps, and FX Triggers!
function extractTimelineFromEventsArray(eventsArr, loadedSwaps, loadedMapSwaps, loadedFx) {
  if (!Array.isArray(eventsArr)) return;
  eventsArr.forEach(evGroup => {
    if (!Array.isArray(evGroup) || !Array.isArray(evGroup[1])) return;
    const tSec = Number(((Number(evGroup[0]) || 0) / 1000).toFixed(2));
    evGroup[1].forEach(ev => {
      if (!Array.isArray(ev)) return;
      const name = ev[0], v1 = String(ev[1] || ''), v2 = String(ev[2] || '');
      if (name === 'Change Character') {
        loadedSwaps.push({ timeSec: tSec, target: v1 || 'dad', char: v2, blackoutBeforeSec: 0, flashOnSwap: false });
      } else if (name === 'Legacy' && v1 === 'custom_mapswap') {
        loadedMapSwaps.push({ timeSec: tSec, stage: v2 || 'polus', flashOnSwap: false });
      } else if (name === 'Legacy' && v1 === 'custom_black_on') {
        loadedFx.push({ timeSec: tSec, type: 'blackout_on', duration: 0.6 });
      } else if (name === 'Legacy' && v1 === 'custom_black_off') {
        loadedFx.push({ timeSec: tSec, type: 'blackout_off', duration: 0.6 });
      } else if (name === 'flash') {
        loadedFx.push({ timeSec: tSec, type: 'flash', duration: 0.55 });
      }
    });
  });
}

// Allow dropping raw normal.json / chart.json (+ optional .ogg files) to edit existing song data!
async function processRawJsonAndOggFiles(jsonFiles, oggFiles) {
  let chartObj = null, chartPath = '', eventsArr = [];
  for (const jf of jsonFiles) {
    try {
      const parsed = JSON.parse(await jf.text());
      if (jf.name.toLowerCase().includes('events') && parsed.song && Array.isArray(parsed.song.events)) {
        eventsArr.push(...parsed.song.events);
      } else if (parsed.song && Array.isArray(parsed.song.notes)) {
        chartObj = parsed; chartPath = jf.name;
      } else if (parsed.notes && typeof parsed.notes === 'object') {
        chartObj = parsed; chartPath = jf.name;
      }
    } catch (e) {}
  }
  if (!chartObj) return log('❌ Could not find a valid song chart inside the uploaded JSON file(s).');

  const instFile = oggFiles.find(f => /inst/i.test(f.name)) || oggFiles[0] || null;
  const voiceFiles = oggFiles.filter(f => f !== instFile).map(f => ({
    path: f.name,
    file: { async: async () => new Uint8Array(await f.arrayBuffer()) }
  }));

  const isVslice = !!(chartObj.notes && !chartObj.song);
  const s = isVslice ? {} : chartObj.song;
  const loadedSwaps = [], loadedMapSwaps = [], loadedFx = [];
  if (Array.isArray(s.events)) extractTimelineFromEventsArray(s.events, loadedSwaps, loadedMapSwaps, loadedFx);
  extractTimelineFromEventsArray(eventsArr, loadedSwaps, loadedMapSwaps, loadedFx);

  songQueue.push({
    title: s.song || chartPath.replace(/\.json$/i, ''),
    artist: 'Custom',
    speed: s.speed || 2.4,
    bpm: s.bpm || 120,
    diffKey: isVslice ? Object.keys(chartObj.notes)[0] : '0',
    stage: s.stage || document.getElementById('stage-input').value || 'kills',
    p1: s.player1 || document.getElementById('p1-input').value || 'blue-ow',
    p2: s.player2 || document.getElementById('p2-input').value || 'redOW',
    gf: s.gfVersion || s.player3 || document.getElementById('gf-input').value || 'gf',
    oppXY: '180, 100', bfXY: '465, 112', gfXY: '300, -1000', stageZoom: 0.9, selectedLayerIdx: 0,
    swaps: loadedSwaps, mapSwaps: loadedMapSwaps, fxTriggers: loadedFx,
    icon: 'redkill', portrait: 'ow', rgb: '255,0,0',
    type: isVslice ? 'vslice' : 'psych',
    vsliceChart: isVslice ? chartObj : null, vsliceMeta: null,
    psychCharts: isVslice ? [] : [{ path: chartPath, data: chartObj }],
    chartPath,
    instEntry: instFile ? { async: async () => new Uint8Array(await instFile.arrayBuffer()) } : null,
    instPath: instFile ? instFile.name : '(No Inst.ogg uploaded)',
    oppVoicePath: '', playVoicePath: '', voiceEntries: voiceFiles
  });
  log('✅ Loaded Existing Song Data from JSON: "' + songQueue[songQueue.length - 1].title + '" (' + loadedSwaps.length + ' char swaps, ' + loadedMapSwaps.length + ' map swaps)');
  updateTabs(); loadSongIntoUI(songQueue.length - 1); setBuildDisabled(false);
}

const inspChartSel = document.getElementById('insp-chart-select');
const inspInstSel = document.getElementById('insp-inst-select');
const inspOppVoiceSel = document.getElementById('insp-opp-voice-select');
const inspPlayVoiceSel = document.getElementById('insp-play-voice-select');
const mapSwapListEl = document.getElementById('map-swap-list');
const addMapBtn = document.getElementById('add-map-btn');

if (addMapBtn) {
  addMapBtn.addEventListener('click', () => {
    const s = songQueue[currentSongIndex];
    if (!s) return alert('Upload a .ZIP or .JSON song first!');
    if (!s.mapSwaps) s.mapSwaps = [];
    s.mapSwaps.push({ timeSec: Number((instAudio.currentTime || 5).toFixed(2)), stage: 'polus', flashOnSwap: true });
    renderMapSwapsForCurrentSong();
  });
}

function renderMapSwapsForCurrentSong() {
  if (!mapSwapListEl) return;
  mapSwapListEl.innerHTML = '';
  const s = songQueue[currentSongIndex];
  if (!s) return;
  if (!s.mapSwaps) s.mapSwaps = [];

  s.mapSwaps.forEach((msw, idx) => {
    const card = document.createElement('div');
    card.className = 'swap-card';
    card.style.borderColor = 'var(--cyan)';
    const stageOpts = '<option value="__orig__" ' + (msw.stage === '__orig__' ? 'selected' : '') + '>🔄 Restore 00:00 Starting Map</option>' +
      ALL_STAGES.map(st => '<option value="' + st + '" ' + (msw.stage === st ? 'selected' : '') + '>🗺️ ' + st + '</option>').join('');

    card.innerHTML = '<div class="swap-thumb" id="map-thumb-' + idx + '"><span>Map</span></div>' +
      '<div><div class="swap-fields" style="grid-template-columns:0.85fr 1.5fr;">' +
      '<div><label style="margin-top:0;color:var(--cyan);">Map Swap Time (s)</label><input type="number" step="0.1" min="0" class="msw-time" value="' + msw.timeSec + '"></div>' +
      '<div><label style="margin-top:0;color:var(--cyan);">New Map / Stage Background</label><select class="msw-stage">' + stageOpts + '</select></div>' +
      '</div><div class="swap-fx-inline">' +
      '<label><input type="checkbox" class="msw-flash" ' + (msw.flashOnSwap ? 'checked' : '') + '> ⚡ Flash White When Map Swaps</label>' +
      '</div></div><button type="button" class="del-msw-btn" style="background:#21262d;color:#ff6b6b;border:1px solid var(--border);border-radius:6px;padding:7px 9px;cursor:pointer;">✕</button>';

    const thumbBox = card.querySelector('#map-thumb-' + idx);
    async function refreshMapThumb(stName) {
      if (!stName || stName === '__orig__') { thumbBox.innerHTML = '<span>00:00<br>Map</span>'; return; }
      try {
        const st = await (await fetch('/api/stage?name=' + encodeURIComponent(stName))).json();
        thumbBox.innerHTML = (st.previewUrls && st.previewUrls[0]) ? '<img src="' + st.previewUrls[0] + '">' : '<span>' + stName + '</span>';
      } catch (e) {}
    }
    refreshMapThumb(msw.stage);

    card.querySelector('.msw-time').oninput = (e) => { msw.timeSec = parseFloat(e.target.value) || 0; };
    card.querySelector('.msw-stage').onchange = (e) => { msw.stage = e.target.value; refreshMapThumb(msw.stage); };
    card.querySelector('.msw-flash').onchange = (e) => { msw.flashOnSwap = e.target.checked; };
    card.querySelector('.del-msw-btn').onclick = () => { s.mapSwaps.splice(idx, 1); renderMapSwapsForCurrentSong(); };
    mapSwapListEl.appendChild(card);
  });
}

function refreshSmartInspectorUI() {
  const s = songQueue[currentSongIndex];
  if (!s || !inspChartSel) return;
  inspChartSel.innerHTML = zipCatalog.charts.map((c, i) => `<option value="${i}" ${s.chartPath === c.path ? 'selected' : ''}>${c.path}</option>`).join('');
  inspInstSel.innerHTML = zipCatalog.oggs.map((o, i) => `<option value="${i}" ${s.instPath === o.path ? 'selected' : ''}>${o.path}</option>`).join('');
  const voiceOpts = '<option value="-1">-- None / No Vocals --</option>' + zipCatalog.oggs.map((o, i) => `<option value="${i}">${o.path}</option>`).join('');
  inspOppVoiceSel.innerHTML = voiceOpts;
  inspPlayVoiceSel.innerHTML = voiceOpts;
  inspOppVoiceSel.value = String(zipCatalog.oggs.findIndex(o => o.path === s.oppVoicePath));
  inspPlayVoiceSel.value = String(zipCatalog.oggs.findIndex(o => o.path === s.playVoicePath));
}

if (inspChartSel) {
  inspChartSel.addEventListener('change', () => {
    const s = songQueue[currentSongIndex], picked = zipCatalog.charts[parseInt(inspChartSel.value, 10)];
    if (!s || !picked) return;
    s.chartPath = picked.path; s.type = picked.type;
    if (picked.type === 'vslice') {
      s.vsliceChart = picked.data;
      const avail = Object.keys(picked.data.notes || {});
      s.diffKey = avail.includes('hard') ? 'hard' : (avail.includes('normal') ? 'normal' : avail[0]);
    } else {
      s.psychCharts = [{ path: picked.path, data: picked.data }]; s.diffKey = '0';
    }
    loadSongIntoUI(currentSongIndex);
  });
  inspInstSel.addEventListener('change', () => {
    const s = songQueue[currentSongIndex], picked = zipCatalog.oggs[parseInt(inspInstSel.value, 10)];
    if (!s || !picked) return;
    s.instEntry = picked.file; s.instPath = picked.path; setupBrowserAudioForSong(s);
  });
  function updateVoicesFromInsp() {
    const s = songQueue[currentSongIndex]; if (!s) return;
    const oppP = zipCatalog.oggs[parseInt(inspOppVoiceSel.value, 10)], playP = zipCatalog.oggs[parseInt(inspPlayVoiceSel.value, 10)];
    s.oppVoicePath = oppP ? oppP.path : ''; s.playVoicePath = playP ? playP.path : '';
    const nv = []; if (oppP) nv.push({ path: oppP.path, file: oppP.file }); if (playP && playP !== oppP) nv.push({ path: playP.path, file: playP.file });
    s.voiceEntries = nv; setupBrowserAudioForSong(s);
  }
  inspOppVoiceSel.addEventListener('change', updateVoicesFromInsp);
  inspPlayVoiceSel.addEventListener('change', updateVoicesFromInsp);
}

async function processZipMultiSong(file) {
  log('\n📦 Deep-Scanning ' + file.name + '...');
  try {
    const zip = await JSZip.loadAsync(file);
    const entries = Object.keys(zip.files).filter(k => !zip.files[k].dir);

    const pngEntries = entries.filter(p => p.toLowerCase().endsWith('.png'));
    const gallery = document.getElementById('zip-gallery');
    const galleryBox = document.getElementById('zip-assets-box');
    if (pngEntries.length > 0) {
      galleryBox.style.display = 'block'; gallery.innerHTML = '';
      for (const p of pngEntries.slice(0, 18)) {
        const rawBlob = await zip.files[p].async('blob');
        const blobUrl = URL.createObjectURL(rawBlob);
        const shortName = p.split('/').pop().toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 10);
        const itemDiv = document.createElement('div');
        itemDiv.className = 'zip-item';
        itemDiv.innerHTML = '<img src="' + blobUrl + '" title="' + p + '"><div class="zip-item-btns"><button type="button" class="set-icon-btn">Icon</button><button type="button" class="set-port-btn">Portrait</button><button type="button" class="set-bg-btn">Stage BG</button></div>';
        itemDiv.querySelector('.set-icon-btn').onclick = async () => {
          const formatted = await formatIconTo300x150(rawBlob);
          const fUrl = URL.createObjectURL(formatted), icName = 'zipicon_' + shortName;
          document.getElementById('icon-input').value = icName;
          if (songQueue[currentSongIndex]) { songQueue[currentSongIndex].customIconBlob = formatted; songQueue[currentSongIndex].customIconUrl = fUrl; }
          updateFreeplayMockup(); saveCurrentSongToQueue();
        };
        itemDiv.querySelector('.set-port-btn').onclick = async () => {
          const pngB = await ensurePngBlob(rawBlob), pName = 'zipport_' + shortName;
          document.getElementById('portrait-input').value = pName;
          if (songQueue[currentSongIndex]) { songQueue[currentSongIndex].customPortraitBlob = pngB; songQueue[currentSongIndex].customPortraitUrl = blobUrl; }
          updateFreeplayMockup(); saveCurrentSongToQueue();
        };
        itemDiv.querySelector('.set-bg-btn').onclick = async () => {
          const pngB = await ensurePngBlob(rawBlob), stName = 'zipbg_' + shortName;
          document.getElementById('stage-input').value = stName;
          if (songQueue[currentSongIndex]) { songQueue[currentSongIndex].customStageBlob = pngB; songQueue[currentSongIndex].customStageUrl = blobUrl; }
          document.getElementById('prev-stage').innerHTML = '<img class="sheet" src="' + blobUrl + '">'; saveCurrentSongToQueue();
        };
        gallery.appendChild(itemDiv);
      }
    }

    let legacyWeekData = {};
    for (const p of entries) {
      const lower = p.toLowerCase();
      if (lower.endsWith('meta.json')) {
        try { const m = JSON.parse(await zip.files[p].async('string')); if (m.name) document.getElementById('mod-id').value = m.name; } catch (e) {}
      } else if (lower.includes('data/weeks/freeplay/') && lower.endsWith('.json')) {
        try { const fp = JSON.parse(await zip.files[p].async('string')); if (fp.title) document.getElementById('week-title').value = fp.title; } catch (e) {}
      } else if (lower.includes('data/weeks/') && lower.endsWith('.json')) {
        try {
          const wk = JSON.parse(await zip.files[p].async('string'));
          if (Array.isArray(wk.songs)) {
            wk.songs.forEach(sArr => {
              if (Array.isArray(sArr) && sArr[0]) {
                legacyWeekData[String(sArr[0]).toLowerCase()] = { icon: sArr[1] || 'redkill', rgb: Array.isArray(sArr[2]) ? sArr[2].join(',') : '255,0,0', portrait: sArr[3] || 'ow', artist: sArr[4] || 'Custom' };
              }
            });
          }
        } catch (e) {}
      }
    }

    const songBuckets = new Map();
    function getBucket(slug) {
      const clean = String(slug || 'default').toLowerCase().replace(/[^a-z0-9]+/g, '');
      if (!songBuckets.has(clean)) songBuckets.set(clean, { rawSlug: slug, inst: null, voices: [], vsliceChart: null, vsliceChartPath: '', vsliceMeta: null, psychCharts: [], externalEvents: [] });
      return songBuckets.get(clean);
    }

    for (const p of entries) {
      const lower = p.toLowerCase();
      if (lower.includes('/music/') || lower.includes('/sounds/') || lower.includes('freakymenu') || lower.includes('breakfast')) continue;
      const parts = p.split('/'), fileName = parts[parts.length - 1].toLowerCase(), parentFolder = parts.length >= 2 ? parts[parts.length - 2] : 'default';

      if (fileName.endsWith('.ogg')) {
        zipCatalog.oggs.push({ path: p, file: zip.files[p] });
        if (fileName === 'inst.ogg' || fileName.startsWith('inst-') || fileName.includes('inst')) {
          const b = getBucket(parentFolder);
          if (!b.inst || fileName === 'inst.ogg') b.inst = { path: p, file: zip.files[p] };
        } else if (fileName.includes('voice') || fileName.includes('vocal')) {
          getBucket(parentFolder).voices.push({ path: p, file: zip.files[p] });
        }
      } else if (fileName === 'events.json') {
        try {
          const j = JSON.parse(await zip.files[p].async('string'));
          const evList = (j && j.song && Array.isArray(j.song.events)) ? j.song.events : (Array.isArray(j.events) ? j.events : []);
          const folderGuess = (parentFolder.toLowerCase() === 'data' && parts.length >= 3) ? parts[parts.length - 3] : parentFolder;
          getBucket(folderGuess).externalEvents.push(...evList);
        } catch (e) {}
      } else if (/-chart(-[a-z0-9_]+)?\.json$/i.test(fileName)) {
        try {
          const j = JSON.parse(await zip.files[p].async('string'));
          if (j && j.notes) {
            const slug = parentFolder !== 'songs' && parentFolder !== 'data' ? parentFolder : fileName.replace(/-chart(-[a-z0-9_]+)?\.json$/i, '');
            const b = getBucket(slug);
            if (!b.vsliceChart || fileName.endsWith('-chart.json')) { b.vsliceChart = j; b.vsliceChartPath = p; }
            zipCatalog.charts.push({ path: p, type: 'vslice', data: j, slug });
          }
        } catch (e) {}
      } else if (/-metadata(-[a-z0-9_]+)?\.json$/i.test(fileName)) {
        try {
          const j = JSON.parse(await zip.files[p].async('string'));
          const slug = parentFolder !== 'songs' && parentFolder !== 'data' ? parentFolder : fileName.replace(/-metadata(-[a-z0-9_]+)?\.json$/i, '');
          const b = getBucket(slug);
          if (!b.vsliceMeta || fileName.endsWith('-metadata.json')) b.vsliceMeta = j;
        } catch (e) {}
      } else if (fileName.endsWith('.json') && !lower.includes('/characters/') && !lower.includes('/stages/') && !lower.includes('/weeks/') && !lower.endsWith('meta.json')) {
        try {
          const j = JSON.parse(await zip.files[p].async('string'));
          if (j && j.song && Array.isArray(j.song.notes)) {
            const folderGuess = (parentFolder.toLowerCase() === 'data' && parts.length >= 3) ? parts[parts.length - 3] : parentFolder;
            getBucket(folderGuess).psychCharts.push({ path: p, data: j });
            zipCatalog.charts.push({ path: p, type: 'psych', data: j, slug: folderGuess });
          }
        } catch (e) {}
      }
    }

    const allBuckets = [...songBuckets.values()];
    const instBuckets = allBuckets.filter(b => b.inst);
    const chartBuckets = allBuckets.filter(b => b.vsliceChart || b.psychCharts.length > 0);
    if (instBuckets.length === 1 && chartBuckets.length === 1 && instBuckets[0] !== chartBuckets[0]) {
      instBuckets[0].vsliceChart = chartBuckets[0].vsliceChart;
      instBuckets[0].vsliceChartPath = chartBuckets[0].vsliceChartPath;
      instBuckets[0].vsliceMeta = chartBuckets[0].vsliceMeta;
      instBuckets[0].psychCharts = chartBuckets[0].psychCharts;
      instBuckets[0].externalEvents = chartBuckets[0].externalEvents;
    }

    // Also allow editing data-only ZIPs (where chartBuckets exist even without Inst.ogg!)
    const targetBuckets = instBuckets.length > 0 ? instBuckets : chartBuckets;

    const currentUiStage = document.getElementById('stage-input').value || 'kills';
    const currentUiP1 = document.getElementById('p1-input').value || 'blue-ow';
    const currentUiP2 = document.getElementById('p2-input').value || 'redOW';
    const currentUiGf = document.getElementById('gf-input').value || 'gf';
    const currentUiIcon = document.getElementById('icon-input').value || 'redkill';
    const currentUiPort = document.getElementById('portrait-input').value || 'ow';
    const currentUiRgb = document.getElementById('rgb-input').value || '255,0,0';

    let addedCount = 0;
    for (const b of targetBuckets) {
      if (!b.vsliceChart && b.psychCharts.length === 0) continue;
      let songTitle = (b.vsliceMeta && b.vsliceMeta.songName) || b.rawSlug, artist = (b.vsliceMeta && b.vsliceMeta.artist) || 'Custom';
      let speed = 2.4, bpm = 120, type = 'vslice', diffKey = 'hard', chartPath = b.vsliceChartPath;
      let stage = currentUiStage, p1 = currentUiP1, p2 = currentUiP2, gf = currentUiGf, icon = currentUiIcon, portrait = currentUiPort, rgb = currentUiRgb;
      let loadedSwaps = [], loadedMapSwaps = [], loadedFx = [];

      if (b.vsliceChart && b.vsliceChart.notes) {
        bpm = (b.vsliceMeta && b.vsliceMeta.timeChanges && b.vsliceMeta.timeChanges[0] && b.vsliceMeta.timeChanges[0].bpm) || 120;
        const avail = Object.keys(b.vsliceChart.notes);
        diffKey = avail.includes('hard') ? 'hard' : (avail.includes('normal') ? 'normal' : avail[0]);
        speed = (b.vsliceChart.scrollSpeed && (b.vsliceChart.scrollSpeed[diffKey] || b.vsliceChart.scrollSpeed.normal)) || 2.0;
        if (speed < 1.8) speed = 2.4;
      } else {
        type = 'psych'; diffKey = '0';
        const normChart = b.psychCharts.find(c => c.path.toLowerCase().endsWith('normal.json')) || b.psychCharts[0];
        chartPath = normChart.path;
        const s = normChart.data.song;
        songTitle = s.song || songTitle; speed = s.speed || 2.4; bpm = s.bpm || 120;
        // Always load existing cover's stage & characters if they exist in Legacy!
        if (s.stage && ALL_STAGES.includes(s.stage)) stage = s.stage;
        if (s.player1 && ALL_CHARS.includes(s.player1)) p1 = s.player1;
        if (s.player2 && ALL_CHARS.includes(s.player2)) p2 = s.player2;
        if (s.gfVersion && ALL_CHARS.includes(s.gfVersion)) gf = s.gfVersion;
        if (Array.isArray(s.events)) extractTimelineFromEventsArray(s.events, loadedSwaps, loadedMapSwaps, loadedFx);
      }
      if (b.externalEvents && b.externalEvents.length > 0) {
        extractTimelineFromEventsArray(b.externalEvents, loadedSwaps, loadedMapSwaps, loadedFx);
      }

      const vList = b.voices;
      let oppV = vList[0] || null, playV = vList[1] || null;
      if (vList.length >= 2) {
        let oppTag = '', playTag = '';
        if (b.vsliceMeta && b.vsliceMeta.playData && b.vsliceMeta.playData.characters) {
          const chars = b.vsliceMeta.playData.characters;
          oppTag = (chars.opponentVocals && chars.opponentVocals[0]) || chars.opponent || '';
          playTag = (chars.playerVocals && chars.playerVocals[0]) || chars.player || '';
        }
        const fOpp = (oppTag && vList.find(v => v.path.toLowerCase().includes(oppTag.toLowerCase()))) || vList.find(v => /opp|dad|enemy/i.test(v.path));
        const fPlay = (playTag && vList.find(v => v.path.toLowerCase().includes(playTag.toLowerCase()))) || vList.find(v => /play|bf|boy/i.test(v.path));
        if (fOpp) oppV = fOpp;
        if (fPlay && fPlay !== oppV) playV = fPlay;
        else if (oppV === playV) playV = vList.find(v => v !== oppV) || null;
      }

      const orderedVoices = [];
      if (oppV) orderedVoices.push(oppV);
      if (playV && playV !== oppV) orderedVoices.push(playV);

      const savedMeta = legacyWeekData[songTitle.toLowerCase()];
      if (savedMeta) { icon = savedMeta.icon; rgb = savedMeta.rgb; portrait = savedMeta.portrait; artist = savedMeta.artist; }

      songQueue.push({
        title: songTitle, artist, speed, bpm, diffKey, stage, p1, p2, gf,
        oppXY: '180, 100', bfXY: '465, 112', gfXY: '300, -1000', stageZoom: 0.9, selectedLayerIdx: 0,
        swaps: loadedSwaps, mapSwaps: loadedMapSwaps, fxTriggers: loadedFx,
        icon, portrait, rgb, type,
        vsliceChart: b.vsliceChart, vsliceMeta: b.vsliceMeta, psychCharts: b.psychCharts,
        chartPath, instEntry: b.inst ? b.inst.file : null, instPath: b.inst ? b.inst.path : '(Data Only)',
        oppVoicePath: oppV ? oppV.path : '', playVoicePath: playV ? playV.path : '',
        voiceEntries: orderedVoices,
        customIconBlob: null, customIconUrl: null, customPortraitBlob: null, customPortraitUrl: null, customStageBlob: null, customStageUrl: null
      });
      addedCount++;
      log('✅ Loaded "' + songTitle + '" [Stage: ' + stage + ', Opp: ' + p2 + ', P1: ' + p1 + ', Swaps: ' + loadedSwaps.length + ', MapSwaps: ' + loadedMapSwaps.length + ']');
    }

    if (addedCount === 0) return log('❌ No songs found—open ⚙️ Advanced Settings to add a song slot!');
    const firstSlug = songQueue[0].title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    document.getElementById('mod-id').value = 'cover_' + firstSlug + '_' + songQueue.length + 's';
    updateTabs(); loadSongIntoUI(songQueue.length - 1); refreshSmartInspectorUI(); setBuildDisabled(false);
  } catch (err) { log('❌ Error: ' + err.message); }
}

function updateTabs() {
  songTabs.innerHTML = '';
  if (songQueue.length > 0) {
    tabsContainer.style.display = 'block';
    songQueue.forEach((s, idx) => {
      const tab = document.createElement('div');
      tab.className = 'song-tab' + (idx === currentSongIndex ? ' active' : '');
      tab.textContent = (idx + 1) + '. ' + s.title;
      tab.onclick = () => { saveCurrentSongToQueue(); loadSongIntoUI(idx); };
      songTabs.appendChild(tab);
    });
  } else { tabsContainer.style.display = 'none'; }
}

function loadSongIntoUI(idx) {
  if (!songQueue[idx]) return;
  currentSongIndex = idx;
  const s = songQueue[idx];
  document.getElementById('song-name').value = s.title;
  document.getElementById('artist-name').value = s.artist;
  document.getElementById('scroll-speed').value = s.speed;
  document.getElementById('stage-input').value = s.stage;
  document.getElementById('map-select').value = s.stage;
  document.getElementById('p2-input').value = s.p2;
  document.getElementById('opp-select').value = s.p2;
  document.getElementById('p1-input').value = s.p1;
  document.getElementById('p1-select').value = s.p1;
  document.getElementById('gf-input').value = s.gf;
  document.getElementById('gf-select').value = s.gf;
  document.getElementById('opp-xy').value = s.oppXY || '180, 100';
  document.getElementById('bf-xy').value = s.bfXY || '465, 112';
  document.getElementById('gf-xy').value = s.gfXY || '300, -1000';
  document.getElementById('stage-zoom').value = s.stageZoom || 0.9;
  document.getElementById('icon-input').value = s.icon;
  document.getElementById('icon-select').value = s.icon;
  document.getElementById('portrait-input').value = s.portrait;
  document.getElementById('portrait-select').value = s.portrait;
  document.getElementById('rgb-input').value = s.rgb;
  document.getElementById('color-picker').value = rgbToHex(s.rgb);

  const diffSelect = document.getElementById('diff-select');
  diffSelect.innerHTML = '';
  if (s.type === 'vslice' && s.vsliceChart) {
    Object.keys(s.vsliceChart.notes).forEach(d => {
      const opt = document.createElement('option'); opt.value = d; opt.textContent = 'V-Slice: ' + d.toUpperCase();
      if (d === s.diffKey) opt.selected = true; diffSelect.appendChild(opt);
    });
  } else if (s.psychCharts) {
    s.psychCharts.forEach((c, cIdx) => {
      const opt = document.createElement('option'); opt.value = String(cIdx); opt.textContent = c.path.split('/').pop();
      if (String(cIdx) === String(s.diffKey)) opt.selected = true; diffSelect.appendChild(opt);
    });
  }
  renderSwapsForCurrentSong(); renderMapSwapsForCurrentSong(); renderFxTriggersForCurrentSong(); setupBrowserAudioForSong(s); updateVisualPreviews(false, false); updateTabs(); refreshSmartInspectorUI();
}

function saveCurrentSongToQueue() {
  if (!songQueue[currentSongIndex]) return;
  const s = songQueue[currentSongIndex];
  s.title = document.getElementById('song-name').value;
  s.artist = document.getElementById('artist-name').value;
  s.speed = parseFloat(document.getElementById('scroll-speed').value) || 2.4;
  s.diffKey = document.getElementById('diff-select').value;
  s.stage = document.getElementById('stage-input').value;
  s.p2 = document.getElementById('p2-input').value;
  s.p1 = document.getElementById('p1-input').value;
  s.gf = document.getElementById('gf-input').value;
  s.oppXY = document.getElementById('opp-xy').value;
  s.bfXY = document.getElementById('bf-xy').value;
  s.gfXY = document.getElementById('gf-xy').value;
  s.stageZoom = parseFloat(document.getElementById('stage-zoom').value) || 0.8;
  s.icon = document.getElementById('icon-input').value;
  s.portrait = document.getElementById('portrait-input').value;
  s.rgb = document.getElementById('rgb-input').value;
}

function parseXY(str, def) {
  const p = (str || '').split(',').map(n => parseInt(n.trim(), 10));
  return (p.length >= 2 && !isNaN(p[0]) && !isNaN(p[1])) ? [p[0], p[1]] : def;
}

function buildCustomStageFiles(outZip, root, stageName, bgBuf, item) {
  outZip.file(root + 'images/stages/' + stageName + '/bg.png', bgBuf);
  const oppCoords = parseXY(item.oppXY, [100, 100]), bfCoords = parseXY(item.bfXY, [850, 100]), gfCoords = parseXY(item.gfXY, [400, 80]);
  const stageJson = { directory: "", defaultZoom: item.stageZoom || 0.75, isPixelStage: false, hide_girlfriend: false, boyfriend: bfCoords, girlfriend: gfCoords, opponent: oppCoords };
  outZip.file(root + 'data/stages/' + stageName + '.json', JSON.stringify(stageJson, null, '\t'));
  const midX = Math.round((oppCoords[0] + bfCoords[0]) / 2) - 950, midY = Math.round((oppCoords[1] + bfCoords[1]) / 2) - 550;
  const stageHx = 'import flixel.FlxSprite;\nvar bg:FlxSprite;\nfunction onLoad() {\n\tbg = new FlxSprite(' + midX + ', ' + midY + ').loadGraphic(Paths.image(\'stages/' + stageName + '/bg\'));\n\tbg.scrollFactor.set(0.9, 0.9);\n\tbg.setGraphicSize(Std.int(bg.width * 1.45));\n\tbg.updateHitbox();\n\tadd(bg);\n}';
  outZip.file(root + 'data/stages/' + stageName + '.hx', stageHx);
}

// Match Paths.sanitize(song) 100% so Freeplay always opens the song!
function sanitizeSongTitleAndFolder(rawTitle, index) {
  const cleanTitle = String(rawTitle || ('Custom Song ' + (index + 1))).replace(/[^a-zA-Z0-9 -]/g, '').replace(/\s+/g, ' ').trim() || ('Custom Song ' + (index + 1));
  const songFolder = cleanTitle.toLowerCase().replace(/ /g, '-');
  return { cleanTitle, songFolder };
}

async function runBuild() {
  pauseBrowserAudio(); saveCurrentSongToQueue();
  if (songQueue.length === 0) return;
  setBuildDisabled(true, '⏳ Building Mod .ZIP...');
  try {
    const outZip = new JSZip();
    const modFolderId = (document.getElementById('mod-id').value.trim() || 'custom_covers').toLowerCase().replace(/[^a-z0-9_]+/g, '_');
    const root = modFolderId + '/';
    const weekTitle = document.getElementById('week-title').value.trim() || 'Custom Covers';
    const fixHud = document.getElementById('fix-hud-visibility').checked;
    const steadyCam = document.getElementById('steady-cam').checked;
    const soloTurns = document.getElementById('solo-turns').checked;
    const sanitize = document.getElementById('sanitize-notes').checked;
    const bundleAssets = document.getElementById('bundle-assets').checked;
    const allowSkins = document.getElementById('allow-skins').checked;
    const swapSides = document.getElementById('swap-sides').checked;

    outZip.file(root + 'meta.json', JSON.stringify({ name: modFolderId, global: false }, null, '\t'));
    outZip.file(root + 'data/weeks/freeplay/custom.json', JSON.stringify({ title: weekTitle, index: 10 }, null, '\t'));

    const weekSongsArray = [];
    const SAFE_NOTE_TYPES = new Set(['', 'Alt Animation', 'No Animation', 'GF Sing', 'Hey!']);

    for (let i = 0; i < songQueue.length; i++) {
      const item = songQueue[i];
      const { cleanTitle, songFolder } = sanitizeSongTitleAndFolder(item.title, i);
      const rgbParts = item.rgb.split(',').map(n => parseInt(n.trim(), 10) || 0);
      const rgb = rgbParts.length === 3 ? rgbParts : [255, 0, 0];
      weekSongsArray.push([cleanTitle, item.icon || 'redkill', rgb, item.portrait || 'ow', item.artist || 'Custom', []]);

      if (item.customIconBlob) {
        const buf = new Uint8Array(await item.customIconBlob.arrayBuffer());
        const icName = item.icon.replace(/^icon-/, '');
        outZip.file(root + 'images/icons/icon-' + icName + '.png', buf);
        outZip.file(root + 'images/menu/freeplay/sections/custom.png', buf);
      }
      if (item.customPortraitBlob) {
        const buf = new Uint8Array(await item.customPortraitBlob.arrayBuffer());
        outZip.file(root + 'images/menu/freeplay/portraits/' + item.portrait + '.png', buf);
        outZip.file(root + 'images/menu/freeplay/portraits/' + item.portrait + '-hq.png', buf);
        outZip.file(root + 'songs/' + songFolder + '/Illustration.png', buf);
      }

      let finalStageName = item.stage;
      if (item.customStageBlob) {
        buildCustomStageFiles(outZip, root, finalStageName, new Uint8Array(await item.customStageBlob.arrayBuffer()), item);
      } else if (bundleAssets) {
        const stRes = await (await fetch('/api/stage?name=' + encodeURIComponent(item.stage))).json();
        const layerUrl = stRes.previewUrls && (stRes.previewUrls[item.selectedLayerIdx || 0] || stRes.previewUrls[0]);
        if (layerUrl) {
          finalStageName = item.stage + '_custom';
          buildCustomStageFiles(outZip, root, finalStageName, new Uint8Array(await (await fetch(layerUrl)).arrayBuffer()), item);
        }
      }

      let bpm = item.bpm || 120, sections = [];
      if (item.type === 'vslice') {
        bpm = (item.vsliceMeta && item.vsliceMeta.timeChanges && item.vsliceMeta.timeChanges[0] && item.vsliceMeta.timeChanges[0].bpm) || 120;
        const dKey = (item.diffKey && item.vsliceChart.notes[item.diffKey]) ? item.diffKey : Object.keys(item.vsliceChart.notes)[0];
        const rawNotes = item.vsliceChart.notes[dKey] || [];
        const sectionLengthMs = ((60 / bpm) * 1000 / 4) * 16;
        let maxTime = 0; rawNotes.forEach(n => { if (n.t > maxTime) maxTime = n.t; });
        const totalSections = Math.ceil((maxTime + sectionLengthMs) / sectionLengthMs) || 1;
        for (let s = 0; s < totalSections; s++) sections.push({ sectionNotes: [], sectionBeats: 4, gfSection: false, altAnim: false, bpm, changeBPM: false, mustHitSection: true });
        rawNotes.forEach(n => {
          const t = Math.max(0, Number(n.t) || 0), secIdx = Math.min(Math.floor(t / sectionLengthMs), totalSections - 1);
          let dir = Math.max(0, Math.min(7, Number(n.d) || 0)); if (swapSides) dir = (dir < 4) ? (dir + 4) : (dir - 4);
          let noteType = (typeof n.k === 'string') ? n.k : ''; if (sanitize && !SAFE_NOTE_TYPES.has(noteType)) noteType = '';
          sections[secIdx].sectionNotes.push([t, dir, Math.max(0, Number(n.l) || 0), noteType, true]);
        });
        const camEvents = (item.vsliceChart.events || []).filter(e => e.e === 'FocusCamera').sort((a, b) => a.t - b.t);
        for (let s = 0; s < totalSections; s++) {
          if (sanitize) sections[s].sectionNotes.sort((a, b) => a[0] - b[0]);
          const secStart = s * sectionLengthMs; let lastCam = null;
          for (const ev of camEvents) { if (ev.t <= secStart + 20) lastCam = ev; }
          if (lastCam && lastCam.v && typeof lastCam.v.char === 'number') {
            const mh = (lastCam.v.char === 0); sections[s].mustHitSection = swapSides ? !mh : mh;
          } else if (sections[s].sectionNotes.length > 0) {
            let p1C = 0, p2C = 0; sections[s].sectionNotes.forEach(n => { if (n[1] < 4) p1C++; else p2C++; });
            sections[s].mustHitSection = (p1C >= p2C);
          }
          if (soloTurns) {
            const mh = sections[s].mustHitSection;
            sections[s].sectionNotes = sections[s].sectionNotes.filter(n => mh ? (n[1] < 4) : (n[1] >= 4));
          }
        }
      } else {
        const cIdx = parseInt(item.diffKey, 10) || 0;
        const srcSong = (item.psychCharts[cIdx] || item.psychCharts[0]).data.song;
        bpm = srcSong.bpm || 120;
        const isAlreadyAbsolute = (srcSong.format === 'nmv2' || srcSong.format === 'psych_v1');
        sections = srcSong.notes.map(sec => {
          const mh = !!sec.mustHitSection;
          let conv = (sec.sectionNotes || []).filter(n => Array.isArray(n) && n[1] >= 0 && n[1] <= 7).map(n => {
            const t = Math.max(0, Number(n[0]) || 0); let d = Number(n[1]) || 0;
            if (!isAlreadyAbsolute && !mh) d = (d < 4) ? (d + 4) : (d - 4);
            if (swapSides) d = (d < 4) ? (d + 4) : (d - 4);
            let noteType = typeof n[3] === 'string' ? n[3] : ''; if (sanitize && !SAFE_NOTE_TYPES.has(noteType)) noteType = '';
            return [t, d, Math.max(0, Number(n[2]) || 0), noteType, true];
          });
          if (sanitize) conv.sort((a, b) => a[0] - b[0]);
          const finalMh = swapSides ? !mh : mh;
          if (soloTurns) conv = conv.filter(n => finalMh ? (n[1] < 4) : (n[1] >= 4));
          return { sectionNotes: conv, sectionBeats: 4, gfSection: !!sec.gfSection, altAnim: !!sec.altAnim, bpm: sec.bpm || bpm, changeBPM: !!sec.changeBPM, mustHitSection: finalMh };
        });
      }

      
      // Pack Map Swaps & Gather Real Target Stage Coordinates
      const mapSwaps = (item.mapSwaps || []).filter(msw => msw.stage && msw.stage.trim());
      const uniqueSwapStages = [...new Set(mapSwaps.map(msw => msw.stage).filter(st => st !== '__orig__'))];
      const stageVarMap = {};
      const stageCoordsMap = {};

      for (let m = 0; m < uniqueSwapStages.length; m++) {
        const stName = uniqueSwapStages[m];
        const stRes = await (await fetch('/api/stage?name=' + encodeURIComponent(stName))).json();
        if (stRes.previewUrls && stRes.previewUrls[0]) {
          const bgBuf = new Uint8Array(await (await fetch(stRes.previewUrls[0])).arrayBuffer());
          outZip.file(root + 'images/stages/swaps/map_' + i + '_' + m + '.png', bgBuf);
          stageVarMap[stName] = '_mapSpr_' + m;
        }
        if (stRes.stageData) {
          stageCoordsMap[stName] = stRes.stageData;
        }
      }

      // Starting stage coordinates
      const origStageRes = await (await fetch('/api/stage?name=' + encodeURIComponent(item.stage))).json();
      stageCoordsMap['__orig__'] = origStageRes.stageData || {
        boyfriend: parseXY(item.bfXY, [850, 100]),
        opponent: parseXY(item.oppXY, [100, 100]),
        girlfriend: parseXY(item.gfXY, [400, 80]),
        defaultZoom: item.stageZoom || 0.75
      };

      const chartEvents = [];
      const validCharSwaps = (item.swaps || []).filter(sw => sw.char && sw.char.trim());

      validCharSwaps.forEach(sw => {
        const swapMs = Math.max(0, Math.round((Number(sw.timeSec) || 0) * 1000));
        const preBlackSec = Number(sw.blackoutBeforeSec) || 0;
        if (preBlackSec > 0) {
          chartEvents.push([Math.max(0, swapMs - Math.round(preBlackSec * 1000)), [["Legacy", "custom_black_on", ""]]]);
          chartEvents.push([swapMs, [["Legacy", "custom_black_off", ""]]]);
        }
        if (sw.flashOnSwap) chartEvents.push([swapMs, [["flash", "2", ""]]]);
        chartEvents.push([swapMs, [["Change Character", sw.target, sw.char.trim()]]]);
      });

      mapSwaps.forEach(msw => {
        const ms = Math.max(0, Math.round((Number(msw.timeSec) || 0) * 1000));
        if (msw.flashOnSwap) chartEvents.push([ms, [["flash", "2", ""]]]);
        chartEvents.push([ms, [["Legacy", "custom_mapswap", msw.stage.trim()]]]);
      });

      (item.fxTriggers || []).forEach(fx => {
        const ms = Math.max(0, Math.round((Number(fx.timeSec) || 0) * 1000)), dur = Number(fx.duration) || 0.6;
        if (fx.type === 'flash') {
          chartEvents.push([ms, [["flash", "2", ""]]]);
        } else if (fx.type === 'blackout_timed') {
          chartEvents.push([ms, [["Legacy", "custom_black_on", ""]]]);
          chartEvents.push([ms + Math.round(dur * 1000), [["Legacy", "custom_black_off", ""], ["flash", "2", ""]]]);
        } else if (fx.type === 'blackout_on') {
          chartEvents.push([ms, [["Legacy", "custom_black_on", ""]]]);
        } else if (fx.type === 'blackout_off') {
          chartEvents.push([ms, [["Legacy", "custom_black_off", ""], ["flash", "2", ""]]]);
        }
      });

      chartEvents.sort((a, b) => a[0] - b[0]);

      const hasVocals = item.voiceEntries && item.voiceEntries.length > 0;
      // Keep normalJson.song.events = [] and store events in data/events.json so PlayState.getEventsDirect() never duplicates them!
      const normalJson = {
        song: { player1: item.p1, player2: item.p2, notes: sections, keys: 4, song: cleanTitle, allowGFskin: allowSkins, allowPet: allowSkins, speed: item.speed, lanes: 2, format: "nmv2", events: [], gfVersion: item.gf, allowBFskin: allowSkins, arrowSkins: ["default", "default"], trackSwap: false, stage: finalStageName, needsVoices: hasVocals, bpm }
      };

      const songPath = root + 'songs/' + songFolder + '/';
      outZip.file(songPath + 'data/normal.json', JSON.stringify(normalJson, null, '\t'));
      outZip.file(songPath + 'data/events.json', JSON.stringify({ song: { events: chartEvents } }, null, '\t'));
      outZip.file(songPath + 'info.txt', cleanTitle + '\nComposer: ' + item.artist + '\n');

      // Generate 100% Iris-safe script.hx (NO FlxBGSprite, NO 0xff000000!)
      const hxLines = ['import flixel.FlxSprite;'];
      Object.values(stageVarMap).forEach(v => hxLines.push('var ' + v + ':FlxSprite;'));
      hxLines.push('public function modchart(step:Int):Void {}');

      hxLines.push('function _layerMapsBehindChars() {');
      if (Object.keys(stageVarMap).length > 0) {
        hxLines.push('\tvar charIdx:Int = stage.members.indexOf(gfGroup);');
        hxLines.push('\tif (charIdx == -1) charIdx = stage.members.indexOf(dadGroup);');
        hxLines.push('\tvar midX:Float = (dad.getGraphicMidpoint().x + boyfriend.getGraphicMidpoint().x) / 2;');
        hxLines.push('\tvar midY:Float = (dad.getGraphicMidpoint().y + boyfriend.getGraphicMidpoint().y) / 2;');
        Object.entries(stageVarMap).forEach(([stName, v]) => {
          hxLines.push('\tif (' + v + ' != null) {');
          hxLines.push('\t\t' + v + '.setPosition(midX - (' + v + '.width / 2), midY - (' + v + '.height / 2));');
          hxLines.push('\t\tstage.remove(' + v + ', true);');
          hxLines.push('\t\tif (charIdx != -1) stage.insert(charIdx, ' + v + '); else stage.add(' + v + ');');
          hxLines.push('\t}');
        });
      }
      hxLines.push('}');

      hxLines.push('function onCreatePost() {');
      Object.entries(stageVarMap).forEach(([stName, v], m) => {
        hxLines.push('\t' + v + ' = new FlxSprite(0, 0).loadGraphic(Paths.image(\'stages/swaps/map_' + i + '_' + m + '\'));');
        hxLines.push('\t' + v + '.setGraphicSize(Std.int(' + v + '.width * 1.65));');
        hxLines.push('\t' + v + '.updateHitbox();');
        hxLines.push('\t' + v + '.alpha = 0.0001;');
        hxLines.push('\tstage.add(' + v + ');');
      });
      validCharSwaps.forEach(sw => {
        const idxNum = sw.target === 'bf' ? 0 : (sw.target === 'dad' ? 1 : 2);
        hxLines.push('\taddCharacterToList(\'' + sw.char.trim() + '\', ' + idxNum + ');');
      });
      if (steadyCam) hxLines.push('\tcanFollow = false;');
      hxLines.push('}');

      hxLines.push('function onCountdownStarted() {');
      hxLines.push('\t_layerMapsBehindChars();');
      hxLines.push('}');

      hxLines.push('function onSongStart() {');
      hxLines.push('\t_layerMapsBehindChars();');
      if (fixHud) {
        hxLines.push('\tcamGame.visible = true;');
        hxLines.push('\tcamGame.alpha = 1;');
        hxLines.push('\tcamHUD.visible = true;');
        hxLines.push('\tcamHUD.alpha = 1;');
        hxLines.push('\tif (playHUD != null) {');
        hxLines.push('\t\tplayHUD.healthBar.visible = true;');
        hxLines.push('\t\tplayHUD.iconP1.visible = true;');
        hxLines.push('\t\tplayHUD.iconP2.visible = true;');
        hxLines.push('\t}');
      }
      hxLines.push('}');

      if (steadyCam) {
        hxLines.push(
          'function onMoveCamera(focus) {',
          '\tif (dad != null && boyfriend != null && camFollow != null) {',
          '\t\tcamFollow.setPosition((dad.getGraphicMidpoint().x + boyfriend.getGraphicMidpoint().x) / 2, (dad.getGraphicMidpoint().y + boyfriend.getGraphicMidpoint().y) / 2);',
          '\t}',
          '}'
        );
      }

      const hideAllMapsCode = Object.values(stageVarMap).map(v => 'if (' + v + ' != null) ' + v + '.alpha = 0.0001;').join(' ');
      hxLines.push(
        'function onEvent(n, v1, v2) {',
        '\tif (n == \'Legacy\') {',
        '\t\tif (v1 == \'custom_black_on\') { camGame.visible = false; camHUD.alpha = 0.001; }',
        '\t\tif (v1 == \'custom_black_off\') { camGame.visible = true; camHUD.visible = true; camHUD.alpha = 1; }',
        '\t\tif (v1 == \'custom_mapswap\') {',
        '\t\t\t_layerMapsBehindChars();',
        '\t\t\t' + hideAllMapsCode
      );
      // Inject coordinate and camera repositioning per swapped stage!
      Object.entries(stageCoordsMap).forEach(([stName, sData]) => {
        const bfX = (sData.boyfriend && sData.boyfriend[0]) ?? 850;
        const bfY = (sData.boyfriend && sData.boyfriend[1]) ?? 100;
        const dadX = (sData.opponent && sData.opponent[0]) ?? 100;
        const dadY = (sData.opponent && sData.opponent[1]) ?? 100;
        const gfX = (sData.girlfriend && sData.girlfriend[0]) ?? 400;
        const gfY = (sData.girlfriend && sData.girlfriend[1]) ?? 80;
        const zoom = sData.defaultZoom ?? 0.75;

        hxLines.push(
          '\t\t\tif (v2 == \'' + stName + '\') {',
          '\t\t\t\tboyfriend.setPosition(' + bfX + ', ' + bfY + ');',
          '\t\t\t\tdad.setPosition(' + dadX + ', ' + dadY + ');',
          '\t\t\t\tif (gf != null) gf.setPosition(' + gfX + ', ' + gfY + ');',
          '\t\t\t\tdefaultCamZoom = ' + zoom + ';',
          '\t\t\t\tFlxG.camera.zoom = ' + zoom + ';',
          '\t\t\t\tvar cMidX:Float = (' + dadX + ' + ' + bfX + ') / 2;',
          '\t\t\t\tvar cMidY:Float = (' + dadY + ' + ' + bfY + ') / 2;',
          '\t\t\t\tcamSpecialThing([cMidX, cMidY], [cMidX, cMidY]);',
          '\t\t\t\tsnapCamToPos(cMidX, cMidY);',
          (stageVarMap[stName] ? ('\t\t\t\tif (' + stageVarMap[stName] + ' != null) ' + stageVarMap[stName] + '.alpha = 1;') : ''),
          '\t\t\t}'
        );
      });
      Object.entries(stageVarMap).forEach(([stName, v]) => {
        hxLines.push('\t\t\tif (v2 == \'' + stName + '\') { if (' + v + ' != null) ' + v + '.alpha = 1; }');
      });
      hxLines.push(
        '\t\t}',
        '\t}',
        '}'
      );

      outZip.file(songPath + 'script.hx', hxLines.join('\n'));

      if (item.instEntry) {
        outZip.file(songPath + 'Inst.ogg', await item.instEntry.async('uint8array'));
      }
      const vList = item.voiceEntries || [];
      if (vList.length === 1) {
        outZip.file(songPath + 'Voices.ogg', await vList[0].file.async('uint8array'));
      } else if (vList.length >= 2) {
        let oppV = vList[0], playV = vList[1];
        if (swapSides) { const t = oppV; oppV = playV; playV = t; }
        outZip.file(songPath + 'Voices-opp.ogg', await oppV.file.async('uint8array'));
        outZip.file(songPath + 'Voices-player.ogg', await playV.file.async('uint8array'));
      }

      if (bundleAssets) {
        const charsToBundle = new Set([item.p1, item.p2, item.gf, ...validCharSwaps.map(sw => sw.char.trim())]);
        for (const cName of charsToBundle) {
          const cRes = await (await fetch('/api/char?name=' + encodeURIComponent(cName))).json();
          if (cRes.found && cRes.jsonUrl) {
            outZip.file(root + 'data/characters/' + cName + '.json', new Uint8Array(await (await fetch(cRes.jsonUrl)).arrayBuffer()));
            if (cRes.spriteUrl && cRes.imageProp) outZip.file(root + 'images/' + cRes.imageProp + '.png', new Uint8Array(await (await fetch(cRes.spriteUrl)).arrayBuffer()));
            if (cRes.xmlUrl && cRes.imageProp) outZip.file(root + 'images/' + cRes.imageProp + '.xml', new Uint8Array(await (await fetch(cRes.xmlUrl)).arrayBuffer()));
            if (cRes.iconUrl && cRes.healthicon && !item.customIconBlob) outZip.file(root + 'images/icons/icon-' + cRes.healthicon + '.png', new Uint8Array(await (await fetch(cRes.iconUrl)).arrayBuffer()));
          }
        }
      }
    }

    const weekJson = { songs: weekSongsArray, section: "custom", storyName: weekTitle, weekName: 'week_' + modFolderId, weekBefore: "week3", startUnlocked: true, hideStoryMode: true, hideFreeplay: false, node: { parent: "week3", direction: "north" } };
    outZip.file(root + 'data/weeks/week_' + modFolderId + '.json', JSON.stringify(weekJson, null, '\t'));

    const blob = await outZip.generateAsync({ type: 'blob' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = modFolderId + '.zip'; a.click();
    log('🎉 Built & downloaded ' + modFolderId + '.zip!');
  } catch (err) { log('❌ Build failed: ' + err.message); }
  finally { setBuildDisabled(false, '⚡ Rebuild & Download Vs. Impostor Mod .ZIP'); }
}

buildBtns.forEach(b => b.addEventListener('click', runBuild));
