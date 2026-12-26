// A tiny A4 PDF writer. It uses the PDF's built-in Helvetica, so no library or font file is needed.
import { LOGO } from './logo.js';
export const money = v => Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const plain = s => String(s ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/₹\s*/g, 'Rs. ').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
// Helvetica letter widths for characters 32 to 126, in thousandths of the font size.
const W = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, ...Array(10).fill(556), 278, 278, 584, 584, 584, 556, 1015,
  667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333,
  556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const width = (s, size, bold) => [...plain(s)].reduce((w, c) => w + (W[c.charCodeAt(0) - 32] ?? 667), 0) * size / 1000 * (bold && /[a-z]/i.test(s) ? /[a-z]/.test(s) ? 1.08 : 1.01 : 1);

export const text = (x, y, s, size = 10, bold = false, grey = false) => `BT ${grey ? '0.38' : '0.1'} g /F${bold ? 2 : 1} ${size} Tf ${x} ${y} Td (${plain(s).replace(/[\\()]/g, '\\$&')}) Tj ET`;
// One line with bold and plain parts: [[words, bold], ...]. The PDF reader moves along by each part's true width.
const mixed = (x, y, parts, size) => `BT 0.1 g ${x} ${y} Td ${parts.map(([s, bold]) => `/F${bold ? 2 : 1} ${size} Tf (${plain(s).replace(/[\\()]/g, '\\$&')}) Tj`).join(' ')} ET`;
export const right = (x, y, v, size = 10, bold = false) => text(x - width(money(v), size, bold), y, money(v), size, bold);
export const line = (y, x1 = 48, x2 = 547) => `0.8 G 0.7 w ${x1} ${y} m ${x2} ${y} l S`;

// The logo and the office address on a dark band across the top of the page. The logo's lettering is white, so it needs the dark behind it.
export const letterhead = c => {
  const rows = [''];
  for (const w of (c.company_address ?? '').split(/\s+/)) { // as many lines as the space beside the logo needs
    const more = `${rows.at(-1)} ${w}`.trim();
    if (rows.at(-1) && width(more, 9) > 215) rows.push(w); else rows[rows.length - 1] = more;
  }
  return [`0.102 g 0 778 595 64 re f`, `q ${36 * LOGO.w / LOGO.h} 0 0 36 48 792 cm /Logo Do Q`,
    ...rows.map((s, i) => text((547 - width(s, 9)).toFixed(1), (807 + (rows.length - 1) * 6.5 - i * 13).toFixed(1), s, 9).replace('0.1 g', '0.9 g'))];
};

export function pdf(pages) {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Kids[${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}]/Count ${pages.length}>>`,
    ...['', '-Bold'].map(b => `<</Type/Font/Subtype/Type1/BaseFont/Helvetica${b}/Encoding/WinAnsiEncoding>>`)];
  pages.forEach((ops, i) => {
    const s = ops.join('\n');
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R/F2 4 0 R>>/XObject<</Logo ${5 + pages.length * 2} 0 R>>>>/Contents ${6 + i * 2} 0 R>>`, `<</Length ${s.length}>>\nstream\n${s}\nendstream`);
  });
  const photo = atob(LOGO.jpeg);
  objects.push(`<</Type/XObject/Subtype/Image/Width ${LOGO.w}/Height ${LOGO.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${photo.length}>>\nstream\n${photo}\nendstream`);
  let out = '%PDF-1.4\n'; const at = [];
  objects.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const table = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${table}\n%%EOF`;
  return Uint8Array.from(out, ch => ch.charCodeAt(0)); // every character is one byte, so the offsets above are exact
}

// Plain text to pages. A line that starts with # is a bold heading, one that starts with ^ is bold and centred, and **words** are bold.
export function textPdf(body, company) {
  const pages = []; let page, y;
  const fresh = () => { page = letterhead(company); y = 742; pages.push(page); };
  fresh();
  for (const raw of body.replace(/\r/g, '').split('\n')) {
    const centred = raw.startsWith('^'), bold = centred || raw.startsWith('#'), size = bold ? 11.5 : 10.5;
    // Each word is a list of [letters, bold], as in **2027**. where only the full stop is plain.
    const words = [[]];
    raw.replace(/^[#^]\s*/, '').split('**').forEach((s, i) => s.split(/\s+/).forEach((w, j) => { if (j) words.push([]); if (w) words.at(-1).push([w, bold || i % 2 === 1]); }));
    for (let i = words.length; i--;) if (!words[i].length) words.splice(i, 1);
    if (!words.length) { y -= 9; continue; }
    if (bold && y < 110) fresh(); // keep a heading with the text under it
    if (raw.replace(/\*/g, '') === `For ${company.company_name}` && y < 170) fresh(); // keep the signature in one place
    let now = [];
    const wide = parts => parts.reduce((t, [s, b]) => t + width(s, size, b), 0);
    const add = (parts, word) => { // a space belongs to the part before it
      const out = parts.map(p => [...p]); if (out.length) out.at(-1)[0] += ' ';
      for (const [s, b] of word) if (out.at(-1)?.[1] === b) out.at(-1)[0] += s; else out.push([s, b]);
      return out;
    };
    const put = () => { if (y < 60) fresh(); page.push(mixed(centred ? ((595 - wide(now)) / 2).toFixed(1) : 48, y, now, size)); y -= 15.5; };
    for (const w of words) { const more = add(now, w); if (now.length && wide(more) > 499) { put(); now = add([], w); } else now = more; }
    put();
  }
  if (pages.length > 1) pages.forEach((p, i) => p.push(text(48, 32, `Page ${i + 1} of ${pages.length}`, 8.5, false, true)));
  return pdf(pages);
}
