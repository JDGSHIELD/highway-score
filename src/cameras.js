// Caltrans District 2 publishes every camera as JSON with open CORS, so the
// browser can read the list and the images directly.
const D2_URL = 'https://cwwp2.dot.ca.gov/data/d2/cctv/cctvStatusD02.json';

export async function loadCameras() {
  const res = await fetch(D2_URL);
  if (!res.ok) throw new Error(`Caltrans camera list failed (${res.status})`);
  const json = await res.json();

  return json.data
    .map(({ cctv }) => cctv)
    .filter((c) => c.location.route === 'I-5' && c.inService === 'true')
    .map((c) => {
      const s = c.imageData.static;
      const history = [];
      for (let i = 12; i >= 1; i--) {
        const url = s[`referenceImage${i}UpdatesAgoURL`] || s[`referenceImage${i}UpdateAgoURL`];
        if (url) history.push({ ago: i, url });
      }
      const id = s.currentImageURL.split('/').slice(-2, -1)[0];
      return {
        id,
        name: c.location.locationName,
        place: c.location.nearbyPlace,
        elevation: Number(c.location.elevation) || 0,
        milepost: Number(c.location.milepost) || 0,
        updateMinutes: Number(s.currentImageUpdateFrequency) || 5,
        current: s.currentImageURL,
        history,
      };
    })
    // North to south: Oregon line first, down the pass to Red Bluff.
    .sort((a, b) => b.milepost - a.milepost);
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
