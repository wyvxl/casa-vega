/* Arma beta/lib/motor.min.js: Three.js + OrbitControls en un script clásico que deja el global THREE.
   Uso, desde esta carpeta:  npm install  y después  npm run construir */
import { build } from 'esbuild';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const aqui = p => fileURLToPath(new URL(p, import.meta.url));
const { version } = JSON.parse(readFileSync(aqui('node_modules/three/package.json')));
const salida = aqui('../../beta/lib/motor.min.js');
await build({
  entryPoints: [aqui('entrada.js')], outfile: salida, bundle: true, minify: true, format: 'iife', globalName: 'THREE',
  target: 'es2020', legalComments: 'none',
  banner: { js: `/* Three.js ${version}, licencia MIT, https://threejs.org. Se arma con herramientas/motor */` }
});
console.log(`motor.min.js: Three.js ${version}, ${Math.round(statSync(salida).size / 1024)} KB`);
