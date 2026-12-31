/** The shortcuts page: the list of keys is also where they are changed. */
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { ACTIONS, actionName, chord, clashes, keysNow, READY, refused, show, type KeyMap } from './keys';
import type { App } from './app';
import { settings } from './settings';

const free = (n: string, taken: string[]) => { let k = n, i = 2; while (taken.includes(k) || READY.some(r => r.id === k)) k = `${n} ${i++}`; return k; };
export function KeyChoice({ app }: { app: App }) {
  return <select aria-label="Shortcut set" value={settings.keys} onChange={e => app.prefer({ keys: (e.target as HTMLSelectElement).value })}><optgroup label="Ready-made">{READY.map(r => <option value={r.id}>{r.name}</option>)}</optgroup>{settings.keySets.length > 0 && <optgroup label="Yours">{settings.keySets.map(s => <option value={s.name}>{s.name}</option>)}</optgroup>}</select>;
}
export function Shortcuts({ app }: { app: App }) {
  const [rec, setRec] = useState<string | null>(null), [got, setGot] = useState(''), [said, setSaid] = useState<{ t: string; undo?: () => void } | null>(null), m = keysNow(), own = settings.keySets.find(s => s.name === settings.keys), ready = READY.find(r => r.id === settings.keys);
  /** Changes keys in their own set. A ready-made set is copied first and stays as it was. */
  const put = (keys: KeyMap) => {
    const s = settings, all = s.keySets, cur = all.find(x => x.name === s.keys); if (cur) { app.prefer({ keySets: all.map(x => x === cur ? { ...x, keys } : x) }); return ''; }
    const name = free('My shortcuts', all.map(x => x.name)); app.prefer({ keySets: [...all, { name, keys }], keys: name }); return `Saved as a new set, ${name}. `;
  };
  const assign = (id: string, key: string) => {
    const before = { keys: settings.keys, keySets: settings.keySets }, cur = keysNow(), lost = clashes(cur, id, key), next = { ...cur, [id]: key }; for (const l of lost) next[l] = ''; const made = put(next);
    setSaid({ t: `${made}${actionName(id)} is now ${key ? show(key) : 'without a shortcut'}.${lost.length ? ` ${lost.map(actionName).join(' and ')} used it before and now ${lost.length > 1 ? 'have' : 'has'} none.` : ''}`, undo: () => { app.prefer(before); setSaid(null); } });
  };
  const keep = useRef(assign); keep.current = assign;
  useLayoutEffect(() => {
    if (!rec) return; let keys = '', timer = 0; const stop = () => { clearTimeout(timer); setRec(null); setGot(''); };
    const f = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && !keys) { stop(); return; } e.preventDefault(); e.stopPropagation(); if (e.key === 'Escape') { stop(); return; }
      if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey) { stop(); keep.current(rec, ''); return; }
      const k = chord(e); if (!k || e.repeat) return; const no = refused(k); if (no) { setSaid({ t: `${show(k)} ${no}. Pick another key.` }); stop(); return; }
      keys = keys ? `${keys} ${k}` : k; setGot(keys); clearTimeout(timer); const end = () => { stop(); keep.current(rec, keys); }; if (keys.split(' ').length === 3) end(); else timer = setTimeout(end, 900) as unknown as number;
    }, away = (e: Event) => { if (!(e.target as HTMLElement).closest?.('.key.rec')) stop(); };
    addEventListener('keydown', f, true); addEventListener('pointerdown', away, true); return () => { clearTimeout(timer); removeEventListener('keydown', f, true); removeEventListener('pointerdown', away, true); };
  }, [rec]);
  const rename = (v: string) => { const name = v.trim(); if (!own || !name || name === own.name) return; const n = free(name, settings.keySets.filter(s => s !== own).map(s => s.name)); app.prefer({ keySets: settings.keySets.map(s => s === own ? { ...s, name: n } : s), keys: n }); setSaid(null); };
  const copy = () => { const name = free(own ? `${own.name} copy` : 'My shortcuts', settings.keySets.map(s => s.name)); app.prefer({ keySets: [...settings.keySets, { name, keys: { ...m } }], keys: name }); setSaid({ t: `Saved a copy as ${name}.` }); };
  const drop = () => { const before = { keys: settings.keys, keySets: settings.keySets }; app.prefer({ keySets: settings.keySets.filter(s => s !== own), keys: 'standard' }); setSaid({ t: `${own!.name} deleted. The standard set is in use.`, undo: () => { app.prefer(before); setSaid(null); } }); };
  return <><div class="keybar"><label onChange={() => setSaid(null)}>Shortcut set <KeyChoice app={app} /></label>{own && <label>Name <input class="find" aria-label="Set name" key={own.name} defaultValue={own.name} maxLength={40} onChange={e => rename((e.target as HTMLInputElement).value)} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLElement).blur(); }} /></label>}<button type="button" class="plain" onClick={copy}>Make a copy</button>{own && <button type="button" class="lnk" onClick={drop}>Delete set</button>}</div>
    <p class="keynote">Click a key to change it, then press the new one, or two or three in a row. Backspace leaves it empty, Esc cancels.{ready && ' Ready-made sets stay as they are, so your changes go into a set of your own.'}{ready?.note && <><br />{ready.note} Tools it doesn’t list keep the standard keys where those are free.</>}</p>
    <p class="said" role="status">{said && <>{said.t} {said.undo && <button type="button" class="lnk" onClick={said.undo}>Undo</button>}</>}</p>
    <div class="keys edit">{[...new Set(ACTIONS.map(a => a.group))].map(g => <section key={g}><h2>{g}</h2><dl>{ACTIONS.filter((a, i) => a.group === g && ACTIONS.findIndex(b => b.id === a.id) === i).map(a => <div key={a.id}><dt><button type="button" class={`key ${rec === a.id ? 'rec' : m[a.id] ? '' : 'empty'}`} aria-label={`Shortcut for ${a.name}: ${show(m[a.id]) || 'none'}`} onClick={() => { setSaid(null); setGot(''); setRec(a.id); }}>{rec === a.id ? got ? `${show(got)}…` : 'Press keys' : show(m[a.id]) || 'Add'}</button></dt><dd>{a.name}</dd></div>)}</dl></section>)}</div></>;
}
