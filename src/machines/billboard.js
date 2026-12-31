// Boards behind the machines: an advertiser when there is one, else the game's own posters
import * as THREE from "three";
import { HOUSE_POSTERS, SPONSORS } from "../data/sponsors.ts";
import { black, gold, loopOf, neon, paint, slab, word } from "./wheelCabinet.js";

const SKINS = [["#ff7a3a", "#a3081e"], ["#7a5aff", "#1c0f6e"], ["#ffb52a", "#b34a00"], ["#1fb58a", "#04463a"]];
const pictures = new Map();

function picture(url) {
  if (!pictures.has(url)) {
    pictures.set(url, new Promise((done) => {
      const image = new Image();
      image.onload = () => done(image);
      image.onerror = () => done(null);
      image.src = url;
    }));
  }
  return pictures.get(url);
}

function fitted(c, text, x, y, size, max, fill, edge) {
  c.font = `bold ${size}px "LXGW WenKai TC","KaiTi",serif`;
  const z = Math.min(size, (size * max) / Math.max(1, c.measureText(text).width));
  word(c, text, x, y, z, fill, edge, z * 0.14);
}

// Draw one poster, whatever the shape of the board
function drawPoster(c, w, h, ad, image, paid, skin) {
  c.clearRect(0, 0, w, h);
  const q = c.createRadialGradient(w / 2, h * 0.4, 10, w / 2, h * 0.5, w * 0.65);
  q.addColorStop(0, skin[0]);
  q.addColorStop(1, skin[1]);
  c.fillStyle = q;
  c.fillRect(0, 0, w, h);
  if (image) {
    const s = Math.max(w / image.width, h / image.height);
    c.drawImage(image, (w - image.width * s) / 2, (h - image.height * s) / 2, image.width * s, image.height * s);
  } else {
    c.save();
    c.translate(w / 2, h / 2);
    c.fillStyle = "#ffffff18";
    for (let i = 0; i < 16; i++) {
      c.rotate(Math.PI / 8);
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(w, -w * 0.09);
      c.lineTo(w, w * 0.09);
      c.fill();
    }
    c.restore();
    fitted(c, ad.name, w / 2, h * 0.42, h * 0.36, w * 0.88, "#fff6c8", "#3a0410");
    fitted(c, ad.line, w / 2, h * 0.77, h * 0.15, w * 0.88, "#ffffff", "#3a0410");
  }
  if (paid) {
    const z = Math.max(26, h * 0.075);
    c.fillStyle = "#000000a8";
    c.fillRect(w - z * 2.7, h - z * 1.6, z * 2.7, z * 1.6);
    word(c, "广告", w - z * 1.35, h - z * 0.75, z, "#ffffff", "", 0);
  }
}

function pickAd(not) {
  const paid = SPONSORS.length > 0;
  const pool = (paid ? SPONSORS : HOUSE_POSTERS).filter((ad, _, all) => all.length < 2 || ad !== not);
  let left = Math.random() * pool.reduce((sum, ad) => sum + (ad.weight ?? 1), 0);
  for (const ad of pool) {
    left -= ad.weight ?? 1;
    if (left <= 0) return { ad, paid };
  }
  return { ad: pool[0], paid };
}

function board(w, h, texW, texH) {
  const group = new THREE.Group();
  group.add(slab(w + 0.3, h + 0.3, 0.16, 0.16, 0.06, gold, 0, 0, -0.2), slab(w + 0.08, h + 0.08, 0.08, 0.04, 0.02, black, 0, 0, 0));
  const map = paint(texW, texH, () => {});
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map }));
  face.position.z = 0.07;
  const tube = neon(loopOf(w + 0.14, h + 0.14, 0.12, 0.08), 0.03, ["#ffd23a", "#ff3a8a", "#3ac8ff"], 1, 2);
  group.add(face, tube);
  return { group, map, tube, texW, texH, ad: null };
}

export function billboards(scene) {
  const sides = [-1, 1].map((side) => ({ side, ...board(4.4, 2.48, 1024, 576) }));
  const banner = board(6, 1.05, 1024, 180);
  for (const one of [...sides, banner]) scene.add(one.group);

  async function show(one, not) {
    const { ad, paid } = pickAd(not);
    one.ad = ad;
    const skin = SKINS[Math.floor(Math.random() * SKINS.length)];
    one.map.repaint((c, w, h) => drawPoster(c, w, h, ad, null, paid, skin));
    const image = ad.image ? await picture(ad.image) : null;
    if (image && one.ad === ad) one.map.repaint((c, w, h) => drawPoster(c, w, h, ad, image, paid, skin));
  }

  return {
    // New posters each time a machine opens
    shuffle() {
      void show(sides[0], null);
      void show(sides[1], sides[0].ad);
      void show(banner, null);
    },
    // Extra height a phone keeps free above the machine; only a paid board takes room from it
    bannerHeight: SPONSORS.length > 0 ? 1.5 : 0,
    // free: world width left on each side of the machine; half: half the machine's width
    place(portrait, free, half, midY, topY) {
      banner.group.visible = portrait && SPONSORS.length > 0;
      banner.group.position.set(0, topY + 0.75, 0);
      const width = Math.min(6, free * 0.94);
      for (const one of sides) {
        one.group.visible = !portrait && width >= 2.1;
        one.group.scale.setScalar(width / 4.7);
        one.group.position.set(one.side * (half + free / 2), midY, -0.6);
      }
    },
    tick(t) {
      for (const one of [...sides, banner]) if (one.group.visible) one.tube.tick(t, 1);
    },
  };
}
