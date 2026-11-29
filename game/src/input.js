// Skywright — Contraption Yard: mouse and keyboard, translated into
// world coordinates and tool gestures. No game logic lives here.
export class InputHandler {
  constructor(canvas, callbacks) {
    this.canvas = canvas;
    this.cb = callbacks;
    this.mouse = { x: 0, y: 0, down: false };
    this.keys = new Set();
    this.drag = null;
    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    window.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  toWorld(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  onDown(e) {
    const p = this.toWorld(e);
    this.mouse.x = p.x; this.mouse.y = p.y; this.mouse.down = true;
    this.canvas.setPointerCapture(e.pointerId);
    this.cb.press(p.x, p.y);
  }

  onMove(e) {
    const p = this.toWorld(e);
    this.mouse.x = p.x; this.mouse.y = p.y;
    this.cb.move(p.x, p.y, this.mouse.down);
  }

  onUp(e) {
    const p = this.toWorld(e);
    this.mouse.down = false;
    this.cb.release(p.x, p.y);
  }

  onKey(e, down) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    const k = e.key.toLowerCase();
    if (down) this.keys.add(k); else this.keys.delete(k);
    if (down) this.cb.key(k, e);
  }

  get motorDir() {
    if (this.keys.has('arrowleft')) return -1;
    if (this.keys.has('arrowright')) return 1;
    return 0;
  }
}
