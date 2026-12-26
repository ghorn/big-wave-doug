// Each position is a pair of world coordinates [X, Z] in metres.
// Public landmark sources and limits of the generalized outlines are in README.md.
import {crissyLaunch, northPier, project, rock, shores, southPier, span} from './strait.js';

const thirdBearing = 127.26 * Math.PI / 180;
const northX = Math.cos(thirdBearing);
const northZ = -Math.sin(thirdBearing);
const thirdUpper = [37.57457, -122.28393];
const thirdLower = [37.57147, -122.27881];
const windsurfPoint = [37.5730278, -122.2793056];
const thirdBridgeWest = [37.5699, -122.2664];
const thirdBridgeRacon = [37.5838889, -122.2522222];
const thirdBridgeBend = [37.5897, -122.2458];
const thirdBridgeEast = [37.6156, -122.156];
const coyotePoint = [37.58938, -122.32608];
const sealPoint = [37.57383, -122.30156];
const channel8 = [37.6046206, -122.2914064];
const channel8A = [37.5888342, -122.2697178];

export function projectThird(lat, lon) {
  const east = (lon - thirdUpper[1]) * 88337.4342;
  const north = (lat - thirdUpper[0]) * 110988.4418;
  // The game has a water start at (0,0). Use the prior survey lab's illustrative water entry.
  return [east * -northZ + north * northX - 120, east * northX + north * northZ + 205];
}

const coordinates = (projectPoint, points) => points.map(([lat, lon]) => projectPoint(lat, lon));
const marker = (id, label, kind, p) => ({id, label, kind, x: p[0], z: p[1]});
const bridge = (id, label, path) => ({id, label, path});
const crissyMarker = (id, label, kind, lat, lon) => marker(id, label, kind, project(lat, lon));
const thirdMarker = (id, label, kind, p) => marker(id, label, kind, projectThird(p[0], p[1]));

// Approximate west-bay edge, with Coyote Point harbor, San Mateo Creek,
// Seal Point, Seal Slough, Baywinds' projecting levee and Foster City shore.
const thirdShore = [
  [37.606, -122.346], [37.603, -122.341], [37.5995, -122.338],
  [37.5958, -122.3334], [37.5928, -122.3308], [37.5913, -122.3292],
  [37.5909, -122.3278], [37.5910, -122.3264], [37.5913, -122.3251],
  [37.5910, -122.3232], [37.5905, -122.3218], [37.5894, -122.3210],
  [37.5883, -122.3206], [37.5875, -122.3202], [37.5872, -122.3194],
  [37.5852, -122.3184], [37.5848, -122.3165], [37.5860, -122.3166],
  [37.5888, -122.3170], [37.5904, -122.3182], [37.5919, -122.3202],
  [37.5918, -122.3199], [37.5893, -122.3161], [37.5864, -122.3146],
  [37.5827, -122.3126], [37.5790, -122.3096], [37.5772, -122.3088],
  [37.5757, -122.3070], [37.5752, -122.3052], [37.5747, -122.3047],
  [37.5744, -122.3055], [37.5746, -122.3065], [37.5743, -122.3064],
  [37.5740, -122.3043], [37.5750, -122.3033], [37.5758, -122.3025],
  [37.5760, -122.3011], [37.5754, -122.2998], [37.5746, -122.2993],
  [37.5735, -122.2997], [37.5726, -122.2997], [37.5724, -122.2981],
  [37.5721, -122.2968], [37.5711, -122.2953], [37.5708, -122.2941],
  [37.5710, -122.2934], [37.5723, -122.2918], [37.5731, -122.2899],
  [37.5739, -122.2870], [37.5743, -122.2855], thirdUpper,
  [37.5744, -122.2829], [37.5739, -122.2816], [37.5734, -122.2804],
  windsurfPoint, [37.5725, -122.2792], [37.5719, -122.27915], thirdLower,
  [37.57145, -122.2777], [37.5711, -122.2764], [37.5702, -122.2746],
  [37.5699, -122.2734], [37.5700, -122.2720], [37.5702, -122.2690],
  [37.5703, -122.2674], thirdBridgeWest, [37.5684, -122.2653],
  [37.5655, -122.2632], [37.5623, -122.2630], [37.5586, -122.2599],
  [37.551, -122.252], [37.539, -122.231],
];
export const thirdCoast = coordinates(projectThird, thirdShore);
const bayBridge = [
  [37.787, -122.3889], [37.8082, -122.3698], [37.8091, -122.3623],
  [37.8185, -122.3444], [37.8234, -122.316],
];
const bayBridgeLabel = 'San Francisco–Oakland Bay Bridge';
const thirdBridgeLabel = 'San Mateo–Hayward Bridge';

export const bayMaps = {
  crissy: {
    land: shores, // Same coastline the rider encounters in Crissy physics.
    north: [0, -1],
    bridges: [
      bridge('golden-gate', 'Golden Gate Bridge', [span(-1145), southPier, northPier, span(900)]),
      bridge('bay-bridge', bayBridgeLabel, coordinates(project, bayBridge)),
    ],
    landmarks: [
      marker('start', 'Water start', 'start', crissyLaunch),
      marker('golden-gate', 'Golden Gate Bridge', 'bridge', span(0)),
      marker('alcatraz', 'Alcatraz', 'island', rock),
      crissyMarker('fort-point', 'Fort Point', 'shore', 37.81056, -122.47722),
      crissyMarker('torpedo-wharf', 'Torpedo Wharf', 'shore', 37.809275, -122.469793),
      crissyMarker('east-beach', 'Crissy East Beach', 'shore', 37.80795, -122.4505),
      crissyMarker('marina', 'Marina Green', 'shore', 37.80668, -122.43913),
      crissyMarker('fort-mason', 'Fort Mason', 'shore', 37.8076, -122.4268),
      crissyMarker('aquatic-park', 'Aquatic Park', 'shore', 37.8065, -122.4227),
      crissyMarker('pier-39', 'Pier 39', 'shore', 37.81, -122.4104),
      crissyMarker('fort-baker', 'Fort Baker', 'shore', 37.8312, -122.4763),
    ],
    boundsIds: ['golden-gate', 'alcatraz', 'east-beach', 'fort-mason'],
  },
  third: {
    land: [[...thirdCoast, projectThird(37.50, -122.35), projectThird(37.61, -122.42)]],
    north: [northX, northZ],
    bridges: [
      bridge('san-mateo-hayward', thirdBridgeLabel,
        coordinates(projectThird, [thirdBridgeWest, thirdBridgeRacon, thirdBridgeBend, thirdBridgeEast])),
      bridge('bay-bridge', bayBridgeLabel, coordinates(projectThird, bayBridge)),
    ],
    landmarks: [
      marker('start', 'Water start', 'start', [0, 0]),
      thirdMarker('upper-launch', 'Third Avenue', 'shore', thirdUpper),
      thirdMarker('windsurf-point', 'Baywinds Park', 'shore', windsurfPoint),
      thirdMarker('lower-launch', 'Lower ramp', 'shore', thirdLower),
      thirdMarker('seal-point', 'Seal Point', 'shore', sealPoint),
      thirdMarker('coyote-point', 'Coyote Point', 'shore', coyotePoint),
      thirdMarker('channel-8a', 'Channel marker 8A', 'marker', channel8A),
      thirdMarker('channel-8', 'Channel Light 8', 'marker', channel8),
      thirdMarker('san-mateo-hayward', thirdBridgeLabel, 'bridge', thirdBridgeRacon),
    ],
    boundsIds: ['coyote-point', 'windsurf-point', 'channel-8a', 'san-mateo-hayward'],
  },
};
