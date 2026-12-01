# Studio Parts

A minimal, iPad-first solid modelling tool for building simple Roblox models from parts.

- Parts: Block, Sphere, Cylinder, Wedge, Corner Wedge
- Solid modelling: Union, Intersect, Separate, Negate (negated parts are cut from a union)
- Move, Scale and Rotate gizmos with configurable snap steps, a Fine mode, drag sensitivity and nudge buttons
- Export: copies a Roblox Studio command bar script that rebuilds the model in Workspace (unions use `UnionAsync`, `SubtractAsync`, `IntersectAsync`)
- Save / open projects as `.studioparts.json` files; the current project also auto-saves in the browser

No build step. Serve the folder over HTTPS (for example GitHub Pages) and use "Add to Home Screen" on iPad for a full-screen app.

## Controls

- One finger on empty space: orbit. Two fingers: pan and pinch-zoom.
- Tap a part to select. Use the multi-select button on the left rail to pick several.
- Drag a gizmo handle to transform. Rotation and movement snap to the step set in the bottom dock.
- Fine button (left rail) slows drags down. Settings holds sensitivity, handle size and camera speeds.
- Mouse: right-drag orbit, Alt-drag pan, wheel zoom. Shortcuts: 1-4 tools, Ctrl+Z / Ctrl+Y, Ctrl+D, Delete, F focus.

## Using the export

Press Export, open Roblox Studio, show View > Command Bar, paste and press Enter. The model appears in Workspace at the same coordinates as in the editor.
