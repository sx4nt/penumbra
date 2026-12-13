/** Where a piece is drawn. Plain numbers: no graphics here, so the staging can be tested. */
export class Pose {
  x = 0;
  y = 0;
  angle = 0;
  scale = 1;
  /** Height above the board, in world units; moves the shadow and brings the piece closer. */
  height = 0;
  /** Sideways tremble, added to `x` only when drawing: shaking never decides where the piece is. */
  sway = 0;
  private owner = 0;

  place(x: number, y: number) { this.x = x; this.y = y; }

  /**
   * Takes over the movement of the piece. The function returned says whether it is still in charge:
   * an older animation that is still running has to let go instead of dragging the piece back.
   */
  claim(): () => boolean {
    const id = ++this.owner;
    return () => this.owner === id;
  }
}
