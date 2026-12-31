# Checkpoint notes

## Works (covered by tests)
Everything listed in the README. Unit tests cover the solver, sketch edits and kernel. Browser tests cover the main tools end to end, in both the hosted and one-file builds.

## Known limits
- "Use edge" copies an edge into the sketch as fixed geometry. It does not follow later changes to the part.
- Pictures are stored inside the project, shrunk to 2000 pixels at most. They show only while their sketch is visible.
- Changing a polygon's sides keeps its first sides, so constraints on removed sides go with them.
- Conics take tangent constraints only where they share an end point, and can't be extended or offset.
- Splines and ellipses can't take tangent constraints. Trimming one deletes the whole curve.
- Dimensions: no arc length yet, and a negative size does not flip direction.
- Only features that add or remove a shape can be repeated as features. Fillets, chamfers and shells need a whole-part pattern.
- Loft has no guide curves, and a circle-to-polygon loft gets one extra edge where the circle starts. Areas with holes can't be lofted.
- Holes have screw sizes but no modelled threads. The sizes are starting values; check them against your hardware.
- Browser version: projects live in one browser's storage, with no sync, and two tabs editing one project overwrite each other. Desktop: projects are files.
- Windows and Mac desktop builds were made on Linux and never run by an automated test.
- Assemblies have no mates. No drawings or text. STEP import reads solids only, without names or colours. Meshes stay faceted, 20,000 triangles at most. Browser tests run in Chrome only.

## One-time links
They need a hosted service, because only a server can refuse the second visit. A small design that keeps projects private:
1. The browser encrypts the project with a random key and uploads only the encrypted data.
2. The link holds the item's number and the key, with the key after `#` so the server never sees it.
3. On the first open the server hands over the data and deletes it. Unopened items expire after a week.

The server could then see upload times, sizes and network addresses, but not the designs. It needs an upload size limit and rate limits. `pack` and `unpack` in `src/core/share.ts` would stay as they are.

## Sensible next steps
1. Fix whatever feels wrong in real use. Base changes on what users ask for and on general CAD practice
2. Mates in assemblies, starting with one that puts two faces together
3. Names and colours from STEP files; drag handles for angles
4. "Use edge" that follows the part
5. Arc length dimensions, text in sketches

## Where to look
- New sketch tool: `TOOLS` in `src/ui/sketcher.ts`, its button in `src/ui/tools.ts`, its icon in `src/ui/icons.ts`
- New constraint: `ConType` in `src/core/types.ts`, its equations in `System.con` in `src/core/solver.ts`
- New feature: its type in `src/core/types.ts`, `step` in `src/kernel/kernel.ts`, `fieldsOf`, `PICKS` and `start` in `src/ui/app.ts`, its panel in `src/ui/panel.tsx`, its button and icon in `tools.ts` and `icons.ts`
- Equations: `src/core/units.ts`. Variables: `src/core/vars.ts` and `src/ui/sheet.tsx`
- Pages and addresses: `show`, `route` and `address` in `src/ui/app.ts`, then `src/ui/pages.tsx` (details, settings, help) and `src/ui/home.tsx`. Saved data: `src/ui/storage.ts`
- Pictures to trace: `src/ui/images.ts`, and the picture section of `app.ts`. Themes: `src/ui/theme.ts` makes every colour from six
- Shortcuts: `src/ui/keys.ts` has every action, the ready-made sets and the matching. `act` in `shell.tsx` runs them, and `src/ui/shortcuts.tsx` is the editor
- Tabs: `src/core/tabs.ts`. The open tab's contents are at the top of the document, so most code only ever sees one tab. Change every tab with `mapFeatures`
- Distances to the edge of an arc or circle: `Con.rim` in `types.ts`, `measureSigned` in `solver.ts`, `toRims` and `rimChoices` in `sketcher.ts`
- Parts from other projects: `src/core/bring.ts`
- Assemblies: `src/core/place.ts` (maths), the assembly section of `app.ts`, `src/ui/assembly.tsx` (panels) and `src/ui/mover.ts` (dragging). Part tabs are built one by one and placed in the page; the kernel only places them itself to measure and export. Mates would be a list beside `items` in `AssemblyTab`
- Drag handles: `src/ui/puller.ts`, one case per feature type
- Files from other programs: `src/core/incoming.ts` picks the reader, `src/core/mesh.ts` reads and writes meshes, `imported` and `meshed` in `kernel.ts` make solids, `addImport` in `app.ts` adds them. The text of the file is in `Doc.files` and goes to the worker once
- Desktop: `desktop/main.mjs` (window, files opened from outside), `store.mjs` (projects as files), `src/ui/disk.ts` (the page's side). Names: `brand.json`
- Motto: `src/core/motto.ts`
- Sharing: `src/core/share.ts`, `src/ui/files.ts`. View-only guards: `locked` in `app.ts`, `edits` on menu items
- Theme colours: `style.css` for the page, `src/ui/settings.ts` for the canvas
- Kernel gotcha: this Open CASCADE build has no shape hash maps, so lookups go by midpoint plus `IsSame`. It ignores `wasmBinary`; use `instantiateWasm`. `GCPnts_TangentialDeflection` needs its eight-argument form.
