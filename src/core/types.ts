/** The document model. A saved file is exactly this structure as JSON. */
import { FORMAT, type Format } from './brand';
export type V2 = [number, number];
export type V3 = [number, number, number];
export type Unit = 'mm' | 'cm' | 'm' | 'in' | 'ft';

// ---------- sketches ----------
/** p: point ids. line [start,end] · circle [centre] · arc [centre,start,end] (counter-clockwise)
 *  ellipse [centre, end of major axis] · spline [through points…] · point [p]
 *  conic [start, end, corner the curve bends toward], with r as rho: under 0.5 an ellipse, 0.5 a parabola, over 0.5 a hyperbola */
export type EntType = 'line' | 'circle' | 'arc' | 'ellipse' | 'spline' | 'point' | 'conic';
export interface Ent { id: string; type: EntType; p: string[]; r?: number; cons?: boolean }

export type ConType =
  | 'coincident' | 'on' | 'midpoint' | 'horizontal' | 'vertical' | 'parallel' | 'perpendicular'
  | 'tangent' | 'equal' | 'concentric' | 'symmetric' | 'fix'
  | 'vec' | 'rot' | 'sameoff'                                         // internal: patterns and offsets
  | 'dist' | 'hdist' | 'vdist' | 'pl' | 'll' | 'radius' | 'diameter' | 'angle' | 'rho'; // dimensions
export interface Con {
  id: string; type: ConType; refs: string[];
  /** value in mm or radians */ v?: number;
  /** what the person typed */ expr?: string;
  /** measures instead of controlling */ driven?: boolean;
  /** label position in sketch space */ at?: V2;
  /** angle: which corner. pl and ll: 2 measures across a centre line, as a diameter */ k?: number;
  /** measured to the edge of a circle or arc instead of its centre, one number for each of the first two refs: 0 for the centre, otherwise which side.
   *  The curves follow in refs, in the same order. pl: the side of the line, 1 is left. hdist and vdist: along the axis. dist: 1 is away from the other point */ rim?: [number, number];
}
export interface SketchData { pts: Record<string, V2>; ents: Ent[]; cons: Con[] }
export const DIMS: ConType[] = ['dist', 'hdist', 'vdist', 'pl', 'll', 'radius', 'diameter', 'angle', 'rho'];
export const INTERNAL: ConType[] = ['vec', 'rot', 'sameoff'];
export const ORIGIN = 'O';

// ---------- references to model geometry ----------
/** Faces and edges are remembered by a name built from the features that made them, with a point
 *  as a tie-breaker, so references survive edits upstream. */
export interface TopoRef { kind: 'face' | 'edge' | 'vertex'; name: string; at: V3 }
export type PlaneRef = { kind: 'plane'; id: 'top' | 'front' | 'right' | string } | TopoRef;
/** A closed area of a sketch, remembered by its boundary curves. */
export interface RegionRef { sketch: string; ents?: string[]; at?: V2; /** a flat face of a part used as the area; sketch is then empty */ face?: TopoRef }
/** A point of a sketch, or every point of it when pt is missing. */
export interface SpotRef { sketch: string; pt?: string }
/** A corner of a part, or a point of a sketch. */
export type PointRef = TopoRef | SpotRef;
/** A curve to follow: one sketch curve, a whole sketch, or an edge. */
export type PathRef = { sketch: string; ent?: string } | TopoRef;
export type AxisRef = TopoRef | { kind: 'sketchline'; sketch: string; ent: string } | { kind: 'axis'; id: 'x' | 'y' | 'z' };

// ---------- features ----------
export type BoolOp = 'new' | 'add' | 'remove' | 'intersect';
interface Base { id: string; name: string; suppressed?: boolean; hidden?: boolean }
/** A picture to trace. at is its centre; w and h are in mm; rot in radians; o is how solid it looks. src names an entry in Doc.images. */
export interface SkImage { id: string; src: string; at: V2; w: number; h: number; rot?: number; o?: number }
export interface SketchF extends Base { type: 'sketch'; plane: PlaneRef; data: SketchData; images?: SkImage[] }
export interface PlaneF extends Base {
  type: 'plane'; base: PlaneRef | null; dist: string; flip?: boolean;
  /** offset when missing */ how?: 'offset' | 'mid' | 'angle' | 'curve'; base2?: PlaneRef | null; axis?: AxisRef | null; angle?: string; curve?: PathRef | null; /** percent along the curve */ along?: string;
}
export interface ExtrudeF extends Base {
  type: 'extrude'; profiles: RegionRef[]; op: BoolOp; end: 'blind' | 'symmetric' | 'all' | 'next' | 'face'; depth: string; flip?: boolean;
  second?: boolean; depth2?: string; to?: PlaneRef | null; draft?: boolean; draftAngle?: string; draftOut?: boolean;
}
export interface RevolveF extends Base { type: 'revolve'; profiles: RegionRef[]; op: BoolOp; axis: AxisRef | null; full: boolean; angle: string; flip?: boolean; mid?: boolean }
export interface FilletF extends Base { type: 'fillet'; edges: TopoRef[]; radius: string }
export interface ChamferF extends Base { type: 'chamfer'; edges: TopoRef[]; dist: string; /** equal when missing */ how?: 'equal' | 'two' | 'angle'; dist2?: string; angle?: string; flip?: boolean }
export interface ShellF extends Base { type: 'shell'; faces: TopoRef[]; thick: string }
export interface MirrorF extends Base { type: 'mirror'; plane: PlaneRef | null; what: 'part' | 'feature'; features: string[]; parts?: string[]; op: 'new' | 'add' }
export interface LinearF extends Base {
  type: 'linear'; what: 'part' | 'feature'; features: string[]; parts?: string[]; op: 'new' | 'add';
  dir: AxisRef | null; flip?: boolean; dist: string; count: string;
  second?: boolean; dir2: AxisRef | null; flip2?: boolean; dist2: string; count2: string;
}
export interface CircularF extends Base {
  type: 'circular'; what: 'part' | 'feature'; features: string[]; parts?: string[]; op: 'new' | 'add';
  axis: AxisRef | null; angle: string; count: string; equal: boolean;
}
export interface SweepF extends Base { type: 'sweep'; profiles: RegionRef[]; op: BoolOp; path: PathRef[] }
export interface LoftF extends Base { type: 'loft'; profiles: RegionRef[]; op: BoolOp; ruled?: boolean }
export interface HoleF extends Base {
  type: 'hole'; spots: SpotRef[]; style: 'simple' | 'cbore' | 'csink'; end: 'blind' | 'all'; size: string; dia: string; depth: string; flip?: boolean; tip?: boolean;
  cbDia: string; cbDepth: string; csDia: string; csAngle: string;
}
export interface DraftF extends Base { type: 'draft'; plane: PlaneRef | null; faces: TopoRef[]; angle: string; flip?: boolean }
export interface CombineF extends Base { type: 'combine'; how: 'add' | 'remove' | 'intersect'; parts: string[]; tools: string[]; keep?: boolean }
export interface SplitF extends Base { type: 'split'; parts: string[]; plane: PlaneRef | null }
/** Shown as Transform. line: along a line, by its own length unless own is false. points: from one point onto another. scale: about a point, or the origin. */
export interface MoveF extends Base {
  type: 'move'; parts: string[]; how: 'shift' | 'line' | 'points' | 'turn' | 'scale' | 'copy'; dx: string; dy: string; dz: string; axis: AxisRef | null; angle: string; copy?: boolean;
  dir?: AxisRef | null; own?: boolean; dist?: string; flip?: boolean; from?: PointRef | null; onto?: PointRef | null; factor?: string; about?: PointRef | null;
}
/** Parts read from a STEP file or a mesh. file names an entry in Doc.files, from is what the file was called. unit: for meshes that don't say which they use */
export interface ImportF extends Base { type: 'import'; file: string; from: string; unit?: Unit }
export interface DropF extends Base { type: 'drop'; parts: string[] }
export type Feature = ImportF | SweepF | LoftF | HoleF | DraftF | CombineF | SplitF | MoveF | DropF | SketchF | PlaneF | ExtrudeF | RevolveF | FilletF | ChamferF | ShellF | MirrorF | LinearF | CircularF;
export type FeatureType = Feature['type'];

export interface Variable { id: string; name: string; expr: string; kind: 'length' | 'angle' | 'number'; note?: string }
// ---------- tabs ----------
/** The contents are missing for the open tab: they are at the top of the document. */
export interface PartTab { id: string; name: string; type: 'part'; /** the project and tab this was copied from, and fingerprints of both at that time */ from?: { doc: string; tab: string; was: string; is: string }; features?: Feature[]; planesOff?: string[]; parts?: Doc['parts']; rollback?: number }
/** One part from a part tab, placed in an assembly. turn is a quaternion [x, y, z, w], applied before the move. */
export interface Instance { id: string; tab: string; part: string; at: V3; turn: [number, number, number, number]; /** cannot be dragged */ fixed?: boolean }
/** parts gives names and colours by instance id. Mates would be a list next to items. */
export interface AssemblyTab { id: string; name: string; type: 'assembly'; items: Instance[]; planesOff?: string[]; parts?: Doc['parts'] }
export type Tab = PartTab | AssemblyTab;
/** version 3 has tabs */
export interface Doc { format: Format; version: 1 | 2 | 3; /** every tab, in order */ tabs?: Tab[]; /** the open tab */ tab?: string; id: string; name: string; unit: Unit; features: Feature[]; variables?: Variable[]; /** standard planes that are hidden */ planesOff?: string[]; /** names and colours given to parts */ parts?: Record<string, { name?: string; color?: string }>; /** pictures used in sketches, as data: addresses */ images?: Record<string, string>; /** STEP files and meshes brought in, as text */ files?: Record<string, string>; /** features after this index are rolled back */ rollback?: number }

// ---------- what the kernel sends back ----------
export interface Frame { o: V3; x: V3; y: V3; n: V3 }
export interface FaceInfo { name: string; at: V3; planar: boolean; frame?: Frame; axis?: { o: V3; d: V3 }; /** of a cylinder */ r?: number; area: number; start: number; count: number }
export interface EdgeInfo { name: string; at: V3; pts: Float32Array; kind: string; len: number; a: V3; b: V3; c?: V3; r?: number; n?: V3 }
export interface VertInfo { name: string; at: V3 }
export interface BodyMesh { id: string; name: string; pos: Float32Array; nor: Float32Array; idx: Uint32Array; faces: FaceInfo[]; edges: EdgeInfo[]; verts: VertInfo[]; volume: number }
export interface RegionMesh { ents: string[]; at: V2; area: number; pos: Float32Array; idx: Uint32Array }
export interface SketchOut { id: string; frame: Frame; regions: RegionMesh[] }
export interface PlaneOut { id: string; frame: Frame }
export interface EvalResult { bodies: BodyMesh[]; sketches: SketchOut[]; planes: PlaneOut[]; errors: Record<string, string>; ms: number }

let n = 0;
export const uid = (p = '') => p + (Date.now() % 2176782336).toString(36) + (n++).toString(36) + Math.floor(Math.random() * 46656).toString(36);
export const emptySketch = (): SketchData => ({ pts: {}, ents: [], cons: [] });
export const newDoc = (unit: Unit = 'mm', name = 'Untitled part'): Doc => ({ format: FORMAT, version: 2, id: uid('d'), name, unit, features: [] });
