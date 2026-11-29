// Builds two outputs from src/:
//  www/       – offline app bundle for Capacitor (Android/iOS) and PWA, libraries vendored locally
//  dist/web.html – single-file web build that loads the libraries from jsDelivr
import fs from 'node:fs';
const shell = fs.readFileSync('src/shell.html', 'utf8');
const game = fs.readFileSync('src/game.js', 'utf8');
const THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
const CANNON_CDN = 'https://cdn.jsdelivr.net/npm/cannon-es@0.20.0/dist/cannon-es.js';
const withImports = (src, three, cannon) => src.replace("from 'three'", `from '${three}'`).replace("from 'cannon-es'", `from '${cannon}'`);

fs.mkdirSync('www/lib', { recursive: true });
fs.copyFileSync('node_modules/three/build/three.module.js', 'www/lib/three.module.js');
fs.copyFileSync('node_modules/cannon-es/dist/cannon-es.js', 'www/lib/cannon-es.js');
fs.writeFileSync('www/game.js', withImports(game, './lib/three.module.js', './lib/cannon-es.js'));
const head = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
<meta name="theme-color" content="#170c24">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icon-512.png">
<link rel="apple-touch-icon" href="icon-512.png">
`;
const [titleAndHead, bodyPart] = splitShell(shell);
fs.writeFileSync('www/index.html', `${head}${titleAndHead}\n</head>\n<body>\n${bodyPart}\n<script type="module" src="game.js"></script>\n</body>\n</html>\n`);
fs.writeFileSync('www/manifest.webmanifest', JSON.stringify({
  name: 'Besmond Dane', short_name: 'Besmond Dane', start_url: '.', display: 'fullscreen', orientation: 'landscape',
  background_color: '#170c24', theme_color: '#170c24', icons: [{ src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }],
}, null, 2));

fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/web.html', `${shell}\n<script type="module">\n${withImports(game, THREE_CDN, CANNON_CDN)}\n</script>\n`);

function splitShell(s) {
  const i = s.indexOf('<canvas');
  return [s.slice(0, i).trim(), s.slice(i).trim()];
}
console.log('built www/ and dist/web.html');
