// Makes a one-page A4 salary slip as a PDF, on the phone itself. Uses the PDF's built-in Helvetica, so no library is needed.
const n = Number;
const money = v => n(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const clean = s => String(s ?? '').replace(/[^\x20-\x7e\xa0-\xff]/g, '?').replace(/[\\()]/g, '\\$&');
// Only numbers are right-aligned, and Helvetica's digits share one width.
const width = (s, size) => [...s].reduce((w, c) => w + (/\d/.test(c) ? 556 : c === '-' ? 333 : 278), 0) * size / 1000;

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
export function words(v) {
  if (v < 20) return ONES[v];
  if (v < 100) return `${TENS[Math.floor(v / 10)]} ${ONES[v % 10]}`.trim();
  for (const [size, name] of [[1e7, 'Crore'], [1e5, 'Lakh'], [1e3, 'Thousand'], [100, 'Hundred']])
    if (v >= size) return `${words(Math.floor(v / size))} ${name} ${words(v % size)}`.trim();
}

export const earnings = s => [['Basic', s.basic], ['House rent allowance', s.hra], ['Conveyance', s.conveyance], ['Other allowance', s.other], ...s.additions.map(i => [i.label, i.amount])].filter((r, i) => i === 0 || n(r[1]));
export const cuts = s => [['Provident fund (PF)', s.pf], ['ESI', s.esi], ['Income tax (TDS)', s.tds], ...s.deductions.map(i => [i.label, i.amount])].filter(r => n(r[1]));

export function payslipPdf(s, company, monthName) {
  const out = [];
  const text = (x, y, str, size = 10, bold = false, grey = false) => out.push(`BT ${grey ? '0.38' : '0.1'} g /F${bold ? 2 : 1} ${size} Tf ${x} ${y} Td (${clean(str)}) Tj ET`);
  const right = (x, y, v, size = 10, bold = false) => text(x - width(money(v), size), y, money(v), size, bold);
  const line = (y, x1 = 48, x2 = 547) => out.push(`0.8 G 0.7 w ${x1} ${y} m ${x2} ${y} l S`);
  const L = 48, M = 306, R = 547;

  text(L, 782, company.company_name, 17, true);
  if (company.company_address) text(L, 766, company.company_address, 9, false, true);
  text(L, 736, `Salary slip for ${monthName}`, 13, true);
  line(724);
  const joined = new Date(s.joining_date + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const info = [['Name', s.name], ['Employee code', s.emp_code], ['Designation', s.designation], ['Department', s.department], ['Joined', joined], ['PAN', s.pan],
    ['Days in month', s.days], ['Unpaid days', n(s.unpaid_days)], ['Paid days', n(s.paid_days)], ['Bank account', s.account_number && `Ending ${s.account_number.slice(-4)}`], ['PF number (UAN)', s.uan], ['ESI number', s.esi_number]];
  info.forEach(([k, v], i) => { const x = i < 6 ? L : M, y = 704 - (i % 6) * 17; text(x, y, k, 9, false, true); text(x + 92, y, v || '-', 9.5); });

  let y = 586;
  const block = (x, end, title, rows) => { text(x, y, title, 10.5, true); rows.forEach(([k, v], i) => { text(x, y - 22 - i * 17, k, 9.5); right(end, y - 22 - i * 17, v, 9.5); }); };
  const e = earnings(s), c = cuts(s);
  line(y + 16); block(L, M - 24, 'Earnings (Rs.)', e); block(M, R, 'Deductions (Rs.)', c);
  if (!c.length) text(M, y - 22, 'None', 9.5, false, true);
  y -= 22 + Math.max(e.length, c.length, 1) * 17;
  line(y + 8);
  text(L, y - 8, 'Total earnings', 10, true); right(M - 24, y - 8, n(s.net) + n(s.total_deductions), 10, true);
  text(M, y - 8, 'Total deductions', 10, true); right(R, y - 8, s.total_deductions, 10, true);
  line(y - 20);
  text(L, y - 46, `Net pay: Rs. ${money(s.net)}`, 14, true);
  text(L, y - 63, `Rupees ${words(Math.round(n(s.net))) || 'Zero'} Only`, 9.5, false, true);
  text(L, y - 100, 'This slip was made by computer and does not need a signature.', 8.5, false, true);

  const stream = out.join('\n');
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 4 0 R/F2 5 0 R>>>>/Contents 6 0 R>>',
    ...['', '-Bold'].map(b => `<</Type/Font/Subtype/Type1/BaseFont/Helvetica${b}/Encoding/WinAnsiEncoding>>`),
    `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`];
  let pdf = '%PDF-1.4\n'; const at = [];
  objects.forEach((o, i) => { at.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const table = pdf.length;
  pdf += `xref\n0 7\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size 7/Root 1 0 R>>\nstartxref\n${table}\n%%EOF`;
  return Uint8Array.from(pdf, ch => ch.charCodeAt(0)); // every character is one byte, so the offsets above are exact
}
