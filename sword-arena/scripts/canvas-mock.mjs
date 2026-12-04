/**
 * Minimal 2D canvas mock so canvas-drawing scene builders can be exercised in
 * Node (the sandbox has no browser). Textures are irrelevant to the offline
 * rasteriser, only the geometry and vertex colours matter.
 */
export class MockContext {
  constructor() {
    this.fillStyle = '#000';
    this.strokeStyle = '#000';
    this.lineWidth = 1;
    this.lineCap = 'butt';
    this.globalAlpha = 1;
    this.font = '';
    this.textAlign = 'left';
  }
  fillRect() {}
  clearRect() {}
  strokeRect() {}
  beginPath() {}
  closePath() {}
  arc() {}
  ellipse() {}
  fill() {}
  stroke() {}
  moveTo() {}
  lineTo() {}
  quadraticCurveTo() {}
  bezierCurveTo() {}
  save() {}
  restore() {}
  translate() {}
  rotate() {}
  scale() {}
  measureText() { return { width: 10 }; }
  fillText() {}
  strokeText() {}
  createRadialGradient() { return { addColorStop() {} }; }
  createLinearGradient() { return { addColorStop() {} }; }
  createPattern() { return null; }
  getImageData(x, y, w, h) {
    return { data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h };
  }
  createImageData(w, h) {
    return { data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h };
  }
  putImageData() {}
  drawImage() {}
  setTransform() {}
}

export function installCanvasMock() {
  const ctx = new MockContext();
  globalThis.document = {
    createElement(tag) {
      if (tag !== 'canvas') {
        return { style: {}, appendChild() {}, setAttribute() {}, classList: { add() {}, remove() {} } };
      }
      return {
        width: 1,
        height: 1,
        style: {},
        getContext: () => ctx,
        toDataURL: () => '',
      };
    },
    createElementNS() {
      return this.createElement('canvas');
    },
    body: { appendChild() {}, removeChild() {} },
    getElementById: () => null,
    querySelector: () => null,
    addEventListener() {},
  };
  globalThis.window = globalThis.window || { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1, addEventListener() {} };
  return ctx;
}
