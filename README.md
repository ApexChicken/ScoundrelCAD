# Scoundrel

*Make something new, make something wonderful.*

> [!WARNING]
> **This is a vibe-coded project.** An AI wrote nearly all of the code, directed by a person. Read [what that means for you](#built-with-ai) before you pay to have a part made.

Scoundrel is a free, open source parametric CAD app for Windows, Mac and Linux, with a lightweight version that runs in your browser. Draw a sketch, give it dimensions, turn it into a solid part, and change any size later. The mouse controls and shortcuts will feel familiar if you have used Onshape. There is no account and no server: your projects stay on your computer, and what you design is yours, including to sell.

![Scoundrel showing a bearing block with a shaft, its feature list on the left](docs/images/overview.png)

**[Install](#installation)** · **[Self-host](#self-host)** · **[Tutorial](#tutorial-a-bearing-block)** · **[How it works](#how-it-works)** · **[Built with AI](#built-with-ai)** · **[Advanced documentation](docs/ADVANCED.md)**

> [!NOTE]
> Scoundrel is young. It models parts and places them in assemblies by hand, but has no mates or drawings yet. See [known limits](docs/ADVANCED.md#known-limits).

## Installation

There are two versions with the same tools. Both work offline, and projects move freely between them.

| | Desktop app | Browser version |
| --- | --- | --- |
| **What it is** | A program with its own window and icon | One HTML file, about 11 MB |
| **Projects** | Ordinary files in a folder you choose | Kept in your browser's storage |
| **Good for** | Everyday use | Trying it out, or a computer where you can't install things |

### Desktop app

Download the file for your computer from the [latest release](https://github.com/ApexChicken/ScoundrelCAD/releases/latest).

| System | File to download | To install |
| --- | --- | --- |
| Windows 10 or 11 | `Scoundrel-…-win-x64.exe` | Open it and follow the steps |
| Mac with an M-series chip, macOS 13 or later | `Scoundrel-…-mac-arm64.zip` | Unzip it and drag Scoundrel to Applications |
| Mac with an Intel chip, macOS 13 or later | `Scoundrel-…-mac-x64.zip` | Unzip it and drag Scoundrel to Applications |
| Ubuntu, Debian, Mint | `Scoundrel-…-linux-amd64.deb` | Open it, or run `sudo apt install ./Scoundrel-…-linux-amd64.deb` |
| Other Linux | `Scoundrel-…-linux-x86_64.AppImage` | Allow it to run as a program, then open it |

> [!NOTE]
> Your computer may say this app is from an unverified developer. That's because it isn't signed with a paid certificate, not because a problem was found. The source code is all here for you to check, and your projects stay on your computer. Only download it from this page.

**On Windows**, if you see "Windows protected your PC", choose **More info**, then **Run anyway**. If Smart App Control is on, Windows 11 blocks unsigned apps and offers no way around it for a single app. Use the browser version there.

**On a Mac**, open Scoundrel once and close the warning. Then go to **System Settings > Privacy & Security**, scroll down and choose **Open Anyway**. You only need to do this once. [Apple's guide](https://support.apple.com/en-au/102445) shows the steps.

**On Linux**, prefer the `.deb` where you can. On recent Ubuntu versions the AppImage may refuse to start, because the system limits the sandbox it uses.

Projects are saved as you work, as files in a `Scoundrel` folder inside your documents. You can move, copy and back them up like any other file, and open one by double-clicking it.

### Browser version

1. Download `Scoundrel.html` from the same page.
2. Open it in your browser.

> [!IMPORTANT]
> This version saves projects in your browser's storage. Clearing the site's data deletes them, so use **Save a backup** on the home page now and then.

To move to the desktop app, choose **Save a backup** in the browser version, then **Open a file** in the desktop app and pick the backup. Your folders come along.

### Run it from source

You need [Node.js](https://nodejs.org) 22 or later.

```sh
git clone https://github.com/ApexChicken/ScoundrelCAD.git
cd ScoundrelCAD
npm install
npm run dev
```

Open the address it prints. To build `Scoundrel.html` yourself, run `npm run build:single`. For the desktop app, see [building it](docs/ADVANCED.md#the-desktop-app).

### What it has been tested on

| Where | Status |
| --- | --- |
| Chrome | Works, and runs the automated tests |
| Brave, Firefox | Work, tried by hand |
| Safari | Not tested yet |
| Desktop app on Linux | Runs the automated tests on Ubuntu 24.04 |
| Desktop app on Windows | Works, tried by hand |
| Desktop app on a Mac with an Intel chip | Works, tried by hand |
| Desktop app on a Mac with an M-series chip | Built, not tested yet |

Use a desktop computer with a mouse. The app needs WebGL, so turn on hardware acceleration if the drawing area doesn't appear.

## Self-host

Scoundrel builds to plain static files. Any web server can host it, in any folder, with no database or backend.

```sh
npm ci
npm run build
```

Upload the contents of `dist/`. That is the whole deployment.

Hosting it also turns on **share links**. The project is packed into the link itself, so the server never receives it.

There are ready-made setups for [GitHub Pages](docs/ADVANCED.md#github-pages), [nginx](docs/ADVANCED.md#nginx) and [Docker](docs/ADVANCED.md#docker). Turn on compression for `.wasm` files if you can: it cuts the first visit from about 24 MB to about 9 MB.

## Features

| | |
| --- | --- |
| **Sketch** | Lines, rectangles, circles, ellipses, arcs, polygons, slots, splines, conics, construction geometry, trim, extend, fillet, offset, mirror and patterns |
| **Constrain** | Eleven constraints, plus one dimension tool for lengths, distances, angles, radii and diameters |
| **Model** | Extrude, revolve, sweep, loft, hole, fillet, chamfer, draft, shell, mirror, patterns, combine, split and transform |
| **Parametric** | Arrows in the view to pull depths, distances and radii, named variables and equations in any size box, with CSV import and export |
| **Units** | Millimetres, centimetres, metres, inches or feet, chosen for each project. Any size can also be typed with its own unit |
| **Trace** | Put a picture in a sketch, set its real size and draw over it |
| **Assemble** | Tabs along the bottom of each project, with assembly tabs where parts from this project or your others are dragged, slid and turned |
| **Inspect** | Measure lengths, areas, angles, gaps, volume and centre of mass |
| **Organise** | Folders, previews, search, trash and backups |
| **Share** | A view-only link or page that others can look around, measure and copy |
| **Import** | STEP, 3MF, OBJ and STL files, as parts you can add features to |
| **Export** | STEP, 3MF, STL, OBJ, DXF for sketches, and Scoundrel's own editable format |
| **On screen** | The version and the zoom level, in the corners. At 100% a part is about life size on a typical screen |
| **Look** | Light, dark and your own saved colour themes, and a colour for each part |
| **Shortcuts** | Onshape-style by default. Change any key, save your own sets, or start from one like Fusion, SOLIDWORKS or FreeCAD |

| Projects | Dark theme |
| --- | --- |
| ![Home page with four projects](docs/images/home.png) | ![The same bearing block in the dark theme](docs/images/dark.png) |
| **Measure** | **Custom theme** |
| ![Measuring the diameter of a round face](docs/images/measure.png) | ![Settings page with the Blueprint theme](docs/images/themes.png) |
| **Assembly** | |
| ![Moving a shaft out of a bearing block in an assembly tab](docs/images/assembly.png) | |

## Tutorial: a bearing block

This takes about ten minutes and uses most of the everyday tools. All sizes are in millimetres.

**Moving around:** right-drag to rotate, middle-drag to pan, scroll to zoom, and press `F` to fit everything in view. Press `Shift+/` in the app to see or change every shortcut. This tutorial uses the standard set.

### 1. Name a size

Start a new project and press `V` to open the variables table. Add a variable called `plate` with the value `10`, then close the table.

### 2. Draw the plate

1. Press `Shift+S` for a new sketch and pick **Top** in the list on the left.
2. Press `R` for a centre rectangle and click the origin.
3. Move the mouse outwards and type `80`, `Tab`, `50`, `Enter`.
4. Press `Esc` to put the tool down, then `Enter` to finish the sketch.

The panel says **Fully defined** when nothing in a sketch can move by accident.

### 3. Make it solid

Press `Shift+E` to extrude, type `#plate` as the depth, and press `Enter`. With a plain number you can also pull the arrow in the view, but it is hidden for equations so that one is never overwritten by accident.

### 4. Add the boss

1. Press `Shift+7` for the isometric view and click the top of the plate.
2. Press `Shift+S` to sketch on that face, then `C` for a circle. Click the origin, move outwards, type `32` and press `Enter`.
3. Press `Esc`, then `Enter` to finish the sketch.
4. Press `Shift+E`, set the depth to `#plate * 2`, and press `Enter`. The new shape joins the plate.

![Extruding the boss with an equation as its depth](docs/images/extrude.png)

### 5. Bore it out

1. Click the top of the boss and press `Shift+S`. Draw an `18` circle at the origin the same way and finish the sketch.
2. Press `Shift+E`, choose **Remove**, and set **End** to **Through all**. Press `Enter`.

### 6. Add four screw holes

1. Click the top of the plate and press `Shift+S`. Choose **Point** and click near the lower left corner.
2. Press `D` for the dimension tool. Click the point, click the origin, click below them to place the size, type `30` and press `Enter`.
3. Click the point and the origin again, place the size to the left, type `15` and press `Enter`. Finish the sketch.
4. Choose **Hole**, then **Counterbore**, and pick **M5 clearance** as the screw size. Press `Enter`.
5. Choose **Linear pattern**, then **Features**. Click the **Features** box, then **Hole 1** in the list.
6. Click the **Direction** box and choose **X axis**, spacing `60`, count `2`. Tick **Second direction** and choose **Y axis**, spacing `30`, count `2`. Press `Enter`.

| Placing the hole | Repeating it |
| --- | --- |
| ![A sketch point set 30 and 15 mm from the origin](docs/images/sketch.png) | ![Linear pattern in two directions](docs/images/pattern.png) |

### 7. Round it off

1. Press `Shift+F`, click the four upright corner edges of the plate, and set the radius to `8`. Rotate to reach the one at the back. Press `Enter`.
2. Press `Shift+F` again, click the circle where the boss meets the plate, and set the radius to `3`. Press `Enter`.
3. Choose **Chamfer**, click the outer top edge of the boss, and set the distance to `1.5`. Press `Enter`.

### 8. Change your mind

Press `V` and change `plate` to `16`. The plate gets thicker, the boss gets taller, and the holes, fillets and chamfer all follow.

![The finished block after changing one variable](docs/images/variables.png)

To take the part elsewhere, use **File > Export**: **STEP** for other CAD apps, or **3MF** for 3D printing.

## How it works

A project is a list of features, such as "sketch on this face" or "extrude by `#plate`". The shape you see is always worked out from that list. When you change something, Scoundrel replays the list from the first step that changed.

```mermaid
flowchart LR
    A[You draw or<br>change a size] --> B[Constraint solver<br>settles the sketch]
    B --> C[Project<br>a list of features]
    C --> D[Open CASCADE<br>builds the solids]
    D --> E[three.js<br>draws the result]
    C <--> F[(Project files or<br>browser storage)]
    D --> G[STEP, 3MF, STL<br>and OBJ files]
```

- **The constraint solver** is written for this project. It moves your geometry as little as it can to satisfy every constraint and dimension.
- **The solids** come from [Open CASCADE](https://dev.opencascade.org), an established geometry engine, compiled to WebAssembly. It runs in a background worker, so the page stays responsive.
- **Faces and edges have names** based on the sketch curves and features that made them. That is how a fillet finds its edge again after you change an earlier size.
- **Nothing is uploaded.** The app makes no requests beyond loading its own files. The desktop app is the same app in its own window, built with [Electron](https://www.electronjs.org), and has its network access switched off.

The [advanced documentation](docs/ADVANCED.md) covers equations, the file format, the code and how to add a tool.

## Built with AI

Scoundrel is vibe-coded: a person decided what it should do and tried it out, and Claude, an AI model by Anthropic, wrote the code, the automated tests and most of this documentation.

- **Measure before you pay.** Before you send a part out to be made, open the exported file in another program and check the sizes that matter. A mistake in CAD can look right and still give the wrong number.
- **Tests have limits.** The automated tests were written by the same AI as the code, so both can miss the same mistake.
- **Some of it is long established.** The solid geometry comes from Open CASCADE, which FreeCAD also uses. The 3D view uses three.js.
- **Some of it is new.** The sketch solver, the dimension tool and the interface were written for this project. The solver decides the sizes in your sketches, so that is where checking helps most.

If a size comes out wrong, please report it with the project file. Reviews of the code are just as welcome, starting with [`src/core/solver.ts`](src/core/solver.ts).

## Contributing

Bug reports and pull requests are welcome. Before sending a change, run `npm test`, then `npm run build && npm run e2e`. The [developer guide](docs/ADVANCED.md#developer-guide) shows where things live.

## Licence

Scoundrel is licensed under the [GNU GPL, version 3 or later](LICENSE). The licence covers the app, not your work: **parts you design with it are yours, including to sell.**

It uses Open CASCADE Technology through replicad-opencascadejs (LGPL 2.1), three.js, Preact and Electron (MIT), and the Barlow typeface (OFL). [`licenses/NOTICES.txt`](licenses/NOTICES.txt) lists everything included, with links to the source, and [`licenses/`](licenses) has the full texts. The app shows them too, under **Shortcuts and help**.

Scoundrel is not affiliated with, endorsed by or connected to Onshape or PTC, and uses none of their code or artwork. Onshape is a trademark of its owner.
