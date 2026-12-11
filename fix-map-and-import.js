const fs = require('fs');
let code = fs.readFileSync('client.js', 'utf8');

// 1. Replace handleIncomingFiles + processZipMultiSong + runBuildIdentityCrisisMethod at the bottom of client.js
const cutMarker = 'async function handleIncomingFiles(files)';
const cutIdx = code.indexOf(cutMarker);
if (cutIdx !== -1) code = code.slice(0, cutIdx);

const upgradedCode = `async function handleIncomingFiles(files) {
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
    title: s.song || chartPath.replace(/\\.json$/i, ''),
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
  inspChartSel.innerHTML = zipCatalog.charts.map((c, i) => \`<option value="\${i}" \${s.chartPath === c.path ? 'selected' : ''}>\${c.path}</option>\`).join('');
  inspInstSel.innerHTML = zipCatalog.oggs.map((o, i) => \`<option value="\${i}" \${s.instPath === o.path ? 'selected' : ''}>\${o.path}</option>\`).join('');
  const voiceOpts = '<option value="-1">-- None / No Vocals --</option>' + zipCatalog.oggs.map((o, i) => \`<option value="\${i}">\${o.path}</option>\`).join('');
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
  log('\\n📦 Deep-Scanning ' + file.name + '...');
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
      } else if (/-chart(-[a-z0-9_]+)?\\.json$/i.test(fileName)) {
        try {
          const j = JSON.parse(await zip.files[p].async('string'));
          if (j && j.notes) {
            const slug = parentFolder !== 'songs' && parentFolder !== 'data' ? parentFolder : fileName.replace(/-chart(-[a-z0-9_]+)?\\.json$/i, '');
            const b = getBucket(slug);
            if (!b.vsliceChart || fileName.endsWith('-chart.json')) { b.vsliceChart = j; b.vsliceChartPath = p; }
            zipCatalog.charts.push({ path: p, type: 'vslice', data: j, slug });
          }
        } catch (e) {}
      } else if (/-metadata(-[a-z0-9_]+)?\\.json$/i.test(fileName)) {
        try {
          const j = JSON.parse(await zip.files[p].async('string'));
          const slug = parentFolder !== 'songs' && parentFolder !== 'data' ? parentFolder : fileName.replace(/-metadata(-[a-z0-9_]+)?\\.json$/i, '');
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
  outZip.file(root + 'data/stages/' + stageName + '.json', JSON.stringify(stageJson, null, '\\t'));
  const midX = Math.round((oppCoords[0] + bfCoords[0]) / 2) - 950, midY = Math.round((oppCoords[1] + bfCoords[1]) / 2) - 550;
  const stageHx = 'import flixel.FlxSprite;\\nvar bg:FlxSprite;\\nfunction onLoad() {\\n\\tbg = new FlxSprite(' + midX + ', ' + midY + ').loadGraphic(Paths.image(\\'stages/' + stageName + '/bg\\'));\\n\\tbg.scrollFactor.set(0.9, 0.9);\\n\\tbg.setGraphicSize(Std.int(bg.width * 1.45));\\n\\tbg.updateHitbox();\\n\\tadd(bg);\\n}';
  outZip.file(root + 'data/stages/' + stageName + '.hx', stageHx);
}

// Match Paths.sanitize(song) 100% so Freeplay always opens the song!
function sanitizeSongTitleAndFolder(rawTitle, index) {
  const cleanTitle = String(rawTitle || ('Custom Song ' + (index + 1))).replace(/[^a-zA-Z0-9 -]/g, '').replace(/\\s+/g, ' ').trim() || ('Custom Song ' + (index + 1));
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

    outZip.file(root + 'meta.json', JSON.stringify({ name: modFolderId, global: false }, null, '\\t'));
    outZip.file(root + 'data/weeks/freeplay/custom.json', JSON.stringify({ title: weekTitle, index: 10 }, null, '\\t'));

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

      // Pack Independent Map Swaps using pure FlxSprite + loadGraphic (zero FlxBGSprite or 0xff000000!)
      const mapSwaps = (item.mapSwaps || []).filter(msw => msw.stage && msw.stage.trim());
      const uniqueSwapStages = [...new Set(mapSwaps.map(msw => msw.stage).filter(st => st !== '__orig__'))];
      const stageVarMap = {};
      for (let m = 0; m < uniqueSwapStages.length; m++) {
        const stName = uniqueSwapStages[m];
        const stRes = await (await fetch('/api/stage?name=' + encodeURIComponent(stName))).json();
        if (stRes.previewUrls && stRes.previewUrls[0]) {
          const bgBuf = new Uint8Array(await (await fetch(stRes.previewUrls[0])).arrayBuffer());
          outZip.file(root + 'images/stages/swaps/map_' + i + '_' + m + '.png', bgBuf);
          stageVarMap[stName] = '_mapSpr_' + m;
        }
      }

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
      outZip.file(songPath + 'data/normal.json', JSON.stringify(normalJson, null, '\\t'));
      outZip.file(songPath + 'data/events.json', JSON.stringify({ song: { events: chartEvents } }, null, '\\t'));
      outZip.file(songPath + 'info.txt', cleanTitle + '\\nComposer: ' + item.artist + '\\n');

      // Generate 100% Iris-safe script.hx (NO FlxBGSprite, NO 0xff000000!)
      const hxLines = ['import flixel.FlxSprite;'];
      Object.values(stageVarMap).forEach(v => hxLines.push('var ' + v + ':FlxSprite;'));
      hxLines.push('public function modchart(step:Int):Void {}');

      hxLines.push('function _layerMapsBehindChars() {');
      if (Object.keys(stageVarMap).length > 0) {
        hxLines.push('\\tvar charIdx:Int = stage.members.indexOf(gfGroup);');
        hxLines.push('\\tif (charIdx == -1) charIdx = stage.members.indexOf(dadGroup);');
        hxLines.push('\\tvar midX:Float = (dad.getGraphicMidpoint().x + boyfriend.getGraphicMidpoint().x) / 2;');
        hxLines.push('\\tvar midY:Float = (dad.getGraphicMidpoint().y + boyfriend.getGraphicMidpoint().y) / 2;');
        Object.entries(stageVarMap).forEach(([stName, v]) => {
          hxLines.push('\\tif (' + v + ' != null) {');
          hxLines.push('\\t\\t' + v + '.setPosition(midX - (' + v + '.width / 2), midY - (' + v + '.height / 2));');
          hxLines.push('\\t\\tstage.remove(' + v + ', true);');
          hxLines.push('\\t\\tif (charIdx != -1) stage.insert(charIdx, ' + v + '); else stage.add(' + v + ');');
          hxLines.push('\\t}');
        });
      }
      hxLines.push('}');

      hxLines.push('function onCreatePost() {');
      Object.entries(stageVarMap).forEach(([stName, v], m) => {
        hxLines.push('\\t' + v + ' = new FlxSprite(0, 0).loadGraphic(Paths.image(\\'stages/swaps/map_' + i + '_' + m + '\\'));');
        hxLines.push('\\t' + v + '.setGraphicSize(Std.int(' + v + '.width * 1.65));');
        hxLines.push('\\t' + v + '.updateHitbox();');
        hxLines.push('\\t' + v + '.alpha = 0.0001;');
        hxLines.push('\\tstage.add(' + v + ');');
      });
      validCharSwaps.forEach(sw => {
        const idxNum = sw.target === 'bf' ? 0 : (sw.target === 'dad' ? 1 : 2);
        hxLines.push('\\taddCharacterToList(\\'' + sw.char.trim() + '\\', ' + idxNum + ');');
      });
      if (steadyCam) hxLines.push('\\tcanFollow = false;');
      hxLines.push('}');

      hxLines.push('function onCountdownStarted() {');
      hxLines.push('\\t_layerMapsBehindChars();');
      hxLines.push('}');

      hxLines.push('function onSongStart() {');
      hxLines.push('\\t_layerMapsBehindChars();');
      if (fixHud) {
        hxLines.push('\\tcamGame.visible = true;');
        hxLines.push('\\tcamGame.alpha = 1;');
        hxLines.push('\\tcamHUD.visible = true;');
        hxLines.push('\\tcamHUD.alpha = 1;');
        hxLines.push('\\tif (playHUD != null) {');
        hxLines.push('\\t\\tplayHUD.healthBar.visible = true;');
        hxLines.push('\\t\\tplayHUD.iconP1.visible = true;');
        hxLines.push('\\t\\tplayHUD.iconP2.visible = true;');
        hxLines.push('\\t}');
      }
      hxLines.push('}');

      if (steadyCam) {
        hxLines.push(
          'function onMoveCamera(focus) {',
          '\\tif (dad != null && boyfriend != null && camFollow != null) {',
          '\\t\\tcamFollow.setPosition((dad.getGraphicMidpoint().x + boyfriend.getGraphicMidpoint().x) / 2, (dad.getGraphicMidpoint().y + boyfriend.getGraphicMidpoint().y) / 2);',
          '\\t}',
          '}'
        );
      }

      const hideAllMapsCode = Object.values(stageVarMap).map(v => 'if (' + v + ' != null) ' + v + '.alpha = 0.0001;').join(' ');
      hxLines.push(
        'function onEvent(n, v1, v2) {',
        '\\tif (n == \\'Legacy\\') {',
        '\\t\\tif (v1 == \\'custom_black_on\\') { camGame.visible = false; camHUD.alpha = 0.001; }',
        '\\t\\tif (v1 == \\'custom_black_off\\') { camGame.visible = true; camHUD.visible = true; camHUD.alpha = 1; }',
        '\\t\\tif (v1 == \\'custom_mapswap\\') {',
        '\\t\\t\\t_layerMapsBehindChars();',
        '\\t\\t\\t' + hideAllMapsCode
      );
      Object.entries(stageVarMap).forEach(([stName, v]) => {
        hxLines.push('\\t\\t\\tif (v2 == \\'' + stName + '\\') { if (' + v + ' != null) ' + v + '.alpha = 1; }');
      });
      hxLines.push(
        '\\t\\t}',
        '\\t}',
        '}'
      );

      outZip.file(songPath + 'script.hx', hxLines.join('\\n'));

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
    outZip.file(root + 'data/weeks/week_' + modFolderId + '.json', JSON.stringify(weekJson, null, '\\t'));

    const blob = await outZip.generateAsync({ type: 'blob' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = modFolderId + '.zip'; a.click();
    log('🎉 Built & downloaded ' + modFolderId + '.zip!');
  } catch (err) { log('❌ Build failed: ' + err.message); }
  finally { setBuildDisabled(false, '⚡ Rebuild & Download Vs. Impostor Mod .ZIP'); }
}

buildBtns.forEach(b => b.addEventListener('click', runBuild));
`;

fs.writeFileSync('client.js', code + upgradedCode);
console.log("✅ Fixed Map Swaps (Iris-safe + post-refreshZ layering) & enabled full Existing Cover Data editing!");
