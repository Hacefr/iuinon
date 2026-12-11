const fs = require('fs');
let code = fs.readFileSync('generate-app.js', 'utf8');

const oldBlockStart = "const hxLines = ['var blackoutBg:FlxSprite;'];";
const oldBlockEnd = "outZip.file(songPath + 'script.hx', hxLines.join('\\n'));";

const startIdx = code.indexOf(oldBlockStart);
const endIdx = code.indexOf(oldBlockEnd);

if (startIdx === -1 || endIdx === -1) {
  console.error("Could not find script.hx block in generate-app.js");
  process.exit(1);
}

const newScriptBuilder = `const hxLines = [
          'var blackoutBg:FlxSprite;',
          'var _camLocked:Bool = false;',
          'public function modchart(step:Int):Void {}'
        ];
        if (scriptedActions.length > 0) hxLines.push('var _trigDone:Array<Bool> = [' + scriptedActions.map(() => 'false').join(', ') + '];');
        hxLines.push(
          'function _forceVisibleHUD() {',
          '\\tif (camHUD != null) { camHUD.visible = true; camHUD.alpha = 1; }',
          '\\tif (camGame != null) { camGame.visible = true; camGame.alpha = 1; }',
          '\\tif (playHUD != null) { playHUD.visible = true; playHUD.alpha = 1; if (playHUD.healthBar != null) playHUD.healthBar.visible = true; if (playHUD.iconP1 != null) playHUD.iconP1.visible = true; if (playHUD.iconP2 != null) playHUD.iconP2.visible = true; if (playHUD.scoreTxt != null) playHUD.scoreTxt.visible = true; }',
          '}',
          'function _lockStageCenterCam() {',
          '\\tif (dadOff != -1 && bfOff != -1 && dadOff != null && bfOff != null) {',
          '\\t\\tvar cx:Float = (dadOff[0] + bfOff[0]) / 2;',
          '\\t\\tvar cy:Float = (dadOff[1] + bfOff[1]) / 2;',
          '\\t\\tcamSpecialThing([cx, cy], [cx, cy]);',
          '\\t\\tsnapCamToPos(cx, cy);',
          '\\t} else if (dad != null && boyfriend != null) {',
          '\\t\\tvar dx:Float = dad.getMidpoint().x + 150 + dad.cameraPosition[0] + opponentCameraOffset[0];',
          '\\t\\tvar dy:Float = dad.getMidpoint().y - 100 + dad.cameraPosition[1] + opponentCameraOffset[1];',
          '\\t\\tvar bx:Float = boyfriend.getMidpoint().x - 100 - boyfriend.cameraPosition[0] + boyfriendCameraOffset[0];',
          '\\t\\tvar by:Float = boyfriend.getMidpoint().y - 100 + boyfriend.cameraPosition[1] + boyfriendCameraOffset[1];',
          '\\t\\tvar mx:Float = (dx + bx) / 2;',
          '\\t\\tvar my:Float = (dy + by) / 2;',
          '\\t\\tcamSpecialThing([mx, my], [mx, my]);',
          '\\t\\tsnapCamToPos(mx, my);',
          '\\t}',
          '\\tcanFollow = false;',
          '}'
        );
        hxLines.push('function onCreatePost() {');
        hxLines.push('\\tblackoutBg = new FlxSprite(-1000, -1000).makeGraphic(4000, 3000, 0xFF000000);');
        hxLines.push('\\tblackoutBg.scrollFactor.set(0, 0);');
        hxLines.push('\\tblackoutBg.cameras = [camOther];');
        hxLines.push('\\tblackoutBg.alpha = 0.0001;');
        hxLines.push('\\tadd(blackoutBg);');
        if (fixHud) hxLines.push('\\t_forceVisibleHUD();');
        validSwaps.forEach(sw => {
          const idxNum = sw.target === 'bf' ? 0 : (sw.target === 'dad' ? 1 : 2);
          hxLines.push('\\taddCharacterToList(\\'' + sw.char.trim() + '\\', ' + idxNum + ');');
        });
        hxLines.push('}');
        hxLines.push('function onCountdownStarted() {');
        if (fixHud) hxLines.push('\\t_forceVisibleHUD();');
        if (steadyCam) hxLines.push('\\t_lockStageCenterCam();');
        hxLines.push('}');
        hxLines.push('function onSongStart() {');
        if (fixHud) hxLines.push('\\t_forceVisibleHUD();');
        if (steadyCam) hxLines.push('\\t_lockStageCenterCam();');
        hxLines.push('}');
        hxLines.push('function onUpdate(elapsed) {');
        hxLines.push('\\tif (playFields != null && playFields.members != null && playFields.members.length >= 2) { playFields.members[0].singers = [boyfriend]; playFields.members[1].singers = [dad]; }');
        if (steadyCam) hxLines.push('\\tif (!_camLocked && Conductor.songPosition > 0) { _camLocked = true; _lockStageCenterCam(); }');
        scriptedActions.forEach((act, aIdx) => {
          hxLines.push('\\tif (!_trigDone[' + aIdx + '] && Conductor.songPosition >= ' + act.ms + ') { _trigDone[' + aIdx + '] = true; ' + act.code + ' }');
        });
        hxLines.push('}');
        outZip.file(songPath + 'script.hx', hxLines.join('\\n'));`;

code = code.slice(0, startIdx) + newScriptBuilder + code.slice(endIdx + oldBlockEnd.length);
fs.writeFileSync('generate-app.js', code);
console.log("✅ Successfully patched generate-app.js!");
