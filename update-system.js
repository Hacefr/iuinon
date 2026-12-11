const fs = require('fs');

// --- 1. UPDATE SERVER.JS WITH PRECISE ASSET RESOLUTION ---
let serverCode = fs.readFileSync('server.js', 'utf8');

const newStageResolver = `
function getStageDetails(stageName) {
  const jsonPath = path.join(stagesDir, \`\${stageName}.json\`);
  const hxPath = path.join(stagesDir, \`\${stageName}.hx\`);
  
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
    const extMatch = hxContent.match(/var\\s+ext(?:\\s*:\\s*String)?\\s*=\\s*['"]([^'"]+)['"]/);
    const ext = extMatch ? extMatch[1] : '';

    const imgMatches = [...hxContent.matchAll(/Paths\\.image\\s*\\(\\s*(?:ext\\s*\\+\\s*)?['"]([^'"]+)['"]\\s*\\)/g)];
    for (const m of imgMatches) {
      const fullSubPath = (ext + m[1]).toLowerCase();
      // Look up disk path in fileIndex
      for (const [k, diskPath] of fileIndex.entries()) {
        if (k.includes(fullSubPath) && k.endsWith('.png') && !k.includes('characters/') && !k.includes('icons/')) {
          stageImages.push({
            url: \`/asset?path=\${encodeURIComponent(diskPath)}\`,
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
      if (item.rel.includes(\`stages/\${cleanTerm}\`) || item.base.includes(cleanTerm)) {
        stageImages.push({
          url: \`/asset?path=\${encodeURIComponent(item.full)}\`,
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
}`;

// Replace getStageDetails in server.js
serverCode = serverCode.replace(/function getStageDetails\(stageName\)[\s\S]*?return \{ name: stageName, hasJson[\s\S]*?\};?\s*\}/, newStageResolver);
fs.writeFileSync('server.js', serverCode);
console.log("✅ Updated server.js with strict stage asset parsing!");

// --- 2. UPDATE CLIENT.JS WITH REPOSITIONING ON MAP SWAP ---
let clientCode = fs.readFileSync('client.js', 'utf8');

// Replace buildCustomStageFiles and the script.hx generation in runBuild
const newBuildLogic = `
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
      };`;

clientCode = clientCode.replace(/\/\/ Pack Independent Map Swaps using pure FlxSprite[\s\S]*?stageVarMap\[stName\] = '_mapSpr_' \+ m;\s*\}\s*\}/, newBuildLogic);

// Update onEvent inside script.hx in client.js to physically reposition characters
const oldOnEvent = `      hxLines.push(
        'function onEvent(n, v1, v2) {',
        '\\tif (n == \\'Legacy\\') {',
        '\\t\\tif (v1 == \\'custom_black_on\\') { camGame.visible = false; camHUD.alpha = 0.001; }',
        '\\t\\tif (v1 == \\'custom_black_off\\') { camGame.visible = true; camHUD.visible = true; camHUD.alpha = 1; }',
        '\\t\\tif (v1 == \\'custom_mapswap\\') {',
        '\\t\\t\\t_layerMapsBehindChars();',
        '\\t\\t\\t' + hideAllMapsCode
      );`;

const newOnEvent = `      hxLines.push(
        'function onEvent(n, v1, v2) {',
        '\\tif (n == \\'Legacy\\') {',
        '\\t\\tif (v1 == \\'custom_black_on\\') { camGame.visible = false; camHUD.alpha = 0.001; }',
        '\\t\\tif (v1 == \\'custom_black_off\\') { camGame.visible = true; camHUD.visible = true; camHUD.alpha = 1; }',
        '\\t\\tif (v1 == \\'custom_mapswap\\') {',
        '\\t\\t\\t_layerMapsBehindChars();',
        '\\t\\t\\t' + hideAllMapsCode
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
          '\\t\\t\\tif (v2 == \\'' + stName + '\\') {',
          '\\t\\t\\t\\tboyfriend.setPosition(' + bfX + ', ' + bfY + ');',
          '\\t\\t\\t\\tdad.setPosition(' + dadX + ', ' + dadY + ');',
          '\\t\\t\\t\\tif (gf != null) gf.setPosition(' + gfX + ', ' + gfY + ');',
          '\\t\\t\\t\\tdefaultCamZoom = ' + zoom + ';',
          '\\t\\t\\t\\tFlxG.camera.zoom = ' + zoom + ';',
          '\\t\\t\\t\\tvar cMidX:Float = (' + dadX + ' + ' + bfX + ') / 2;',
          '\\t\\t\\t\\tvar cMidY:Float = (' + dadY + ' + ' + bfY + ') / 2;',
          '\\t\\t\\t\\tcamSpecialThing([cMidX, cMidY], [cMidX, cMidY]);',
          '\\t\\t\\t\\tsnapCamToPos(cMidX, cMidY);',
          (stageVarMap[stName] ? ('\\t\\t\\t\\tif (' + stageVarMap[stName] + ' != null) ' + stageVarMap[stName] + '.alpha = 1;') : ''),
          '\\t\\t\\t}'
        );
      });`;

clientCode = clientCode.replace(oldOnEvent, newOnEvent);
fs.writeFileSync('client.js', clientCode);
console.log("✅ Updated client.js with dynamic character/camera repositioning on map swap!");
