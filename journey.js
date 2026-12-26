// One milestone for every completed year with the company, worked out from the joining date. All dates are 'YYYY-MM-DD'.
const leap = y => y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
const anniversary = (joined, years) => {
  const y = +joined.slice(0, 4) + years, rest = joined.slice(4);
  return y + (rest === '-02-29' && !leap(y) ? '-02-28' : rest);
};
// left: the last working day, if there is one. Years stop there. next is the coming milestone, for people still working.
export function journey(joined, left, today) {
  const gone = left && left < today, end = gone ? left : today, done = [];
  let n = 1;
  for (; anniversary(joined, n) <= end; n++) done.push({ years: n, day: anniversary(joined, n) });
  const next = { years: n, day: anniversary(joined, n) };
  return { done, next: left && next.day > left ? null : next, gone };
}
