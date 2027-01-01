// 座標の計算。マス (x, z) と階 f（level）をワールド座標に対応させる。

/** 向き rot ごとの正面方向。rot は Y 軸まわりの 90 度回転の回数。 */
export const DIRS = [
  { dx: 0, dz: 1 },
  { dx: 1, dz: 0 },
  { dx: 0, dz: -1 },
  { dx: -1, dz: 0 },
];

export const rotToRadians = (rot) => (rot * Math.PI) / 2;

export class Grid {
  constructor({ width, depth }, floors, floorHeight) {
    this.width = width;
    this.depth = depth;
    // 原点は最初の大きさで決め、resize() しても変えない。広がっても、いまある駅が動かないようにするため。
    this.originX = width / 2;
    this.originZ = depth / 2;
    this.floorHeight = floorHeight;
    this.floors = floors;
    this.levels = floors.map((f) => f.level).sort((a, b) => a - b);
    this.base = this.levels[0];
    this.top = this.levels[this.levels.length - 1];
    /** 昇進しなくても、はじめから使える いちばん上の階。 */
    this.freeTop = Math.max(...floors.filter((f) => !f.unlock).map((f) => f.level));
  }

  /** 右（+X）と手前（+Z）の端だけを動かす。マスの番号が変わるので、このあと検索用の表を作り直すこと。 */
  resize({ width, depth }) {
    this.width = width;
    this.depth = depth;
  }

  get cellCount() { return this.width * this.depth * this.levels.length; }

  inBounds(x, z) { return x >= 0 && z >= 0 && x < this.width && z < this.depth; }
  hasFloor(f) { return f >= this.base && f <= this.top; }
  index(f, x, z) { return ((f - this.base) * this.depth + z) * this.width + x; }
  floorY(f) { return f * this.floorHeight; }
  worldX(x) { return x + 0.5 - this.originX; }
  worldZ(z) { return z + 0.5 - this.originZ; }
  center(f, x, z) { return { x: this.worldX(x), y: this.floorY(f), z: this.worldZ(z) }; }
  cellAt(wx, wz) { return { x: Math.floor(wx + this.originX), z: Math.floor(wz + this.originZ) }; }
}

/** 回転後の [横, 奥行]。 */
export function footprint(part, rot) {
  const [w, d] = part.size;
  return rot % 2 ? [d, w] : [w, d];
}

export function footprintCells(part, x, z, rot) {
  const [w, d] = footprint(part, rot);
  const cells = [];
  for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) cells.push({ x: x + i, z: z + j });
  return cells;
}

/** パーツの外側で、dir 方向の辺に接するマス。向かい合う 2 辺の並び順はそろう。 */
export function sideCells(part, pl, dir) {
  const [w, d] = footprint(part, pl.rot);
  const { dx, dz } = DIRS[dir];
  const cells = [];
  if (dz) {
    const z = dz > 0 ? pl.z + d : pl.z - 1;
    for (let i = 0; i < w; i++) cells.push({ x: pl.x + i, z });
  } else {
    const x = dx > 0 ? pl.x + w : pl.x - 1;
    for (let j = 0; j < d; j++) cells.push({ x, z: pl.z + j });
  }
  return cells;
}

export const frontCells = (part, pl) => sideCells(part, pl, pl.rot);
export const backCells = (part, pl) => sideCells(part, pl, (pl.rot + 2) % 4);

/** パーツの中心のワールド座標（yOffset 込み）。 */
export function placementCenter(grid, part, pl) {
  const [w, d] = footprint(part, pl.rot);
  return {
    x: pl.x + w / 2 - grid.originX,
    y: grid.floorY(pl.floor) + (part.yOffset ?? 0),
    z: pl.z + d / 2 - grid.originZ,
  };
}
