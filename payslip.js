// The one-page salary slip.
import { money, text, right, line, band, pdf } from './pdf.js';
import { LOGO } from './logo.js';
const n = Number;

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
export function words(v) {
  if (v < 20) return ONES[v];
  if (v < 100) return `${TENS[Math.floor(v / 10)]} ${ONES[v % 10]}`.trim();
  for (const [size, name] of [[1e7, 'Crore'], [1e5, 'Lakh'], [1e3, 'Thousand'], [100, 'Hundred']])
    if (v >= size) return `${words(Math.floor(v / size))} ${name} ${words(v % size)}`.trim();
}

export const earnings = s => [['Basic Salary', s.basic], ['House Rent Allowance (HRA)', s.hra], ['Conveyance', s.conveyance], ['Other Allowance', s.other], ...s.additions.map(i => [i.label, i.amount])].filter((r, i) => i === 0 || n(r[1]));
export const cuts = s => [['Provident fund (PF)', s.pf], ['ESI', s.esi], ['Income tax (TDS)', s.tds], ...s.deductions.map(i => [i.label, i.amount])].filter(r => n(r[1]));

export function payslipPdf(s, company, monthName) {
  const L = 48, M = 306, R = 547, out = [...band(company, LOGO), text(L, 736, `Salary slip for ${monthName}`, 13, true), line(724)];
  const joined = new Date(s.joining_date + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const info = [['Name', s.name], ['Employee code', s.emp_code], ['Designation', s.designation], ['Department', s.department], ['Joining Date', joined],
    ['Days in month', s.days], ['Unpaid days', n(s.unpaid_days)], ['Paid days', n(s.paid_days)], ['Bank account', s.account_number && `Ending ${s.account_number.slice(-4)}`], ['PAN', s.pan]];
  info.forEach(([k, v], i) => { const x = i < 5 ? L : M, y = 704 - (i % 5) * 17; out.push(text(x, y, k, 9, false, true), text(x + 92, y, v === 0 ? 0 : v || '-', 9.5)); });

  let y = 603;
  const block = (x, end, title, rows) => { out.push(text(x, y, title, 10.5, true)); rows.forEach(([k, v], i) => out.push(text(x, y - 22 - i * 17, k, 9.5), right(end, y - 22 - i * 17, v, 9.5))); };
  const e = earnings(s), c = cuts(s);
  out.push(line(y + 16)); block(L, M - 24, 'Earnings (Rs.)', e); block(M, R, 'Deductions (Rs.)', c);
  if (!c.length) out.push(text(M, y - 22, 'None', 9.5, false, true));
  y -= 22 + Math.max(e.length, c.length, 1) * 17;
  out.push(line(y + 8), text(L, y - 8, 'Total earnings', 10, true), right(M - 24, y - 8, n(s.net) + n(s.total_deductions), 10, true),
    text(M, y - 8, 'Total deductions', 10, true), right(R, y - 8, s.total_deductions, 10, true), line(y - 20),
    text(L, y - 46, `Net pay: Rs. ${money(s.net)}`, 14, true), text(L, y - 63, `Rupees ${words(Math.round(n(s.net))) || 'Zero'} Only`, 9.5, false, true));
  y -= 84;
  if (s.leave_left?.length) {
    out.push(line(y), text(L, y - 19, 'Balance leaves at the end of the month (days)', 10.5, true));
    s.leave_left.forEach((b, i) => out.push(text(L, y - 40 - i * 17, b.name, 9.5), right(M - 24, y - 40 - i * 17, b.left, 9.5)));
    y -= 40 + s.leave_left.length * 17;
  }
  out.push(text(L, y - 20, 'This slip was made by computer and does not need a signature.', 8.5, false, true));
  return pdf([out], LOGO);
}
