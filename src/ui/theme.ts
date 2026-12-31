/** Builds a whole theme from six colours. Pure functions, no page code. */
export interface Look { accent: string; picked: string; frame: string; panel: string; sheet: string; text: string }
export const LOOK_KEYS = ['accent', 'picked', 'frame', 'panel', 'sheet', 'text'] as const;
export const LOOKS: Record<string, Look> = {
  Light: { accent: '#2743b5', picked: '#e08600', frame: '#e6ebf1', panel: '#ffffff', sheet: '#f7f9fb', text: '#18212c' },
  Dark: { accent: '#4561d8', picked: '#f0a63a', frame: '#161b22', panel: '#29313c', sheet: '#20262e', text: '#e7ebf1' },
  Blueprint: { accent: '#8cc8ff', picked: '#ffd166', frame: '#0c2447', panel: '#1a3c6e', sheet: '#12305a', text: '#eaf3ff' },
  Pine: { accent: '#1f6f54', picked: '#d9822b', frame: '#dfe8e3', panel: '#ffffff', sheet: '#f4f8f6', text: '#16261f' },
  Plum: { accent: '#d58bd8', picked: '#f2b84b', frame: '#1d1523', panel: '#35283f', sheet: '#281d30', text: '#f3eaf6' },
};
const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
export const mix = (a: string, b: string, t: number) => { const p = rgb(a), q = rgb(b); return '#' + p.map((c, i) => Math.round(c + (q[i] - c) * t).toString(16).padStart(2, '0')).join(''); };
const lum = (h: string) => { const [r, g, b] = rgb(h).map(c => { const v = c / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
export const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
const best = (on: string, a = '#ffffff', b = '#10151b') => contrast(a, on) >= contrast(b, on) ? a : b;
/** Moves a colour toward another until it can be seen on every background given. */
const seen = (c: string, toward: string, on: string[], min: number) => { for (let i = 0; i < 10 && on.some(o => contrast(c, o) < min); i++) c = mix(c, toward, .15); return c; };
export const isLook = (l: any): l is Look => !!l && LOOK_KEYS.every(k => /^#[0-9a-f]{6}$/i.test(l[k]));
/** Surfaces the text is hard to read on. */
export const hardToRead = (l: Look) => ([['frame', 'the frame'], ['panel', 'panels'], ['sheet', 'the drawing area']] as const).filter(([k]) => contrast(l.text, l[k]) < 4.5).map(([, n]) => n);
export function themeOf(l: Look) {
  const dark = lum(l.sheet) < .18, ink = contrast(l.text, l.sheet) >= 3 ? l.text : best(l.sheet), blue = seen(l.accent, l.text, [l.frame, l.panel], 4.5), line = seen(l.accent, ink, [l.sheet], 4.5), pick = mix(l.panel, l.picked, .3), g = (c: string, t: number) => mix(l.sheet, c, t);
  return { dark, css: { '--ink': l.text, '--soft': mix(l.text, l.panel, .3), '--line': mix(l.frame, l.text, .16), '--frame': l.frame, '--paper': l.panel, '--steel': mix(l.panel, l.text, .08), '--lift': l.sheet, '--ground': l.sheet, '--blue': blue, '--fill': l.accent, '--on': best(l.accent), '--deep': mix(l.accent, best(l.accent), .14), '--brass': l.picked, '--tint': mix(l.panel, l.accent, .26), '--tint2': mix(l.panel, l.accent, .12), '--pick': pick, '--box': mix(l.panel, l.text, .42) } as Record<string, string>,
    canvas: { ink, blue: line, brass: l.picked, hover: mix(l.picked, '#ffffff', .25), plane: g(l.accent, .7), ground: l.sheet, red: dark ? '#ff8f86' : '#c4302b', edge: dark ? mix(l.sheet, '#000000', .5) : mix(ink, l.sheet, .1), sketch: mix(line, ink, .3), planeLine: g(line, .5), name: mix(line, ink, .4), soft: g(ink, .55), card: l.panel, cardLine: mix(l.panel, l.text, .25), hot: pick, tip: ink, tipText: best(ink), area: line } };
}
