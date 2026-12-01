// Interactive Roblox Studio-style 3D ViewCube for iPad camera control.

const FACES = [
  { id: 'front',  label: 'FRONT',  th: 0,            ph: Math.PI / 2, cls: 'vc-front' },
  { id: 'back',   label: 'BACK',   th: Math.PI,      ph: Math.PI / 2, cls: 'vc-back' },
  { id: 'right',  label: 'RIGHT',  th: Math.PI / 2,  ph: Math.PI / 2, cls: 'vc-right' },
  { id: 'left',   label: 'LEFT',   th: -Math.PI / 2, ph: Math.PI / 2, cls: 'vc-left' },
  { id: 'top',    label: 'TOP',    th: null,         ph: 0.04,        cls: 'vc-top' },
  { id: 'bottom', label: 'BTM',    th: null,         ph: Math.PI - 0.04, cls: 'vc-bottom' },
];

export function createViewCube(container, { onSnapView, onOrbit, onHome }) {
  container.innerHTML = `
    <div class="vc-wrap" aria-label="View Cube">
      <div class="vc-scene">
        <div class="vc-cube">
          ${FACES.map(f => `<div class="vc-face ${f.cls}" data-face="${f.id}">${f.label}</div>`).join('')}
        </div>
      </div>
      <div class="vc-bar">
        <button class="vc-home" title="Perspective View" aria-label="Perspective View">ISO</button>
      </div>
    </div>
  `;

  const sceneEl = container.querySelector('.vc-scene');
  const cubeEl = container.querySelector('.vc-cube');
  const homeBtn = container.querySelector('.vc-home');

  let dragging = false, moved = false, startX = 0, startY = 0, lastX = 0, lastY = 0, downFace = null;

  sceneEl.addEventListener('pointerdown', e => {
    e.stopPropagation();
    e.preventDefault();
    sceneEl.setPointerCapture(e.pointerId);
    dragging = true;
    moved = false;
    startX = lastX = e.clientX;
    startY = lastY = e.clientY;
    const fEl = e.target.closest('.vc-face');
    downFace = fEl ? fEl.dataset.face : null;
  });

  sceneEl.addEventListener('pointermove', e => {
    if (!dragging) return;
    e.stopPropagation();
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    if (!moved && Math.hypot(e.clientX - startX, e.clientY - startY) > 6) moved = true;
    if (moved) onOrbit(dx * 1.4, dy * 1.4);
  });

  const end = e => {
    if (!dragging) return;
    e.stopPropagation();
    dragging = false;
    if (!moved && downFace) {
      const f = FACES.find(x => x.id === downFace);
      if (f) onSnapView(f.th, f.ph, f.label);
    }
    downFace = null;
  };
  sceneEl.addEventListener('pointerup', end);
  sceneEl.addEventListener('pointercancel', end);

  homeBtn.addEventListener('click', e => {
    e.stopPropagation();
    onHome();
  });

  return {
    sync(th, ph) {
      const rx = ph - Math.PI / 2;
      const ry = -th;
      cubeEl.style.transform = `rotateX(${rx.toFixed(4)}rad) rotateY(${ry.toFixed(4)}rad)`;
    },
    setVisible(v) {
      container.hidden = !v;
    },
  };
}
