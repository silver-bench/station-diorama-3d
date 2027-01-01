import { footprint } from "./world/grid.js";

/**
 * 仮置き → 位置と向きの調整 → 確定。確定するまでコインも駅も変わらない。
 * draft の cx / cz はパーツの中心（マス単位）。回しても位置がずれないように中心で持つ。
 */
export class Builder {
  constructor({ map, progress }) {
    this.map = map;
    this.progress = progress;
    this.draft = null;
  }

  part() { return this.map.catalog.get(this.draft.partId); }

  /** 仮置きの左上のマス。 */
  origin({ cx, cz, rot } = this.draft) {
    const [w, d] = footprint(this.part(), rot);
    return { x: Math.round(cx - w / 2), z: Math.round(cz - d / 2) };
  }

  /** 仮置きを始める。すでに仮置き中なら、その場所へ移す。 */
  start(partId, { cx, cz, level, floor }, rot) {
    this.draft = { partId, cx, cz, level, floor, rot };
    this.clamp();
    return this.draft;
  }

  move(dx, dz) {
    if (!this.draft) return;
    const { x, z } = this.origin();
    const [w, d] = footprint(this.part(), this.draft.rot);
    this.draft.cx = x + dx + w / 2;
    this.draft.cz = z + dz + d / 2;
    this.clamp();
  }

  /** パーツが1マスもマップにかからない場所へは動かさない。 */
  clamp() {
    const { grid } = this.map;
    const [w, d] = footprint(this.part(), this.draft.rot);
    const { x, z } = this.origin();
    const nx = Math.max(1 - w, Math.min(grid.width - 1, x));
    const nz = Math.max(1 - d, Math.min(grid.depth - 1, z));
    if (nx !== x) this.draft.cx = nx + w / 2;
    if (nz !== z) this.draft.cz = nz + d / 2;
  }

  /** 次の向きにする。回せないパーツなら false。 */
  rotate() {
    if (!this.draft) return false;
    const { rotations } = this.part();
    if (rotations.length < 2) return false;
    this.draft.rot = rotations[(rotations.indexOf(this.draft.rot) + 1) % rotations.length];
    this.clamp();
    return true;
  }

  cancel() { this.draft = null; }

  /** その場所に置いたらどうなるか。{ ok, reason, cells, segments, replaces, cost, x, z, floor, rot } */
  evaluate(partId, floor, x, z, rot) {
    const plan = this.map.plan(partId, floor, x, z, rot);
    const part = this.map.catalog.get(partId);
    const cost = part.behavior === "rail" ? Math.ceil((part.cost * plan.cells.length) / part.size[0]) : part.cost;
    const res = { ...plan, partId, floor, x, z, rot, cost };
    if (res.ok && !this.progress.testMode && cost > this.progress.coins) return { ...res, ok: false, reason: "noCoins" };
    return res;
  }

  /** いまの仮置きの判定。仮置きしていなければ null。 */
  status() {
    if (!this.draft) return null;
    const { x, z } = this.origin();
    const { partId, floor, rot, level } = this.draft;
    return { ...this.evaluate(partId, floor, x, z, rot), level };
  }

  /** 確定する。置けないときは仮置きのまま理由を返す。置けたら placed に入れて返す。 */
  confirm(refundOf = (pl) => pl.paid) {
    const res = this.status();
    if (!res?.ok) return res;
    const part = this.part();
    const refund = res.replaces.reduce((sum, old) => sum + refundOf(old), 0);
    // 短い線路は、置いたマスの数だけ払う。消すときの返金も区切りごとに合わせる。
    let cells = 0;
    const price = (n) => (part.behavior === "rail" ? Math.ceil((part.cost * n) / part.size[0]) : part.cost);
    const placed = res.segments.map((s) => {
      const len = s.len ?? part.size[0];
      const paid = part.behavior === "rail" ? price(cells + len) - price(cells) : part.cost;
      cells += len;
      return this.map.add(part.id, res.floor, s.x, s.z, res.rot, this.progress.testMode ? 0 : paid, s.len);
    });
    this.draft = null; // 通知を受けた側が、仮置きの残りを見ないように先に消す
    this.progress.adjustCoins(refund - res.cost);
    return { ...res, placed };
  }
}
