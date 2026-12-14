// Vocabulário da linguagem ArchLang usado pelo realce de sintaxe do editor.
// Segue a gramática do compilador oficial (vendor/archlang, spec.llm.md).

/** Palavras que iniciam uma instrução. */
export const STATEMENT_KEYWORDS = [
  'plan', 'units', 'grid', 'paper', 'scale', 'north', 'dims', 'accTitle', 'accDescr', 'height', 'datum',
  'sheet', 'title', 'theme', 'style', 'legend', 'schedule', 'notes', 'site', 'axes', 'show', 'let', 'for',
  'if', 'while', 'set', 'import', 'component', 'place', 'zone', 'level', 'strip', 'wall', 'walls', 'room',
  'door', 'window', 'opening', 'furniture', 'dim', 'column', 'stair', 'elevator', 'escalator', 'roof',
  'void', 'outdoor', 'fence', 'section', 'route', 'keep',
];

/** Palavras de cláusula e valores enumerados. */
export const CLAUSE_WORDS = [
  'at', 'size', 'label', 'uses', 'floor', 'thickness', 'material', 'status', 'retaining', 'between', 'and', 'around',
  'on', 'width', 'hinge', 'swing', 'slide', 'open', 'head', 'sill', 'against', 'anchor', 'centered', 'flush', 'inset',
  'offset', 'rotate', 'facing', 'mirror', 'clear', 'dir', 'up', 'down', 'radius', 'arc', 'close', 'polygon', 'circle',
  'right-of', 'left-of', 'below', 'above', 'align', 'gap', 'exterior', 'partition', 'except', 'into', 'inward',
  'outward', 'center', 'start', 'end', 'axis', 'corner', 'flight', 'landing', 'winders', 'overhang', 'rail', 'look',
  'faces', 'diameter', 'auto', 'text', 'net', 'sizes', 'rooms', 'openings', 'all', 'hidden', 'landscape',
  'portrait', 'segment', 'containing', 'side', 'boundary', 'street', 'hemisphere', 'ground', 'terrain', 'tri',
  'cw', 'ccw', 'major', 'hard', 'soft', 'advisory', 'equal', 'stacked', 'fixed', 'levels', 'slab', 'near',
  'from', 'as', 'in', 'else', 'existing', 'demolish', 'new', 'left', 'right', 'top', 'bottom', 'middle',
  'hinged', 'sliding', 'barn', 'bifold', 'pocket', 'garage', 'double', 'glazed_sliding', 'casement', 'tilt', 'tilt_turn',
  'picket', 'panel', 'post', 'ped', 'veh', 'fire', 'service', 'route', 'decimal', 'project', 'drawn_by', 'date', 'number', 'revision',
];

/** Funções embutidas e literais. */
export const BUILTINS = ['min', 'max', 'abs', 'sqrt', 'floor', 'ceil', 'round', 'len', 'str', 'true', 'false'];
