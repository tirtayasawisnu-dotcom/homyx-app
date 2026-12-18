import fs from 'node:fs';
import path from 'node:path';
import { buildHomyxPresentationPdf } from '../src/utils/presentationPdfGenerator';

const rootDir = process.cwd();
const logoPath = path.join(rootDir, 'public', 'homyx-logo.jpg');
const outputPath = path.join(rootDir, 'public', 'Presentasi-Homyx.pdf');

let logoDataUrl: string | undefined;
if (fs.existsSync(logoPath)) {
  const logoBuffer = fs.readFileSync(logoPath);
  logoDataUrl = `data:image/jpeg;base64,${logoBuffer.toString('base64')}`;
}

const doc = buildHomyxPresentationPdf(logoDataUrl);
const pdfArrayBuffer = doc.output('arraybuffer');
fs.writeFileSync(outputPath, Buffer.from(pdfArrayBuffer));

const stats = fs.statSync(outputPath);
console.log(`Generated ${outputPath} (${Math.round(stats.size / 1024)} KB, ${doc.getNumberOfPages()} pages)`);
