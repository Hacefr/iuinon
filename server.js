const fs = require('fs');
const path = require('path');
const http = require('http');
const url = require('url');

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
    const iconName = data.healthicon || charName;
    const spriteDiskPath = fileIndex.get(`images/${imgProp.toLowerCase()}.png`) || fileIndex.get(`images/characters/${imgProp.toLowerCase()}.png`) || fileIndex.get(`${path.basename(imgProp)}.png`.toLowerCase());
    const xmlDiskPath = fileIndex.get(`images/${imgProp.toLowerCase()}.xml`) || fileIndex.get(`images/characters/${imgProp.toLowerCase()}.xml`) || fileIndex.get(`${path.basename(imgProp)}.xml`.toLowerCase());
    const iconDiskPath = getIconDiskPath(iconName);
    return {
      found: true, name: charName, imageProp: imgProp, healthicon: iconName,
      rgb: Array.isArray(data.healthbar_colors) ? data.healthbar_colors.join(',') : '255,0,0',
      spriteUrl: spriteDiskPath ? `/asset?path=${encodeURIComponent(spriteDiskPath)}` : null,
      xmlUrl: xmlDiskPath ? `/asset?path=${encodeURIComponent(xmlDiskPath)}` : null,
      iconUrl: iconDiskPath ? `/asset?path=${encodeURIComponent(iconDiskPath)}` : null,
      jsonUrl: `/asset?path=${encodeURIComponent(jsonPath)}`
    };
  } catch (e) { return { found: false, name: charName }; }
}


function getStageDetails(stageName) {
  const jsonPath = path.join(stagesDir, `${stageName}.json`);
  const hxPath = path.join(stagesDir, `${stageName}.hx`);
  
  let stageJsonData = {
    directory: "",
    defaultZoom: 0.75,
    isPixelStage: false,
    boyfriend: [850, 100],
    girlfriend: [400, 80],
    opponent: [100, 100]
  };
  
  if (fs.existsSync(jsonPath)) {
    try {
      stageJsonData = Object.assign(stageJsonData, JSON.parse(fs.readFileSync(jsonPath, 'utf8')));
    } catch (e) {}
  }

  // Parse exact images loaded in the stage's .hx file
  const stageImages = [];
  if (fs.existsSync(hxPath)) {
    const hxContent = fs.readFileSync(hxPath, 'utf8');
    const extMatch = hxContent.match(/var\s+ext(?:\s*:\s*String)?\s*=\s*['"]([^'"]+)['"]/);
    const ext = extMatch ? extMatch[1] : '';

    const imgMatches = [...hxContent.matchAll(/Paths\.image\s*\(\s*(?:ext\s*\+\s*)?['"]([^'"]+)['"]\s*\)/g)];
    for (const m of imgMatches) {
      const fullSubPath = (ext + m[1]).toLowerCase();
      // Look up disk path in fileIndex
      for (const [k, diskPath] of fileIndex.entries()) {
        if (k.includes(fullSubPath) && k.endsWith('.png') && !k.includes('characters/') && !k.includes('icons/')) {
          stageImages.push({
            url: `/asset?path=${encodeURIComponent(diskPath)}`,
            name: path.basename(diskPath)
          });
          break;
        }
      }
    }
  }

  // Fallback: if .hx has no Paths.image or stage is unscripted JSON
  if (stageImages.length === 0) {
    const cleanTerm = stageName.toLowerCase();
    for (const item of allPngFiles) {
      if (item.rel.includes('characters/') || item.rel.includes('icons/') || item.rel.includes('menu/')) continue;
      if (item.rel.includes(`stages/${cleanTerm}`) || item.base.includes(cleanTerm)) {
        stageImages.push({
          url: `/asset?path=${encodeURIComponent(item.full)}`,
          name: item.base
        });
        if (stageImages.length >= 6) break;
      }
    }
  }

  return {
    name: stageName,
    hasJson: fs.existsSync(jsonPath),
    stageData: stageJsonData,
    previewUrls: stageImages.map(c => c.url),
    layerNames: stageImages.map(c => c.name)
  };
}

http.createServer((req, res) => {
  const parsed = url.parse(req.url, true);
  if (parsed.pathname === '/api/init') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ stageList, charList, sortedIcons, sortedPortraits, songPresets }));
  }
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
    if (icPath && fs.existsSync(icPath)) { res.writeHead(200, { 'Content-Type': 'image/png' }); return fs.createReadStream(icPath).pipe(res); }
    res.writeHead(404); return res.end();
  }
  if (parsed.pathname === '/api/portrait-img') {
    const ptPath = getPortraitDiskPath(parsed.query.name || 'ow') || getPortraitDiskPath('ow') || getPortraitDiskPath('red');
    if (ptPath && fs.existsSync(ptPath)) { res.writeHead(200, { 'Content-Type': 'image/png' }); return fs.createReadStream(ptPath).pipe(res); }
    res.writeHead(404); return res.end();
  }
  if (parsed.pathname === '/asset') {
    const filePath = parsed.query.path || '';
    if ((filePath.startsWith('legacy-repo/') || filePath.startsWith('impostor-repo/')) && fs.existsSync(filePath)) {
      const ext = path.extname(filePath).toLowerCase();
      const mime = ext === '.png' ? 'image/png' : (ext === '.xml' ? 'application/xml' : 'application/json');
      res.writeHead(200, { 'Content-Type': mime }); return fs.createReadStream(filePath).pipe(res);
    }
    res.writeHead(404); return res.end('Not found');
  }
  if (parsed.pathname === '/client.js') {
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
    return res.end(fs.readFileSync('client.js'));
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(fs.readFileSync('index.html'));
}).listen(3000, () => console.log('🚀 Official Legacy Studio running on http://localhost:3000'));
