// Ho‘okipa orientation follows the rendered horizon and prevailing trades.
const bearing = 250 * Math.PI / 180;
const north = [Math.cos(bearing), -Math.sin(bearing)];
const beach = [20 + 56 / 60 + 2.603 / 3600, -(156 + 21 / 60 + 23.37 / 3600)];
const lookout = [20.93491, -156.35555];
const hPoko = [20.9331, -156.3605];
const kuau = [20.92948, -156.36759];
const paia = [20.92028, -156.38639];
const maliko = [20.93694, -156.34056];

export function projectHookipa(lat, lon) {
  const e = (lon - beach[1]) * 104015.9986;
  const n = (lat - beach[0]) * 110716.1716;
  // Start 190 metres offshore of the public water-quality sampling point.
  return [-e * north[1] + n * north[0], e * north[0] + n * north[1] - 190];
}

// Generalized USGS/USACE coastline: pocket beaches, rocky promontories and
// the narrow Māliko inlet. Intermediate outline vertices are approximate.
const shoreline = [
  [20.9169, -156.404], [20.919, -156.396], [20.9205, -156.3912],
  [20.9211, -156.3894], [20.9181, -156.3876], [20.9178, -156.3858],
  [20.9184, -156.3843], [20.9195, -156.3833], [20.9216, -156.3827],
  [20.9220, -156.3815], [20.9209, -156.3798], [20.9210, -156.3784],
  [20.9231, -156.3759], [20.9229, -156.3746], [20.9224, -156.3735],
  [20.9251, -156.3720], [20.9283, -156.3705], [20.9294, -156.3694],
  [20.9298, -156.3685], [20.9294, -156.3674], [20.9302, -156.3666],
  [20.9314, -156.3653], [20.9331, -156.3635], [20.9337, -156.3617],
  hPoko, [20.9328, -156.3595], [20.9333, -156.3586], [20.9337, -156.3576],
  beach, [20.9344, -156.3559], [20.9350, -156.3553], [20.9353, -156.3547],
  [20.9349, -156.3535], [20.9346, -156.3520], [20.9358, -156.3492],
  [20.9374, -156.3470], [20.9389, -156.3447], [20.9399, -156.3421],
  [20.9389, -156.3413], [20.9375, -156.3411], [20.9364, -156.3407],
  [20.9352, -156.3402], [20.9350, -156.3395], [20.9359, -156.3389],
  [20.9371, -156.3392], [20.9390, -156.3395], [20.9406, -156.3396],
  [20.9416, -156.3379], [20.9418, -156.3357], [20.9426, -156.3320],
  [20.944, -156.328],
];
const marker = (id, label, kind, p) => ({id, label, kind, x: p[0], z: p[1]});
const at = (id, label, kind, p) => marker(id, label, kind, projectHookipa(p[0], p[1]));

export const hookipaMap = {
  land: [[...shoreline, [20.909, -156.316], [20.88, -156.402]].map(p => projectHookipa(p[0], p[1]))],
  north,
  bridges: [],
  landmarks: [
    marker('start', 'Water start', 'start', [0, 0]),
    at('hookipa-beach', 'Ho‘okipa Beach', 'shore', beach),
    at('hookipa-lookout', 'Ho‘okipa Lookout', 'shore', lookout),
    at('h-poko', 'H-Poko Point', 'shore', hPoko),
    at('kuau-cove', 'Kūʻau Cove', 'shore', kuau),
    at('paia-bay', 'Pāʻia Bay', 'shore', paia),
    at('maliko-bay', 'Māliko Bay', 'shore', maliko),
    // A label in the supported nearshore setting, without an inferred reef edge.
    marker('nearshore-reef', 'Nearshore reef', 'reef', [30, -105]),
  ],
  boundsIds: ['start', 'kuau-cove', 'hookipa-lookout'],
};
