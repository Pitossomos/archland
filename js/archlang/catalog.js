// ArchLang — catálogo de mobiliário/equipamentos: tamanho padrão (ao longo × profundidade, mm)
// e família do símbolo desenhado. Tamanhos padrão são referências de desenho, não de norma.

export const FURNITURE = {
  // banheiro
  wc: [400, 700, 'wc'], bidet: [380, 600, 'bidet'], urinal: [400, 350, 'urinal'],
  basin: [550, 450, 'basin'], vanity: [1000, 500, 'vanity'], bathtub: [1700, 750, 'bathtub'],
  shower: [900, 900, 'shower', true], towel_rail: [600, 100, 'rail'], mirror: [800, 50, 'thin'],
  // cozinha / serviço
  kitchen_sink: [800, 600, 'sink'], counter: [1800, 600, 'counter'], stove: [600, 600, 'stove'],
  fridge: [700, 700, 'fridge'], dishwasher: [600, 600, 'appliance'], upper_cabinet: [1800, 350, 'upper'],
  washer: [600, 600, 'washer'], dryer: [600, 600, 'washer'], laundry_sink: [600, 500, 'sink1'],
  water_heater: [500, 500, 'round'], range_hood: [900, 500, 'upper'], microwave: [500, 400, 'appliance'],
  pantry: [900, 600, 'cabinet'], bar_counter: [2000, 600, 'counter'], chest_freezer: [1200, 700, 'appliance'],
  wine_fridge: [600, 600, 'fridge'],
  // quartos
  bed: [1000, 2000, 'bed'], double_bed: [1600, 2000, 'bed2'], bunk_bed: [1000, 2000, 'bed'],
  crib: [700, 1300, 'crib'], hospital_bed: [1000, 2200, 'bed'], daybed: [900, 2000, 'bed', true],
  nightstand: [450, 400, 'cabinet'], wardrobe: [1500, 600, 'wardrobe'], dresser: [1200, 500, 'cabinet'],
  // estar
  sofa: [2000, 900, 'sofa'], sofa_l: [2600, 1800, 'sofa_l', true], loveseat: [1500, 850, 'sofa', true],
  armchair: [850, 850, 'armchair'], chaise: [800, 1700, 'chaise', true], ottoman: [600, 600, 'box', true],
  tv_unit: [1600, 450, 'cabinet'], tv: [1400, 80, 'thin'], bookshelf: [1000, 350, 'shelf'],
  sideboard: [1800, 450, 'cabinet'], console_table: [1200, 400, 'box'], fireplace: [1500, 500, 'fireplace'],
  radiator: [1000, 100, 'thin'], side_table: [500, 500, 'round', true], floor_lamp: [400, 400, 'lamp', true],
  coat_rack: [500, 500, 'round', true], shoe_cabinet: [900, 350, 'cabinet'], wall_art: [1000, 50, 'thin'],
  display_cabinet: [1000, 450, 'cabinet'], rug: [2000, 1400, 'rug', true], plant: [500, 500, 'plant', true],
  piano: [1500, 600, 'piano'],
  // jantar / trabalho
  dining_table: [1600, 900, 'table', true], table: [1200, 800, 'table', true], chair: [450, 450, 'chair'],
  stool: [400, 400, 'round'], desk: [1400, 700, 'desk'], workstation: [1600, 800, 'desk'],
  meeting_table: [2400, 1200, 'table', true], reception_desk: [2000, 800, 'desk'], filing_cabinet: [500, 650, 'cabinet'],
  locker: [400, 500, 'cabinet'], whiteboard: [2000, 100, 'thin'], printer: [600, 500, 'appliance'],
  server_rack: [600, 1000, 'cabinet'], pool_table: [2500, 1400, 'pool', true], treadmill: [900, 2000, 'treadmill'],
  // externos
  bbq: [1200, 600, 'stove'], bin: [500, 500, 'box'], mailbox: [400, 300, 'box'], ev_charger: [400, 200, 'box'],
  shed: [2400, 1800, 'box'], hedge: [2000, 600, 'hedge', true], flower_bed: [2000, 1000, 'planting', true],
  picnic_table: [1800, 1500, 'table', true], bollard: [200, 200, 'round', true], bike_rack: [2000, 600, 'rack', true],
  raised_bed: [2000, 1000, 'planting', true], bamboo: [1000, 600, 'hedge', true], slide: [600, 3000, 'box'],
  climber: [1500, 1500, 'box'], car: [1900, 4500, 'car', true],
  // clima
  wall_ac: [900, 250, 'appliance'], condenser: [900, 350, 'appliance'],
};

export const SEAT_TABLES = ['dining_table', 'bar_counter', 'meeting_table', 'reception_desk', 'workstation'];

export function furnitureInfo(category) {
  const f = FURNITURE[category];
  if (!f) return null;
  return { along: f[0], depth: f[1], family: f[2], free: !!f[3] };
}

export const ROOM_USES = ['living', 'kitchen', 'dining', 'bedroom', 'bath', 'wc', 'hall', 'circulation', 'storage', 'utility', 'office', 'entry', 'garage', 'laundry', 'balcony', 'terrace', 'technical', 'retail', 'classroom', 'meeting', 'reception', 'waiting'];
export const MATERIALS = ['poche', 'concrete', 'brick', 'insulation', 'tile', 'none'];
export const FLOORS = ['tile', 'paving', 'deck', 'concrete', 'timber', 'carpeting', 'stone'];
export const OUTDOOR_KINDS = ['lawn', 'planting', 'paving', 'deck', 'gravel', 'water', 'driveway', 'patio', 'balcony', 'sand', 'soil'];
