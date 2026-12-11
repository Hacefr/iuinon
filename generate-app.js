const fs = require('fs');
const path = require('path');
const http = require('http');
const url = require('url');

// 1. Index all files from legacy-repo (Primary) + impostor-repo (Fallback)
const fileIndex = new Map();
const allPngFiles = [];
const iconList = new Set();
const portraitList = new Set();

function walkDir(dir, stripPrefixRegex) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkDir(full, stripPrefixRegex);
    } else {
      const rel = full.replace(stripPrefixRegex, '').toLowerCase();
      if (!fileIndex.has(rel)) fileIndex.set(rel, full);
      const base = entry.name.toLowerCase();
      if (!fileIndex.has(base)) fileIndex.set(base, full);
      if (base.endsWith('.png')) {
        let sz = 0;
        try { sz = fs.statSync(full).size; } catch (e) {}
        allPngFiles.push({ rel, full, base, size: sz });
      }
      if (rel.includes('images/icons/') && base.endsWith('.png')) {
        iconList.add(base.replace(/^icon-/, '').replace(/\.png$/, ''));
      }
      if (rel.includes('images/menu/freeplay/portraits/') && base.endsWith('.png') && !base.endsWith('-hq.png')) {
        portraitList.add(base.replace(/\.png$/, ''));
      }
    }
  }
}
walkDir('legacy-repo/assets/legacy', /^legacy-repo\/assets\/legacy\//);
walkDir('legacy-repo/assets/embeds', /^legacy-repo\/assets\/embeds\//);
walkDir('impostor-repo/assets', /^impostor-repo\/assets\/(preload|shared|impostor)\//);

const stagesDir = "legacy-repo/assets/legacy/data/stages";
const charsDir1 = "legacy-repo/assets/legacy/data/characters";
const charsDir2 = "legacy-repo/assets/embeds/data/characters";
const songsDir = "legacy-repo/assets/legacy/songs";

let stageList = fs.existsSync(stagesDir)
  ? [...new Set(fs.readdirSync(stagesDir).filter(f => f.endsWith('.json') || f.endsWith('.hx')).map(f => f.replace(/\.(json|hx)$/, '')).filter(f => f !== 'stages-go-here'))].sort()
  : [];
['communications', 'lab'].forEach(s => { if (!stageList.includes(s)) stageList.push(s); });

const charSet = new Set();
[charsDir1, charsDir2].forEach(d => {
  if (fs.existsSync(d)) {
    fs.readdirSync(d).filter(f => f.endsWith('.json')).forEach(f => {
      const name = f.replace(/\.json$/, '');
      if (name !== 'characters-go-here') charSet.add(name);
    });
  }
});
['purple-impostor', 'zombie1', 'bf-cop', 'gf-cop'].forEach(c => charSet.add(c));
const charList = [...charSet].sort();
const sortedIcons = [...iconList].sort();
const sortedPortraits = [...portraitList].sort();

// Gather verified song presets from legacy-repo/assets/legacy/songs/*/data/normal.json
const songPresets = [];
if (fs.existsSync(songsDir)) {
  for (const folder of fs.readdirSync(songsDir).sort()) {
    const normPath = path.join(songsDir, folder, 'data', 'normal.json');
    if (fs.existsSync(normPath)) {
      try {
        const content = JSON.parse(fs.readFileSync(normPath, 'utf8'));
        if (content && content.song) {
          const s = content.song;
          songPresets.push({
            id: folder,
            title: s.song || folder,
            stage: s.stage || 'kills',
            p1: s.player1 || 'bf',
            p2: s.player2 || 'red',
            gf: s.gfVersion || s.player3 || 'gf'
          });
        }
      } catch (e) {}
    }
  }
}

function getIconDiskPath(iconName) {
  if (!iconName) return null;
  const clean = iconName.toLowerCase().replace(/^icon-/, '');
  return fileIndex.get(`images/icons/icon-${clean}.png`) ||
         fileIndex.get(`images/icons/${clean}.png`) ||
         fileIndex.get(`icon-${clean}.png`) ||
         fileIndex.get(`${clean}.png`) || null;
}

function getPortraitDiskPath(portName) {
  if (!portName) return null;
  const clean = portName.toLowerCase().replace(/\.png$/, '');
  return fileIndex.get(`images/menu/freeplay/portraits/${clean}.png`) ||
         fileIndex.get(`images/menu/freeplay/portraits/${clean}-hq.png`) || null;
}

function getCharDetails(charName) {
  let jsonPath = path.join(charsDir1, `${charName}.json`);
  if (!fs.existsSync(jsonPath)) jsonPath = path.join(charsDir2, `${charName}.json`);
  if (!fs.existsSync(jsonPath)) jsonPath = path.join("impostor-repo/assets/preload/characters", `${charName}.json`);

  if (!fs.existsSync(jsonPath)) {
    const fallbackIcon = getIconDiskPath(charName);
    return { found: false, name: charName, iconUrl: fallbackIcon ? `/asset?path=${encodeURIComponent(fallbackIcon)}` : null };
  }
  try {
    const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    const imgProp = data.image || `characters/${charName}`;
    const imgKey = `images/${imgProp.toLowerCase()}.png`;
    const xmlKey = `images/${imgProp.toLowerCase()}.xml`;
    const iconName = data.healthicon || charName;
    const spriteDiskPath = fileIndex.get(imgKey) || fileIndex.get(`images/characters/${imgProp.toLowerCase()}.png`) || fileIndex.get(`${path.basename(imgProp)}.png`.toLowerCase());
    const xmlDiskPath = fileIndex.get(xmlKey) || fileIndex.get(`images/characters/${imgProp.toLowerCase()}.xml`) || fileIndex.get(`${path.basename(imgProp)}.xml`.toLowerCase());
    const iconDiskPath = getIconDiskPath(iconName);
    return {
      found: true,
      name: charName,
      imageProp: imgProp,
      healthicon: iconName,
      rgb: Array.isArray(data.healthbar_colors) ? data.healthbar_colors.join(',') : '255,0,0',
      spriteUrl: spriteDiskPath ? `/asset?path=${encodeURIComponent(spriteDiskPath)}` : null,
      xmlUrl: xmlDiskPath ? `/asset?path=${encodeURIComponent(xmlDiskPath)}` : null,
      iconUrl: iconDiskPath ? `/asset?path=${encodeURIComponent(iconDiskPath)}` : null,
      jsonUrl: `/asset?path=${encodeURIComponent(jsonPath)}`
    };
  } catch (e) {
    return { found: false, name: charName };
  }
}

function getStageDetails(stageName) {
  const jsonPath = path.join(stagesDir, `${stageName}.json`);
  let stageJsonData = { directory: "", defaultZoom: 0.75, isPixelStage: false, boyfriend: [850, 100], girlfriend: [400, 80], opponent: [100, 100] };
  if (fs.existsSync(jsonPath)) {
    try { stageJsonData = Object.assign(stageJsonData, JSON.parse(fs.readFileSync(jsonPath, 'utf8'))); } catch (e) {}
  }
  const lower = stageName.toLowerCase();
  const folderAliases = {
    toogus: ['mira', 'toogus'], greenhouse: ['mira', 'greenhouse', 'pink', 'vines'], pretender: ['pretender', 'mira'],
    reactor: ['reactor', 'wall', 'core'], maroon: ['polus', 'maroon', 'snow'], boiling: ['polus', 'lava', 'boiling'],
    finalem: ['finale', 'bg', 'light'], jads: ['airship', 'dlow', 'jads'], ejected: ['ejected', 'sky', 'clouds'],
    cargo: ['airship', 'cargo'], victory: ['victory', 'jorsawsee'], danger: ['airship', 'danger'], skeldpixel: ['tomongus', 'pixel', 'school']
  };
  const searchTerms = folderAliases[lower] || [lower];
  const candidates = [];
  for (const item of allPngFiles) {
    if (item.rel.includes('characters/') || item.rel.includes('icons/') || item.rel.includes('menu/')) continue;
    const isOverlay = /overlay|vignette|light|shade|front|table|wire|cloud|snow|dead|speaker|bop|fog/i.test(item.base);
    if (searchTerms.some(term => item.rel.includes(term))) {
      candidates.push({ url: `/asset?path=${encodeURIComponent(item.full)}`, name: item.rel.replace(/^images\//, ''), isOverlay, size: item.size });
    }
  }
  candidates.sort((a, b) => {
    if (a.isOverlay !== b.isOverlay) return a.isOverlay ? 1 : -1;
    const aMain = /bg|back|wall|stage|sky|room/i.test(a.name) ? 1 : 0;
    const bMain = /bg|back|wall|stage|sky|room/i.test(b.name) ? 1 : 0;
    return aMain !== bMain ? bMain - aMain : b.size - a.size;
  });
  return {
    name: stageName,
    hasJson: fs.existsSync(jsonPath),
    stageData: stageJsonData,
    previewUrls: candidates.slice(0, 12).map(c => c.url),
    layerNames: candidates.slice(0, 12).map(c => c.name)
  };
}

const htmlPart1 = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>Vs. Impostor Legacy - Official Source Studio & FX Editor</title>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js"></script>
  <style>
    :root { --bg:#0b0e14; --panel:#151a24; --border:#2a3447; --accent:#ff3838; --cyan:#38e4ff; --gold:#f5b041; --text:#e6edf3; --muted:#8b949e; }
    * { box-sizing:border-box; -webkit-tap-highlight-color:transparent; }
    body { background:radial-gradient(circle at top,#1a1025 0%,var(--bg) 70%); color:var(--text); font-family:system-ui,sans-serif; margin:0; padding:14px 14px 95px 14px; overflow-x:hidden; }
    .container { max-width:1260px; margin:0 auto; }
    header { text-align:center; margin-bottom:10px; border-bottom:2px solid var(--border); padding-bottom:8px; }
    h1 { margin:0; font-size:clamp(1.2rem,4vw,1.85rem); color:var(--accent); }
    .subtitle { color:var(--muted); margin-top:4px; font-size:0.84rem; }
    .banner { background:rgba(245,176,65,0.12); border:1px solid var(--gold); color:#fdebd0; padding:10px 14px; border-radius:10px; margin-bottom:14px; font-size:0.85rem; display:flex; align-items:center; justify-content:space-between; gap:10px; }
    .banner a { color:#ffeaa7; background:rgba(245,176,65,0.25); padding:7px 12px; border-radius:8px; text-decoration:none; font-weight:bold; border:1px solid var(--gold); white-space:nowrap; }
    .grid { display:grid; grid-template-columns:1.05fr 1.35fr; gap:16px; }
    .card { background:var(--panel); border:1px solid var(--border); border-radius:12px; padding:14px; min-width:0; }
    .card h2 { margin-top:0; font-size:1.05rem; color:var(--cyan); border-bottom:1px solid var(--border); padding-bottom:6px; }
    #drop-zone { border:3px dashed var(--cyan); border-radius:12px; padding:18px 12px; text-align:center; background:rgba(56,228,255,0.04); cursor:pointer; margin-bottom:10px; }
    .status-box { background:#0d1117; border:1px solid var(--border); border-radius:8px; padding:8px; font-family:monospace; font-size:0.76rem; max-height:115px; overflow-y:auto; white-space:pre-wrap; word-break:break-word; }
    label { display:block; font-size:0.78rem; color:var(--muted); margin-top:8px; margin-bottom:3px; font-weight:600; }
    input[type="text"], input[type="number"], select { width:100%; padding:8px 10px; background:#0d1117; border:1px solid var(--border); border-radius:8px; color:var(--text); font-size:16px; }
    .row { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
    .row-3 { display:grid; grid-template-columns:1.2fr 1.2fr 1fr; gap:8px; }
    .row-4 { display:grid; grid-template-columns:repeat(4,1fr); gap:6px; }
    .checkbox-group { margin-top:8px; display:flex; flex-direction:column; gap:6px; }
    .checkbox-group label { margin:0; color:var(--text); display:flex; align-items:center; gap:8px; font-weight:normal; font-size:0.84rem; background:rgba(255,255,255,0.02); padding:7px 9px; border-radius:8px; border:1px solid rgba(255,255,255,0.05); }
    .checkbox-group input[type="checkbox"] { width:19px; height:19px; flex-shrink:0; accent-color:var(--accent); }
    .btn { width:100%; padding:14px; margin-top:12px; background:var(--accent); color:#fff; border:none; border-radius:10px; font-size:1rem; font-weight:bold; cursor:pointer; }
    .btn:disabled { opacity:0.5; cursor:not-allowed; }
    .chooser-box { background:rgba(255,255,255,0.02); border:1px solid var(--border); border-radius:10px; padding:10px; margin-top:9px; }
    .song-tab { background:#21262d; border:1px solid var(--border); padding:6px 12px; border-radius:8px; cursor:pointer; font-size:0.82rem; color:var(--text); }
    .song-tab.active { background:var(--accent); color:#fff; font-weight:bold; border-color:var(--accent); }
    #song-tabs { display:flex; gap:6px; overflow-x:auto; padding-bottom:4px; margin:6px 0; }
    .audio-studio { background:linear-gradient(180deg,#1b2230 0%,#10151f 100%); border:1px solid var(--cyan); border-radius:12px; padding:10px; margin-top:10px; }
    .audio-top-row { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:4px; }
    .time-readout { font-family:monospace; font-size:0.88rem; color:var(--gold); font-weight:bold; background:#0d1117; padding:3px 8px; border-radius:6px; border:1px solid var(--border); }
    #audio-seek { width:100%; height:24px; accent-color:var(--cyan); cursor:pointer; margin:4px 0 6px 0; }
    .jog-buttons { display:grid; grid-template-columns:repeat(7,1fr); gap:4px; }
    .jog-btn { background:#21262d; color:var(--text); border:1px solid var(--border); border-radius:8px; padding:9px 2px; font-weight:bold; font-size:0.75rem; cursor:pointer; text-align:center; user-select:none; }
    .jog-btn.main-play { background:var(--cyan); color:#000; font-size:0.82rem; }
    .jog-btn:disabled { opacity:0.4; }
    .swap-card { background:#0d1117; border:1px solid var(--border); border-radius:8px; padding:8px; margin-top:7px; display:grid; grid-template-columns:54px 1fr auto; gap:8px; align-items:center; }
    .swap-card.default-start-card { border-color:var(--cyan); background:rgba(56,228,255,0.05); grid-template-columns:1fr; }
    .swap-card.fx-card { border-color:var(--gold); background:rgba(245,176,65,0.05); grid-template-columns:36px 1fr auto; }
    .swap-thumb { width:52px; height:52px; border-radius:6px; border:1px dashed var(--border); background:#161b22; display:flex; align-items:center; justify-content:center; overflow:hidden; text-align:center; font-size:0.6rem; color:var(--muted); }
    .swap-thumb img { max-width:100%; max-height:100%; object-fit:contain; }
    .swap-fields { display:grid; grid-template-columns:0.85fr 1fr 1.35fr; gap:5px; }
    .swap-fx-inline { grid-column:1 / -1; display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-top:4px; padding-top:5px; border-top:1px dashed rgba(255,255,255,0.08); font-size:0.75rem; }
    .swap-fx-inline label { margin:0; display:inline-flex; align-items:center; gap:4px; color:var(--text); font-weight:normal; }
    details.advanced-menu { margin-top:12px; background:rgba(255,56,56,0.05); border:1px dashed rgba(255,107,107,0.45); border-radius:10px; padding:9px 11px; }
    details.advanced-menu summary { cursor:pointer; font-weight:bold; color:#ff8787; font-size:0.86rem; list-style:none; display:flex; justify-content:space-between; }
    .adv-warn { font-size:0.75rem; color:var(--gold); background:rgba(245,176,65,0.1); border-left:3px solid var(--gold); padding:5px 8px; margin:6px 0; }
    .freeplay-mockup { position:relative; height:165px; border-radius:10px; overflow:hidden; border:2px solid #3a465e; background:#05070a; margin-bottom:10px; display:flex; align-items:center; justify-content:space-between; padding:16px 12px 0 12px; gap:8px; }
    .fp-glow { position:absolute; inset:0; background:linear-gradient(90deg,rgba(0,0,0,0) 20%,rgba(255,0,0,0.55) 100%); pointer-events:none; }
    .fp-fx-overlay { position:absolute; inset:0; pointer-events:none; z-index:10; opacity:0; transition:opacity 0.12s; }
    .fp-header { position:absolute; top:5px; left:0; right:0; text-align:center; font-family:'Impact',sans-serif; font-size:1.25rem; letter-spacing:2px; color:#fff; text-transform:uppercase; z-index:3; }
    .fp-capsule { position:relative; z-index:2; background:linear-gradient(180deg,#9bb8c1 0%,#68858e 100%); border:3px solid #bce0ec; border-radius:10px; padding:5px 10px 5px 7px; display:flex; align-items:center; gap:8px; flex:1 1 auto; min-width:0; max-width:330px; }
    .fp-icon-crop { width:44px; height:44px; overflow:hidden; flex-shrink:0; display:flex; align-items:center; }
    .fp-icon-crop img { height:44px; width:auto; max-width:none; object-fit:cover; object-position:left center; }
    .fp-song-texts { overflow:hidden; min-width:0; }
    .fp-song-title { font-family:'Impact',sans-serif; font-size:1.15rem; color:#fff; text-transform:uppercase; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .fp-song-artist { font-size:0.72rem; color:#e6f7ff; font-family:monospace; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .fp-portrait-box { position:relative; z-index:2; height:140px; width:clamp(90px,28vw,165px); flex-shrink:0; display:flex; align-items:flex-end; justify-content:center; }
    .fp-portrait-box img { max-height:135px; max-width:100%; object-fit:contain; }
    .preview-strip { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; margin-bottom:8px; }
    .preview-card { background:#0d1117; border:1px solid var(--border); border-radius:8px; padding:5px; text-align:center; min-width:0; }
    .preview-card h4 { margin:0 0 3px 0; font-size:0.68rem; color:var(--cyan); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .preview-img-wrap { height:70px; display:flex; align-items:center; justify-content:center; overflow:hidden; background:#161b22; border-radius:6px; cursor:pointer; }
    .preview-img-wrap img.sheet { max-width:100%; max-height:100%; object-fit:contain; }
    .zip-gallery { display:flex; gap:8px; overflow-x:auto; padding:6px 2px; }
    .zip-item { background:#0d1117; border:1px solid var(--border); border-radius:8px; padding:5px; display:flex; flex-direction:column; align-items:center; gap:4px; flex-shrink:0; }
    .zip-item img { height:46px; width:46px; object-fit:contain; }
    .zip-item-btns { display:flex; gap:3px; }
    .zip-item-btns button { background:#21262d; color:var(--cyan); border:1px solid var(--border); border-radius:4px; font-size:0.62rem; padding:3px 5px; cursor:pointer; }
    .mini-upload-btn { display:block; margin-top:5px; padding:7px; background:#21262d; border:1px solid var(--cyan); border-radius:6px; font-size:0.75rem; color:var(--cyan); cursor:pointer; width:100%; text-align:center; font-weight:600; }
    .mobile-sticky-bar { display:none; }
    @media (max-width:900px) { .grid { grid-template-columns:1fr; } }
    @media (max-width:600px) {
      body { padding:8px 8px 85px 8px; }
      .banner { flex-direction:column; text-align:center; }
      .row, .row-3, .swap-fields { grid-template-columns:1fr; gap:6px; }
      .row-4 { grid-template-columns:1fr 1fr; }
      #desktop-build-btn { display:none; }
      .mobile-sticky-bar { display:block; position:fixed; bottom:0; left:0; right:0; background:rgba(15,20,30,0.95); border-top:1px solid var(--border); padding:8px 12px; z-index:999; }
      .mobile-sticky-bar .btn { margin-top:0; padding:12px; }
    }
  </style>
</head>
<body>
<div class="container">
  <header>
    <h1>🔪 VS. IMPOSTOR LEGACY: OFFICIAL SOURCE STUDIO</h1>
    <p class="subtitle">Powered by MotorFrogLLC/impostorLegacyPublic • Working Flash & Blackout • Fixed Singers & Presets</p>
  </header>
  <div class="banner">
    <div><strong>⭐ V-Slice Mods Work Best!</strong> Drop new mods or built Legacy <code>.ZIP</code>s to listen, add FX/swaps & rebuild!</div>
    <a href="https://gamebanana.com/collections/180190" target="_blank" rel="noopener">🔍 Browse V-Slice Mods ↗</a>
  </div>
  <div class="grid">
    <div class="card">
      <h2>1. Tap to Upload Mod (.ZIP)</h2>
      <div id="drop-zone">
        📲 <strong>Tap Here to Choose .ZIP File(s)</strong><br>
        <span style="font-size:0.76rem;color:var(--muted);">Supports Single Song, Multi-Song Pack, or Built Legacy .ZIPs</span>
        <input type="file" id="file-input" accept=".zip,application/zip,application/x-zip-compressed" multiple style="display:none">
      </div>
      <div id="song-tabs-container" style="display:none;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <label style="color:var(--cyan);margin:0;">Songs in Pack (Tap to switch):</label>
          <button type="button" id="clear-queue-btn" style="background:#21262d;color:#ff6b6b;border:1px solid var(--border);border-radius:6px;padding:3px 8px;cursor:pointer;font-size:0.75rem;">Clear All</button>
        </div>
        <div id="song-tabs"></div>
      </div>
      <div class="audio-studio">
        <div class="audio-top-row">
          <label style="margin:0;color:var(--cyan);">🎧 Precision Song & Trigger Tester</label>
          <span class="time-readout" id="time-readout">00:00.0 / Sec #1</span>
        </div>
        <input type="range" id="audio-seek" min="0" max="100" step="0.05" value="0" disabled>
        <div class="jog-buttons">
          <button type="button" class="jog-btn" id="jog-m5" disabled>-5s</button>
          <button type="button" class="jog-btn" id="jog-m1" disabled>-1s</button>
          <button type="button" class="jog-btn" id="jog-m01" disabled>-0.1s</button>
          <button type="button" class="jog-btn main-play" id="play-pause-btn" disabled>▶ Play</button>
          <button type="button" class="jog-btn" id="jog-p01" disabled>+0.1s</button>
          <button type="button" class="jog-btn" id="jog-p1" disabled>+1s</button>
          <button type="button" class="jog-btn" id="jog-p5" disabled>+5s</button>
        </div>
      </div>
      <div class="chooser-box" style="border-color:var(--accent);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
          <label style="margin:0;color:var(--accent);">🎭 Character Swaps & Screen FX Triggers</label>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" id="add-swap-btn" style="background:var(--accent);color:#fff;border:none;border-radius:6px;padding:6px 9px;font-size:0.76rem;font-weight:bold;cursor:pointer;">+ Character Swap</button>
            <button type="button" id="add-fx-btn" style="background:var(--gold);color:#000;border:none;border-radius:6px;padding:6px 9px;font-size:0.76rem;font-weight:bold;cursor:pointer;">✨ + Flash / Blackout</button>
          </div>
        </div>
        <div class="swap-card default-start-card">
          <div>
            <div style="font-size:0.78rem;color:var(--cyan);font-weight:bold;margin-bottom:5px;">⏱️ 00:00 — Default Starting Characters (Beginning of Song)</div>
            <div class="row">
              <div>
                <label style="margin-top:0;">🔪 Default Opponent (Left)</label>
                <select id="opp-select">${charList.map(c => `<option value="${c}" ${c === 'redOW' ? 'selected' : ''}>${c}</option>`).join('')}</select>
              </div>
              <div>
                <label style="margin-top:0;">🎤 Default Player (Right)</label>
                <select id="p1-select">${charList.map(c => `<option value="${c}" ${c === 'blue-ow' ? 'selected' : ''}>${c}</option>`).join('')}</select>
              </div>
            </div>
          </div>
        </div>
        <div id="swap-list"></div>
        <div id="fx-list"></div>
      </div>
      <label>Analysis & Import Log:</label>
      <div id="log-box" class="status-box">Tap the upload box above to select a .zip mod...</div>
      <div id="zip-assets-box" style="display:none;">
        <label style="color:var(--gold);">🖼️ Images Found in Uploaded .ZIP (Tap button under any image to use!):</label>
        <div id="zip-gallery" class="zip-gallery"></div>
      </div>
      <h2 style="margin-top:12px;">2. Easy Gameplay & Stage Fixes</h2>
      <div class="checkbox-group">
        <label><input type="checkbox" id="fix-hud-visibility" checked> <span>👁️ <strong>Force Visible UI & Stage</strong> (Fixes invisible UI on <code>victory</code>, <code>finalem</code>, etc.!)</span></label>
        <label><input type="checkbox" id="steady-cam" checked> <span>📹 <strong>Steady Center Camera</strong> (Evenly centers on both characters)</span></label>
        <label><input type="checkbox" id="solo-turns"> <span>🎤 <strong>Strict Solo Singing Turns</strong> (Remove overlapping opponent/player notes so they never sing together)</span></label>
        <label><input type="checkbox" id="sanitize-notes" checked> <span>🛡️ <strong>Anti-Crash Sanitizer</strong> (Strip custom crash notes & sort times)</span></label>
        <label><input type="checkbox" id="bundle-assets"> <span>📦 <strong>Bundle Character Sprites + Build Custom Stage</strong></span></label>
        <label><input type="checkbox" id="allow-skins"> <span>🎩 <strong>Allow In-Game Locker Skins</strong> (If checked, your equipped Locker skin overrides Player 1!)</span></label>
        <label><input type="checkbox" id="swap-sides"> <span>🔄 <strong>Swap Opponent & Player Sides</strong> (Flip Notes + Vocals)</span></label>
      </div>
    </div>
    <div class="card">
      <h2>3. Live In-Game Freeplay & Map Studio</h2>
      <div class="freeplay-mockup">
        <div class="fp-glow" id="fp-glow"></div>
        <div class="fp-fx-overlay" id="fp-fx-overlay"></div>
        <div class="fp-header" id="fp-header-text">CUSTOM COVERS</div>
        <div class="fp-capsule">
          <div class="fp-icon-crop"><img id="fp-icon-img" src="" alt="Icon"></div>
          <div class="fp-song-texts">
            <div class="fp-song-title" id="fp-title-text">CUSTOM COVER</div>
            <div class="fp-song-artist" id="fp-artist-text">♪ Custom Porter</div>
          </div>
        </div>
        <div class="fp-portrait-box"><img id="fp-portrait-img" src="" alt="Portrait"></div>
      </div>
      <div class="preview-strip" id="stage-preview-strip">
        <div class="preview-card"><h4 id="opp-preview-label">🔪 Opponent Sheet</h4><div class="preview-img-wrap" id="prev-opp"></div></div>
        <div class="preview-card"><h4>🗺️ Stage Background</h4><div class="preview-img-wrap" id="prev-stage"></div></div>
        <div class="preview-card"><h4 id="p1-preview-label">🎤 Player Sheet</h4><div class="preview-img-wrap" id="prev-p1"></div></div>
      </div>
      <label style="margin-top:2px;">⚡ 1-Click Official Legacy Song Preset (${songPresets.length} Verified Songs):</label>
      <select id="preset-selector">
        <option value="">-- Tap to Choose an Official Impostor Legacy Song Preset --</option>
        ${songPresets.map(s => `<option value="${s.id}" data-stage="${s.stage}" data-p1="${s.p1}" data-p2="${s.p2}" data-gf="${s.gf}">[${s.stage}] ${s.title} (${s.p2} vs ${s.p1})</option>`).join('')}
      </select>
      <div class="row">
        <div><label>Song Display Name</label><input type="text" id="song-name" value="Custom Cover"></div>
        <div><label>Composer / Artist</label><input type="text" id="artist-name" value="Custom Porter"></div>
      </div>
      <div class="row">
        <div><label>Chart Difficulty</label><select id="diff-select"><option value="auto">Auto</option></select></div>
        <div><label>Scroll Speed</label><input type="number" id="scroll-speed" step="0.1" min="0.5" max="10" value="2.4"></div>
      </div>
      <div class="chooser-box">
        <label style="margin-top:0;color:var(--cyan);">🗺️ Map / Background Stage Dropdown (${stageList.length} Verified Legacy Stages)</label>
        <div class="row">
          <div><label style="margin-top:2px;">Stage Map</label><select id="map-select">${stageList.map(s => `<option value="${s}" ${s === 'kills' ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
          <div><label style="margin-top:2px;">GF / Speaker Character</label><select id="gf-select">${charList.map(c => `<option value="${c}" ${c === 'gf' ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
        </div>
        <label class="mini-upload-btn" style="margin-top:8px;">📤 Upload Custom Stage Background Image (.PNG)<input type="file" id="custom-stage-file" accept="image/png,image/jpeg,image/webp" style="display:none"></label>
      </div>
      <div class="chooser-box" style="border-color:var(--gold);">
        <label style="margin-top:0;color:var(--gold);">🎨 Freeplay Icon, Portrait & RGB Glow Customizer</label>
        <div class="row-3">
          <div>
            <label style="margin-top:4px;">Capsule Icon</label>
            <select id="icon-select">${sortedIcons.map(ic => `<option value="${ic}" ${ic === 'redkill' ? 'selected' : ''}>${ic}</option>`).join('')}</select>
            <label class="mini-upload-btn">📤 Custom Icon .PNG<input type="file" id="custom-icon-file" accept="image/png,image/jpeg,image/webp" style="display:none"></label>
          </div>
          <div>
            <label style="margin-top:4px;">Right-Side Portrait (${sortedPortraits.length})</label>
            <select id="portrait-select">${sortedPortraits.map(pt => `<option value="${pt}" ${pt === 'ow' || pt === 'red' ? 'selected' : ''}>${pt}</option>`).join('')}</select>
            <label class="mini-upload-btn">📤 Custom Portrait .PNG<input type="file" id="custom-portrait-file" accept="image/png,image/jpeg,image/webp" style="display:none"></label>
          </div>
          <div>
            <label style="margin-top:4px;">RGB Glow Color</label>
            <input type="color" id="color-picker" value="#ff0000" style="width:100%;height:40px;border:1px solid var(--border);background:#0d1117;border-radius:8px;cursor:pointer;padding:2px;">
            <input type="text" id="rgb-input" value="255,0,0" style="margin-top:5px;">
          </div>
        </div>
      </div>
      <details class="advanced-menu">
        <summary><span>⚙️ Advanced Settings (⚠️ Don't touch if you don't know!)</span><span>▼</span></summary>
        <div class="adv-warn">⚠️ Everything below is configured automatically. Only edit if you know what you are doing!</div>
        <label>🖼️ Stage Background Image Layer Override:</label>
        <select id="stage-layer-select"><option value="0">Default Main Background Layer</option></select>
        <div class="row-4" style="margin-top:6px;">
          <div><label>Opponent [X, Y]</label><input type="text" id="opp-xy" value="180, 100"></div>
          <div><label>Player [X, Y]</label><input type="text" id="bf-xy" value="465, 112"></div>
          <div><label>GF [X, Y]</label><input type="text" id="gf-xy" value="300, -1000"></div>
          <div><label>Stage Zoom</label><input type="number" id="stage-zoom" step="0.05" value="0.9"></div>
        </div>
        <div class="row" style="margin-top:6px;">
          <div><label>Raw Stage ID</label><input type="text" id="stage-input" value="kills"></div>
          <div><label>Raw GF ID</label><input type="text" id="gf-input" value="gf"></div>
        </div>
        <div class="row" style="margin-top:6px;">
          <div><label>Raw Opponent ID (player2)</label><input type="text" id="p2-input" value="redOW"></div>
          <div><label>Raw Player ID (player1)</label><input type="text" id="p1-input" value="blue-ow"></div>
        </div>
        <div class="row" style="margin-top:6px;">
          <div><label>Raw Icon ID</label><input type="text" id="icon-input" value="redkill"></div>
          <div><label>Raw Portrait ID</label><input type="text" id="portrait-input" value="ow"></div>
        </div>
        <div class="row" style="margin-top:6px;">
          <div><label>Freeplay Header Title</label><input type="text" id="week-title" value="Custom Covers"></div>
          <div><label>Unique Mod Folder ID</label><input type="text" id="mod-id" value="cover_pack_1"></div>
        </div>
      </details>
      <button type="button" class="btn build-trigger" id="desktop-build-btn" disabled>⚡ Rebuild & Download Vs. Impostor Mod .ZIP</button>
    </div>
  </div>
</div>
<div class="mobile-sticky-bar">
  <button type="button" class="btn build-trigger" id="mobile-build-btn" disabled>⚡ Rebuild & Download Mod .ZIP</button>
</div>
`;
console.log("✅ Part 1 saved! Now paste and run Part 2.");
const htmlPart2 = `<script>
  const ALL_CHARS = ${JSON.stringify(charList)};
  let songQueue = [];
  let currentSongIndex = 0;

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

  function setBuildDisabled(state, text) {
    buildBtns.forEach(b => { b.disabled = state; if (text) b.textContent = text; });
  }
  function setAudioControlsDisabled(state) {
    playPauseBtn.disabled = state;
    audioSeek.disabled = state;
    jogIds.forEach(id => { document.getElementById(id).disabled = state; });
  }
  function log(msg) { logBox.textContent += msg + '\\n'; logBox.scrollTop = logBox.scrollHeight; }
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

  let lastPreviewedOpp = '';
  let lastPreviewedP1 = '';

  async function updateAudioTimelineUI() {
    const curSec = instAudio.currentTime || 0;
    audioSeek.value = curSec;
    const s = songQueue[currentSongIndex];
    const bpm = (s && s.bpm) || 120;
    const curSection = Math.floor(curSec / ((60 / bpm) * 4)) + 1;
    timeReadout.textContent = formatTime(curSec) + ' / Sec #' + curSection;
    if (!s) return;

    let activeOpp = s.p2, activeP1 = s.p1, isBlackout = false, isFlashingWhite = false;
    const sortedSwaps = [...(s.swaps || [])].sort((a, b) => a.timeSec - b.timeSec);
    for (const sw of sortedSwaps) {
      const t = Number(sw.timeSec) || 0;
      const preBlack = Number(sw.blackoutBeforeSec) || 0;
      if (preBlack > 0 && curSec >= (t - preBlack) && curSec < t) isBlackout = true;
      if (sw.char && curSec >= t) {
        if (sw.target === 'dad') activeOpp = sw.char;
        if (sw.target === 'bf') activeP1 = sw.char;
        if (sw.flashOnSwap && curSec >= t && curSec <= t + (Number(sw.flashDur) || 0.5)) isFlashingWhite = true;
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
  }

  document.getElementById('add-swap-btn').addEventListener('click', () => {
    const s = songQueue[currentSongIndex];
    if (!s) return alert('Upload a .ZIP song first!');
    s.swaps.push({ timeSec: Number((instAudio.currentTime || 5).toFixed(2)), target: 'dad', char: '', blackoutBeforeSec: 0, flashOnSwap: true, flashDur: 0.5 });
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
      const opts = '<option value="">-- Choose Character --</option>' + ALL_CHARS.map(c => '<option value="' + c + '" ' + (sw.char === c ? 'selected' : '') + '>' + c + '</option>').join('');
      card.innerHTML = '<div class="swap-thumb" id="swap-thumb-' + idx + '"><span>Empty<br>(Pick Char)</span></div>' +
        '<div><div class="swap-fields">' +
        '<div><label style="margin-top:0;">Time (s)</label><input type="number" step="0.1" min="0" class="sw-time" value="' + sw.timeSec + '"></div>' +
        '<div><label style="margin-top:0;">Side</label><select class="sw-target"><option value="dad" ' + (sw.target === 'dad' ? 'selected' : '') + '>Opponent (Left)</option><option value="bf" ' + (sw.target === 'bf' ? 'selected' : '') + '>Player (Right)</option><option value="gf" ' + (sw.target === 'gf' ? 'selected' : '') + '>GF (Center)</option></select></div>' +
        '<div><label style="margin-top:0;">Character</label><select class="sw-char">' + opts + '</select></div>' +
        '</div><div class="swap-fx-inline">' +
        '<label>🌑 Blackout Before (s): <input type="number" step="0.1" min="0" max="10" class="sw-blackout" value="' + (sw.blackoutBeforeSec || 0) + '" style="width:62px;padding:2px 5px;font-size:14px;"></label>' +
        '<label><input type="checkbox" class="sw-flash" ' + (sw.flashOnSwap ? 'checked' : '') + '> ⚡ Flash White</label>' +
        '<label>Dur (s): <input type="number" step="0.1" min="0.1" max="5" class="sw-flash-dur" value="' + (sw.flashDur || 0.5) + '" style="width:58px;padding:2px 5px;font-size:14px;"></label>' +
        '</div></div><button type="button" class="del-swap-btn" style="background:#21262d;color:#ff6b6b;border:1px solid var(--border);border-radius:6px;padding:7px 9px;cursor:pointer;">✕</button>';

      const thumbBox = card.querySelector('#swap-thumb-' + idx);
      async function refreshThumb(cName) {
        if (!cName) { thumbBox.innerHTML = '<span>Empty<br>(Pick Char)</span>'; return; }
        try {
          const d = await (await fetch('/api/char?name=' + encodeURIComponent(cName))).json();
          thumbBox.innerHTML = (d.found && d.spriteUrl) ? '<img src="' + d.spriteUrl + '">' : '<span>' + cName + '</span>';
        } catch (e) {}
      }
      refreshThumb(sw.char);
      card.querySelector('.sw-time').oninput = (e) => { sw.timeSec = parseFloat(e.target.value) || 0; };
      card.querySelector('.sw-target').onchange = (e) => { sw.target = e.target.value; };
      card.querySelector('.sw-char').onchange = (e) => { sw.char = e.target.value; refreshThumb(sw.char); };
      card.querySelector('.sw-blackout').oninput = (e) => { sw.blackoutBeforeSec = parseFloat(e.target.value) || 0; };
      card.querySelector('.sw-flash').onchange = (e) => { sw.flashOnSwap = e.target.checked; };
      card.querySelector('.sw-flash-dur').oninput = (e) => { sw.flashDur = parseFloat(e.target.value) || 0.5; };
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
        '<option value="force_ui" ' + (fx.type === 'force_ui' ? 'selected' : '') + '>👁️ Force Show UI (Fix Victory HUD)</option>' +
        '</select></div><div><label style="margin-top:0;">How Long (s)</label><input type="number" step="0.1" min="0.1" max="30" class="fx-dur" value="' + (fx.duration || 0.6) + '"></div></div>' +
        '<button type="button" class="del-fx-btn" style="background:#21262d;color:#ff6b6b;border:1px solid var(--border);border-radius:6px;padding:7px 9px;cursor:pointer;">✕</button>';
      card.querySelector('.fx-time').oninput = (e) => { fx.timeSec = parseFloat(e.target.value) || 0; };
      card.querySelector('.fx-type').onchange = (e) => { fx.type = e.target.value; };
      card.querySelector('.fx-dur').oninput = (e) => { fx.duration = parseFloat(e.target.value) || 0.6; };
      card.querySelector('.del-fx-btn').onclick = () => { s.fxTriggers.splice(idx, 1); renderFxTriggersForCurrentSong(); };
      fxListEl.appendChild(card);
    });
  }
`;
console.log("✅ Part 2A saved! Now paste and run Part 2B.");
const htmlPart2B = `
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

  updateVisualPreviews(false, true);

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
    for (const file of files) { if (file.name.toLowerCase().endsWith('.zip')) await processZipMultiSong(file); }
  }

  async function processZipMultiSong(file) {
    log('\\n📦 Scanning ' + file.name + '...');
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
            const fUrl = URL.createObjectURL(formatted);
            const icName = 'zipicon_' + shortName;
            document.getElementById('icon-input').value = icName;
            if (songQueue[currentSongIndex]) { songQueue[currentSongIndex].customIconBlob = formatted; songQueue[currentSongIndex].customIconUrl = fUrl; }
            updateFreeplayMockup(); saveCurrentSongToQueue();
          };
          itemDiv.querySelector('.set-port-btn').onclick = async () => {
            const pngB = await ensurePngBlob(rawBlob);
            const pName = 'zipport_' + shortName;
            document.getElementById('portrait-input').value = pName;
            if (songQueue[currentSongIndex]) { songQueue[currentSongIndex].customPortraitBlob = pngB; songQueue[currentSongIndex].customPortraitUrl = blobUrl; }
            updateFreeplayMockup(); saveCurrentSongToQueue();
          };
          itemDiv.querySelector('.set-bg-btn').onclick = async () => {
            const pngB = await ensurePngBlob(rawBlob);
            const stName = 'zipbg_' + shortName;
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
        const clean = slug.toLowerCase().replace(/[^a-z0-9]+/g, '');
        if (!songBuckets.has(clean)) songBuckets.set(clean, { rawSlug: slug, inst: null, voices: [], vsliceChart: null, vsliceMeta: null, psychCharts: [] });
        return songBuckets.get(clean);
      }

      for (const p of entries) {
        const lower = p.toLowerCase(), parts = p.split('/'), fileName = parts[parts.length - 1].toLowerCase(), parentFolder = parts.length >= 2 ? parts[parts.length - 2] : 'default';
        if (fileName === 'inst.ogg' || (fileName.endsWith('.ogg') && fileName.includes('inst'))) {
          getBucket(parentFolder).inst = { path: p, file: zip.files[p] };
        } else if (fileName.endsWith('.ogg') && (fileName.includes('voice') || fileName.includes('vocal'))) {
          getBucket(parentFolder).voices.push({ path: p, file: zip.files[p] });
        } else if (fileName.endsWith('-chart.json')) {
          try { getBucket(parentFolder !== 'songs' ? parentFolder : fileName.replace(/-chart\\.json$/i, '')).vsliceChart = JSON.parse(await zip.files[p].async('string')); } catch (e) {}
        } else if (fileName.endsWith('-metadata.json')) {
          try { getBucket(parentFolder !== 'songs' ? parentFolder : fileName.replace(/-metadata\\.json$/i, '')).vsliceMeta = JSON.parse(await zip.files[p].async('string')); } catch (e) {}
        } else if (fileName.endsWith('.json') && !lower.includes('/characters/') && !lower.includes('/stages/') && !lower.includes('/weeks/') && !lower.endsWith('events.json') && !lower.endsWith('meta.json')) {
          try {
            const j = JSON.parse(await zip.files[p].async('string'));
            if (j && j.song && Array.isArray(j.song.notes)) {
              const guess = (parentFolder.toLowerCase() === 'data' && parts.length >= 3) ? parts[parts.length - 3] : parentFolder;
              getBucket(j.song.song || guess).psychCharts.push({ path: p, data: j });
            }
          } catch (e) {}
        }
      }

      const allBuckets = [...songBuckets.values()];
      const instBuckets = allBuckets.filter(b => b.inst);
      const chartBuckets = allBuckets.filter(b => b.vsliceChart || b.psychCharts.length > 0);
      if (instBuckets.length === 1 && chartBuckets.length === 1 && instBuckets[0] !== chartBuckets[0]) {
        instBuckets[0].vsliceChart = chartBuckets[0].vsliceChart; instBuckets[0].vsliceMeta = chartBuckets[0].vsliceMeta; instBuckets[0].psychCharts = chartBuckets[0].psychCharts;
      }

      const currentUiStage = document.getElementById('stage-input').value || 'kills';
      const currentUiP1 = document.getElementById('p1-input').value || 'blue-ow';
      const currentUiP2 = document.getElementById('p2-input').value || 'redOW';
      const currentUiGf = document.getElementById('gf-input').value || 'gf';
      const currentUiIcon = document.getElementById('icon-input').value || 'redkill';
      const currentUiPort = document.getElementById('portrait-input').value || 'ow';
      const currentUiRgb = document.getElementById('rgb-input').value || '255,0,0';

      let addedCount = 0;
      for (const b of instBuckets) {
        if (!b.vsliceChart && b.psychCharts.length === 0) continue;
        let songTitle = (b.vsliceMeta && b.vsliceMeta.songName) || b.rawSlug, artist = (b.vsliceMeta && b.vsliceMeta.artist) || 'Custom';
        let speed = 2.4, bpm = 120, type = 'vslice', diffKey = 'hard';
        let stage = currentUiStage, p1 = currentUiP1, p2 = currentUiP2, gf = currentUiGf, icon = currentUiIcon, portrait = currentUiPort, rgb = currentUiRgb;
        let loadedSwaps = [];

        if (b.vsliceChart && b.vsliceChart.notes) {
          bpm = (b.vsliceMeta && b.vsliceMeta.timeChanges && b.vsliceMeta.timeChanges[0] && b.vsliceMeta.timeChanges[0].bpm) || 120;
          const avail = Object.keys(b.vsliceChart.notes);
          diffKey = avail.includes('hard') ? 'hard' : (avail.includes('normal') ? 'normal' : avail[0]);
          speed = (b.vsliceChart.scrollSpeed && (b.vsliceChart.scrollSpeed[diffKey] || b.vsliceChart.scrollSpeed.normal)) || 2.0;
          if (speed < 1.8) speed = 2.4;
        } else {
          type = 'psych'; diffKey = '0';
          const s = b.psychCharts[0].data.song;
          songTitle = s.song || songTitle; speed = s.speed || 2.4; bpm = s.bpm || 120;
          if (s.stage && Object.keys(legacyWeekData).length > 0) {
            stage = s.stage;
            if (s.player1) p1 = s.player1;
            if (s.player2) p2 = s.player2;
            if (s.gfVersion) gf = s.gfVersion;
          }
          if (Array.isArray(s.events)) {
            s.events.forEach(evGroup => {
              if (Array.isArray(evGroup) && Array.isArray(evGroup[1])) {
                evGroup[1].forEach(ev => {
                  if (Array.isArray(ev) && ev[0] === 'Change Character') {
                    loadedSwaps.push({ timeSec: Number(((Number(evGroup[0]) || 0) / 1000).toFixed(2)), target: ev[1] || 'dad', char: ev[2] || '', blackoutBeforeSec: 0, flashOnSwap: false, flashDur: 0.5 });
                  }
                });
              }
            });
          }
        }

        const savedMeta = legacyWeekData[songTitle.toLowerCase()];
        if (savedMeta) { icon = savedMeta.icon; rgb = savedMeta.rgb; portrait = savedMeta.portrait; artist = savedMeta.artist; }

        songQueue.push({
          title: songTitle, artist, speed, bpm, diffKey, stage, p1, p2, gf,
          oppXY: '180, 100', bfXY: '465, 112', gfXY: '300, -1000', stageZoom: 0.9, selectedLayerIdx: 0,
          swaps: loadedSwaps, fxTriggers: [], icon, portrait, rgb, type,
          vsliceChart: b.vsliceChart, vsliceMeta: b.vsliceMeta, psychCharts: b.psychCharts, instEntry: b.inst.file, voiceEntries: b.voices,
          customIconBlob: null, customIconUrl: null, customPortraitBlob: null, customPortraitUrl: null, customStageBlob: null, customStageUrl: null
        });
        addedCount++;
        log('✅ Loaded: "' + songTitle + '" (' + bpm + ' BPM) [P1: ' + p1 + ', Opp: ' + p2 + ']');
      }

      if (addedCount === 0) return log('❌ Could not find both Inst.ogg and a Chart JSON in ' + file.name);
      const firstSlug = songQueue[0].title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
      document.getElementById('mod-id').value = 'cover_' + firstSlug + '_' + songQueue.length + 's';
      updateTabs(); loadSongIntoUI(songQueue.length - 1); setBuildDisabled(false);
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
    renderSwapsForCurrentSong(); renderFxTriggersForCurrentSong(); setupBrowserAudioForSong(s); updateVisualPreviews(false, false); updateTabs();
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
    const stageHx = 'var bg:FlxSprite;\\nfunction onLoad() {\\n\\tbg = new FlxSprite(' + midX + ', ' + midY + ').loadGraphic(Paths.image(\\'stages/' + stageName + '/bg\\'));\\n\\tbg.scrollFactor.set(0.9, 0.9);\\n\\tbg.setGraphicSize(Std.int(bg.width * 1.45));\\n\\tbg.updateHitbox();\\n\\tadd(bg);\\n}';
    outZip.file(root + 'data/stages/' + stageName + '.hx', stageHx);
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
        const songFolder = item.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || ('song-' + (i + 1));
        const rgbParts = item.rgb.split(',').map(n => parseInt(n.trim(), 10) || 0);
        const rgb = rgbParts.length === 3 ? rgbParts : [255, 0, 0];
        weekSongsArray.push([item.title, item.icon || 'redkill', rgb, item.portrait || 'ow', item.artist || 'Custom', []]);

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
            sections[secIdx].sectionNotes.push([t, dir, Math.max(0, Number(n.l) || 0), noteType]);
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
              return [t, d, Math.max(0, Number(n[2]) || 0), noteType];
            });
            if (sanitize) conv.sort((a, b) => a[0] - b[0]);
            const finalMh = swapSides ? !mh : mh;
            if (soloTurns) conv = conv.filter(n => finalMh ? (n[1] < 4) : (n[1] >= 4));
            return { sectionNotes: conv, sectionBeats: 4, gfSection: !!sec.gfSection, altAnim: !!sec.altAnim, bpm: sec.bpm || bpm, changeBPM: !!sec.changeBPM, mustHitSection: finalMh };
          });
        }

        const chartEvents = [], scriptedActions = [];
        if (fixHud) {
          chartEvents.push([0, [["HUD Fade", "1", "0.1"], ["Legacy", "reveal", ""]]]);
        }
        const validSwaps = (item.swaps || []).filter(sw => sw.char && sw.char.trim());
        validSwaps.forEach(sw => {
          const swapMs = Math.max(0, Math.round((Number(sw.timeSec) || 0) * 1000));
          const preBlackSec = Number(sw.blackoutBeforeSec) || 0;
          if (preBlackSec > 0) {
            scriptedActions.push({ ms: Math.max(0, swapMs - Math.round(preBlackSec * 1000)), code: 'if (blackoutBg != null) blackoutBg.alpha = 1; if (camGame != null) camGame.visible = false; if (camHUD != null) camHUD.alpha = 0.001;' });
            scriptedActions.push({ ms: swapMs, code: 'if (blackoutBg != null) blackoutBg.alpha = 0.0001; if (camGame != null) camGame.visible = true; if (camHUD != null) { camHUD.visible = true; camHUD.alpha = 1; }' });
          }
          if (sw.flashOnSwap) {
            const fDur = Number(sw.flashDur) || 0.5;
            chartEvents.push([swapMs, [["flash", "2", ""]]]);
            scriptedActions.push({ ms: swapMs, code: 'if (camGame != null) camGame.flash(0xFFFFFFFF, ' + fDur + ', null, true);' });
          }
          chartEvents.push([swapMs, [["Change Character", sw.target, sw.char.trim()]]]);
        });

        (item.fxTriggers || []).forEach(fx => {
          const ms = Math.max(0, Math.round((Number(fx.timeSec) || 0) * 1000)), dur = Number(fx.duration) || 0.6;
          if (fx.type === 'flash') {
            chartEvents.push([ms, [["flash", "2", ""]]]);
            scriptedActions.push({ ms, code: 'if (camGame != null) camGame.flash(0xFFFFFFFF, ' + dur + ', null, true);' });
          } else if (fx.type === 'blackout_timed') {
            scriptedActions.push({ ms, code: 'if (blackoutBg != null) blackoutBg.alpha = 1; if (camGame != null) camGame.visible = false; if (camHUD != null) camHUD.alpha = 0.001;' });
            scriptedActions.push({ ms: ms + Math.round(dur * 1000), code: 'if (blackoutBg != null) blackoutBg.alpha = 0.0001; if (camGame != null) { camGame.visible = true; camGame.flash(0xFFFFFFFF, 0.35, null, true); } if (camHUD != null) { camHUD.visible = true; camHUD.alpha = 1; }' });
          } else if (fx.type === 'blackout_on') {
            scriptedActions.push({ ms, code: 'if (blackoutBg != null) blackoutBg.alpha = 1; if (camGame != null) camGame.visible = false; if (camHUD != null) camHUD.alpha = 0.001;' });
          } else if (fx.type === 'blackout_off') {
            scriptedActions.push({ ms, code: 'if (blackoutBg != null) blackoutBg.alpha = 0.0001; if (camGame != null) { camGame.visible = true; camGame.flash(0xFFFFFFFF, ' + dur + ', null, true); } if (camHUD != null) { camHUD.visible = true; camHUD.alpha = 1; }' });
          } else if (fx.type === 'force_ui') {
            scriptedActions.push({ ms, code: 'if (blackoutBg != null) blackoutBg.alpha = 0.0001; if (camGame != null) { camGame.visible = true; camGame.alpha = 1; } if (camHUD != null) { camHUD.visible = true; camHUD.alpha = 1; }' });
          }
        });

        chartEvents.sort((a, b) => a[0] - b[0]);
        scriptedActions.sort((a, b) => a.ms - b.ms);

        const hasVocals = item.voiceEntries && item.voiceEntries.length > 0;
        const normalJson = {
          song: { player1: item.p1, player2: item.p2, notes: sections, keys: 4, song: item.title, allowGFskin: allowSkins, allowPet: allowSkins, speed: item.speed, lanes: 2, format: "nmv2", events: chartEvents, gfVersion: item.gf, allowBFskin: allowSkins, arrowSkins: ["default", "default"], trackSwap: false, stage: finalStageName, needsVoices: hasVocals, bpm }
        };

        const songPath = root + 'songs/' + songFolder + '/';
        outZip.file(songPath + 'data/normal.json', JSON.stringify(normalJson, null, '\\t'));
        outZip.file(songPath + 'data/events.json', JSON.stringify({ song: { events: chartEvents } }, null, '\\t'));
        outZip.file(songPath + 'info.txt', item.title + '\\nComposer: ' + item.artist + '\\n');

        // Build native Legacy script.hx using onUpdate(elapsed) (NOT postUpdate!)
        const hxLines = ['var blackoutBg:FlxSprite;'];
        if (scriptedActions.length > 0) hxLines.push('var _trigDone:Array<Bool> = [' + scriptedActions.map(() => 'false').join(', ') + '];');
        hxLines.push('function onCreatePost() {');
        hxLines.push('\\tblackoutBg = new FlxSprite(-1000, -1000).makeGraphic(4000, 3000, 0xFF000000);');
        hxLines.push('\\tblackoutBg.scrollFactor.set(0, 0);');
        hxLines.push('\\tblackoutBg.alpha = 0.0001;');
        hxLines.push('\\tadd(blackoutBg);');
        if (fixHud) {
          hxLines.push('\\tif (camHUD != null) { camHUD.visible = true; camHUD.alpha = 1; }');
          hxLines.push('\\tif (camGame != null) { camGame.visible = true; camGame.alpha = 1; }');
          hxLines.push('\\tif (playHUD != null) { playHUD.visible = true; playHUD.alpha = 1; if (playHUD.healthBar != null) playHUD.healthBar.visible = true; if (playHUD.iconP1 != null) playHUD.iconP1.visible = true; if (playHUD.iconP2 != null) playHUD.iconP2.visible = true; }');
        }
        validSwaps.forEach(sw => {
          const idxNum = sw.target === 'bf' ? 0 : (sw.target === 'dad' ? 1 : 2);
          hxLines.push('\\taddCharacterToList(\\'' + sw.char.trim() + '\\', ' + idxNum + ');');
        });
        hxLines.push('}');
        if (fixHud) {
          hxLines.push('function onSongStart() {\\n\\tif (camHUD != null) { camHUD.visible = true; camHUD.alpha = 1; }\\n\\tif (camGame != null) { camGame.visible = true; camGame.alpha = 1; }\\n}');
        }
        if (steadyCam) {
          hxLines.push('function onMoveCamera(focus) {\\n\\tif (dad != null && boyfriend != null && camFollow != null) {\\n\\t\\tcamFollow.setPosition((dad.getGraphicMidpoint().x + boyfriend.getGraphicMidpoint().x) / 2, (dad.getGraphicMidpoint().y + boyfriend.getGraphicMidpoint().y) / 2);\\n\\t}\\n}');
        }
        hxLines.push('function onUpdate(elapsed) {');
        hxLines.push('\\tif (playFields != null && playFields.members != null && playFields.members.length >= 2) { playFields.members[0].singers = [boyfriend]; playFields.members[1].singers = [dad]; }');
        if (steadyCam) {
          hxLines.push('\\tif (dad != null && boyfriend != null && camFollow != null) {\\n\\t\\tcamFollow.setPosition((dad.getGraphicMidpoint().x + boyfriend.getGraphicMidpoint().x) / 2, (dad.getGraphicMidpoint().y + boyfriend.getGraphicMidpoint().y) / 2);\\n\\t}');
        }
        scriptedActions.forEach((act, aIdx) => {
          hxLines.push('\\tif (!_trigDone[' + aIdx + '] && Conductor.songPosition >= ' + act.ms + ') { _trigDone[' + aIdx + '] = true; ' + act.code + ' }');
        });
        hxLines.push('}');
        outZip.file(songPath + 'script.hx', hxLines.join('\\n'));

        outZip.file(songPath + 'Inst.ogg', await item.instEntry.async('uint8array'));
        const vList = item.voiceEntries;
        if (vList.length === 1) {
          outZip.file(songPath + 'Voices.ogg', await vList[0].file.async('uint8array'));
        } else if (vList.length >= 2) {
          let oppV = vList[0], playV = vList[1];
          if (item.type === 'vslice' && item.vsliceMeta && item.vsliceMeta.playData && item.vsliceMeta.playData.characters) {
            const chars = item.vsliceMeta.playData.characters;
            const oppTag = (chars.opponentVocals && chars.opponentVocals[0]) || '', playTag = (chars.playerVocals && chars.playerVocals[0]) || '';
            const fOpp = vList.find(v => oppTag && v.path.toLowerCase().includes(oppTag.toLowerCase()));
            const fPlay = vList.find(v => playTag && v.path.toLowerCase().includes(playTag.toLowerCase()));
            if (fOpp) oppV = fOpp; if (fPlay) playV = fPlay;
          } else {
            const fOpp = vList.find(v => /opp|dad|enemy/i.test(v.path)), fPlay = vList.find(v => /play|bf|boy/i.test(v.path));
            if (fOpp) oppV = fOpp; if (fPlay) playV = fPlay;
          }
          if (swapSides) { const t = oppV; oppV = playV; playV = t; }
          outZip.file(songPath + 'Voices-opp.ogg', await oppV.file.async('uint8array'));
          outZip.file(songPath + 'Voices-player.ogg', await playV.file.async('uint8array'));
        }

        if (bundleAssets) {
          const charsToBundle = new Set([item.p1, item.p2, item.gf, ...validSwaps.map(sw => sw.char.trim())]);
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
</script>
</body>
</html>`;

fs.writeFileSync('index.html', htmlPart1 + htmlPart2 + htmlPart2B);

http.createServer((req, res) => {
  const parsed = url.parse(req.url, true);
  if (parsed.pathname === '/api/char') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(getCharDetails(parsed.query.name || '')));
  }
  if (parsed.pathname === '/api/stage') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(getStageDetails(parsed.query.name || '')));
  }
  if (parsed.pathname === '/api/icon-img') {
    const icPath = getIconDiskPath(parsed.query.name || 'redkill') || getIconDiskPath('redkill');
    if (icPath && fs.existsSync(icPath)) {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return fs.createReadStream(icPath).pipe(res);
    }
    res.writeHead(404); return res.end();
  }
  if (parsed.pathname === '/api/portrait-img') {
    const ptPath = getPortraitDiskPath(parsed.query.name || 'ow') || getPortraitDiskPath('ow') || getPortraitDiskPath('red');
    if (ptPath && fs.existsSync(ptPath)) {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return fs.createReadStream(ptPath).pipe(res);
    }
    res.writeHead(404); return res.end();
  }
  if (parsed.pathname === '/asset') {
    const filePath = parsed.query.path || '';
    if ((filePath.startsWith('legacy-repo/') || filePath.startsWith('impostor-repo/')) && fs.existsSync(filePath)) {
      const ext = path.extname(filePath).toLowerCase();
      const mime = ext === '.png' ? 'image/png' : (ext === '.xml' ? 'application/xml' : 'application/json');
      res.writeHead(200, { 'Content-Type': mime });
      return fs.createReadStream(filePath).pipe(res);
    }
    res.writeHead(404); return res.end('Not found');
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(fs.readFileSync('index.html'));
}).listen(3000, () => console.log('🚀 Official Legacy Studio running on http://localhost:3000'));
