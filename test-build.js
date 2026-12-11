const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// Clean and create temp build directory
const buildDir = path.join(__dirname, 'output', 'temp_build');
fs.rmSync(buildDir, { recursive: true, force: true });

const modId = 'customcovers';
const songFolder = 'nocturnal-protocol';
const songDisplayName = 'Nocturnal Protocol';

const modRoot = path.join(buildDir, modId);
fs.mkdirSync(path.join(modRoot, 'data', 'weeks', 'freeplay'), { recursive: true });
fs.mkdirSync(path.join(modRoot, 'songs', songFolder, 'data'), { recursive: true });

// 1. Read V-Slice metadata and chart from sample zip
const zipPath = 'samples/nocturnal_protocol_mobile_v-slice.zip';
const metaRaw = execSync(`unzip -p "${zipPath}" "Nocturnal Protocol Opt/data/songs/nocturnal-protocol/nocturnal-protocol-metadata.json"`).toString();
const chartRaw = execSync(`unzip -p "${zipPath}" "Nocturnal Protocol Opt/data/songs/nocturnal-protocol/nocturnal-protocol-chart.json"`).toString();

const vMeta = JSON.parse(metaRaw);
const vChart = JSON.parse(chartRaw);

const bpm = (vMeta.timeChanges && vMeta.timeChanges[0] && vMeta.timeChanges[0].bpm) || 120;
const diffKey = vChart.notes.hard ? 'hard' : (vChart.notes.normal ? 'normal' : Object.keys(vChart.notes)[0]);
const rawNotes = vChart.notes[diffKey] || [];
const speed = (vChart.scrollSpeed && (vChart.scrollSpeed[diffKey] || vChart.scrollSpeed.normal)) || 2.0;

// 2. Group V-Slice notes into 4-beat sections in Impostor nmv2 format
const stepCrochet = (60 / bpm) * 1000 / 4;
const sectionLengthMs = stepCrochet * 16;

// Find max time to create enough sections
let maxTime = 0;
rawNotes.forEach(n => { if (n.t > maxTime) maxTime = n.t; });
const totalSections = Math.ceil((maxTime + sectionLengthMs) / sectionLengthMs) || 1;

const sections = [];
for (let i = 0; i < totalSections; i++) {
  sections.push({
    sectionNotes: [],
    sectionBeats: 4,
    gfSection: false,
    altAnim: false,
    bpm: bpm,
    changeBPM: false,
    mustHitSection: true
  });
}

// Track camera focus events to set mustHitSection accurately
const camEvents = (vChart.events || []).filter(e => e.e === 'FocusCamera').sort((a, b) => a.t - b.t);

for (let i = 0; i < totalSections; i++) {
  const secStart = i * sectionLengthMs;
  let lastCam = null;
  for (const ev of camEvents) {
    if (ev.t <= secStart + 10) lastCam = ev;
  }
  if (lastCam && lastCam.v && typeof lastCam.v.char === 'number') {
    sections[i].mustHitSection = (lastCam.v.char === 0);
  }
}

// Populate sectionNotes: [time, dir, length, "", true]
rawNotes.forEach(n => {
  const secIdx = Math.min(Math.floor(Math.max(0, n.t) / sectionLengthMs), totalSections - 1);
  sections[secIdx].sectionNotes.push([
    n.t,
    n.d,
    n.l || 0,
    "",
    true
  ]);
});

// 3. Build normal.json with "Ow" preset (kills stage, blue vs red)
const normalJson = {
  song: {
    player1: "blue",
    player2: "red",
    notes: sections,
    keys: 4,
    song: songDisplayName,
    allowGFskin: true,
    allowPet: true,
    speed: speed,
    lanes: 2,
    format: "nmv2",
    events: [],
    gfVersion: "gf",
    allowBFskin: true,
    arrowSkins: ["default", "default"],
    trackSwap: false,
    stage: "kills",
    needsVoices: true,
    bpm: bpm
  }
};

fs.writeFileSync(path.join(modRoot, 'songs', songFolder, 'data', 'normal.json'), JSON.stringify(normalJson, null, '\t'));
fs.writeFileSync(path.join(modRoot, 'songs', songFolder, 'data', 'events.json'), JSON.stringify({ song: { events: [] } }, null, '\t'));
fs.writeFileSync(path.join(modRoot, 'songs', songFolder, 'info.txt'), `${songDisplayName}\nComposer: ${vMeta.artist || 'Custom'}\n`);

// 4. Extract & rename audio files (Inst.ogg, Voices-opp.ogg, Voices-player.ogg)
execSync(`unzip -p "${zipPath}" "Nocturnal Protocol Opt/songs/nocturnal-protocol/Inst.ogg" > "${path.join(modRoot, 'songs', songFolder, 'Inst.ogg')}"`);
execSync(`unzip -p "${zipPath}" "Nocturnal Protocol Opt/songs/nocturnal-protocol/Voices-tinky.ogg" > "${path.join(modRoot, 'songs', songFolder, 'Voices-opp.ogg')}"`);
execSync(`unzip -p "${zipPath}" "Nocturnal Protocol Opt/songs/nocturnal-protocol/Voices-chiflido.ogg" > "${path.join(modRoot, 'songs', songFolder, 'Voices-player.ogg')}"`);

// 5. Write meta.json & week files
fs.writeFileSync(path.join(modRoot, 'meta.json'), JSON.stringify({ name: modId, global: false }, null, '\t'));
fs.writeFileSync(path.join(modRoot, 'data', 'weeks', 'freeplay', 'custom.json'), JSON.stringify({ title: "Custom Covers", index: 10 }, null, '\t'));

const weekJson = {
  songs: [
    [songDisplayName, "redkill", [255, 0, 0], "red", vMeta.artist || "Custom", []]
  ],
  section: "custom",
  storyName: "Custom Covers",
  weekName: "CustomWeek",
  weekBefore: "week3",
  startUnlocked: true,
  hideStoryMode: true,
  hideFreeplay: false,
  node: {
    parent: "week3",
    direction: "north"
  }
};
fs.writeFileSync(path.join(modRoot, 'data', 'weeks', 'weekCustom.json'), JSON.stringify(weekJson, null, '\t'));

// 6. Zip it up into output/nocturnal_ow_test.zip
const outZip = path.join(__dirname, 'output', 'nocturnal_ow_test.zip');
fs.rmSync(outZip, { force: true });
execSync(`cd "${buildDir}" && zip -r "${outZip}" "${modId}"`);
console.log("✅ Successfully built:", outZip);
