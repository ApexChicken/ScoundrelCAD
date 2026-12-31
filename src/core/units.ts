import type { Unit } from './types';
export const PER: Record<Unit, number> = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 };
export type Kind = 'length' | 'angle' | 'number';
/** Values of named variables, in mm, radians or plain numbers. */
export type Vars = Record<string, { v: number; kind: Kind }>;
const DEG = Math.PI / 180;
const LEN: Record<string, number> = { ...PER, '"': 25.4, "'": 304.8, inch: 25.4, inches: 25.4, yd: 914.4 };
const ANG: Record<string, number> = { deg: DEG, '°': DEG, rad: 1 };
export const VAR_NAME = /^[\p{L}_][\p{L}\p{N}_]*$/u;
const TOK = /#[\p{L}_][\p{L}\p{N}_]*|\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+|[\p{L}_][\p{L}\p{N}_]*|\S/gu;
export const FUNCS: [string, string][] = [['sqrt(x)', 'Square root'], ['abs(x)', 'Size without the sign'], ['min(a, b)', 'Smallest'], ['max(a, b)', 'Largest'], ['round(x)', 'Nearest whole unit'], ['floor(x)', 'Round down'], ['ceil(x)', 'Round up'], ['sin(x)  cos(x)  tan(x)', 'Of an angle'], ['asin(x)  acos(x)  atan(x)', 'Gives an angle'], ['atan2(y, x)', 'Angle of a slope'], ['mod(a, b)', 'Remainder'], ['exp(x)  ln(x)  log(x)', 'Exponent and logarithms'], ['x^2', 'Power'], ['pi', '3.14159…']];

/** Puts the # in front of variable names typed without it. A word is only a variable where a value belongs, so the m in "5 m" stays a unit. */
export function hashNames(src: string, names: Record<string, unknown>): string {
  let out = '', at = 0, prev = ''; const toks = [...src.matchAll(TOK)];
  toks.forEach((m, i) => {
    const t = m[0]; if (/^[\p{L}_]/u.test(t) && (!prev || '+-*/^(,='.includes(prev)) && t.toLowerCase() !== 'pi' && toks[i + 1]?.[0] !== '(') {
      const same = Object.hasOwn(names, t) ? [t] : Object.keys(names).filter(n => n.toLowerCase() === t.toLowerCase()); if (same.length === 1) { out += src.slice(at, m.index) + '#' + same[0]; at = m.index + t.length; }
    } prev = t;
  }); return out + src.slice(at);
}

/** v with how many times it is a length and an angle, and where it sits in the text. */
interface Q { v: number; l: number; a: number; s: number; e: number }
class Bad extends Error {}
interface Out { v: number; /** plain numbers that were read in the document's unit */ plain: [number, number][] }

function parse(src: string, kind: Kind, unit: Unit, vars: Vars): Out {
  src = hashNames(src, vars).replace(/^\s*=/, m => ' '.repeat(m.length)); // "=#width" works too
  const toks = [...src.matchAll(TOK)].map(m => ({ t: m[0], s: m.index, e: m.index + m[0].length })); let i = 0; const plain: Out['plain'] = [];
  const bad = (m = "That isn't a valid value."): never => { throw new Bad(m); };
  if (!toks.length) bad('Enter a value.');
  const low = (k = i) => toks[k]?.t.toLowerCase(), none = (q: Q) => !q.l && !q.a;
  const scale = (l: number, a: number) => Math.pow(PER[unit], l) * Math.pow(DEG, a);
  const as = (q: Q, l: number, a: number): Q => {
    if (Math.abs(q.l - l) < 1e-9 && Math.abs(q.a - a) < 1e-9) return q;
    if (!none(q)) bad(l === 1 && !a ? 'This needs to be a length.' : a === 1 && !l ? 'This needs to be an angle.' : !l && !a ? 'This needs to be a plain number, without a unit.' : 'The units on each side do not match.');
    if (l === 1 && !a) plain.push([q.s, q.e]); else if (l) plain.push([-1, -1]);
    return { ...q, v: q.v * scale(l, a), l, a };
  };
  const same = (qs: Q[]): Q[] => { const m = qs.find(q => !none(q)); return m ? qs.map(q => as(q, m.l, m.a)) : qs; };
  const trig = (q: Q) => as(q, 0, 1).v, num = (q: Q) => as(q, 0, 0).v;
  const args = (name: string, n: number, more = false): Q[] => {
    if (toks[i++]?.t !== '(') bad(`Put brackets after ${name}.`); const r = [sum()]; while (toks[i]?.t === ',') { i++; r.push(sum()); } if (toks[i++]?.t !== ')') bad('A closing bracket is missing.');
    if (more ? r.length < n : r.length !== n) bad(`${name} needs ${n} ${n === 1 ? 'value' : 'values'}.`); return r;
  };
  const snap = (f: (x: number) => number) => (q: Q): Partial<Q> => { const k = scale(q.l, q.a); if (q.l) plain.push([-1, -1]); return { v: f(+(q.v / k).toPrecision(12)) * k, l: q.l, a: q.a }; };
  const F: Record<string, () => Partial<Q>> = {
    sqrt: () => { const [q] = args('sqrt', 1); return { v: Math.sqrt(q.v), l: q.l / 2, a: q.a / 2 }; }, abs: () => { const [q] = args('abs', 1); return { v: Math.abs(q.v), l: q.l, a: q.a }; },
    min: () => { const r = same(args('min', 2, true)); return { v: Math.min(...r.map(q => q.v)), l: r[0].l, a: r[0].a }; }, max: () => { const r = same(args('max', 2, true)); return { v: Math.max(...r.map(q => q.v)), l: r[0].l, a: r[0].a }; },
    mod: () => { const [p, q] = same(args('mod', 2)); return { v: p.v - q.v * Math.floor(p.v / q.v), l: p.l, a: p.a }; },
    round: () => snap(Math.round)(args('round', 1)[0]), floor: () => snap(Math.floor)(args('floor', 1)[0]), ceil: () => snap(Math.ceil)(args('ceil', 1)[0]),
    sin: () => ({ v: Math.sin(trig(args('sin', 1)[0])) }), cos: () => ({ v: Math.cos(trig(args('cos', 1)[0])) }), tan: () => ({ v: Math.tan(trig(args('tan', 1)[0])) }),
    asin: () => ({ v: Math.asin(num(args('asin', 1)[0])), a: 1 }), acos: () => ({ v: Math.acos(num(args('acos', 1)[0])), a: 1 }), atan: () => ({ v: Math.atan(num(args('atan', 1)[0])), a: 1 }),
    atan2: () => { const [y, x] = same(args('atan2', 2)); return { v: Math.atan2(y.v, x.v), a: 1 }; }, exp: () => ({ v: Math.exp(num(args('exp', 1)[0])) }), ln: () => ({ v: Math.log(num(args('ln', 1)[0])) }), log: () => ({ v: Math.log10(num(args('log', 1)[0])) }),
  };
  function atom(): Q {
    const k = toks[i++]; if (!k) return bad('Something is missing at the end.'); const t = k.t, s = k.s; let q: Q;
    if (t === '-' || t === '+') { q = power(); return { ...q, v: t === '-' ? -q.v : q.v, s }; }
    if (t === '(') { q = sum(); if (toks[i++]?.t !== ')') bad('A closing bracket is missing.'); }
    else if (t[0] === '#') { const n = t.slice(1); if (!n) bad('Type the name of a variable after #.'); if (!Object.hasOwn(vars, n)) bad(`There is no working variable called #${n}. Check the Variables table.`); const x = vars[n]; q = { v: x.v, l: +(x.kind === 'length'), a: +(x.kind === 'angle'), s: 0, e: 0 }; }
    else if (/^[\d.]/.test(t)) q = { v: parseFloat(t), l: 0, a: 0, s: 0, e: 0 };
    else if (t.toLowerCase() === 'pi') q = { v: Math.PI, l: 0, a: 0, s: 0, e: 0 };
    else if (Object.hasOwn(F, t.toLowerCase())) q = { v: 0, l: 0, a: 0, s: 0, e: 0, ...F[t.toLowerCase()]() };
    else return bad(/^[\p{L}_]/u.test(t) && !Object.hasOwn(LEN, t.toLowerCase()) && !Object.hasOwn(ANG, t.toLowerCase()) ? `There is no variable called ${t}. Add it in the Variables table.` : undefined);
    return { ...q, s, e: toks[i - 1].e };
  }
  function power(): Q { const q = atom(); if (toks[i]?.t !== '^') return q; i++; const e = power(), n = num(e); return { v: Math.pow(q.v, n), l: q.l * n, a: q.a * n, s: q.s, e: e.e }; }
  function withUnit(q: Q): Q {
    const t = low(); if (t === undefined || !none(q)) return q; const L = Object.hasOwn(LEN, t), A = Object.hasOwn(ANG, t); if (!L && !A) return q;
    i++; let n = 1; if (L && toks[i]?.t === '^' && /^[23]$/.test(toks[i + 1]?.t ?? '')) { n = +toks[i + 1].t; i += 2; }
    return { v: q.v * (L ? LEN[t] ** n : ANG[t]), l: L ? n : 0, a: +A, s: q.s, e: toks[i - 1].e };
  }
  function prod(): Q {
    let q = withUnit(power());
    for (;;) {
      const t = toks[i]?.t; if (t !== '*' && t !== '/') return q; i++; let r = power();
      // "1/2 in" means half an inch, but "#a / 2 mm" divides by two millimetres
      if (!none(q)) r = withUnit(r);
      q = t === '*' ? { v: q.v * r.v, l: q.l + r.l, a: q.a + r.a, s: q.s, e: r.e } : { v: q.v / r.v, l: q.l - r.l, a: q.a - r.a, s: q.s, e: r.e }; q = withUnit(q);
    }
  }
  function sum(): Q { let q = prod(); for (;;) { const t = toks[i]?.t; if (t !== '+' && t !== '-') return q; i++; const [p, r] = same([q, prod()]); q = { v: t === '+' ? p.v + r.v : p.v - r.v, l: p.l, a: p.a, s: p.s, e: r.e }; } }
  const q = as(sum(), +(kind === 'length'), +(kind === 'angle'));
  if (i < toks.length) bad(); if (!Number.isFinite(q.v)) bad('This does not work out to a number.'); return { v: q.v, plain };
}
/** Evaluates "25", "1/2 in", "(10+5)*2", "#width/2 + 3mm", "atan(1/2)". Returns mm, radians or a plain number; null when invalid. */
export function evalExpr(src: string, kind: Kind, unit: Unit = 'mm', vars: Vars = {}): number | null { try { return parse(src, kind, unit, vars).v; } catch { return null; } }
/** Why a value is not accepted, in words; null when it is fine. */
export function whyBad(src: string, kind: Kind, unit: Unit = 'mm', vars: Vars = {}): string | null { try { parse(src, kind, unit, vars); return null; } catch (e) { return e instanceof Bad ? e.message : "That isn't a valid value."; } }
/** Writes the unit into plain numbers ("5 + #a" becomes "5 mm + #a"), so a later change of document unit keeps the size. */
export function pinUnits(src: string, unit: Unit, to: Unit, vars: Vars): string {
  src = hashNames(src, vars); let o: Out; try { o = parse(src, 'length', unit, vars); } catch { return src; } if (!o.plain.length) return src;
  if (!o.plain.some(p => p[0] < 0)) {
    let r = src; for (const [s, e] of [...new Map(o.plain.map(p => [p.join(), p])).values()].sort((a, b) => b[0] - a[0])) { const t = src.slice(s, e); r = r.slice(0, s) + (/^-?[\d./]+$/.test(t) || /^\(.*\)$/.test(t) ? t : `(${t})`) + ' ' + unit + r.slice(e); }
    const v = evalExpr(r, 'length', to, vars); if (v !== null && Math.abs(v - o.v) < 1e-9 * Math.max(1, Math.abs(o.v))) return r;
  }
  return `${+(o.v / PER[unit]).toPrecision(12)} ${unit}`;
}
export const isFormula = (s?: string) => !!s && /[#+*/^(]|.-/.test(s);
export const prefs = { decimals: 3 };
const trim = (n: number, d: number) => { const s = n.toFixed(d).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''); return s === '-0' || s === '' ? '0' : s; };
export const fmtLen = (mm: number, u: Unit, withUnit = false, d = prefs.decimals) => trim(mm / PER[u], d + (u === 'm' || u === 'ft' ? 2 : u === 'in' ? 1 : 0)) + (withUnit ? ' ' + u : '');
export const fmtAng = (rad: number) => trim(rad / DEG, Math.min(4, Math.max(1, prefs.decimals - 1))) + '°';
export const fmtVal = (v: number, k: Kind, u: Unit) => k === 'length' ? fmtLen(v, u, true) : k === 'angle' ? fmtAng(v) : trim(v, 6);
