// Dynamic atmospheric palettes that interpolate seamlessly by altitude (in meters).
export const SECTORS = [
  {
    id: 'dawn',
    name: 'DAWN',
    minAlt: 0,
    skyTop: [26, 37, 68],
    skyMid: [112, 76, 108],
    skyBot: [242, 152, 98],
    sunColor: [255, 224, 156],
    mountainFar: [64, 52, 82],
    mountainNear: [38, 34, 58],
    anchor: [255, 240, 204],
    anchorAccent: [255, 196, 92],
    stormTop: [28, 16, 36],
    stormEdge: [255, 96, 72],
    starAlpha: 0.25,
  },
  {
    id: 'thermal',
    name: 'THERMAL',
    minAlt: 150,
    skyTop: [24, 52, 84],
    skyMid: [184, 88, 72],
    skyBot: [250, 194, 106],
    sunColor: [255, 238, 180],
    mountainFar: [92, 48, 56],
    mountainNear: [48, 26, 38],
    anchor: [255, 246, 214],
    anchorAccent: [255, 134, 72],
    stormTop: [26, 12, 26],
    stormEdge: [255, 86, 56],
    starAlpha: 0.35,
  },
  {
    id: 'gale',
    name: 'GALE',
    minAlt: 350,
    skyTop: [14, 34, 62],
    skyMid: [34, 96, 118],
    skyBot: [122, 198, 188],
    sunColor: [232, 255, 244],
    mountainFar: [24, 62, 84],
    mountainNear: [14, 38, 56],
    anchor: [230, 255, 248],
    anchorAccent: [77, 226, 194],
    stormTop: [10, 20, 34],
    stormEdge: [255, 98, 102],
    starAlpha: 0.55,
  },
  {
    id: 'prism',
    name: 'PRISM',
    minAlt: 600,
    skyTop: [16, 20, 48],
    skyMid: [66, 52, 118],
    skyBot: [198, 98, 138],
    sunColor: [255, 214, 240],
    mountainFar: [42, 30, 74],
    mountainNear: [22, 16, 44],
    anchor: [255, 236, 250],
    anchorAccent: [120, 238, 255],
    stormTop: [14, 8, 26],
    stormEdge: [255, 78, 130],
    starAlpha: 0.8,
  },
  {
    id: 'apex',
    name: 'APEX',
    minAlt: 900,
    skyTop: [7, 10, 24],
    skyMid: [22, 36, 72],
    skyBot: [64, 128, 152],
    sunColor: [255, 236, 166],
    mountainFar: [16, 24, 52],
    mountainNear: [8, 12, 28],
    anchor: [255, 250, 224],
    anchorAccent: [255, 209, 102],
    stormTop: [6, 4, 14],
    stormEdge: [255, 68, 86],
    starAlpha: 1,
  },
  {
    id: 'overdrive',
    name: 'OVERDRIVE',
    minAlt: 1200,
    skyTop: [6, 8, 20],
    skyMid: [18, 48, 66],
    skyBot: [214, 158, 72],
    sunColor: [255, 248, 200],
    mountainFar: [20, 32, 48],
    mountainNear: [10, 14, 26],
    anchor: [255, 252, 230],
    anchorAccent: [102, 255, 218],
    stormTop: [8, 4, 16],
    stormEdge: [255, 82, 122],
    starAlpha: 1,
  },
];

export const SUMMIT_ALT = 1200;

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerpColor(a, b, t) {
  return [
    Math.round(lerp(a[0], b[0], t)),
    Math.round(lerp(a[1], b[1], t)),
    Math.round(lerp(a[2], b[2], t)),
  ];
}

export function rgb(c, alpha = 1) {
  if (alpha >= 1) return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
  return `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alpha})`;
}

export function getSectorForAltitude(alt) {
  let current = SECTORS[0];
  for (let i = 1; i < SECTORS.length; i++) {
    if (alt >= SECTORS[i].minAlt) current = SECTORS[i];
  }
  return current;
}

export function getPaletteAtAltitude(alt) {
  const safeAlt = Math.max(0, alt);
  let i = 0;
  while (i < SECTORS.length - 1 && safeAlt >= SECTORS[i + 1].minAlt) {
    i++;
  }
  if (i >= SECTORS.length - 1) {
    const last = SECTORS[SECTORS.length - 1];
    return {
      ...last,
      blend: 1,
    };
  }
  const a = SECTORS[i];
  const b = SECTORS[i + 1];
  // Smooth crossfade across the upper 60% of each sector range
  const span = b.minAlt - a.minAlt;
  const localT = clamp((safeAlt - a.minAlt) / span, 0, 1);
  const t = clamp((localT - 0.35) / 0.65, 0, 1);
  const smoothT = t * t * (3 - 2 * t);

  return {
    id: a.id,
    name: a.name,
    skyTop: lerpColor(a.skyTop, b.skyTop, smoothT),
    skyMid: lerpColor(a.skyMid, b.skyMid, smoothT),
    skyBot: lerpColor(a.skyBot, b.skyBot, smoothT),
    sunColor: lerpColor(a.sunColor, b.sunColor, smoothT),
    mountainFar: lerpColor(a.mountainFar, b.mountainFar, smoothT),
    mountainNear: lerpColor(a.mountainNear, b.mountainNear, smoothT),
    anchor: lerpColor(a.anchor, b.anchor, smoothT),
    anchorAccent: lerpColor(a.anchorAccent, b.anchorAccent, smoothT),
    stormTop: lerpColor(a.stormTop, b.stormTop, smoothT),
    stormEdge: lerpColor(a.stormEdge, b.stormEdge, smoothT),
    starAlpha: lerp(a.starAlpha, b.starAlpha, smoothT),
  };
}
