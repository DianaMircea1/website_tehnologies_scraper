import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

let _fingerprints = null;

export function loadFingerprints() {
  if (_fingerprints) return _fingerprints;
  const filePath = join(__dirname, 'technologies.json');
  const raw = readFileSync(filePath, 'utf-8');
  _fingerprints = JSON.parse(raw);
  return _fingerprints;
}

export function getTechNames() {
  return Object.keys(loadFingerprints());
}

export default loadFingerprints;
