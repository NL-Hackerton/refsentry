// Extract the reference list from a PDF with the same code the web app uses (pdf.js + src/core/pdflines.ts).
// Usage: bun bench/pdfsplit.mjs paper.pdf [--json]
import { referencesFromPdf } from '../cli/pdf.ts';

const refs = await referencesFromPdf(process.argv[2]);
if (process.argv.includes('--json')) console.log(JSON.stringify(refs));
else {
  console.log(refs.length);
  refs.forEach((r, i) => console.log(i + 1, r.slice(0, 120)));
}
