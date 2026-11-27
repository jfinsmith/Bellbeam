import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

/** A small made-up two-sheet set (ARCH C, 24×18 in, 1/4" = 1'-0") so the app can be tried without drawings. `previous` returns an earlier revision with a few differences. */
export async function samplePdf(previous = false): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.Helvetica), b = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 1728, H = 1296, k = rgb(0.1, 0.1, 0.12), g = rgb(0.45, 0.47, 0.5);
  const pg = doc.addPage([W, H]);
  const line = (x1: number, y1: number, x2: number, y2: number, t = 1, c = k) => pg.drawLine({ start: { x: x1, y: H - y1 }, end: { x: x2, y: H - y2 }, thickness: t, color: c });
  const box = (x: number, y: number, w: number, h: number, t = 1) => pg.drawRectangle({ x, y: H - y - h, width: w, height: h, borderWidth: t, borderColor: k });
  const txt = (s: string, x: number, y: number, size = 10, font = f, c = k) => pg.drawText(s, { x, y: H - y, size, font, color: c });
  box(36, 36, W - 72, H - 72, 2); box(W - 336, 36, 300, H - 72, 1);
  txt('BELLBEAM SAMPLE PROJECT', W - 320, 90, 16, b); txt('Tenant Improvement – Suite 200', W - 320, 112, 11);
  txt('FLOOR PLAN – LEVEL 2', W - 320, H - 150, 14, b); txt('SCALE: 1/4" = 1\'-0"', W - 320, H - 128, 11); txt('A-101', W - 320, H - 70, 44, b);
  txt('GENERAL NOTES', W - 320, 170, 11, b);
  ['1. VERIFY ALL DIMENSIONS IN FIELD.', '2. ALL RECEPTACLES AT 18" AFF U.N.O.', '3. PROVIDE GFCI AT ALL WET LOCATIONS.', '4. PATCH AND PAINT ALL DISTURBED WALLS.', '5. COORDINATE CEILING HEIGHTS WITH MEP.', '6. PAINT: ONE COAT PRIMER, ONE FINISH COAT, SEMI-GLOSS.', '7. SEE A-501 FOR DOOR AND WALL DETAILS.'].forEach((s, i) => txt(s, W - 320, 192 + i * 16, 8.5));
  const X = 150, Y = 180, PW = 1080, PH = 792; // 60' × 44' at 18 pt/ft
  box(X, Y, PW, PH, 4);
  line(X + 432, Y, X + 432, Y + 468, 3); line(X, Y + 468, X + 720, Y + 468, 3); line(X + 720, Y, X + 720, Y + PH, 3); line(X + 720, Y + 396, X + PW, Y + 396, 3);
  const rooms: [string, string, number, number][] = [['OPEN OFFICE', '201', X + 150, Y + 230], ['CONFERENCE', '202', X + 510, Y + 230], ['BREAK ROOM', '203', X + 840, Y + 190], ['STORAGE', '204', X + 850, Y + 590], ['RECEPTION', '200', X + 300, Y + 640]];
  for (const [n, num, rx, ry] of rooms) { txt(n, rx, ry, 13, b); box(rx + 10, ry + 8, 54, 20); txt(num, rx + 24, ry + 23, 11); }
  // dimension strings
  line(X, Y - 40, X + PW, Y - 40, 0.7, g); line(X, Y - 48, X, Y - 32, 0.7, g); line(X + PW, Y - 48, X + PW, Y - 32, 0.7, g); txt('60\'-0"', X + PW / 2 - 18, Y - 46, 10, f, g);
  line(X - 40, Y, X - 40, Y + PH, 0.7, g); line(X - 48, Y, X - 32, Y, 0.7, g); line(X - 48, Y + PH, X - 32, Y + PH, 0.7, g); txt('44\'-0"', X - 84, Y + PH / 2, 10, f, g);
  // doors
  for (const [dx, dy] of [[X + 220, Y + 468], [X + 720, Y + 250], [X + 720, Y + 600]] as const) {
    if (previous && dy === Y + 600) continue; pg.drawRectangle({ x: dx - 1, y: H - dy - 3, width: 56, height: 6, color: rgb(1, 1, 1) }); line(dx, dy, dx, dy - 54, 1); }
  // receptacles: circle with two ticks, labelled
  for (const [cx, cy, s] of [[X + 60, Y + 14, ''], [X + 300, Y + 14, ''], [X + 560, Y + 14, ''], [X + 14, Y + 240, ''], [X + 900, Y + 14, 'GFCI'], [X + 1010, Y + 14, 'GFCI'], [X + 1066, Y + 200, ''], [X + 400, Y + 778, ''], [X + 900, Y + 778, '']] as const) {
    if (previous && (cx === X + 1066 || cx === X + 400)) continue;
    pg.drawCircle({ x: cx, y: H - cy, size: 7, borderWidth: 1, borderColor: k }); line(cx - 3, cy - 7, cx - 3, cy - 14, 1); line(cx + 3, cy - 7, cx + 3, cy - 14, 1);
    if (s) txt(s, cx + 10, cy + 12, 7);
  }
  txt('1', X + 520, Y + PH + 60, 18, b); txt('FLOOR PLAN', X + 550, Y + PH + 54, 14, b); txt('1/4" = 1\'-0"', X + 550, Y + PH + 70, 9);
  txt('3/A-501', X + 742, Y + 590, 9, b);
  // sheet 2: details
  const d = doc.addPage([W, H]);
  const dbox = (x: number, y: number, w: number, h: number, t = 1) => d.drawRectangle({ x, y: H - y - h, width: w, height: h, borderWidth: t, borderColor: k });
  const dtxt = (s: string, x: number, y: number, size = 10, font = f) => d.drawText(s, { x, y: H - y, size, font, color: k });
  dbox(36, 36, W - 72, H - 72, 2); dbox(W - 336, 36, 300, H - 72, 1);
  dtxt('BELLBEAM SAMPLE PROJECT', W - 320, 90, 16, b); dtxt('DETAILS', W - 320, H - 150, 14, b); dtxt('SCALE: AS NOTED', W - 320, H - 128, 11); dtxt('A-501', W - 320, H - 70, 44, b);
  [['1', 'TYPICAL PARTITION', 120], ['2', 'HEAD AT DOOR', 560], ['3', 'DOOR JAMB', 1000]].forEach(([n, name, x]) => { dbox(+x, 200, 340, 420, 1.5); dtxt(n as string, +x, 660, 18, b); dtxt(name as string, +x + 30, 656, 13, b); });
  dtxt('REFER TO A-101 FOR LOCATIONS.', 120, 720, 10);
  return doc.save();
}

/** A one-page made-up painting spec that deliberately disagrees with general note 6 on the sample plan. */
export async function sampleSpec(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.Helvetica), b = await doc.embedFont(StandardFonts.HelveticaBold);
  const p2 = doc.addPage([612, 792]);
  p2.drawText('SECTION 09 91 00 – PAINTING', { x: 54, y: 720, size: 14, font: b });
  ['PART 1 – GENERAL', '1.1 SUBMITTALS: Product data and color samples for each finish.', '1.2 QUALITY ASSURANCE: Mock-up one 8 ft x 8 ft wall area per finish.', '', 'PART 2 – PRODUCTS', '2.1 INTERIOR PAINT: Zero-VOC acrylic latex, eggshell finish.', '', 'PART 3 – EXECUTION', '3.1 Apply one coat primer and two finish coats.', '3.2 Touch up all damaged surfaces prior to Substantial Completion.']
    .forEach((s, i) => p2.drawText(s, { x: 54, y: 690 - i * 20, size: 11, font: s.startsWith('PART') ? b : f }));
  return doc.save();
}
