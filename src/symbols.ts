import type { Prim, Pt } from './types';
import { circlePath, polyPath, rectPath, arcPath, mapPath } from './geometry';

/** Symbol art lives in a 100×100 box centred on (50,50). f: 0 = outline, 1 = solid, 2 = white fill. */
type El = { d: string; f?: 0 | 1 | 2 } | { s: string; x: number; y: number; z: number };
export interface Sym { id: string; name: string; cat: string; tags: string; els: El[] }

const c = (cx: number, cy: number, r: number, f: 0 | 1 | 2 = 0): El => ({ d: circlePath(cx, cy, r), f });
const l = (x1: number, y1: number, x2: number, y2: number): El => ({ d: `M${x1} ${y1}L${x2} ${y2}` });
const r = (x: number, y: number, w: number, h: number, f: 0 | 1 | 2 = 0): El => ({ d: rectPath(x, y, w, h), f });
const g = (pts: number[], f: 0 | 1 | 2 = 0, closed = true): El => {
  const p: Pt[] = []; for (let i = 0; i < pts.length; i += 2) p.push([pts[i], pts[i + 1]]);
  return { d: polyPath(p, closed), f };
};
const a = (cx: number, cy: number, rad: number, a0: number, a1: number): El => ({ d: arcPath(cx, cy, rad, a0, a1) });
const t = (s: string, x = 50, y = 50, z = 0): El => ({ s, x, y, z: z || (s.length <= 1 ? 46 : s.length === 2 ? 36 : s.length === 3 ? 27 : s.length === 4 ? 21 : 17) });
const CIRC = () => c(50, 50, 40), SQ = () => r(12, 12, 76, 76);
const HEX = () => g([10, 50, 30, 15, 70, 15, 90, 50, 70, 85, 30, 85]);
const DIA = () => g([50, 6, 94, 50, 50, 94, 6, 50]);
const TRI = () => g([50, 8, 94, 88, 6, 88]);
const tc = (s: string) => [CIRC(), t(s)], ts = (s: string) => [SQ(), t(s)], th = (s: string) => [HEX(), t(s)];
const td = (s: string) => [DIA(), t(s, 50, 50, s.length > 2 ? 20 : 28)], tt = (s: string) => [TRI(), t(s, 50, 62, s.length > 2 ? 18 : 26)];
const bow = (): El[] => [g([15, 30, 15, 70, 85, 30, 85, 70])]; // valve bow-tie
const pin = (): El => ({ d: 'M50 96C50 96 18 56 18 36C18 16 32 4 50 4C68 4 82 16 82 36C82 56 50 96 50 96Z' });

export const SYMBOLS: Sym[] = [];
let cat = '';
const C = (name: string) => { cat = name; };
const S = (name: string, tags: string, els: El[]) => {
  const id = (cat.split(/\W+/).map(w => w[0]).join('') + '-' + name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '');
  SYMBOLS.push({ id, name, cat, tags, els });
};

C('Electrical – Power');
S('Duplex Receptacle', 'outlet plug 120v convenience', [c(50, 55, 28), l(40, 27, 40, 5), l(60, 27, 60, 5)]);
S('GFCI Receptacle', 'gfi outlet ground fault wet', [c(50, 55, 28), l(40, 27, 40, 5), l(60, 27, 60, 5), t('GFI', 50, 56, 20)]);
S('Weatherproof Receptacle', 'wp outlet exterior', [c(50, 55, 28), l(40, 27, 40, 5), l(60, 27, 60, 5), t('WP', 50, 56, 22)]);
S('Quad Receptacle', 'fourplex double duplex outlet', [c(50, 55, 28), l(40, 27, 40, 5), l(60, 27, 60, 5), l(22, 55, 78, 55), l(50, 27, 50, 83)]);
S('Dedicated Receptacle', 'isolated circuit outlet', [c(50, 55, 28), l(40, 27, 40, 5), l(60, 27, 60, 5), g([50, 38, 66, 66, 34, 66], 1)]);
S('Floor Receptacle', 'floor box outlet', [r(14, 14, 72, 72), c(50, 50, 24), l(42, 26, 42, 14), l(58, 26, 58, 14)]);
S('240V Receptacle', 'range dryer 208v special purpose', [c(50, 55, 28), l(36, 29, 36, 5), l(50, 27, 50, 5), l(64, 29, 64, 5)]);
S('Junction Box', 'j-box jb', tc('J'));
S('Panelboard', 'electrical panel breaker load center', [r(10, 30, 80, 40), g([10, 30, 90, 30, 10, 70], 1)]);
S('Transformer', 'xfmr', ts('T'));
S('Motor', 'motor connection', tc('M'));
S('Disconnect Switch', 'safety switch fused', [r(18, 18, 64, 64), l(18, 82, 82, 18)]);
S('Generator', 'genset standby', tc('G'));
S('Utility Meter', 'electric meter', [c(50, 50, 40), t('kWh', 50, 50, 22)]);
S('Ground', 'earth grounding electrode', [l(50, 10, 50, 50), l(20, 50, 80, 50), l(30, 64, 70, 64), l(40, 78, 60, 78)]);
S('Home Run', 'circuit homerun to panel arrow', [a(50, 120, 80, 215, 325), g([78, 44, 96, 52, 80, 64], 1)]);
S('ATS', 'automatic transfer switch', ts('ATS'));
S('VFD', 'variable frequency drive', ts('VFD'));
S('EV Charger', 'electric vehicle charging station evse', ts('EV'));
S('Pull Box', 'pb', ts('PB'));

C('Electrical – Switches');
for (const [n, s, k] of [['Single-Pole Switch', 'S', 'toggle'], ['Three-Way Switch', 'S3', '3-way'], ['Four-Way Switch', 'S4', '4-way'], ['Dimmer Switch', 'SD', 'dimming'],
  ['Occupancy Sensor Switch', 'SOS', 'vacancy motion'], ['Keyed Switch', 'SK', 'key'], ['Timer Switch', 'ST', 'time'], ['Pilot Light Switch', 'SP', 'pilot'],
  ['Motor-Rated Switch', 'SM', 'manual starter'], ['Low-Voltage Switch', 'SLV', 'lv control']] as const) S(n, 'switch ' + k, [t(s, 50, 50, s.length > 2 ? 34 : 46)]);
S('Ceiling Occupancy Sensor', 'os motion vacancy', tc('OS'));
S('Photocell', 'daylight sensor pc', tc('PC'));
S('Lighting Contactor', 'lc relay', ts('LC'));

C('Electrical – Lighting');
S('Ceiling Fixture', 'surface light luminaire', [c(50, 50, 26), l(50, 6, 50, 24), l(50, 76, 50, 94), l(6, 50, 24, 50), l(76, 50, 94, 50)]);
S('Recessed Downlight', 'can light pot', [c(50, 50, 38), c(50, 50, 20)]);
S('Wall Sconce', 'wall mounted light', [l(10, 80, 90, 80), a(50, 80, 32, 180, 360), l(50, 48, 50, 30)]);
S('2x4 Troffer', 'fluorescent led lay-in fixture', [r(8, 28, 84, 44), l(8, 28, 92, 72)]);
S('2x2 Troffer', 'led lay-in fixture', [r(20, 20, 60, 60), l(20, 20, 80, 80)]);
S('Strip Light', 'linear fixture', [r(6, 42, 88, 16), l(50, 42, 50, 58)]);
S('Emergency Light', 'egress battery em', [r(22, 34, 56, 32, 1), c(22, 50, 14, 2), c(78, 50, 14, 2)]);
S('Exit Sign', 'egress', [c(50, 50, 38), l(23, 23, 77, 77), l(77, 23, 23, 77), g([50, 50, 23, 23, 77, 23], 1), g([50, 50, 23, 77, 77, 77], 1)]);
S('Pendant Light', 'hanging fixture', [c(50, 50, 30), c(50, 50, 6, 1)]);
S('Track Light', 'track heads', [l(8, 50, 92, 50), c(26, 50, 9, 2), c(50, 50, 9, 2), c(74, 50, 9, 2)]);
S('Ceiling Fan', 'paddle fan', [c(50, 50, 9, 1), g([50, 44, 92, 36, 92, 52, 50, 56]), g([50, 56, 8, 64, 8, 48, 50, 44])]);
S('Flood Light', 'exterior', [c(36, 50, 22), g([58, 42, 92, 22, 92, 78, 58, 58])]);
S('Pole Light', 'site parking area light', [c(50, 50, 12, 1), r(12, 40, 26, 20), r(62, 40, 26, 20)]);
S('Step Light', 'wall recessed', [r(26, 34, 48, 32), l(26, 50, 74, 50)]);

C('Low Voltage & Security');
S('Data Outlet', 'network ethernet cat6 drop', [g([50, 12, 88, 82, 12, 82])]);
S('Telephone Outlet', 'phone voice', [g([50, 12, 88, 82, 12, 82], 1)]);
S('Data/Voice Outlet', 'combo network phone', [g([50, 12, 88, 82, 12, 82]), g([50, 12, 50, 82, 12, 82], 1)]);
S('TV Outlet', 'coax cable television', ts('TV'));
S('Wireless Access Point', 'wifi wap ap', tc('WAP'));
S('Speaker', 'paging ceiling audio', [c(50, 50, 40), g([30, 42, 44, 42, 62, 26, 62, 74, 44, 58, 30, 58], 1)]);
S('Security Camera', 'cctv surveillance video', [r(14, 34, 50, 32, 1), g([64, 44, 90, 30, 90, 70, 64, 56])]);
S('Card Reader', 'access control badge', ts('CR'));
S('Door Contact', 'access control dc', tc('DC'));
S('Motion Detector', 'pir security md', td('MD'));
S('Electric Strike', 'door hardware es access', ts('ES'));
S('Mag Lock', 'magnetic lock access', ts('ML'));
S('Request to Exit', 'rex access control', tc('REX'));
S('Intercom', 'ic', ts('IC'));
S('Clock', 'time', [c(50, 50, 40), l(50, 50, 50, 24), l(50, 50, 68, 58)]);
S('AV Floor Box', 'audio visual', [r(14, 14, 72, 72), t('AV')]);
S('IDF / MDF', 'telecom room rack', [r(10, 24, 80, 52), t('IDF', 50, 50, 26)]);
S('Nurse Call', 'healthcare nc', tc('NC'));

C('Fire Alarm');
S('Smoke Detector', 'sd', [SQ(), t('S')]);
S('Heat Detector', 'hd', [SQ(), t('H')]);
S('CO Detector', 'carbon monoxide', [SQ(), t('CO')]);
S('Duct Detector', 'duct smoke', [SQ(), t('DD')]);
S('Pull Station', 'manual fire alarm box', [SQ(), t('F')]);
S('Horn/Strobe', 'notification appliance hs', [SQ(), t('HS'), g([88, 12, 100, 2, 100, 30], 1)]);
S('Strobe', 'visual notification', [SQ(), t('V')]);
S('Fire Alarm Bell', 'gong', [c(50, 50, 40), c(50, 50, 10, 1)]);
S('FACP', 'fire alarm control panel', [r(8, 26, 84, 48), t('FACP', 50, 50, 24)]);
S('Annunciator', 'remote ann', [r(8, 26, 84, 48), t('ANN', 50, 50, 26)]);
S('Fire Fighter Phone', 'ffp jack', tc('FP'));
S('Monitor Module', 'mm addressable', ts('MM'));
S('Relay Module', 'rm control', ts('RM'));

C('Fire Protection');
S('Upright Sprinkler', 'head', [c(50, 50, 24), l(50, 26, 50, 74)]);
S('Pendent Sprinkler', 'head pendant', [c(50, 50, 24), c(50, 50, 8, 1)]);
S('Sidewall Sprinkler', 'head', [a(50, 50, 28, 270, 450), l(50, 22, 50, 78), l(50, 50, 16, 50)]);
S('Concealed Sprinkler', 'head cover plate', [c(50, 50, 24), l(33, 33, 67, 67), l(67, 33, 33, 67)]);
S('Fire Department Connection', 'fdc siamese', [l(50, 92, 50, 52), l(50, 52, 24, 26), l(50, 52, 76, 26), c(20, 20, 10), c(80, 20, 10)]);
S('Fire Hose Cabinet', 'fhc', [r(8, 26, 84, 48), t('FHC', 50, 50, 26)]);
S('Fire Extinguisher', 'fe portable', tt('FE'));
S('Fire Extinguisher Cabinet', 'fec', [r(8, 26, 84, 48), t('FEC', 50, 50, 26)]);
S('Fire Hydrant', 'fh', [c(50, 50, 22), c(50, 50, 8, 1), l(10, 50, 28, 50), l(72, 50, 90, 50), l(50, 10, 50, 28)]);
S('Sprinkler Riser', 'standpipe riser', [c(50, 50, 30), c(50, 50, 16), t('R', 50, 50, 20)]);
S('Flow Switch', 'waterflow fs', tc('FS'));
S('Tamper Switch', 'supervisory ts', tc('TS'));
S('Post Indicator Valve', 'piv', [...bow(), l(50, 50, 50, 14), r(40, 4, 20, 12)]);
S('Inspector Test', 'test drain itc', tc('IT'));

C('Plumbing – Fixtures');
S('Water Closet', 'toilet wc', [r(28, 8, 44, 22), { d: circlePath(50, 62, 22, 30) }]);
S('Lavatory', 'lav sink hand', [{ d: circlePath(50, 50, 40, 28) }, c(50, 36, 5, 1)]);
S('Kitchen Sink', 'double bowl', [r(8, 22, 84, 56), r(16, 30, 30, 40), r(54, 30, 30, 40)]);
S('Urinal', 'ur', [g([28, 12, 72, 12, 72, 60, 50, 90, 28, 60]), l(50, 12, 50, 30)]);
S('Shower', 'stall sh', [r(12, 12, 76, 76), l(12, 12, 88, 88), l(88, 12, 12, 88), c(50, 50, 7, 2)]);
S('Bathtub', 'tub', [r(6, 24, 88, 52), { d: circlePath(52, 50, 34, 18) }]);
S('Drinking Fountain', 'df water cooler ewc', [r(20, 20, 60, 60), c(50, 50, 16), t('DF', 50, 50, 16)]);
S('Mop Sink', 'service janitor ms', [r(14, 14, 72, 72), c(50, 50, 8), t('MS', 50, 30, 18)]);
S('Floor Drain', 'fd', [r(18, 18, 64, 64), c(50, 50, 22), l(34, 34, 66, 66), l(66, 34, 34, 66)]);
S('Floor Sink', 'fs indirect waste', [r(18, 18, 64, 64), r(32, 32, 36, 36, 1)]);
S('Roof Drain', 'rd', [c(50, 50, 38), c(50, 50, 20), t('RD', 50, 50, 18)]);
S('Cleanout', 'co', [c(50, 50, 30), t('CO', 50, 50, 26)]);
S('Hose Bibb', 'hb wall hydrant', [c(40, 50, 22), l(62, 50, 92, 50), l(92, 38, 92, 62)]);
S('Water Heater', 'wh', [c(50, 50, 40), t('WH')]);
S('Vent Thru Roof', 'vtr', tc('VTR'));
S('Trench Drain', 'td linear', [r(6, 38, 88, 24), l(24, 38, 24, 62), l(42, 38, 42, 62), l(60, 38, 60, 62), l(78, 38, 78, 62)]);
S('Grease Interceptor', 'gi trap', [r(8, 26, 84, 48), t('GI')]);

C('Plumbing – Valves & Piping');
S('Gate Valve', 'gv shutoff', bow());
S('Ball Valve', 'bv', [...bow(), c(50, 50, 10, 1)]);
S('Globe Valve', 'throttling', [...bow(), c(50, 50, 12, 2)]);
S('Check Valve', 'backflow swing cv', [...bow(), g([15, 30, 15, 70, 50, 50], 1)]);
S('Butterfly Valve', 'bfv', [l(15, 30, 15, 70), l(85, 30, 85, 70), l(15, 62, 85, 38), c(50, 50, 6, 1)]);
S('Pressure Reducing Valve', 'prv regulator', [...bow(), l(50, 50, 50, 22), a(50, 22, 14, 180, 360), l(36, 22, 64, 22)]);
S('Backflow Preventer', 'rpz dcva bfp', [r(8, 30, 84, 40), t('BFP', 50, 50, 26)]);
S('Balancing Valve', 'circuit setter', [...bow(), l(50, 50, 50, 20), l(38, 20, 62, 20)]);
S('Solenoid Valve', 'sv automatic', [...bow(), l(50, 50, 50, 30), r(38, 8, 24, 22), t('S', 50, 19, 18)]);
S('Gas Cock', 'gas shutoff valve', [...bow(), t('G', 50, 16, 22)]);
S('Pump', 'circulator', [c(50, 50, 38), g([36, 28, 78, 50, 36, 72], 1)]);
S('Water Meter', 'wm', [c(50, 50, 38), t('WM', 50, 50, 28)]);
S('Gas Meter', 'gm', [c(50, 50, 38), t('GM', 50, 50, 28)]);
S('Strainer', 'y-strainer', [l(6, 40, 94, 40), g([36, 40, 64, 40, 62, 78, 50, 78])]);
S('Union', 'pipe union', [l(6, 50, 42, 50), l(58, 50, 94, 50), l(42, 28, 42, 72), l(50, 22, 50, 78), l(58, 28, 58, 72)]);
S('Pipe Rise', 'elbow up turning riser', [c(50, 50, 22), c(50, 50, 6, 1), l(6, 50, 28, 50)]);
S('Pipe Drop', 'elbow down turning', [a(50, 50, 22, 90, 270), l(6, 50, 50, 50)]);
S('Pipe Cap', 'capped end plug', [l(6, 50, 70, 50), l(70, 30, 70, 70), l(78, 30, 78, 70)]);
S('Thermometer', 'temperature gauge', [l(50, 92, 50, 56), c(50, 36, 20), t('T', 50, 36, 22)]);
S('Pressure Gauge', 'pg', [l(50, 92, 50, 56), c(50, 36, 20), t('P', 50, 36, 22)]);

C('HVAC');
S('Supply Diffuser', 'ceiling sa air register', [r(12, 12, 76, 76), l(12, 12, 88, 88), l(88, 12, 12, 88)]);
S('Return Grille', 'ra air register', [r(12, 12, 76, 76), l(12, 88, 88, 12)]);
S('Exhaust Grille', 'ea air register', [r(12, 12, 76, 76), l(12, 88, 88, 12), g([88, 12, 66, 18, 82, 34], 1)]);
S('Linear Diffuser', 'slot', [r(6, 38, 88, 24), l(6, 50, 94, 50)]);
S('Sidewall Register', 'wall grille', [r(10, 36, 80, 28), l(26, 36, 26, 64), l(42, 36, 42, 64), l(58, 36, 58, 64), l(74, 36, 74, 64)]);
S('Thermostat', 'tstat temperature control', tc('T'));
S('Humidistat', 'humidity sensor', tc('H'));
S('CO2 Sensor', 'demand control ventilation', [c(50, 50, 40), t('CO2', 50, 50, 24)]);
S('Temperature Sensor', 'zone sensor', td('TS'));
S('VAV Box', 'variable air volume terminal unit', [r(8, 28, 84, 44), t('VAV', 50, 50, 26)]);
S('Fan Coil Unit', 'fcu', [r(8, 28, 84, 44), t('FCU', 50, 50, 26)]);
S('Rooftop Unit', 'rtu package unit', [r(6, 22, 88, 56), t('RTU', 50, 50, 28)]);
S('Air Handling Unit', 'ahu', [r(6, 22, 88, 56), t('AHU', 50, 50, 28)]);
S('Condensing Unit', 'cu outdoor heat pump', [r(14, 14, 72, 72), c(50, 50, 26), t('CU', 50, 50, 22)]);
S('Exhaust Fan', 'ef', [c(50, 50, 40), t('EF')]);
S('Fan', 'inline supply', [c(50, 50, 38), g([50, 50, 30, 20, 56, 26], 1), g([50, 50, 82, 44, 72, 68], 1), g([50, 50, 38, 84, 26, 60], 1)]);
S('Unit Heater', 'uh', [r(16, 16, 68, 68), t('UH')]);
S('Boiler', 'b hot water', [c(50, 50, 40), t('B')]);
S('Chiller', 'ch chilled water', [r(6, 26, 88, 48), t('CH')]);
S('Cooling Tower', 'ct', [g([14, 86, 28, 14, 72, 14, 86, 86]), t('CT', 50, 56, 28)]);
S('Fire Damper', 'fd', [l(50, 8, 50, 92), t('FD', 74, 28, 22)]);
S('Smoke Damper', 'sd', [l(50, 8, 50, 92), t('SD', 74, 28, 22)]);
S('Fire/Smoke Damper', 'fsd combination', [l(50, 8, 50, 92), t('FSD', 76, 28, 18)]);
S('Volume Damper', 'vd balancing manual', [l(50, 14, 50, 86), l(30, 76, 70, 24), c(50, 50, 6, 1)]);
S('Motorized Damper', 'md actuator', [l(50, 20, 50, 92), l(30, 80, 70, 40), r(36, 4, 28, 18), t('M', 50, 13, 14)]);
S('Supply Duct Section', 'duct up riser sa', [r(14, 22, 72, 56), l(14, 22, 86, 78), l(86, 22, 14, 78)]);
S('Return Duct Section', 'duct riser ra', [r(14, 22, 72, 56), l(14, 78, 86, 22)]);
S('Flex Duct', 'flexible connection', [{ d: 'M6 50Q14 26 22 50Q30 74 38 50Q46 26 54 50Q62 74 70 50Q78 26 86 50Q90 62 94 50' }]);
S('Access Door', 'duct access panel ad', ts('AD'));

C('Architectural');
S('North Arrow', 'orientation compass', [c(50, 54, 36), g([50, 6, 68, 78, 50, 64, 32, 78], 1), t('N', 86, 16, 24)]);
S('Section Marker', 'section cut bubble', [c(50, 54, 30), l(20, 54, 80, 54), g([14, 54, 50, 6, 86, 54], 1), c(50, 54, 30, 2), l(20, 54, 80, 54)]);
S('Detail Callout', 'detail bubble reference', [c(50, 50, 40), l(10, 50, 90, 50)]);
S('Elevation Marker', 'exterior elevation tag', [c(50, 56, 30), g([22, 44, 50, 6, 78, 44], 1), c(50, 56, 30, 2)]);
S('Interior Elevation', 'room elevation marker', [g([50, 2, 98, 50, 50, 98, 2, 50], 1), c(50, 50, 30, 2)]);
S('Grid Bubble', 'column line gridline', [c(50, 34, 30), l(50, 64, 50, 98)]);
S('Door Tag', 'door number', [{ d: circlePath(50, 50, 42, 26) }]);
S('Window Tag', 'window type', [HEX()]);
S('Wall Type Tag', 'partition type', [DIA()]);
S('Room Tag', 'room name number', [r(6, 28, 88, 44), l(6, 50, 94, 50)]);
S('Revision Delta', 'revision triangle addendum bulletin', [TRI()]);
S('Keynote', 'key note tag', [HEX(), l(30, 15, 30, 85)]);
S('Spot Elevation', 'level target datum', [c(50, 50, 30), l(50, 8, 50, 92), l(8, 50, 92, 50), { d: arcPath(50, 50, 30, 180, 270) + 'L50 50Z', f: 1 }, { d: arcPath(50, 50, 30, 0, 90) + 'L50 50Z', f: 1 }]);
S('Centerline', 'cl', [t('C', 44, 50, 48), t('L', 58, 58, 48)]);
S('Break Line', 'cut', [{ d: 'M4 50L40 50L46 26L54 74L60 50L96 50' }]);
S('Match Line', 'sheet continuation', [l(4, 50, 96, 50), c(14, 50, 8, 1), c(86, 50, 8, 1)]);
S('Single Door', 'swing door', [l(14, 86, 14, 14), a(14, 86, 72, 270, 360), l(14, 86, 86, 86)]);
S('Double Door', 'pair of doors', [l(8, 80, 8, 38), a(8, 80, 42, 270, 360), l(92, 80, 92, 38), a(92, 80, 42, 180, 270)]);
S('Window', 'glazing opening', [r(6, 38, 88, 24), l(6, 50, 94, 50)]);
S('Stair Up', 'stair direction', [l(10, 80, 76, 20), g([88, 10, 66, 16, 80, 32], 1), t('UP', 30, 30, 22)]);
S('Stair Down', 'stair direction', [l(90, 20, 24, 80), g([12, 90, 34, 84, 20, 68], 1), t('DN', 70, 70, 22)]);
S('Slope Arrow', 'drainage pitch', [l(8, 50, 74, 50), g([92, 50, 70, 38, 70, 62], 1)]);
S('ADA Clearance', 'accessible turning circle wheelchair', [{ d: circlePath(50, 50, 44) }, t('ADA', 50, 50, 24)]);
S('Column', 'structural column', [r(28, 28, 44, 44, 1)]);
S('Ceiling Height Tag', 'clg ht', [{ d: circlePath(50, 50, 44, 24) }, t('CLG', 50, 50, 22)]);
S('Finish Tag', 'floor wall base finish', [r(10, 26, 80, 48), l(36, 26, 36, 74), l(64, 26, 64, 74)]);

C('Structural');
S('Wide Flange Beam', 'w section i-beam steel', [r(20, 14, 60, 12, 1), r(44, 26, 12, 48, 1), r(20, 74, 60, 12, 1)]);
S('Steel Column', 'h column w', [r(14, 20, 12, 60, 1), r(26, 44, 48, 12, 1), r(74, 20, 12, 60, 1)]);
S('HSS Column', 'tube steel square', [r(22, 22, 56, 56), r(30, 30, 40, 40)]);
S('Concrete Column', 'cip', [r(22, 22, 56, 56), l(22, 50, 50, 22), l(22, 78, 78, 22), l(50, 78, 78, 50)]);
S('Round Column', 'pier sonotube', [c(50, 50, 30), l(29, 71, 71, 29)]);
S('Spread Footing', 'pad footing', [{ d: 'M10 10L34 10M46 10L70 10M82 10L90 10L90 34M90 46L90 70M90 82L90 90L66 90M54 90L30 90M18 90L10 90L10 66M10 54L10 30M10 18L10 10' }, r(38, 38, 24, 24, 1)]);
S('Pile', 'caisson drilled pier', [c(50, 50, 30), l(50, 10, 50, 90), l(10, 50, 90, 50)]);
S('Anchor Bolt', 'ab embed', [c(50, 50, 14), l(50, 22, 50, 78), l(22, 50, 78, 50)]);
S('Rebar', 'reinforcing bar dowel', [c(50, 50, 14, 1)]);
S('Fillet Weld', 'weld symbol', [l(6, 60, 94, 60), g([36, 60, 36, 30, 62, 60]), l(6, 60, 20, 84)]);
S('Field Weld', 'weld flag', [l(6, 60, 94, 60), g([36, 60, 36, 30, 62, 60]), l(20, 60, 20, 14), g([20, 14, 44, 22, 20, 30], 1)]);
S('Moment Connection', 'rigid mc', [g([20, 50, 80, 20, 80, 80], 1)]);
S('Shear Wall Tag', 'sw', th('SW'));
S('Brace Frame', 'bf lateral', [r(12, 12, 76, 76), l(12, 88, 88, 12), l(12, 12, 88, 88)]);
S('Control Joint', 'cj saw cut', [l(50, 6, 50, 94), t('CJ', 76, 26, 22)]);
S('Expansion Joint', 'ej isolation', [l(42, 6, 42, 94), l(58, 6, 58, 94), t('EJ', 82, 26, 20)]);
S('Slab Step', 'depression', [{ d: 'M6 36L50 36L50 64L94 64' }]);
S('Embed Plate', 'ep', [r(22, 34, 56, 32, 1)]);
S('Hold-Down', 'hd tie', [g([50, 12, 86, 84, 14, 84]), t('HD', 50, 64, 20)]);
S('Post Above', 'point load', [r(26, 26, 48, 48), l(26, 26, 74, 74), l(74, 26, 26, 74)]);

C('Site & Civil');
S('Benchmark', 'bm survey datum', [c(50, 50, 36), l(50, 14, 50, 86), l(14, 50, 86, 50), { d: arcPath(50, 50, 36, 270, 360) + 'L50 50Z', f: 1 }, { d: arcPath(50, 50, 36, 90, 180) + 'L50 50Z', f: 1 }]);
S('Property Corner', 'monument pin', [c(50, 50, 24), c(50, 50, 8, 1)]);
S('Control Point', 'survey traverse', [TRI(), c(50, 60, 6, 1)]);
S('Manhole', 'mh sanitary storm', [c(50, 50, 40), t('MH')]);
S('Catch Basin', 'cb storm inlet grate', [r(14, 14, 72, 72), l(32, 14, 32, 86), l(50, 14, 50, 86), l(68, 14, 68, 86)]);
S('Curb Inlet', 'storm', [r(8, 34, 84, 32), g([8, 34, 92, 34, 50, 66], 1)]);
S('Area Drain', 'ad yard', [c(50, 50, 30), l(29, 29, 71, 71), l(71, 29, 29, 71)]);
S('Water Valve', 'wv', [...bow(), t('W', 50, 14, 22)]);
S('Gas Valve', 'gv', [...bow(), t('G', 50, 14, 22)]);
S('Utility Pole', 'power pole', [c(50, 50, 18, 1), l(8, 50, 92, 50)]);
S('Light Pole', 'site lighting', [c(50, 50, 14, 1), c(50, 50, 30)]);
S('Deciduous Tree', 'tree existing planting', [{ d: 'M50 10Q66 6 70 20Q88 22 84 40Q96 52 84 64Q84 82 66 82Q54 94 40 84Q22 86 20 68Q6 58 16 42Q12 24 30 22Q36 8 50 10Z' }, c(50, 50, 5, 1)]);
S('Conifer Tree', 'evergreen pine', [g([50, 4, 60, 34, 92, 30, 68, 52, 84, 84, 50, 66, 16, 84, 32, 52, 8, 30, 40, 34]), c(50, 50, 5, 1)]);
S('Shrub', 'bush planting', [{ d: 'M50 22Q66 18 70 34Q84 44 72 58Q72 76 54 72Q40 82 32 66Q16 60 26 44Q26 26 50 22Z' }]);
S('Sign', 'traffic sign post', [l(50, 96, 50, 48), g([50, 6, 76, 28, 50, 50, 24, 28])]);
S('Bollard', 'post', [c(50, 50, 16, 1)]);
S('Spot Grade', 'elevation point', [l(30, 30, 70, 70), l(70, 30, 30, 70)]);
S('Flow Arrow', 'drainage direction', [l(6, 50, 70, 50), g([94, 50, 68, 36, 68, 64], 1)]);
S('Soil Boring', 'geotech test hole', [c(50, 50, 30), { d: arcPath(50, 50, 30, 180, 270) + 'L50 50Z', f: 1 }, { d: arcPath(50, 50, 30, 0, 90) + 'L50 50Z', f: 1 }]);
S('Test Pit', 'tp excavation', [r(18, 18, 64, 64), t('TP')]);
S('Silt Fence', 'erosion control sf', [l(4, 60, 96, 60), l(24, 60, 24, 34), l(50, 60, 50, 34), l(76, 60, 76, 34), t('SF', 50, 82, 20)]);
S('Inlet Protection', 'erosion control ip', [c(50, 50, 40), t('IP')]);
S('Construction Entrance', 'stabilized tracking pad', [r(8, 26, 84, 48), t('CE')]);
S('Accessible Parking', 'ada handicap stall', [r(12, 12, 76, 76, 1), c(50, 50, 28, 2), t('ADA', 50, 50, 18)]);
S('Transformer Pad', 'utility xfmr', [r(14, 22, 72, 56), l(14, 22, 86, 78), t('T', 28, 60, 22)]);
S('Septic / Tank', 'underground tank ust', [{ d: circlePath(50, 50, 44, 26) }, t('TANK', 50, 50, 20)]);

C('Site Logistics & Safety');
S('First Aid', 'medical kit', [r(12, 12, 76, 76), g([42, 24, 58, 24, 58, 42, 76, 42, 76, 58, 58, 58, 58, 76, 42, 76, 42, 58, 24, 58, 24, 42, 42, 42], 1)]);
S('Eyewash Station', 'emergency shower', tc('EW'));
S('AED', 'defibrillator', ts('AED'));
S('Muster Point', 'assembly area evacuation', [c(50, 50, 12, 1), g([50, 30, 40, 12, 60, 12], 1), g([50, 70, 40, 88, 60, 88], 1), g([30, 50, 12, 40, 12, 60], 1), g([70, 50, 88, 40, 88, 60], 1)]);
S('Egress Route', 'exit path evacuation arrow', [g([6, 40, 60, 40, 60, 22, 94, 50, 60, 78, 60, 60, 6, 60], 1)]);
S('Hazard', 'warning caution danger', [TRI(), t('!', 50, 58, 44)]);
S('No Entry', 'restricted do not enter', [c(50, 50, 40), l(22, 22, 78, 78)]);
S('Hot Work', 'welding cutting permit', tt('HW'));
S('Confined Space', 'permit required', tt('CS'));
S('Fall Hazard', 'leading edge opening', tt('FALL'));
S('Overhead Work', 'overhead hazard', tt('OH'));
S('Lockout/Tagout', 'loto energy isolation', [r(22, 44, 56, 46, 1), a(50, 44, 18, 180, 360)]);
S('Spill Kit', 'environmental', ts('SK'));
S('Tower Crane', 'crane tc', [c(50, 50, 12, 1), l(50, 50, 94, 18), l(50, 50, 20, 70), { d: circlePath(50, 50, 44) }]);
S('Mobile Crane', 'crane pick location', [r(24, 36, 52, 28), c(50, 50, 8, 1), l(50, 50, 92, 12)]);
S('Material Hoist', 'buck hoist elevator', [r(18, 18, 64, 64), g([50, 26, 66, 46, 34, 46], 1), g([50, 74, 66, 54, 34, 54], 1)]);
S('Gate', 'site entrance access', [l(10, 80, 10, 20), l(90, 80, 90, 20), l(10, 26, 90, 74), l(10, 74, 90, 26)]);
S('Dumpster', 'debris container roll-off', [g([8, 30, 92, 30, 82, 74, 18, 74]), t('DMP', 50, 52, 20)]);
S('Portable Toilet', 'porta john sanitation', ts('PT'));
S('Laydown Area', 'staging material storage', [{ d: 'M8 8L30 8M42 8L64 8M76 8L92 8L92 30M92 42L92 64M92 76L92 92L70 92M58 92L36 92M24 92L8 92L8 70M8 58L8 36M8 24L8 8' }, t('LD')]);
S('Site Office', 'trailer field office', [r(6, 28, 88, 44), r(14, 38, 16, 14), r(60, 38, 16, 34)]);
S('Temp Power', 'temporary power spider box', [c(50, 50, 40), g([56, 12, 30, 54, 48, 54, 42, 90, 72, 44, 52, 44], 1)]);
S('Temp Water', 'temporary water', [c(50, 50, 40), { d: 'M50 16Q72 48 72 60C72 74 62 84 50 84C38 84 28 74 28 60Q28 48 50 16Z', f: 1 }]);
S('Wash Station', 'concrete washout', ts('WO'));
S('Barricade', 'barrier closure', [r(6, 34, 88, 24), g([18, 34, 32, 34, 20, 58, 6, 58], 1), g([46, 34, 60, 34, 48, 58, 34, 58], 1), g([74, 34, 88, 34, 76, 58, 62, 58], 1), l(16, 58, 16, 86), l(84, 58, 84, 86)]);
S('Flagger', 'traffic control', [l(30, 92, 30, 10), g([30, 10, 82, 24, 30, 42], 1)]);
S('Temp Fence', 'site fence panel', [l(4, 50, 96, 50), l(20, 40, 28, 60), l(28, 40, 20, 60), l(50, 40, 58, 60), l(58, 40, 50, 60), l(80, 40, 88, 60), l(88, 40, 80, 60)]);
S('Truck Route', 'delivery haul', [r(6, 34, 52, 34), g([58, 44, 78, 44, 92, 56, 92, 68, 58, 68]), c(24, 74, 9, 1), c(74, 74, 9, 1)]);

C('Punch & QA');
for (const [n, s, k] of [['Punch – General', 'P', 'deficiency'], ['Punch – Paint', 'PT', 'touch-up painting'], ['Punch – Drywall', 'DW', 'gypsum patch'], ['Punch – Electrical', 'EL', 'device cover'],
  ['Punch – Plumbing', 'PL', 'leak fixture'], ['Punch – HVAC', 'ME', 'mechanical'], ['Punch – Flooring', 'FL', 'carpet tile'], ['Punch – Ceiling', 'CL', 'act tile grid'],
  ['Punch – Doors & Hardware', 'DH', 'door closer latch'], ['Punch – Millwork', 'MW', 'casework cabinet'], ['Punch – Glazing', 'GL', 'glass window'],
  ['Punch – Cleaning', 'CN', 'final clean'], ['Punch – Firestopping', 'FS', 'penetration seal'], ['Punch – Sitework', 'SW', 'landscape paving'], ['Punch – Roofing', 'RF', 'roof leak flashing'],
  ['Punch – Specialties', 'SP', 'toilet accessories signage']] as const) S(n, 'punch list item ' + k, [pin(), t(s, 50, 38, s.length > 1 ? 26 : 34)]);
S('Issue Pin', 'location marker problem', [pin(), c(50, 36, 12, 1)]);
S('Photo Pin', 'camera picture progress photo', [pin(), r(32, 26, 36, 24, 1), c(50, 38, 7, 2)]);
S('Inspection Passed', 'approved check ok', [c(50, 50, 42), { d: 'M26 52L44 70L76 32' }]);
S('Inspection Failed', 'rejected x fail', [c(50, 50, 42), l(30, 30, 70, 70), l(70, 30, 30, 70)]);
S('Check Mark', 'done complete yes', [{ d: 'M14 54L40 80L88 20' }]);
S('X Mark', 'no delete wrong', [l(16, 16, 84, 84), l(84, 16, 16, 84)]);
S('Question', 'unclear query', [c(50, 50, 42), t('?', 50, 50, 52)]);
S('Hold Point', 'stop inspection', [g([32, 6, 68, 6, 94, 32, 94, 68, 68, 94, 32, 94, 6, 68, 6, 32]), t('HOLD', 50, 50, 22)]);
S('Verify in Field', 'vif', th('VIF'));
S('Not in Contract', 'nic', th('NIC'));
S('Star', 'priority important', [g([50, 4, 62, 36, 96, 38, 69, 59, 79, 93, 50, 73, 21, 93, 31, 59, 4, 38, 38, 36], 1)]);
S('Flag', 'follow up', [l(22, 96, 22, 6), g([22, 8, 84, 24, 22, 44], 1)]);

C('Document Control');
for (const [n, s] of [['RFI', 'RFI'], ['ASI', 'ASI'], ['Change Order', 'CO'], ['Change Request', 'PCO'], ['Submittal', 'SUB'], ['Bulletin', 'BUL'], ['Addendum', 'ADD'], ['Field Order', 'FO'], ['Clarification', 'CLR']] as const)
  S(n + ' Tag', 'document reference ' + s.toLowerCase(), [g([8, 26, 78, 26, 96, 50, 78, 74, 8, 74]), t(s, 46, 50, s.length > 2 ? 24 : 30)]);
for (let i = 1; i <= 9; i++) S('Number ' + i, 'numbered bubble sequence step', [c(50, 50, 40), t(String(i))]);
for (const ch of 'ABCDEF') S('Letter ' + ch, 'lettered bubble zone area', [SQ(), t(ch)]);

C('Arrows & Flow');
S('Arrow Right', 'direction', [l(6, 50, 72, 50), g([94, 50, 68, 34, 68, 66], 1)]);
S('Arrow Both Ways', 'bidirectional double', [l(26, 50, 74, 50), g([94, 50, 70, 36, 70, 64], 1), g([6, 50, 30, 36, 30, 64], 1)]);
S('Turn Arrow', 'curved direction', [a(40, 70, 40, 180, 300), g([78, 40, 52, 30, 64, 56], 1)]);
S('Block Arrow', 'wide direction traffic', [g([6, 36, 58, 36, 58, 16, 94, 50, 58, 84, 58, 64, 6, 64])]);
S('Supply Air Arrow', 'airflow', [{ d: 'M8 50Q24 30 40 50Q56 70 72 50' }, g([92, 44, 66, 40, 76, 62], 1)]);
S('Up Triangle', 'increase above', [g([50, 12, 90, 84, 10, 84], 1)]);
S('Down Triangle', 'decrease below', [g([50, 88, 90, 16, 10, 16], 1)]);

export const CATEGORIES = [...new Set(SYMBOLS.map(s => s.cat))];
export const symbolById = (id: string) => SYMBOLS.find(s => s.id === id);

/** Ranked search over name, category, tags and id. Every word must match somewhere. */
export function searchSymbols(q: string, category = ''): Sym[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const out: [number, Sym][] = [];
  for (const s of SYMBOLS) {
    if (category && s.cat !== category) continue;
    const name = s.name.toLowerCase(), hay = `${name} ${s.cat.toLowerCase()} ${s.tags} ${s.id}`;
    let score = 0, ok = true;
    for (const w of words) {
      if (!hay.includes(w)) { ok = false; break; }
      score += name.startsWith(w) ? 4 : name.includes(w) ? 3 : s.tags.split(' ').includes(w) ? 2 : 1;
    }
    if (ok) out.push([score, s]);
  }
  return out.sort((x, y) => y[0] - x[0]).map(x => x[1]);
}

/** Symbol → primitives at (x,y), `size` points wide, rotated `rot` degrees. Text stays upright. */
export function symbolPrims(sym: Sym, x: number, y: number, size: number, rot: number, color: string, opacity = 1): Prim[] {
  const k = size / 100, rad = rot * Math.PI / 180, cs = Math.cos(rad), sn = Math.sin(rad);
  const tf = (px: number, py: number): Pt => {
    const dx = (px - 50) * k, dy = (py - 50) * k;
    return [x + dx * cs - dy * sn, y + dx * sn + dy * cs];
  };
  const w = Math.max(0.75, size / 28);
  return sym.els.map((e): Prim => {
    if ('s' in e) { const [tx, ty] = tf(e.x, e.y); const z = e.z * k; return { k: 't', x: tx, y: ty + z * 0.35, s: e.s, size: z, color, anchor: 1, bold: true }; }
    return { k: 'p', d: mapPath(e.d, tf), stroke: color, w, o: opacity, fill: e.f === 1 ? color : e.f === 2 ? '#ffffff' : undefined, fo: opacity };
  });
}
