// Caltrans cameras across California with live video good enough to play.
// public/cameras.json is built by scripts/survey-cameras.py, which reads every
// district's camera list, opens each live stream and keeps the ones that play
// at a decent resolution and bitrate. Re-run it now and then: cameras come and go.

export const REGIONS = {
  1: 'North Coast · Eureka',
  2: 'Northeast · Redding',
  3: 'Sacramento, Tahoe & the Sierra',
  4: 'Bay Area',
  5: 'Central Coast',
  6: 'Central Valley · Fresno',
  7: 'Los Angeles',
  8: 'Inland Empire',
  9: 'Eastern Sierra',
  10: 'Stockton · Yosemite',
  11: 'San Diego',
  12: 'Orange County',
};

const ROUTE_NAMES = {
  'I-80': 'I-80 · Donner Pass',
  'US-50': 'US-50 · Echo Summit',
  'SR-89': 'SR-89 · Tahoe',
  'SR-28': 'SR-28 · North Shore',
  'SR-267': 'SR-267 · Brockway',
};

const tidy = (name) => (name || '').replace(/^(Hwy|SR|I|US)[- ]?\d+[A-Z]? (at|At|@) /, '').replace(/_/g, ' ');
const routeNum = (r) => Number((r || '').replace(/\D/g, '')) || 999;

export async function loadCameras() {
  const res = await fetch('/cameras.json');
  if (!res.ok) throw new Error(`Camera list failed (${res.status})`);
  const list = await res.json();
  return list
    .map((c) => {
      const base = c.i.slice(0, c.i.lastIndexOf('/'));
      const history = Array.isArray(c.h)
        ? c.h.map((url, k) => ({ ago: c.h.length - k, url }))
        : Array.from({ length: c.h }, (_, k) => ({ ago: c.h - k, url: `${base}/previous/${c.id}-${c.h - k}.jpg` }));
      return {
        id: c.id, district: c.d, name: tidy(c.n), place: c.p, route: c.r, elevation: c.e,
        stream: c.s, still: c.i, historyMinutes: c.m, history, quality: c.q,
        routeName: (c.d === 3 && ROUTE_NAMES[c.r]) || c.r,
        region: REGIONS[c.d] || `District ${c.d}`,
      };
    })
    .sort((a, b) => a.district - b.district || routeNum(a.route) - routeNum(b.route) || a.route.localeCompare(b.route) || a.name.localeCompare(b.name));
}

export function loadImage(url, bust = true) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load ${url}`));
    img.src = bust ? `${url}?t=${Date.now()}` : url;
  });
}
