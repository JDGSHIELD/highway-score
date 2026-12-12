// Caltrans publishes every camera as JSON with open CORS, one list per district, and most of
// them stream live HLS video. Three regions: the Sierra passes (District 3, above 3,000 ft:
// the mountains, not the valley), Los Angeles (District 7, the 405 among them) and the
// Bay Area (District 4).
const REGIONS = [
  { district: 3, name: 'Sierra', keep: (c) => Number(c.location.elevation) >= 3000 },
  { district: 7, name: 'Los Angeles', keep: () => true },
  { district: 4, name: 'Bay Area', keep: () => true },
];
const listUrl = (d) => `https://cwwp2.dot.ca.gov/data/d${d}/cctv/cctvStatusD${String(d).padStart(2, '0')}.json`;

const ROUTE_NAMES = {
  'I-80': 'I-80 · Donner Pass',
  'US-50': 'US-50 · Echo Summit',
  'SR-89': 'SR-89 · Tahoe',
  'SR-28': 'SR-28 · North Shore',
  'SR-267': 'SR-267 · Brockway',
};

// "Hwy 80 at Donner Summit", "I-405 : (675) Ventura Blvd", "TV829 -- I-80 : East Of American Canyon Road":
// the place, without the road's name and the camera's number (the menu already groups by road).
const tidy = (name) => name
  .replace(/^T\w+\s*--\s*/, '')
  .replace(/^(I|US|SR)[- ]?\d+\w*(\s*\(\d+\))?\s*:\s*/, '')
  .replace(/^\(\d+\)\s*/, '')
  .replace(/^Hwy \d+ (at|At) /, '')
  .replace(/_/g, ' ').trim();

// Every region's cameras, Sierra first. A region whose list won't load is left out; if none load, it throws.
export async function loadCameras() {
  const lists = await Promise.allSettled(REGIONS.map(async (r) => {
    const res = await fetch(listUrl(r.district));
    if (!res.ok) throw new Error(`Caltrans camera list failed (${res.status})`);
    return (await res.json()).data.map(({ cctv }) => cctv).filter(r.keep).map((cctv) => ({ cctv, region: r }));
  }));
  if (!lists.some((l) => l.status === 'fulfilled')) throw lists[0].reason;
  return lists.flatMap((l) => (l.status === 'fulfilled' ? l.value : []))
    .filter(({ cctv: c }) => c.inService === 'true')
    .filter(({ cctv: c }) => (c.imageData.streamingVideoURL || '').startsWith('https://'))
    .map(({ cctv: c, region }) => {
      const s = c.imageData.static;
      const history = [];
      for (let i = 12; i >= 1; i--) {
        const url = s[`referenceImage${i}UpdatesAgoURL`] || s[`referenceImage${i}UpdateAgoURL`];
        if (url) history.push({ ago: i, url });
      }
      const route = c.location.route;
      const sierra = region.district === 3;
      const routeName = sierra ? ROUTE_NAMES[route] || route : `${route} · ${region.name}`;
      return {
        region: region.name,
        order: REGIONS.indexOf(region),
        // Where the road is, in a few words: the pass in the Sierra, the road and the town elsewhere.
        where: sierra ? routeName.split(' · ')[1] || route : `${route}, ${c.location.nearbyPlace}`,
        id: s.currentImageURL.split('/').slice(-2, -1)[0],
        name: tidy(c.location.locationName),
        place: c.location.nearbyPlace,
        route,
        routeName,
        elevation: Number(c.location.elevation) || 0,
        stream: c.imageData.streamingVideoURL,
        still: s.currentImageURL,
        historyMinutes: Number(s.referenceImageUpdateFrequency) || 15,
        history,
      };
    })
    .sort((a, b) => a.order - b.order || a.routeName.localeCompare(b.routeName, 'en', { numeric: true }) || b.elevation - a.elevation || a.name.localeCompare(b.name, 'en', { numeric: true }));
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
