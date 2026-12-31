import * as THREE from "three";
import { mat } from "./materials.js";

/** レンダラー・光・まわりの景色。 */
export function createWorld(canvas, grid) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#bfe6f7");
  scene.fog = new THREE.Fog("#bfe6f7", 55, 105);
  scene.add(new THREE.HemisphereLight("#f4fbff", "#b9c9a4", 1.9));
  const sun = new THREE.DirectionalLight("#fff3dc", 2.1);
  sun.position.set(-14, 30, 18);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 20, bottom: -20, near: 1, far: 80 });
  scene.add(sun);

  const { width: W, depth: D } = grid;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 260).rotateX(-Math.PI / 2), mat("#a9d486"));
  ground.position.y = -1.03;
  const site = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.6, D + 0.6).rotateX(-Math.PI / 2), mat("#d8cfb4"));
  site.position.y = -1.01;
  ground.receiveShadow = site.receiveShadow = true;
  scene.add(ground, site);
  addTown(scene, W, D);
  return { renderer, scene };
}

function addTown(scene, W, D) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const trees = [], houses = [];
  for (let i = 0; i < 260; i++) {
    const x = (rnd() - 0.5) * 120, z = (rnd() - 0.5) * 90;
    if (Math.abs(x) < W / 2 + 3 && Math.abs(z) < D / 2 + 3) continue; // 敷地の中
    if (Math.abs(z) < D / 2 + 2) continue; // 線路をのばす帯
    if (z > 0 && Math.abs(x) < 30 && z < 24) continue; // カメラの手前
    (rnd() < 0.24 ? houses : trees).push({ x, z, s: 0.8 + rnd() * 0.7, c: rnd() });
  }
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), color = new THREE.Color();
  const put = (geo, list, colors) => {
    const m = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial(), list.length);
    list.forEach((o, i) => {
      Q.setFromAxisAngle(UP, Math.floor(o.c * 4) * (Math.PI / 2) + (colors.spin ? o.c * 6 : 0));
      m.setMatrixAt(i, M.compose(new THREE.Vector3(o.x, -1.03, o.z), Q, new THREE.Vector3(o.s, o.s, o.s)));
      m.setColorAt(i, color.set(colors.list[Math.floor(o.c * 97) % colors.list.length]));
    });
    scene.add(m);
  };
  put(new THREE.CylinderGeometry(0.16, 0.22, 1.1, 7).translate(0, 0.55, 0), trees, { list: ["#8a6242"] });
  put(new THREE.IcosahedronGeometry(1.05, 1).translate(0, 1.95, 0), trees, { list: ["#5fae57", "#74bf5f", "#8ccc6a", "#f3b7c8"], spin: true });
  put(new THREE.BoxGeometry(3, 2.2, 2.6).translate(0, 1.1, 0), houses, { list: ["#fff4df", "#f6e3d3", "#e8f0f3", "#fbe9b8"] });
  put(new THREE.CylinderGeometry(0.02, 2.25, 1.4, 4).rotateY(Math.PI / 4).translate(0, 2.9, 0), houses, { list: ["#d9704f", "#5a86b8", "#6d9b6a", "#a5694f"] });
}

/** 配置モードで出すマス目。 */
export function createGridLines(scene, grid) {
  const pts = [];
  const hw = grid.width / 2, hd = grid.depth / 2;
  for (let x = 0; x <= grid.width; x++) pts.push(x - hw, 0, -hd, x - hw, 0, hd);
  for (let z = 0; z <= grid.depth; z++) pts.push(-hw, 0, z - hd, hw, 0, z - hd);
  const geo = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: "#2f6fa8", transparent: true, opacity: 0.32 }));
  lines.visible = false;
  scene.add(lines);
  return lines;
}
