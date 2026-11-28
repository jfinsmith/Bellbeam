export type Pt = [number, number];

export type MarkupType =
  | 'pen' | 'highlight' | 'line' | 'arrow' | 'rect' | 'ellipse' | 'circle' | 'polygon' | 'polyline' | 'cloud'
  | 'text' | 'callout' | 'note' | 'stamp' | 'symbol' | 'count' | 'legend'
  | 'm-length' | 'm-polylength' | 'm-area' | 'm-volume' | 'm-angle';

export interface Style {
  stroke: string;
  fill: string; // '' = none
  width: number;
  opacity: number;
  fontSize: number;
}

export interface Markup {
  id: string;
  page: number; // 0-based
  type: MarkupType;
  pts: Pt[]; // PDF points, origin top-left of the page as displayed
  style: Style;
  text?: string;
  subject: string;
  author: string;
  created: string;
  modified: string;
  status: string;
  symbolId?: string;
  size?: number; // symbol / stamp size in points
  rotation?: number; // degrees
  depth?: number; // volume depth in scale units
  photos?: string[]; // JPEG data URLs attached in the field
  ref?: string; // document reference such as RFI-003
  sub?: string; // stamp second line (date, name)
  image?: string; // image stamp: PNG/JPEG data URL
  aspect?: number; // image stamp height / width
  comments?: { author: string; text: string; at: string }[];
  jtTaskId?: string; // JobTread to-do created from this markup
}

export interface Scale { ppu: number; unit: Unit; label: string }
export type Unit = 'ft' | 'in' | 'yd' | 'm' | 'cm' | 'mm';

/** Renderer-neutral drawing primitive, consumed by both the SVG overlay and the PDF flattener. */
export type Prim =
  | { k: 'p'; d: string; stroke?: string; fill?: string; w?: number; o?: number; fo?: number; dash?: number[]; mul?: boolean }
  | { k: 'i'; x: number; y: number; w: number; h: number; href: string; o?: number }
  | { k: 't'; x: number; y: number; s: string; size: number; color: string; anchor?: 0 | 1 | 2; bold?: boolean };

export const STATUSES = ['', 'Open', 'In Progress', 'Ready for Review', 'Accepted', 'Rejected', 'Completed'];

export interface Link { page: number; x: number; y: number; w: number; h: number; target: number; label: string }
export type CostBasis = 'count' | 'length' | 'area' | 'volume';
export interface UnitCost { basis?: CostBasis; price: number }
export interface ChangeOrder { id: string; no: string; title: string; amount: number; status: 'Pending' | 'Approved' | 'Rejected' }
export interface RefDoc { name: string; pdf: any; bytes: Uint8Array; pages: { w: number; h: number; viewport: any }[] }

/** A stamp saved in the application (not in any one document). */
export interface SavedStamp { id: string; name: string; kind: 'text' | 'image'; text?: string; color?: string; sub?: 'none' | 'date' | 'name' | 'name-date'; image?: string; aspect?: number }

/** The JobTread job a document is linked to. Saved with the document. */
export interface JtLink {
  orgId: string; jobId: string; jobName: string; jobNumber: string; fileName?: string;
  saveTo?: 'jobtread' | 'local'; // where Save (⌘S) goes for this document
  saveName?: string; saveFolder?: string; savePolicy?: 'replace' | 'versions';
  savePlans?: boolean; // also put each sheet in the job's Plans area
  catalog?: Record<string, { id: string; unitId?: string; costCodeId?: string; costTypeId?: string; unitPrice?: number }>; // takeoff subject → JobTread catalog item it was priced from
  planIds?: Record<number, string>; // JobTread plan for each page (0-based), so later saves add a new version to the same plan
  savedFileId?: string; // the copy Bellbeam last saved to the job (the only JobTread file Bellbeam will ever remove)
  version?: number;
}
