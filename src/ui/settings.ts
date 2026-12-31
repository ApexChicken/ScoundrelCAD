/** What the person prefers, kept in this browser. */
import { KEEP } from '../core/brand';
import type { Unit } from '../core/types';
import { prefs } from '../core/units';
import { isLook, LOOKS, themeOf, type Look } from './theme';
import { isKeySet, useSet, type KeySet } from './keys';
import { C } from './viewport';
export interface Settings { theme: 'system' | 'light' | 'dark' | 'custom'; /** the colours of the custom theme */ look: Look; /** themes saved by name */ looks: { name: string; look: Look }[]; /** the shortcut set in use: the id of a ready-made one or the name of one of theirs */ keys: string; keySets: KeySet[]; unit: Unit; decimals: number; wheel: 'in' | 'out'; speed: number; square: boolean; showCons: boolean; snap: boolean; start: 'home' | 'last'; planesOpen: boolean }
const DEFAULTS: Settings = { theme: 'system', look: LOOKS.Blueprint, looks: [], keys: 'standard', keySets: [], unit: 'mm', decimals: 3, wheel: 'in', speed: 1, square: true, showCons: false, snap: true, start: 'home', planesOpen: true };
const goodLooks = (l: unknown) => (Array.isArray(l) ? l : []).filter(x => typeof x?.name === 'string' && isLook(x.look)), goodSets = (l: unknown) => (Array.isArray(l) ? l : []).filter(isKeySet);
export const settings: Settings = { ...DEFAULTS };
try { const o = JSON.parse(localStorage.getItem(KEEP + '.settings') ?? '{}'); for (const k in DEFAULTS) if (typeof o[k] === typeof (DEFAULTS as any)[k]) (settings as any)[k] = o[k]; if (!isLook(settings.look)) settings.look = LOOKS.Blueprint; settings.looks = goodLooks(settings.looks); settings.keySets = goodSets(settings.keySets); } catch { /* start from the defaults */ }
useSet(settings.keys, settings.keySets);
export const saveSettings = (p: Partial<Settings>) => { Object.assign(settings, p); useSet(settings.keys, settings.keySets); prefs.decimals = settings.decimals; try { localStorage.setItem(KEEP + '.settings', JSON.stringify(settings)); } catch { /* this browser keeps nothing */ } };
prefs.decimals = settings.decimals;

/** Their own themes and shortcut sets, for a backup. */
export const mine = () => ({ looks: settings.looks, keySets: settings.keySets });
/** Adds the ones from a backup whose names aren't taken. */
export const addMine = (m: any) => { const add = <T extends { name: string }>(have: T[], more: T[]) => [...have, ...more.filter(x => !have.some(h => h.name === x.name))]; if (m) saveSettings({ looks: add(settings.looks, goodLooks(m.looks)), keySets: add(settings.keySets, goodSets(m.keySets)) }); };

type Palette = typeof C;
const LIGHT: Palette = { ...C };
const DARK: Palette = { ink: '#e6eaf0', blue: '#93a9ff', brass: '#f0a63a', hover: '#ffc56b', plane: '#7f9bd0', ground: '#20262e', red: '#ff8f86', edge: '#0f141a', sketch: '#9db1ea', planeLine: '#51617d', name: '#9fb2d8', soft: '#93a0b1', card: '#2d3541', cardLine: '#4b5767', hot: '#5a4520', tip: '#e6eaf0', tipText: '#1b2129', area: '#8ea4e6' };
const mq = matchMedia('(prefers-color-scheme: dark)');
export const isDark = () => settings.theme === 'custom' ? themeOf(settings.look).dark : settings.theme === 'dark' || (settings.theme === 'system' && mq.matches);
/** Puts the theme on the page and into the colours the drawing canvas uses. */
export function paint() {
  const e = document.documentElement, t = settings.theme === 'custom' ? themeOf(settings.look) : null; e.dataset.theme = isDark() ? 'dark' : 'light'; e.removeAttribute('style'); if (t) for (const k in t.css) e.style.setProperty(k, t.css[k]);
  Object.assign(C, t ? t.canvas : isDark() ? DARK : LIGHT);
}
export const onSystemTheme = (f: () => void) => mq.addEventListener('change', f);
