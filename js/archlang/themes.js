// ArchLang — temas (paletas) e estilos por elemento

const BASE = {
  background: '#ffffff', wallStroke: '#1b1b1b', wallFill: '#dcdcdc', wallHatch: '#6e6e6e', wallNew: '#262626',
  roomFill: '#fbfaf6', roomStroke: '#d8d4c8', roomLabel: '#1f1f1f', roomArea: '#555555',
  doorStroke: '#2a2a2a', doorOpening: '#ffffff', windowStroke: '#2a2a2a', windowPane: '#5b8fc9',
  furnitureStroke: '#5c5c5c', furnitureFill: '#ffffff', furnitureLabel: '#444444',
  dim: '#3a3a3a', annotation: '#4a4a4a', axis: '#b23a3a', grid: '#eeeeee', roof: '#6a6a6a', void: '#7a7a7a',
  stair: '#3c3c3c', column: '#2b2b2b', fence: '#5a4a32', route: '#2f7d32', boundary: '#8a2be2', section: '#1b1b1b',
  outdoorLawn: '#e6f2dc', outdoorLawnInk: '#7aa35f', outdoorWater: '#d7e9f7', outdoorWaterInk: '#5b8fc9',
  outdoorPaving: '#f0ede6', outdoorPavingInk: '#b8b1a2', outdoorDeck: '#efe3cf', outdoorDeckInk: '#b59466',
  outdoorGravel: '#eeeae2', outdoorGravelInk: '#9b9382', outdoorDrive: '#e6e6e6', outdoorDriveInk: '#b3b3b3',
  outdoorSand: '#f6ecd1', outdoorSandInk: '#c9b27a', outdoorSoil: '#eadfcf', outdoorSoilInk: '#9b7b55',
  floorInk: '#c9c2b4', sheet: '#ffffff', frame: '#1b1b1b', table: '#1b1b1b', tableFill: '#ffffff',
  font: 'Inter, "Helvetica Neue", Arial, sans-serif', lineWeight: 1,
  useColors: false,
};

export const THEMES = {
  default: {},
  blueprint: {
    background: '#123c69', sheet: '#123c69', wallStroke: '#f2f6fb', wallFill: '#2a5585', wallHatch: '#8fb3dd', wallNew: '#f2f6fb',
    roomFill: '#163f6f', roomStroke: '#3d6797', roomLabel: '#ffffff', roomArea: '#c9dcf2', doorStroke: '#e8f0fa', doorOpening: '#123c69',
    windowStroke: '#e8f0fa', windowPane: '#9cc7f5', furnitureStroke: '#b9d0ea', furnitureFill: '#163f6f', furnitureLabel: '#d5e4f5',
    dim: '#d5e4f5', annotation: '#d5e4f5', axis: '#ffb4a8', roof: '#b9d0ea', void: '#b9d0ea', stair: '#e8f0fa', column: '#e8f0fa',
    frame: '#e8f0fa', table: '#e8f0fa', tableFill: '#123c69', floorInk: '#3d6797', boundary: '#ffd27f', section: '#ffffff', fence: '#d5e4f5', route: '#9fe0a2',
    outdoorLawn: '#1a4a6e', outdoorLawnInk: '#6fa3c9', outdoorWater: '#1b4f80', outdoorWaterInk: '#9cc7f5', outdoorPaving: '#174470', outdoorPavingInk: '#4f79a8',
    outdoorDeck: '#174470', outdoorDeckInk: '#4f79a8', outdoorGravel: '#174470', outdoorGravelInk: '#4f79a8', outdoorDrive: '#174470', outdoorDriveInk: '#4f79a8',
    outdoorSand: '#174470', outdoorSandInk: '#4f79a8', outdoorSoil: '#174470', outdoorSoilInk: '#4f79a8',
  },
  mono: {
    wallFill: '#ffffff', wallHatch: '#000000', wallStroke: '#000000', wallNew: '#000000', roomFill: '#ffffff', roomStroke: '#ffffff',
    roomLabel: '#000000', roomArea: '#000000', doorStroke: '#000000', windowStroke: '#000000', windowPane: '#000000',
    furnitureStroke: '#000000', furnitureLabel: '#000000', dim: '#000000', annotation: '#000000', axis: '#000000', roof: '#000000',
    void: '#000000', stair: '#000000', column: '#000000', floorInk: '#888888', boundary: '#000000', fence: '#000000', route: '#000000',
    outdoorLawn: '#ffffff', outdoorLawnInk: '#555555', outdoorWater: '#ffffff', outdoorWaterInk: '#555555', outdoorPaving: '#ffffff',
    outdoorPavingInk: '#777777', outdoorDeck: '#ffffff', outdoorDeckInk: '#777777', outdoorGravel: '#ffffff', outdoorGravelInk: '#777777',
    outdoorDrive: '#ffffff', outdoorDriveInk: '#777777', outdoorSand: '#ffffff', outdoorSandInk: '#777777', outdoorSoil: '#ffffff', outdoorSoilInk: '#777777',
  },
  dark: {
    background: '#1e2127', sheet: '#1e2127', wallStroke: '#e8e8e8', wallFill: '#3a3f4b', wallHatch: '#5a6172', wallNew: '#e8e8e8',
    roomFill: '#272b33', roomStroke: '#353a45', roomLabel: '#f0f0f0', roomArea: '#b8bec9', doorStroke: '#dcdcdc', doorOpening: '#1e2127',
    windowStroke: '#dcdcdc', windowPane: '#6cb6ff', furnitureStroke: '#9aa3b2', furnitureFill: '#272b33', furnitureLabel: '#c7ccd5',
    dim: '#6cb6ff', annotation: '#cfd3da', axis: '#ff8a80', roof: '#9aa3b2', void: '#9aa3b2', stair: '#dcdcdc', column: '#dcdcdc',
    frame: '#cfd3da', table: '#cfd3da', tableFill: '#1e2127', floorInk: '#3a3f4b', boundary: '#d7a6ff', section: '#e8e8e8', fence: '#c7ccd5', route: '#8fd694',
    outdoorLawn: '#23302a', outdoorLawnInk: '#4f7a5a', outdoorWater: '#1f3347', outdoorWaterInk: '#6cb6ff', outdoorPaving: '#2a2e36', outdoorPavingInk: '#4a505c',
    outdoorDeck: '#2f2b26', outdoorDeckInk: '#6b5d4b', outdoorGravel: '#2a2e36', outdoorGravelInk: '#4a505c', outdoorDrive: '#2a2e36', outdoorDriveInk: '#4a505c',
    outdoorSand: '#332f26', outdoorSandInk: '#6b6045', outdoorSoil: '#2f2a24', outdoorSoilInk: '#6b5843',
  },
  presentation: {
    wallStroke: '#2d2a26', wallFill: '#4a453f', wallHatch: '#4a453f', roomFill: '#f7f3ea', roomStroke: '#e6dfcf',
    roomLabel: '#2d2a26', roomArea: '#7a7266', furnitureStroke: '#8a8174', furnitureFill: '#fffdf8', dim: '#7a7266', useColors: true,
    font: 'Georgia, "Times New Roman", serif',
  },
  rendered: {
    wallStroke: '#2b2b2b', wallFill: '#3b3b3b', wallHatch: '#3b3b3b', roomFill: '#f4efe6', roomStroke: '#e2d9c8',
    furnitureStroke: '#6d6459', furnitureFill: '#fbf8f2', useColors: true, washFloors: true,
  },
};

export const USE_COLORS = {
  living: '#f6e7c8', kitchen: '#f8dcc4', dining: '#f3e1c9', bedroom: '#dfe7f3', bath: '#d6eef0', wc: '#d6eef0',
  hall: '#eeeae2', circulation: '#eeeae2', storage: '#e6e1d6', utility: '#e4e8df', office: '#e3ecdb', entry: '#efe7da',
  garage: '#e3e3e3', laundry: '#e4e8df', balcony: '#e8f0dc', terrace: '#e8f0dc',
};

const ALIASES = {
  wall: 'wallStroke', room: 'roomFill', furniture: 'furnitureStroke', door: 'doorStroke', window: 'windowStroke',
  background: 'background', wallFill: 'wallFill', wallHatch: 'wallHatch', roomLabel: 'roomLabel', dim: 'dim',
  annotation: 'annotation', font: 'font', lineWeight: 'lineWeight',
};

export function buildTheme(themeSetting, diags) {
  const name = themeSetting.name || 'default';
  if (!THEMES[name]) diags.push({ severity: 'warning', code: 'W_UNKNOWN_THEME', message: `Tema '${name}' desconhecido (blueprint, mono, dark, presentation, rendered)`, line: 0, col: 0 });
  const t = { ...BASE, ...(THEMES[name] || {}) };
  if (themeSetting.from && /^#[0-9a-fA-F]{6}$/.test(themeSetting.from)) Object.assign(t, deriveFrom(themeSetting.from));
  for (const [k, v] of Object.entries(themeSetting.keys || {})) {
    const key = ALIASES[k] || (k in BASE ? k : null);
    if (!key) { diags.push({ severity: 'warning', code: 'W_UNKNOWN_THEME_KEY', message: `Chave de tema desconhecida '${k}'`, line: 0, col: 0 }); continue; }
    t[key] = v;
  }
  if (name === 'default' && t.background !== BASE.background && !themeSetting.keys?.sheet) t.sheet = t.background;
  return t;
}

const STYLE_KEYS = {
  room: { fill: 'roomFill', label: 'roomLabel', area: 'roomArea' },
  wall: { stroke: 'wallStroke', fill: 'wallFill', hatch: 'wallHatch' },
  door: { leaf: 'doorStroke', opening: 'doorOpening' },
  window: { pane: 'windowPane', opening: 'windowStroke' },
  furniture: { fill: 'furnitureFill', stroke: 'furnitureStroke', label: 'furnitureLabel' },
  stair: { stroke: 'stair' }, column: { fill: 'column', stroke: 'column' }, dim: { stroke: 'dim', label: 'dim' },
  roof: { stroke: 'roof' }, void: { stroke: 'void' }, fence: { stroke: 'fence' }, section: { stroke: 'section', label: 'section' },
  outdoor: { stroke: 'annotation', label: 'annotation' }, elevator: { stroke: 'stair' }, escalator: { stroke: 'stair' },
};

export function applyStyles(theme, styles, diags) {
  const t = { ...theme };
  for (const [kind, keys] of Object.entries(styles || {})) {
    const map = STYLE_KEYS[kind];
    if (!map) { diags.push({ severity: 'warning', code: 'W_UNKNOWN_STYLE_KEY', message: `style ${kind}: tipo sem estilo próprio`, line: 0, col: 0 }); continue; }
    for (const [k, v] of Object.entries(keys)) {
      if (!map[k]) { diags.push({ severity: 'warning', code: 'W_UNKNOWN_STYLE_KEY', message: `style ${kind}: chave '${k}' desconhecida (${Object.keys(map).join(', ')})`, line: 0, col: 0 }); continue; }
      t[map[k]] = v;
    }
  }
  return t;
}

function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function rgbToHex([r, g, b]) { return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join(''); }
function mix(a, b, t) { const A = hexToRgb(a), B = hexToRgb(b); return rgbToHex(A.map((v, i) => v + (B[i] - v) * t)); }

function deriveFrom(hex) {
  return {
    wallStroke: mix(hex, '#000000', 0.55), wallFill: mix(hex, '#ffffff', 0.6), wallHatch: mix(hex, '#000000', 0.2),
    roomFill: mix(hex, '#ffffff', 0.94), roomStroke: mix(hex, '#ffffff', 0.75), roomLabel: mix(hex, '#000000', 0.65),
    roomArea: mix(hex, '#000000', 0.4), dim: mix(hex, '#000000', 0.35), annotation: mix(hex, '#000000', 0.45),
    doorStroke: mix(hex, '#000000', 0.5), windowStroke: mix(hex, '#000000', 0.5), windowPane: hex,
    furnitureStroke: mix(hex, '#000000', 0.25), floorInk: mix(hex, '#ffffff', 0.7),
  };
}

export { mix };
