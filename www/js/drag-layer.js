// Barmaqla aparılan fiqurun öz qatı: fiqur bir dəfə çəkilir, sonra yalnız yeri dəyişir (transform, GPU).
// Əvvəl hər barmaq hərəkətində bütün ekran kətanı yenidən çəkilirdi — zəif telefonda fiqur barmaqdan geri qalırdı.
export class DragLayer {
  constructor(canvas, renderer) {
    this.r = renderer;
    this.el = document.createElement('canvas');
    this.el.id = 'dragPiece';
    this.el.setAttribute('aria-hidden', 'true');
    canvas.after(this.el);
    this.piece = null;
    this.key = '';
    this.px = 1 / (window.devicePixelRatio || 1);
  }

  // (x, y) — fiqurun mərkəzi, s — görünən xana ölçüsü
  show(piece, x, y, s) {
    if (!piece) return this.hide();
    const { cell } = this.r.L;
    const key = cell + '|' + this.r.dpr;
    if (this.piece !== piece || this.key !== key) {
      this.box = this.r.renderPiece(this.el, piece);
      this.piece = piece;
      this.key = key;
      this.el.style.visibility = 'visible';
    }
    const snap = (v) => Math.round(v / this.px) * this.px;
    this.el.style.transform = `translate3d(${snap(x - this.box.w / 2)}px,${snap(y - this.box.h / 2)}px,0) scale(${(s / cell).toFixed(3)})`;
  }

  hide() {
    if (!this.piece) return;
    this.piece = null;
    this.el.style.visibility = 'hidden';
  }
}
