# Scoundrel advanced documentation

For installing Scoundrel and a first tutorial, see the [README](../README.md).

- [Sketching in depth](#sketching-in-depth)
- [Variables and equations](#variables-and-equations)
- [Working with features](#working-with-features)
- [Tabs and assemblies](#tabs-and-assemblies)
- [Sharing and privacy](#sharing-and-privacy)
- [Files and backups](#files-and-backups)
- [Hosting](#hosting)
- [Architecture](#architecture)
- [Developer guide](#developer-guide)
- [Known limits](#known-limits)
- [Default shortcuts](#default-shortcuts)

## Sketching in depth

### Constraints and degrees of freedom

Blue geometry can still move. Black geometry is fixed by its constraints and dimensions. When everything is black, the panel says **Fully defined**.

Snapping adds constraints as you draw. Hold `Shift` to turn it off for a moment, or change the default in Settings. Tick **Show constraints** in the sketch panel to see what has been applied.

### Units

Each project has its own units. Change them beside **Share** or in **File > Project units**. The shape stays the same: sizes you already typed keep the unit they were typed in, so `25` becomes `25 mm`. New plain numbers use the new unit, and you can always write one out, such as `5 mm` in a project in inches. **Settings** has the unit that new projects start with.

### Dimensions

Press `D`, click one or two things, click to place the size, and type it. What you pick decides what you get:

| You pick | You get |
| --- | --- |
| A line | Its length, or its horizontal or vertical extent, depending on where you place it |
| Two points | The horizontal, vertical or direct distance, depending on where you place it |
| A circle | Its diameter |
| An arc | Its radius |
| An arc and a line, point or other arc | The distance to the edge of the arc |
| Two lines that aren't parallel | The angle between them |
| Something and a construction line, placed on the far side of the line | A diameter across that centre line |

An arc is measured from its edge when you click the arc itself, so an arc over a line gives the height of the arc. Click its centre point to measure from the centre. If the arc doesn't reach the side you measure toward, its centre is used. Full circles are measured from their centre, as is usual for holes.

To change this for a distance you already placed, right-click it and choose **Measure to the centre**, **the near edge** or **the far edge**. Nothing moves. Dimensions from older projects keep the meaning they had.

Double-click a dimension to edit it. Right-click and choose **Only show the size** to make it a reference that measures without controlling anything.

### Tracing a picture

Choose **Picture to trace** in the sketch toolbar, drop an image on the view, or paste one. **Set size from a known distance** scales it from two points you know the spacing of. Pictures are stored inside the project, shrunk to 2000 pixels at most.

## Variables and equations

Press `V` outside a sketch to open the variables table. A variable is a length, an angle or a plain number, and can use other variables. Any size box takes an equation:

| You type | Meaning |
| --- | --- |
| `25` | 25 in the project's unit |
| `1/2 in` | Half an inch |
| `#width/2 + 3 mm` | Half of `width`, plus 3 mm |
| `width/2` | The same as `#width/2`. The `#` is optional |
| `sqrt(#a^2 + #b^2)` | The diagonal of `a` and `b` |
| `atan(1/2)` | An angle, for angle boxes |

**Units:** `mm`, `cm`, `m`, `in` (or `"`), `ft` (or `'`), `yd`, `deg` (or `°`), `rad`.

**Functions:** `sqrt`, `abs`, `min`, `max`, `mod`, `round`, `floor`, `ceil`, `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2`, `exp`, `ln`, `log` (base 10), and the constant `pi`.

Units are checked. `#width * #height` is an area, so a length box refuses it. `round`, `floor` and `ceil` work in the project's unit, so `round(#width)` gives whole inches in an inch project. Changing the project's unit keeps every real size the same.

### Spreadsheets

You can paste rows from a spreadsheet into the table, or import a CSV file. Columns are name, value and note, or name, value, type and note:

```csv
name,value,type,note
width,80,length,Overall width
wall,2.4,length,Two passes of a 1.2 mm nozzle
tilt,15 deg,angle,
count,6,number,
```

A row with the name of an existing variable updates it.

## Working with features

- **Edit:** double-click a feature in the list.
- **Reorder:** drag it up or down.
- **Roll back:** drag the bar under the list upwards to see and edit the model as it was at that step.
- **Suppress:** right-click to switch a feature off without deleting it.
- **Repeat:** `Shift+Enter` accepts a feature and starts another of the same kind.
- **Find a problem:** a feature that can't be built gets a warning icon. Point at it to read why. Later features still run where they can.

A pattern or mirror can repeat a **whole part** or chosen **features**. Only features that add or remove a shape can be repeated as features. To repeat a fillet, chamfer or shell, use the whole part.

### Pulling sizes in the view

While a feature is open, arrows show the sizes you can pull: extrude depth, plane offset, pattern spacing, the X, Y and Z of a transform, fillet radius, chamfer distance and shell thickness. Sizes move in round steps that get finer as you zoom in. Hold `Shift` for any size. Pulling an extrude or offset past zero turns it round.

A size with an equation has no arrow, so that pulling can't replace the equation.

### Bringing in files from other programs

Use **File > Import**, the **Import** tool at the end of the toolbar, or drop a file on the view. **File > Open file** opens one as a new project. The parts have no history of their own, but every tool works on them.

| File | What you get |
| --- | --- |
| STEP | Exact solids, with real curves, at their real size. The best choice when there is one |
| 3MF | A mesh, at its real size, with part names |
| OBJ | A mesh, with part names. The file doesn't say which unit it uses, so Scoundrel asks |
| STL | A mesh. The file doesn't say which unit it uses, so Scoundrel asks |

**What a mesh can and can't do.** A mesh is made only of flat triangles. Scoundrel joins the triangles of each flat area into one face, so you can sketch on it, measure it and cut into it. A round hole or cylinder stays a ring of narrow flat faces. It has no centre or radius to use, and fillets on it often fail.

Meshes need to be closed. Pieces with gaps are left out, and Scoundrel says so. The limit is 20,000 triangles, because larger ones make every later step slow. Most mesh programs can repair and simplify a file. A mesh with 10,000 triangles takes several seconds to come in.

Double-click the import in the feature list to change its unit or swap in a newer version of the file. Later features find their faces again when the new file lists them in the same order. The file is stored in the project, so big files make big projects and long share links. The limits are 40 MB and 500 parts. Colours and loose surfaces are not read, nor are part names in STEP files.

## Tabs and assemblies

A project can have several tabs along the bottom. Press **+** to add a part tab or an assembly. Double-click a tab to rename it, drag it to reorder, and right-click to duplicate or delete it. Every tab has its own features and parts, and variables are shared by the whole project.

An assembly places parts from the part tabs. **Insert parts** lists everything the part tabs make. When you change a part in its tab, every copy in every assembly follows.

**Other projects** at the bottom of that list holds parts from your other projects in this browser. Inserting one copies its tab into this project, with the features, variables and imported files it needs. It is a copy: later changes to the original don't follow, and you can edit the copy freely. If you insert from the same project again, the copy is reused unless one side has changed. A variable whose name is already taken gets a number added, such as `#width_2`.

| To | Do this |
| --- | --- |
| Move a part freely | Drag it. It moves in the plane of the screen |
| Slide it along one axis | Click it, then drag an arrow |
| Turn it | Click it, then drag an arc. It turns about its middle, in steps of 5° |
| Move without round steps | Hold `Shift` while dragging an arrow or arc |
| Place it exactly | Type its position and angles, or a distance to move by. Equations and variables work, but the result is stored as a plain number |
| Keep it from moving | **Fix in place** |
| Move several together | Pick them all, then drag one |

There are no mates yet, so parts can overlap and don't follow each other. Export saves the whole assembly as one STEP or STL file.

## Sharing and privacy

Scoundrel has no accounts, analytics or server of its own, and makes no network requests beyond loading its own files.

| | Share link | View-only page |
| --- | --- | --- |
| Available when | Scoundrel runs from a website | You use the desktop app or the one-file `Scoundrel.html` |
| What it is | An address with the project compressed into it | One HTML file, about 11 MB, with the project and Scoundrel inside |
| Pictures for tracing | Left out | Included |
| Works offline | No | Yes |

The project sits after the `#` in the link. Browsers don't send that part to the web server. Three things to know:

- Anyone who has the link can open the project, any number of times.
- A link can't be taken back, because there is nothing on a server to delete.
- Big projects make long links. Above about 8,000 characters Scoundrel warns you, because some apps cut long links.

People you share with can look around, measure and make their own copy. Your project doesn't change.

## Files and backups

| Format | Direction | Use |
| --- | --- | --- |
| `.scoundrel` | Save and open | Keeps every feature editable |
| STEP | Import and export | Exact solids for other CAD apps and machining |
| 3MF | Import and export | Triangles for 3D printing, with names, colours and the unit |
| STL | Import and export | Triangles for 3D printing, in millimetres |
| OBJ | Import and export | Triangles for 3D art programs, in millimetres with Z up |
| DXF | Export | A sketch for laser cutting or drafting |
| Backup (`.json`) | Save and restore | Every project and folder at once |

### In the desktop app

Each project is one file in your projects folder, which is `Scoundrel` in your documents until you choose another at the bottom of the home page. Folders on the home page are folders on disk. Every change is written straight away, to a temporary file first, so a crash can't leave half a project.

- **Trash** is a hidden folder called `.trash` inside the projects folder.
- **Files elsewhere** open with a double-click, are edited where they are, and are listed on the home page too.
- **Synced folders** work. If another computer changes a project while you have it open, both versions are kept, and Scoundrel tells you.
- **Files from before version 0.9**, when the app was called Tenon, end in `.tenon`. They open as before and keep their ending.

### In the browser version

Projects live in one browser on one computer, in IndexedDB. They don't sync. Two tabs editing the same project overwrite each other. Restoring a backup never overwrites: a project that differs from the one you have comes in as a copy.

Projects opened from a website and from `Scoundrel.html` are stored separately. Use a backup to move them across.

**If you used the app when it was called Tenon:** in Chrome, open `Scoundrel.html` and your projects are there. Some browsers, Firefox among them, keep separate storage for each file on your computer. There, open the old `Tenon.html`, choose **Save a backup**, and open that backup in Scoundrel. Keep the old file until you see your projects in the new one.

### The `.scoundrel` format

A `.scoundrel` file is plain JSON, so it works well with version control and scripts. This one is a 40 × 20 × 10 mm block:

```json
{
  "format": "scoundrel",
  "version": 2,
  "id": "example",
  "name": "Block",
  "unit": "mm",
  "variables": [
    { "id": "v1", "name": "height", "expr": "10", "kind": "length" }
  ],
  "features": [
    {
      "id": "s1", "name": "Sketch 1", "type": "sketch",
      "plane": { "kind": "plane", "id": "top" },
      "data": {
        "pts": { "a": [0, 0], "b": [40, 0], "c": [40, 20], "d": [0, 20] },
        "ents": [
          { "id": "l1", "type": "line", "p": ["a", "b"] },
          { "id": "l2", "type": "line", "p": ["b", "c"] },
          { "id": "l3", "type": "line", "p": ["c", "d"] },
          { "id": "l4", "type": "line", "p": ["d", "a"] }
        ],
        "cons": []
      }
    },
    {
      "id": "e1", "name": "Extrude 1", "type": "extrude",
      "profiles": [{ "sketch": "s1" }],
      "op": "new", "end": "blind", "depth": "#height"
    }
  ]
}
```

Sketch coordinates are always in millimetres, whatever `unit` says. Sizes such as `depth` are text, exactly as typed, and use `unit` when they have none of their own. A project with tabs has `"version": 3`, a `tabs` list and the id of the open `tab`. The open tab's features stay at the top, as above, and the other tabs keep theirs in the list. An assembly has `items`, each with the tab and part it comes from, a position `at` in millimetres and a `turn` as a quaternion `[x, y, z, w]`. Older files still open, and are only changed when you add a tab.

The full definition is in [`src/core/types.ts`](../src/core/types.ts).

## Hosting

`npm run build` writes static files to `dist/`. Paths are relative, so it works at the root of a domain or in any folder. You can also upload `Scoundrel.html` by itself.

Things that matter on any server:

- Serve `.wasm` files as `application/wasm`, and compress them. The geometry engine is 23 MB, or about 8 MB with gzip.
- Files in `assets/` have a hash in their name and can be cached for good. Don't cache `index.html` for long.
- Use HTTPS if anyone other than you will use it.
- Browser storage belongs to the address. If you move Scoundrel to a new domain, save a backup first and restore it there.
- Nobody signs in and nothing is stored on the server, so each visitor sees only their own projects.

If you change Scoundrel and host your version, your visitors receive a copy of it. The GPL then asks you to offer them your source code. A link to your repository does that.

### GitHub Pages

In your repository, open **Settings > Pages** and set the source to **GitHub Actions**. Then add `.github/workflows/pages.yml`:

```yaml
name: Deploy to GitHub Pages
on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: true

jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm test
      - run: npm run build
      - uses: actions/configure-pages@v6
      - uses: actions/upload-pages-artifact@v5
        with:
          path: dist
      - id: deployment
        uses: actions/deploy-pages@v5
```

Your copy will be at `https://ApexChicken.github.io/ScoundrelCAD/`.

### nginx

Save this as `scoundrel.conf` in nginx's `conf.d` folder, and put the contents of `dist/` in `/usr/share/nginx/html`:

```nginx
server {
    listen 80;
    root /usr/share/nginx/html;

    gzip on;
    gzip_types application/wasm text/javascript application/javascript text/css;

    # These file names change whenever their contents do
    location ~ /assets/ {
        add_header Cache-Control "public, max-age=31536000, immutable";
    }

    location / {
        add_header Cache-Control "no-cache";
        add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' data: blob:; worker-src 'self' blob:";
    }
}
```

The security policy is optional. It stops the page from contacting any other site. It suits the `dist/` build, not `Scoundrel.html`, which keeps its scripts inside the page.

### Docker

With `scoundrel.conf` from above in the repository, add this `Dockerfile`:

```dockerfile
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:alpine
RUN rm /etc/nginx/conf.d/default.conf
COPY scoundrel.conf /etc/nginx/conf.d/scoundrel.conf
COPY --from=build /app/dist /usr/share/nginx/html
```

Add a `.dockerignore` with `node_modules` and `dist` in it, then:

```sh
docker build -t scoundrel .
docker run -d -p 8080:80 scoundrel
```

Scoundrel is now at `http://localhost:8080`.

## Architecture

| Folder | Role |
| --- | --- |
| `src/core` | Document model, constraint solver, sketch operations, units, variables, sharing. No interface code |
| `src/kernel` | Turns features into solids with Open CASCADE, in a web worker |
| `src/ui` | The 3D view, sketch mode, panels, pages, keyboard and storage |
| `desktop` | The desktop app: the window, project files and packing |

### From a click to a solid

```mermaid
sequenceDiagram
    participant U as Interface (src/ui)
    participant S as Solver (src/core)
    participant W as Worker (src/kernel)
    U->>S: Sketch with a new constraint
    S-->>U: Solved points, and what can still move
    U->>U: Save the project to browser storage
    U->>W: The whole project
    W->>W: Reuse unchanged steps, rebuild the rest
    W-->>U: Triangles, edges, names and errors
```

Only the newest project matters to the worker. If you change something during a rebuild, projects waiting in between are skipped.

### Constraint solver

`src/core/solver.ts` turns each constraint into equations that must equal zero, then solves them with Newton's method. Each step takes the smallest movement that satisfies the equations, so geometry stays close to where you put it. While you drag, the held point is expensive to move, so everything else follows it.

Unrelated parts of a sketch are solved separately. The same equations show which points can still move, and whether a new constraint would be redundant or in conflict.

### Names for faces and edges

Fillets, sketches on faces and similar features need to find "the same" face after the model is rebuilt. Scoundrel names each face after the feature and sketch curve that made it, and carries the names through later operations using Open CASCADE's own history. An edge is known by the faces beside it. Each reference also stores a point, which settles ties.

If you delete the curve that made a face, features that used the face have to be pointed at another one.

### Builds

| Command | Result | Geometry engine |
| --- | --- | --- |
| `npm run build` | `dist/`, for hosting | A separate `.wasm` file |
| `npm run build:single` | `Scoundrel.html` | Compressed inside the page, because browsers don't load other files from a `file://` page |

### The desktop app

The desktop app shows the same `dist/` files in an Electron window. The page can't reach the network or the computer. It can only ask `desktop/main.mjs` for the short list of things in `actions`, and `desktop/store.mjs` does the reading and writing.

```sh
npm ci
npm run build && npm run build:single
cd desktop
npm ci
npm start          # try it
npm run pack       # make the installer for this system, in desktop/out
```

Build each system's version on that system. The Mac app is signed "ad hoc", which lets it run but doesn't identify you as its maker. To sign with a certificate, change `identity` in `desktop/builder.config.cjs` for Mac, or see electron-builder's guide for Windows.

The app's name, id and file ending are in `brand.json`. If you publish your own version, change them there and replace `desktop/icons`. Leave `KEEP` in `src/core/brand.ts` as it is, or people lose sight of projects in their browser.

## Developer guide

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with live reload |
| `npm test` | Unit tests for the solver, sketch operations and geometry |
| `npm run build` | Checks types and builds `dist/` |
| `npm run build:single` | Builds the one-file `Scoundrel.html` |
| `npm run e2e` | Drives the built app with a real mouse and keyboard. Run `npm run build` first |
| `node test/desktop.mjs` | Drives the desktop app the same way, on Linux. Run `node desktop/prepare.mjs` first. Set `APP` to test an installed copy |

The browser tests look for Chrome at `/usr/bin/google-chrome`. Set `CHROME` to use another path. Set `PAGE` to a `file://` address to test `Scoundrel.html` instead of `dist/`.

The running app is available as `window.cad` in the browser console, which helps with debugging.

### Where to add things

| To add | Change |
| --- | --- |
| A sketch tool | `TOOLS` in `src/ui/sketcher.ts`, its button in `src/ui/tools.ts`, its icon in `src/ui/icons.ts` |
| A constraint | `ConType` in `src/core/types.ts`, its equations in `System.con` in `src/core/solver.ts` |
| A feature | Its type in `src/core/types.ts`, `step` in `src/kernel/kernel.ts`, `fieldsOf`, `PICKS` and `start` in `src/ui/app.ts`, its panel in `src/ui/panel.tsx`, and its button and icon |
| A file format | `src/core/mesh.ts` for reading and writing, `KINDS` in `src/core/incoming.ts`, and `exportAs` in `src/ui/app.ts` |
| An equation function | `src/core/units.ts` |
| A screw size | `src/core/holes.ts` |
| A theme | `LOOKS` in `src/ui/theme.ts`. Six colours make a whole theme |
| A shortcut | `ACTIONS` in `src/ui/keys.ts`, and `act` in `src/ui/shell.tsx` for what it does. Toolbar tools take theirs from `src/ui/tools.ts`. Ready-made sets are in `READY` |

### Notes on Open CASCADE

- This build has no shape hash maps, so lookups go by midpoint and then `IsSame`.
- It ignores the `wasmBinary` option. Use `instantiateWasm`.
- `GCPnts_TangentialDeflection` needs its eight-argument form.

## Known limits

- Assemblies have no mates and no check for overlaps. There are no drawings or sketch text.
- STEP import reads solids only, without names or colours.
- Imported meshes stay faceted, must be closed, and are limited to 20,000 triangles.
- **Use edge** copies an edge as fixed geometry. It doesn't follow later changes to the part.
- Splines and ellipses can't take tangent constraints, and trimming one deletes the whole curve.
- Conics take tangent constraints only where they share an end point, and can't be extended or offset.
- Dimensions can't measure arc length, and a negative size doesn't flip direction.
- Lofts have no guide curves, and areas with holes can't be lofted.
- Holes have screw sizes but no modelled threads. Check the sizes against your hardware.
- The automated tests run in Chrome only. Brave and Firefox have been tried by hand, and Safari is untested. The desktop app runs its automated tests on Linux. It has been tried by hand on Windows and on a Mac with an Intel chip, and not yet on one with an M-series chip.

## Default shortcuts

This is the standard set. Press `Shift+/` in the app to see the one you are using and to change it.

### Changing shortcuts

Click a key on the shortcuts page and press the new one, or two or three keys in a row for a sequence such as `G` then `L`. `Backspace` leaves an action without a key, and `Esc` cancels. If another action already used that key, Scoundrel says which one and offers **Undo**.

The ready-made sets never change. Your first edit makes a copy of the set in use, which you can rename, copy or delete. Your sets are kept in this browser and are included in **Save a backup**.

| Ready-made set | Where its keys come from |
| --- | --- |
| Standard, like Onshape | The tables below |
| Like Fusion | [Autodesk's shortcut list](https://www.autodesk.com/shortcuts/fusion-360). `Home` for fit is Scoundrel's choice |
| Like SOLIDWORKS | A [published list of its defaults](https://www.solidsolutions.co.uk/Uploaded/Documents/Webcast-Docs/solidworks%20Keyboard%20Shortcuts%20-%202018.pdf) from 2018. Some browsers keep `Ctrl` with a number for switching tabs |
| Like FreeCAD | The command definitions in [FreeCAD's source](https://github.com/FreeCAD/FreeCAD) |

These sets cover the tools both programs have. Everything else keeps its standard key, or `Shift` with that key, where it is still free. Otherwise it has none.

`Enter`, `Esc`, `Delete`, the arrow keys, `Ctrl+A`, `Ctrl+S`, `Ctrl+V`, `Ctrl+Y` and `Ctrl+Z` always do the same job.

### Mouse

| Action | What it does |
| --- | --- |
| Right-drag | Rotate |
| `Alt` + right-drag | Rotate, staying level |
| Middle-drag, or `Ctrl` + right-drag | Pan |
| Scroll up | Zoom in at the pointer |
| Click | Select. Click again to deselect |
| Drag right | Select what is fully inside |
| Drag left | Select what it touches |
| Right-click | Menu, or finish the current tool |

### Editing

| Key | What it does |
| --- | --- |
| `S` | Shortcut bar at the pointer |
| `Enter` | Accept |
| `Shift+Enter` | Accept and start the same feature again |
| `Esc` | Cancel or step back |
| `Space` | Clear selection |
| `Delete` | Delete |
| `Ctrl+Z`, `Ctrl+Y` | Undo, redo |
| `A` | Flip direction in a feature |
| `Shift` | Hold while drawing to turn snapping off |
| `Shift+/` | The shortcuts page |

### View

| Key | What it does |
| --- | --- |
| `F` | Fit to window |
| `N` | Look straight at the sketch or selected face; again to flip |
| `Shift+1` to `Shift+6` | Front, back, left, right, top, bottom |
| `Shift+7` | Isometric |
| `Arrows` | Turn 15° (Shift 90°, Ctrl 5°) |
| `Ctrl+Shift+Arrows` | Pan |
| `Z`, `Shift+Z` | Zoom out, zoom in |
| `V` | Variables table (outside sketches) |
| `[` | Measure |
| `P` | Show or hide all planes |
| `Shift+H` | Show or hide sketches |
| `I` | Isolate the selected part, or show all again |
| `Y`, `Shift+Y` | Hide the part under the pointer, show all |

### Home page

| Key | What it does |
| --- | --- |
| `N` | New project |

### Part tools

| Key | What it does |
| --- | --- |
| `Shift+S` | Sketch |
| `Shift+E` | Extrude |
| `Shift+W` | Revolve |
| `Shift+F` | Fillet |

### Sketch tools

| Key | What it does |
| --- | --- |
| `L` | Line |
| `G` | Corner rectangle |
| `R` | Centre rectangle |
| `C` | Centre circle |
| `Shift+S` | Point |
| `A` | 3-point arc |
| `Shift+A` | Tangent arc |
| `Q` | Construction |
| `D` | Dimension |
| `Shift+F` | Sketch fillet |
| `M` | Trim |
| `X` | Extend |
| `O` | Offset |
| `U` | Use edge |
| `I` | Coincident |
| `H` | Horizontal |
| `V` | Vertical |
| `B` | Parallel |
| `Shift+L` | Perpendicular |
| `T` | Tangent |
| `E` | Equal |
| `Shift+O` | Concentric |
| `Shift+M` | Midpoint |
| `Shift+Q` | Symmetric |
| `Shift+J` | Fix |
