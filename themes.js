// Festive look from 2 days before a holiday to 2 days after it. New Year starts on 29 December, and Christmas stays until then. Dates and names come from the holiday list in Settings.
// Colours for each theme are in styles.css, under the same key. Drawings are 40 x 40.
const DAYS_AROUND = 2, BEFORE = { newyear: 3 }, AFTER = { christmas: 3 };
const around = (n, f) => Array.from({ length: n }, (_, i) => f(360 / n * i)).join('');
const flower = (petal, middle) => around(8, a => `<ellipse cx="20" cy="10" rx="5" ry="8" fill="${petal}" transform="rotate(${a} 20 20)"/>`) + `<circle cx="20" cy="20" r="6" fill="${middle}"/>`;
const marigold = around(12, a => `<circle cx="20" cy="8" r="5" fill="#f28c18" transform="rotate(${a} 20 20)"/>`) + around(8, a => `<circle cx="20" cy="13" r="4.5" fill="#ffb629" transform="rotate(${a} 20 20)"/>`) + '<circle cx="20" cy="20" r="5" fill="#e06f00"/>';
const burst = (a, b) => around(12, r => `<path d="M20 15V${r % 60 ? 7 : 3}" stroke="${r % 60 ? b : a}" stroke-width="2" stroke-linecap="round" transform="rotate(${r} 20 20)"/>`) + `<circle cx="20" cy="20" r="2" fill="${a}"/>`;
const star = c => `<path d="M20 4l4.7 10.6L36 16l-8.5 7.8L30 35l-10-5.8L10 35l2.5-11.2L4 16l11.3-1.4z" fill="${c}"/>`;
const wheel = c => `<g fill="none" stroke="${c}"><circle cx="20" cy="20" r="14" stroke-width="2"/>${around(24, a => `<path d="M20 20V6.5" stroke-width=".8" transform="rotate(${a} 20 20)"/>`)}</g><circle cx="20" cy="20" r="2.5" fill="${c}"/>`;
const kite = '<path d="M20 3l12 14-12 16L8 17z" fill="#fff" stroke="#0b2a6b"/><path d="M20 3l12 14H8z" fill="#ff9933"/><path d="M12 22h16l-8 11z" fill="#138808"/><path d="M20 33q5 2 1 6" fill="none" stroke="#0b2a6b"/>';
const diya = '<path d="M20 4q7 8 0 15q-7-7 0-15z" fill="#ffd54a"/><path d="M20 10q3 5 0 9q-3-4 0-9z" fill="#ff7a00"/><path d="M4 20h32q-2 14-16 14T4 20z" fill="#c8501e"/><path d="M4 20h32q-.5 4-2 6H6q-1.5-2-2-6z" fill="#f0a53a"/>';
const bow = '<path d="M12 4q20 16 0 32" fill="none" stroke="#ffcf5c" stroke-width="3" stroke-linecap="round"/><path d="M12 4v32" stroke="#fff3d6"/><path d="M4 20h28" stroke="#fff3d6" stroke-width="2"/><path d="M37 20l-8-4v8z" fill="#ffcf5c"/>';
const splash = (a, b, c) => `<path d="M20 5c5 0 5 5 9 5s8 5 5 10 1 9-5 11-7 5-12 3-10 1-12-5-3-8 1-12 1-7 6-8 4-4 8-4z" fill="${a}"/><circle cx="33" cy="7" r="3" fill="${b}"/><circle cx="6" cy="33" r="3.5" fill="${c}"/><circle cx="6" cy="8" r="2" fill="${b}"/><circle cx="15" cy="17" r="3" fill="#fff" opacity=".35"/>`;
const rakhi = '<path d="M0 20h40" stroke="#ffd36b" stroke-width="3"/>' + `<g transform="translate(4 4) scale(.8)">${flower('#ffd36b', '#d81b60')}</g>` + '<circle cx="20" cy="20" r="2" fill="#fff"/>';
const feather = '<path d="M20 39V18" stroke="#d9c26a" stroke-width="1.5"/><path d="M20 2q14 9 9 20-4 7-9 8-5-1-9-8Q6 11 20 2z" fill="#1f9d6b"/><ellipse cx="20" cy="17" rx="7" ry="8" fill="#e3b341"/><ellipse cx="20" cy="17.5" rx="5" ry="6" fill="#18b3c4"/><ellipse cx="20" cy="18.5" rx="3" ry="4" fill="#152a7a"/>';
const pot = '<path d="M12 12h16l-3 5q10 4 7 13-2 6-12 6T8 30q-3-9 7-13z" fill="#c8662b"/><path d="M11 9q9-6 18 0l-1 4H12z" fill="#fffaf0"/><path d="M9 24h22" stroke="#ffd36b" stroke-width="2" stroke-dasharray="3 2"/>';
const glasses = '<g fill="none" stroke="#f3e3c3" stroke-width="2.2"><circle cx="11" cy="21" r="8"/><circle cx="29" cy="21" r="8"/><path d="M18.5 19q1.5-2 3 0M3 19l-2-3M37 19l2-3"/></g>';
const hill = '<path d="M1 34L15 9l7 11 5-7 12 21z" fill="#5fae57"/><path d="M15 9l-4 7 4 2 3-3z" fill="#e6f5dc"/><circle cx="32" cy="8" r="4.5" fill="#ffc83d"/>';
const tree = '<path d="M20 5l9 12h-5l8 10H8l8-10h-5z" fill="#39a85b"/><path d="M17.5 27h5v6h-5z" fill="#9a6233"/><circle cx="17" cy="15" r="1.6" fill="#ffd54a"/><circle cx="24" cy="21" r="1.6" fill="#ff5a5a"/><circle cx="15" cy="24" r="1.6" fill="#fff"/><path d="M20 1l1.3 2.7 3 .3-2.2 2 .6 3-2.7-1.5L17.3 9l.6-3-2.2-2 3-.3z" fill="#ffd54a"/>';
const snow = around(6, a => `<path d="M20 20V5M20 10l-4-3M20 10l4-3" fill="none" stroke="#eaf6ff" stroke-width="1.8" stroke-linecap="round" transform="rotate(${a} 20 20)"/>`);

const THEMES = [
  ['newyear', /new year/i, 'Happy New Year', burst('#ffd54a', '#ff7ab8'), star('#ffd54a')],
  ['republic', /republic/i, 'Happy Republic Day', wheel('#0b2a6b'), kite],
  ['independence', /independence/i, 'Happy Independence Day', kite, wheel('#0b2a6b')],
  ['holi', /\bholi\b/i, 'Happy Holi', splash('#ffb800', '#18c29c', '#ff5fa2'), splash('#2cb5ff', '#ffd54a', '#8be04e')],
  ['ramnavami', /ram ?navami/i, 'Happy Ram Navami', bow, marigold],
  ['rakhi', /raksha|rakhi/i, 'Happy Raksha Bandhan', rakhi, marigold],
  ['janmashtami', /janmashtami/i, 'Happy Janmashtami', feather, pot],
  ['gandhi', /gandhi/i, 'Gandhi Jayanti', glasses, wheel('#f3e3c3')],
  ['dussehra', /dusseh?ra|vijaya ?dashami/i, 'Happy Dussehra', bow, burst('#ffb629', '#ff6a3d')],
  ['diwali', /diwali|deepa(wa|va)li/i, 'Happy Diwali', diya, burst('#ffd54a', '#ff8ad1')],
  ['govardhan', /govardhan/i, 'Happy Govardhan Puja', hill, marigold],
  ['christmas', /christmas|x-?mas/i, 'Merry Christmas', tree, snow],
];
const gap = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 864e5);

// A holiday added later gets a general festive look, and just its name: not every holiday is a "happy" one.
const themeOf = h => THEMES.find(t => t[1].test(h.name)) ?? ['festive', null, h.name, marigold, star('#ffd36b')];

// When two holidays are close together the nearer one wins, and the coming one if they are equally near.
export function themeFor(day, holidays) {
  const [h] = holidays.map(h => ({ ...h, in: gap(day, h.day), theme: themeOf(h) }))
    .filter(h => h.in <= (BEFORE[h.theme[0]] ?? DAYS_AROUND) && -h.in <= (AFTER[h.theme[0]] ?? DAYS_AROUND))
    .sort((a, b) => Math.abs(a.in) - Math.abs(b.in) || b.in - a.in);
  if (!h) return null;
  const [key, , greeting, a, b] = h.theme;
  const art = s => `<svg viewBox="0 0 40 40" aria-hidden="true">${s}</svg>`;
  return { key, day: h.day, greeting, left: (art(b) + art(a)).repeat(6), right: (art(a) + art(b)).repeat(6) };
}

// New Year: about 10 seconds of fireworks each time the app opens, then only the strip keeps twinkling, so nobody has to work through it.
const sparks = (a, b) => around(20, r => `<g transform="rotate(${r} 20 20)"><path d="M20 14V${r % 36 ? 7 : 4}" stroke="${r % 36 ? b : a}" stroke-width=".5" stroke-linecap="round"/><circle cx="20" cy="${r % 36 ? 5 : 2}" r=".7" fill="${r % 36 ? a : b}"/></g>`);
let shown = false;
export function celebrate(key) {
  if (key !== 'newyear' || shown || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  shown = true;
  const sky = document.createElement('div'), colours = [['#f2b01e', '#e0398b'], ['#2f7df6', '#f2b01e'], ['#e0398b', '#7a3ff2'], ['#18a07a', '#f2b01e']];
  sky.id = 'sky'; sky.setAttribute('aria-hidden', 'true');
  sky.innerHTML = Array.from({ length: 22 }, (_, i) => `<svg viewBox="0 0 40 40">${sparks(...colours[i % 4])}</svg>`).join('');
  [...sky.children].forEach((s, i) => {
    const size = 90 + Math.random() * 130;
    Object.assign(s.style, { left: `${Math.random() * 92}%`, top: `${8 + Math.random() * 70}%`, width: `${size}px`, height: `${size}px`, animationDelay: `${i * .4}s` });
  });
  document.body.append(sky); setTimeout(() => sky.remove(), 10500);
}
