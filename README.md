# Studio Parts

An iPad-first Roblox Studio-inspired 3D part builder with Smart Connecting, custom touch gizmos, solid modelling (CSG), and one-tap Roblox Studio export.

- **Parts**: Block, Sphere, Cylinder, Wedge, Corner Wedge (with smart stack-on-selected insert)
- **Roblox Studio-style Tabbed UI**: `Home`, `Model`, and `View` ribbons, interactive 3D **ViewCube**, studs baseplate, split/tabbed **Explorer + Properties** with search, color dots, lock, and visibility toggles, double-click-to-rename
- **Animated Custom Gizmos & Controls**:
  - Handles **pop in with a spring** when the gizmo appears or you switch tools, **lift & glow on hover**, and give a **tactile pulse** the moment Smart Snap engages
  - Gizmo handle scale is **smoothly damped** while zooming — no snapping jumps
  - Bidirectional 6-way Studio Move arrows (pushed outside part bounds), planar move squares, and center free-move orb
  - Edge-on-safe hybrid Rotate rings with live angle arc & 15° ticks
  - 6-face Scale handles with **Symmetric (Sym)** and **Proportional (Prop)** scaling
  - Configurable **Left/Right-Handed** thumb rail, touch target padding, UI density, and precision Fine mode
  - Touch gestures: **2-finger tap = Undo**, **3-finger tap = Redo**, **double-tap part = Focus**, **long-press = Quick Context Menu**
  - Every control is animated: springy press states, sliding dock, pop-in menus & modals, chunky nudge keys with axis glow (respects `prefers-reduced-motion`)
- **Smart Piece-to-Piece Connecting** (with full Settings):
  - **Magnetic Face-to-Face Flush Snap** & **Edge/Center Alignment Guides** with glowing 3D visual guides
  - **Scale-to-Flush Snap** (stretch parts cleanly flush against neighbors or match their height/width)
  - **Prevent Overlap (Collisions)** toggle (automatically allows negated CSG cutters through)
  - **2-Tap Precision Connect Tool**: tap source face → tap destination face to snap 100% flush with optional rotation matching & clean 90° alignment
  - **Drop to Surface**, **Align / Flush Stack / Distribute**, **Mirror / Symmetry**, and **Smart Linear & Radial Array**
- **Selection & Editing Power Tools**:
  - **Mouse marquee box-select** (drag empty space with the Select tool)
  - **Copy / Cut / Paste** (⌘C / ⌘X / ⌘V) — pastes land at view center and fan out on repeat
  - **Arrow-key nudging** relative to the camera view (Shift = Fine precision, batched into one Undo step)
  - **Undo button on toasts** after destructive actions, **Help & Shortcuts sheet** (`?` or topbar button)
- **Solid Modelling (CSG)**: Union, Intersect, Separate, Negate
- **Performance**: cached bounding boxes & CSG structure keys, signature-gated UI re-renders (selection taps don't rebuild the ribbon/explorer/dock), on-demand rendering, text-only HUD updates during drags
- **Roblox Export**: Copies a Roblox Studio command bar script that rebuilds the model in Workspace (including `UnionAsync`, `SubtractAsync`, `IntersectAsync`, and `Locked`)

No build step. Serve the folder over HTTPS (for example GitHub Pages) and use "Add to Home Screen" on iPad for a full-screen app. Or run `npm start` and open http://localhost:8080.

## Controls

- **One finger on empty space**: orbit. **Two fingers**: pan and pinch-zoom.
- **Two-finger quick tap**: Undo. **Three-finger quick tap**: Redo.
- **Double-tap a part**: smooth camera focus. **Long-press**: Quick Context Menu.
- **ViewCube**: tap any face (`TOP`, `FRONT`, `RIGHT`, etc.) to snap camera, or drag the cube to orbit.
- **Mouse**: left-drag empty space with Select tool = marquee box-select. Right-drag orbit, Alt/middle-drag pan, wheel zoom.
- **Keyboard**: `1–4` tools, `5`/`C` Connect, `S` Smart Snap, `G` Drop to Surface, `L` Local/World, `F` Focus, arrows nudge, `?` help, `Ctrl+Z`/`Ctrl+Y`, `Ctrl+C/X/V`, `Ctrl+D`, `Ctrl+A`, `Delete`.

## Using the Export

Press **Export**, open Roblox Studio, show **View > Command Bar**, paste and press Enter. The model appears in Workspace at the exact same coordinates and orientation as in the editor.
