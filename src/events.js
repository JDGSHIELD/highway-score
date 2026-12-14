// Custom events for Vercel Web Analytics. One place, so names stay consistent
// and a failure here never breaks the instrument. Keep each event to two properties
// (the Pro plan's limit) with short string or number values.
import { track } from '@vercel/analytics';

export function ev(name, props) {
  try { track(name, props); } catch { /* analytics must never get in the way */ }
}
