#!/usr/bin/env node

// Sean's fork: draws the fork build version ("1.2.2-sean.1") under the logo of LG's launch splash.
// The TV shows appinfo.json's splashBackground itself, before any app code runs, so the version has to be IN the
// picture. Reads frontend/assets/splash.png (upstream's, never edited) and writes frontend/assets/splash-sean.png,
// which appinfo.json's splashBackground points at. Run it after every forkBuild bump (frontend/js/index.js) or
// appinfo.json version change, before `npm run package`. Needs ffmpeg (with drawtext) on PATH.

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const appInfo = JSON.parse(fs.readFileSync(path.join(root, 'frontend/appinfo.json'), 'utf8'));
const indexJs = fs.readFileSync(path.join(root, 'frontend/js/index.js'), 'utf8');
const forkBuild = (indexJs.match(/var forkBuild = '([^']+)';/) || [])[1];
if (!forkBuild) {
  console.error('stamp-splash: no `var forkBuild = \'…\';` in frontend/js/index.js');
  process.exit(1);
}
const version = `${appInfo.version}-${forkBuild}`;

const fontCandidates = [
  'C:/Windows/Fonts/segoeui.ttf',
  '/System/Library/Fonts/Supplemental/Arial.ttf',
  '/Library/Fonts/Arial.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
];
const font = fontCandidates.find((f) => fs.existsSync(f));
if (!font) {
  console.error(`stamp-splash: none of these fonts exist: ${fontCandidates.join(', ')}`);
  process.exit(1);
}

// drawtext option values: escape the drive colon of a Windows font path.
const fontArg = font.replace(/:/g, '\\:');
const input = path.join(root, 'frontend/assets/splash.png');
const output = path.join(root, 'frontend/assets/splash-sean.png');
// The 1920x1080 splash's logo ends near y=600; the version sits centered below it, dimmed.
const filter = `drawtext=fontfile='${fontArg}':text='${version}':fontsize=44:fontcolor=white@0.6:x=(w-text_w)/2:y=650`;

execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', input, '-vf', filter, '-frames:v', '1', output], {
  stdio: 'inherit',
});
console.log(`stamp-splash: wrote ${output} with "${version}"`);
