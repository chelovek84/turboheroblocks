'use strict';
/*
 * Procedural texture atlas: pixel-art tiles of 16×16 side by side in one 512×16 image (32 slots, 20 used).
 * New tiles are painted at the END, so the random sequence (and every older tile) stays the same.
 * Nothing is loaded from disk; every pixel is painted here once at startup.
 * The tile numbers are listed in TILE (config.js).
 */

const atlasCanvas = document.createElement('canvas');
atlasCanvas.width = ATLAS_TILES * TILE_PX;
atlasCanvas.height = TILE_PX;
const atlasImage = atlasCanvas.getContext('2d').createImageData(atlasCanvas.width, atlasCanvas.height);

/** Average colour of each tile (0..1 RGB), used for block-break particles. */
const tileAverageColors = [];

(function paintAtlas() {
  const pixels = atlasImage.data;
  const rand = mulberry32(1337);  // fixed seed: the textures look the same every time
  const TRANSPARENT = null;

  function setPixel(tile, x, y, rgb) {
    const i = (y * atlasCanvas.width + tile * TILE_PX + x) * 4;
    if (rgb === TRANSPARENT) {
      pixels[i] = pixels[i + 1] = pixels[i + 2] = pixels[i + 3] = 0;
      return;
    }
    pixels[i] = clamp(rgb[0] | 0, 0, 255);
    pixels[i + 1] = clamp(rgb[1] | 0, 0, 255);
    pixels[i + 2] = clamp(rgb[2] | 0, 0, 255);
    pixels[i + 3] = 255;
  }

  /** The colour made a random amount lighter or darker (up to ±amount/2). */
  function jitter(rgb, amount) {
    const k = (rand() - 0.5) * amount;
    return [rgb[0] + k, rgb[1] + k, rgb[2] + k];
  }

  /** Calls paint(x, y) for every pixel of a tile, row by row, and stores the colour it returns. */
  function paintTile(tile, paint) {
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) setPixel(tile, x, y, paint(x, y));
    }
  }

  const isBorder = (x, y, inset) => x === inset || y === inset || x === 15 - inset || y === 15 - inset;

  const GREEN = [92, 182, 62];
  const DIRT_BROWN = [134, 96, 67];

  // Grass top: speckled green.
  paintTile(TILE.GRASS_TOP, () => (rand() < 0.08 ? [140, 215, 92] : jitter(GREEN, 34)));

  // Grass side: dirt with a ragged green fringe along the top.
  const fringe = [];
  for (let x = 0; x < TILE_PX; x++) fringe[x] = 2 + Math.floor(rand() * 3);
  paintTile(TILE.GRASS_SIDE, (x, y) => {
    if (y < fringe[x]) return jitter(GREEN, 30);
    if (y === fringe[x]) return jitter([70, 150, 50], 20);
    return jitter(DIRT_BROWN, 26);
  });

  // Dirt.
  paintTile(TILE.DIRT, () => (rand() < 0.07 ? [108, 78, 58] : jitter(DIRT_BROWN, 28)));

  // Road: dark asphalt with a dashed yellow centre line (rotated to follow the road in the mesher).
  paintTile(TILE.ROAD, (x, y) => {
    const asphalt = jitter([62, 64, 70], 14);
    const onDash = (x === 7 || x === 8) && ((y >= 1 && y <= 6) || (y >= 9 && y <= 14));
    return onDash ? [255, 214, 40] : asphalt;
  });

  // Stone.
  paintTile(TILE.STONE, () => (rand() < 0.07 ? [100, 100, 108] : jitter([130, 130, 136], 26)));

  // Steel cyber panel: brushed vertical gradient, bevelled edge, four rivets and a cyan light strip.
  paintTile(TILE.STEEL, (x, y) => {
    const b = 206 - y * 2 + (rand() - 0.5) * 8;
    let c = [b, b + 4, b + 12];
    if (isBorder(x, y, 0)) c = [118, 126, 140];
    else if (x === 1 || y === 1) c = [236, 241, 250];
    if ((x === 3 || x === 12) && (y === 3 || y === 12)) c = [150, 155, 172];
    if (y === 8 && x >= 4 && x <= 11) c = [70, 225, 255];
    return c;
  });

  // Red brick: rows of 4 px, staggered every other row, with light mortar lines.
  paintTile(TILE.BRICK, (x, y) => {
    const row = y >> 2;
    const isMortar = y % 4 === 3 || (x + (row % 2 ? 4 : 0)) % 8 === 7;
    if (isMortar) return jitter([214, 204, 194], 10);
    const c = jitter([196, 34, 38], 30);
    if (y % 4 === 0) { c[0] += 24; c[1] += 12; c[2] += 12; }  // highlight on the top edge of each brick
    return c;
  });

  // Glass: blue frame, two glints, see-through middle.
  paintTile(TILE.GLASS, (x, y) => {
    if (isBorder(x, y, 0)) return [150, 222, 248];
    if (isBorder(x, y, 1)) return [60, 140, 196];
    const glint = (x + y === 9 && x >= 3 && x <= 6) || (x + y === 10 && x >= 3 && x <= 7) || (x + y === 20 && x >= 9 && x <= 12);
    return glint ? [226, 248, 255] : TRANSPARENT;
  });

  // EV supercharger pad: dark grid, green/cyan neon edge and a lightning bolt.
  const BOLT = [
    '................',
    '................',
    '.........###....',
    '........###.....',
    '.......###......',
    '......###.......',
    '.....########...',
    '........####....',
    '.......####.....',
    '......###.......',
    '.....###........',
    '....##..........',
    '...#............',
    '................',
    '................',
    '................',
  ];
  paintTile(TILE.CHARGER, (x, y) => {
    let c = jitter([28, 38, 52], 8);
    if (x % 4 === 0 || y % 4 === 0) c = [36, 62, 74];
    if (isBorder(x, y, 0)) c = [60, 255, 150];
    else if (isBorder(x, y, 1)) c = [40, 200, 232];
    if (BOLT[y][x] === '#') c = [214, 255, 70];
    return c;
  });

  // Turbo boost pad: orange with yellow chevrons pointing up.
  paintTile(TILE.BOOST, (x, y) => {
    let c = jitter([255, 130, 0], 16);
    const s = y + Math.floor(Math.abs(x - 7.5));
    if (x >= 2 && x <= 13 && y >= 1 && y <= 14 && s % 8 >= 3 && s % 8 < 6) c = [255, 238, 64];
    if (isBorder(x, y, 0)) c = [196, 76, 0];
    return c;
  });

  // TNT side: red sticks with a white label...
  paintTile(TILE.TNT_SIDE, (x, y) => {
    let c = x % 4 === 0 ? [170, 30, 24] : jitter([214, 44, 32], 20);
    if (y >= 4 && y <= 10) c = [240, 238, 225];
    return c;
  });
  // ...that says "TNT" in 5-pixel-high letters.
  const LETTER_T = ['###', '.#.', '.#.', '.#.', '.#.'];
  const LETTER_N = ['#..#', '##.#', '#.##', '#..#', '#..#'];
  const INK = [20, 20, 20];
  for (let row = 0; row < 5; row++) {
    for (let i = 0; i < 3; i++) {
      if (LETTER_T[row][i] === '#') {
        setPixel(TILE.TNT_SIDE, 2 + i, 5 + row, INK);
        setPixel(TILE.TNT_SIDE, 11 + i, 5 + row, INK);
      }
    }
    for (let i = 0; i < 4; i++) {
      if (LETTER_N[row][i] === '#') setPixel(TILE.TNT_SIDE, 6 + i, 5 + row, INK);
    }
  }

  // TNT top: red with a grey fuse socket.
  paintTile(TILE.TNT_TOP, (x, y) => {
    let c = jitter([214, 44, 32], 18);
    if (x >= 5 && x <= 10 && y >= 5 && y <= 10) c = [84, 84, 88];
    if (x >= 7 && x <= 8 && y >= 7 && y <= 8) c = [40, 40, 40];
    return c;
  });

  // Wood bark (side of a log).
  paintTile(TILE.WOOD_SIDE, x => (x % 5 === 1 ? [86, 58, 32] : jitter([112, 78, 44], 14)));

  // Leaves: green with random holes.
  paintTile(TILE.LEAVES, () => {
    if (rand() < 0.14) return TRANSPARENT;
    return rand() < 0.1 ? [90, 180, 70] : jitter([58, 148, 48], 40);
  });

  // Sand.
  paintTile(TILE.SAND, () => jitter([232, 212, 152], 20));

  // Wood top: tree rings.
  paintTile(TILE.WOOD_TOP, (x, y) => {
    const d = Math.hypot(x - 7.5, y - 7.5);
    if (d > 7) return [112, 78, 44];
    return Math.floor(d * 0.9) % 2 ? [172, 132, 82] : [142, 102, 60];
  });

  // ---- Real-map buildings: one floor per block, one window per block ----
  const isWindow = (x, y) => x >= 4 && x <= 11 && y >= 4 && y <= 11;
  const isFrame = (x, y) => (x === 3 || x === 12) && y >= 3 && y <= 12 || (y === 3 || y === 12) && x >= 3 && x <= 12;
  const glass = (x, y) => (x + y === 9 || x + y === 10 ? [150, 190, 220] : jitter([46, 70, 104], 10));  // with a glint
  paintTile(TILE.PANEL_SIDE, (x, y) => {
    if (isWindow(x, y)) return glass(x, y);
    if (isFrame(x, y)) return [236, 236, 232];
    if (x === 0 || y === 15) return jitter([150, 150, 148], 8);  // panel seams
    return jitter([200, 200, 194], 14);
  });
  paintTile(TILE.TUFF_SIDE, (x, y) => {
    if (isWindow(x, y)) return glass(x, y);
    if (isFrame(x, y)) return [245, 235, 220];
    if (y === 0 || y === 8 || (x === (y < 8 ? 0 : 8))) return jitter([160, 92, 70], 10);  // stone joints
    return jitter([208, 128, 98], 22);
  });
  paintTile(TILE.PLASTER_SIDE, (x, y) => {
    if (isWindow(x, y)) return glass(x, y);
    if (isFrame(x, y)) return [255, 255, 255];
    if (y === 15) return [230, 120, 60];  // orange stripe between floors
    return jitter([246, 206, 92], 12);
  });
  paintTile(TILE.ROOF, () => (rand() < 0.08 ? [70, 70, 76] : jitter([104, 104, 110], 16)));

  atlasCanvas.getContext('2d').putImageData(atlasImage, 0, 0);

  // Average colour of every tile, ignoring transparent pixels.
  for (let t = 0; t < ATLAS_TILES; t++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = 0; y < TILE_PX; y++) {
      for (let x = 0; x < TILE_PX; x++) {
        const i = (y * atlasCanvas.width + t * TILE_PX + x) * 4;
        if (pixels[i + 3] > 0) { r += pixels[i]; g += pixels[i + 1]; b += pixels[i + 2]; n++; }
      }
    }
    n = n || 1;
    tileAverageColors.push([r / n / 255, g / n / 255, b / n / 255]);
  }
})();

/** Particle colour for a block: its top tile for pads and grass, otherwise its side tile. */
function blockParticleColor(id) {
  const tex = BLOCK_TEXTURES[id];
  if (!tex) return [1, 1, 1];
  const useTop = id === BLOCK.GRASS || id === BLOCK.CHARGER || id === BLOCK.BOOST;
  return tileAverageColors[tex[useTop ? TEX_TOP : TEX_SIDE]];
}
