// Copies the PDF engine's character maps and standard fonts into public/ so drawings that do not embed
// their fonts (common in CAD output) and CJK text render correctly, offline.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const dir of ['cmaps', 'standard_fonts']) fs.cpSync(path.join(root, 'node_modules/pdfjs-dist', dir), path.join(root, 'public/pdfjs', dir), { recursive: true });
