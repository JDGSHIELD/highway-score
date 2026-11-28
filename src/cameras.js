// Caltrans District 3 (Sacramento, Tahoe and the Sierra passes) publishes
// every camera as JSON with open CORS, and most of them stream live HLS video.
const D3_URL = 'https://cwwp2.dot.ca.gov/data/d3/cctv/cctvStatusD03.json';
const MIN_ELEVATION = 3000; // feet: the mountains, not the valley

const ROUTE_NAMES = {
  'I-80': 'I-80 · Donner Pass',
  'US-50': 'US-50 · Echo Summit',
  'SR-89': 'SR-89 · Tahoe',
  'SR-28': 'SR-28 · North Shore',
  'SR-267': 'SR-267 · Brockway',
};

const tidy = (name) => name.replace(/^Hwy \d+ (at|At) /, '').replace(/_/g, ' ');

export async function loadCameras() {
  const res = await fetch(D3_URL);
  if (!res.ok) throw new Error(`Caltrans camera list failed (${res.status})`);
  const json = await res.json();

  return json.data
    .map(({ cctv }) => cctv)
    .filter((c) => c.inService === 'true' && Number(c.location.elevation) >= MIN_ELEVATION)
    .filter((c) => (c.imageData.streamingVideoURL || '').startsWith('https://'))
    .map((c) => {
      const s = c.imageData.static;
      const history = [];
      for (let i = 12; i >= 1; i--) {
        const url = s[`referenceImage${i}UpdatesAgoURL`] || s[`referenceImage${i}UpdateAgoURL`];
        if (url) history.push({ ago: i, url });
      }
      const route = c.location.route;
      return {
        id: s.currentImageURL.split('/').slice(-2, -1)[0],
        name: tidy(c.location.locationName),
        place: c.location.nearbyPlace,
        route,
        routeName: ROUTE_NAMES[route] || route,
        elevation: Number(c.location.elevation) || 0,
        stream: c.imageData.streamingVideoURL,
        still: s.currentImageURL,
        historyMinutes: Number(s.referenceImageUpdateFrequency) || 15,
        history,
      };
    })
    .sort((a, b) => a.routeName.localeCompare(b.routeName) || b.elevation - a.elevation);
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
