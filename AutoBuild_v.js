// AutoBuild — автостроитель для Minecraft Bedrock (ProtoHax userscript)
// Ходит через ВСТРОЕННЫЙ Baritone (ctx.session.baritone), блоки ставит/ломает сам скрипт.
// Каталог: дома (24 варианта), особняки, замки, фермы (нарост/картошка/морковка), статуи (6), колодец, беседка,
// башня, фонтан, конюшня, амбар, мост, ограда, маяк.
// Координаты центра постройки задаются в меню (X / Y / Z). Y — высота блока ЗЕМЛИ в центре.
// Управление: все действия через кнопки и настройки меню, чат-команды не нужны.
// Лимит чертежа: 36 стаков (2304 блока), меню показывает точный расход.
import { defineModule, utils, moduleManager } from "@protohax/userscript";

const REACH_Y_EYE = 1.62;
const KEY = (x, y, z) => `${x},${y},${z}`;

// ---- русские названия предметов ----
const RU = {
  oak_planks: "Дубовые доски", spruce_planks: "Еловые доски", birch_planks: "Берёзовые доски",
  dark_oak_planks: "Доски тёмного дуба", jungle_planks: "Доски джунглей", acacia_planks: "Акациевые доски",
  oak_log: "Дубовое бревно", spruce_log: "Еловое бревно", birch_log: "Берёзовое бревно",
  dark_oak_log: "Бревно тёмного дуба", jungle_log: "Бревно джунглей", acacia_log: "Акациевое бревно",
  oak_fence: "Дубовый забор", spruce_fence: "Еловый забор", birch_fence: "Берёзовый забор",
  dark_oak_fence: "Забор из тёмного дуба", jungle_fence: "Забор из джунглей", acacia_fence: "Акациевый забор",
  cobblestone_wall: "Булыжная стена", cobblestone: "Булыжник", stone: "Камень", stone_bricks: "Каменные кирпичи",
  sandstone: "Песчаник", red_sandstone: "Красный песчаник", white_concrete: "Белый бетон", gray_concrete: "Серый бетон",
  black_concrete: "Чёрный бетон", lime_concrete: "Лаймовый бетон", red_concrete: "Красный бетон",
  quartz_block: "Блок кварца", glass_pane: "Стеклянная панель", glowstone: "Светокамень",
  light_blue_concrete: "Голубой бетон", gray_concrete: "Серый бетон", black_concrete: "Чёрный бетон",
  lantern: "Фонарь", stone_brick_stairs: "Каменные ступени", oak_leaves: "Дубовая листва",
  iron_block: "Железный блок", gold_block: "Золотой блок", polished_andesite: "Полированный андезит",
  oak_leaves: "Дубовая листва", soul_sand: "Песок душ", nether_wart: "Незер-нарост", dirt: "Земля",
  water_bucket: "Ведро с водой", potato: "Картофель", carrot: "Морковь", hoe: "Мотыга",
};
const ru = (n) => RU[n] || n;

// ============================================================================
//                               ЧЕРТЕЖИ
// ============================================================================
class BP {
  constructor(cat, name, opts = {}) {
    this.cat = cat;
    this.name = name;
    this.lift = opts.lift === undefined ? 1 : opts.lift; // 1 — слой 0 лежит на земле (на 1 выше поверхности), 0 — вместо поверхности
    this.noFill = !!opts.noFill;                          // не засыпать землю под постройкой (мост)
    this.cells = new Map();
  }
  set(x, y, z, b, op) {
    if (b === "air") { this.cells.delete(KEY(x, y, z)); return this; }
    this.cells.set(KEY(x, y, z), { x, y, z, b, op });
    return this;
  }
  box(x1, y1, z1, x2, y2, z2, b, op) {
    for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++)
      for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++)
        for (let z = Math.min(z1, z2); z <= Math.max(z1, z2); z++) this.set(x, y, z, b, op);
    return this;
  }
  ring(x1, z1, x2, z2, y, b) {
    for (let x = x1; x <= x2; x++) { this.set(x, y, z1, b); this.set(x, y, z2, b); }
    for (let z = z1; z <= z2; z++) { this.set(x1, y, z, b); this.set(x2, y, z, b); }
    return this;
  }
  walls(x1, z1, x2, z2, y1, y2, b) { for (let y = y1; y <= y2; y++) this.ring(x1, z1, x2, z2, y, b); return this; }
  carve(x1, y1, z1, x2, y2, z2) { return this.box(x1, y1, z1, x2, y2, z2, "air"); }
  entries() { return [...this.cells.values()]; }
  bounds() {
    let x1 = 1e9, y1 = 1e9, z1 = 1e9, x2 = -1e9, y2 = -1e9, z2 = -1e9;
    for (const c of this.cells.values()) {
      if (c.x < x1) x1 = c.x; if (c.y < y1) y1 = c.y; if (c.z < z1) z1 = c.z;
      if (c.x > x2) x2 = c.x; if (c.y > y2) y2 = c.y; if (c.z > z2) z2 = c.z;
    }
    return { x1, y1, z1, x2, y2, z2, w: x2 - x1 + 1, h: y2 - y1 + 1, d: z2 - z1 + 1 };
  }
}

// предмет, который нужно иметь для записи чертежа
function itemFor(c) {
  if (c.op === "water") return "water_bucket";
  return c.b;
}

const PAL = {
  oak:      { n: "дуб",            wall: "oak_planks",        frame: "oak_log",          floor: "spruce_planks",     roof: "oak_planks",        fence: "oak_fence" },
  spruce:   { n: "ель",            wall: "spruce_planks",     frame: "spruce_log",       floor: "dark_oak_planks",   roof: "spruce_planks",     fence: "spruce_fence" },
  birch:    { n: "берёза",         wall: "birch_planks",      frame: "birch_log",        floor: "oak_planks",        roof: "birch_planks",      fence: "birch_fence" },
  dark:     { n: "тёмный дуб",     wall: "dark_oak_planks",   frame: "dark_oak_log",     floor: "spruce_planks",     roof: "dark_oak_planks",   fence: "dark_oak_fence" },
  jungle:   { n: "джунгли",        wall: "jungle_planks",     frame: "jungle_log",       floor: "oak_planks",        roof: "jungle_planks",     fence: "jungle_fence" },
  acacia:   { n: "акация",         wall: "acacia_planks",     frame: "acacia_log",       floor: "dark_oak_planks",   roof: "acacia_planks",     fence: "acacia_fence" },
  cobble:   { n: "булыжник",       wall: "cobblestone",       frame: "oak_log",          floor: "stone",             roof: "stone_bricks",      fence: "cobblestone_wall" },
  stonebr:  { n: "каменный кирпич", wall: "stone_bricks",     frame: "dark_oak_log",     floor: "stone",             roof: "dark_oak_planks",   fence: "cobblestone_wall" },
  sand:     { n: "песчаник",       wall: "sandstone",         frame: "birch_log",        floor: "sandstone",         roof: "sandstone",         fence: "birch_fence" },
  redsand:  { n: "красный песчаник", wall: "red_sandstone",   frame: "acacia_log",       floor: "red_sandstone",     roof: "red_sandstone",     fence: "acacia_fence" },
  white:    { n: "белый бетон",    wall: "white_concrete",    frame: "quartz_block",     floor: "quartz_block",      roof: "gray_concrete",     fence: "birch_fence" },
};
const PAL_KEYS = Object.keys(PAL);
const ROOF_NAMES = { pyramid: "ступенчатая крыша", gable: "двускатная", flat: "плоская с бортиком" };

function addHippedRoof(bp, x1, z1, x2, z2, y, block, layers = 4) {
  for (let n = 0; n < layers; n++) {
    const ax = x1 - 1 + n, az = z1 - 1 + n;
    const bx = x2 + 1 - n, bz = z2 + 1 - n;
    if (ax > bx || az > bz) break;
    bp.ring(ax, az, bx, bz, y + n, block);
  }
  const n = Math.min(layers - 1, Math.floor(Math.min(x2 - x1 + 1, z2 - z1 + 1) / 2));
  const ax = x1 - 1 + n, az = z1 - 1 + n, bx = x2 + 1 - n, bz = z2 + 1 - n;
  if (ax <= bx && az <= bz) bp.box(ax, y + n, az, bx, y + n, bz, block);
}

function addGableRoof(bp, x1, z1, x2, z2, y, block, overhang = 1) {
  const a = z1 - overhang, b = z2 + overhang;
  for (let z = a; z <= b; z++) {
    const rise = Math.min(z - a, b - z);
    for (let x = x1 - overhang; x <= x2 + overhang; x++) bp.set(x, y + rise, z, block);
  }
}

function makeHouse(i, W, D, pal, roof) {
  const P = PAL[pal];
  const floors = i % 4 === 0 ? 1 : 2;
  const bp = new BP("Дома", `Дом ${i}: ${P.n}, ${W}×${D}, ${floors} этаж${floors === 1 ? "" : "а"}`);
  const cx = Math.floor(W / 2), cz = Math.floor(D / 2);
  const upper = floors === 2;
  const roofY = upper ? 8 : 4;

  // Каменный цоколь, пол и наружные стены.
  bp.ring(0, 0, W - 1, D - 1, 0, "stone_bricks");
  bp.box(1, 0, 1, W - 2, 0, D - 2, P.floor);
  bp.walls(0, 0, W - 1, D - 1, 1, 3, P.wall);
  for (const [x, z] of [[0, 0], [W - 1, 0], [0, D - 1], [W - 1, D - 1]])
    for (let y = 1; y <= 3; y++) bp.set(x, y, z, P.frame);

  // Вход, фасадные окна и боковые окна.
  bp.carve(cx, 1, 0, cx, 2, 0);
  for (const x of [2, W - 3]) {
    if (x !== cx) { bp.set(x, 2, 0, "glass_pane"); bp.set(x, 2, D - 1, "glass_pane"); }
  }
  for (const z of [Math.floor(D / 2) - 1, Math.floor(D / 2) + 1]) {
    bp.set(0, 2, z, "glass_pane"); bp.set(W - 1, 2, z, "glass_pane");
  }
  bp.box(1, 4, 1, W - 2, 4, D - 2, P.floor);

  if (upper) {
    bp.walls(0, 0, W - 1, D - 1, 5, 7, P.wall);
    for (const [x, z] of [[0, 0], [W - 1, 0], [0, D - 1], [W - 1, D - 1]])
      for (let y = 5; y <= 7; y++) bp.set(x, y, z, P.frame);
    for (const x of [2, W - 3]) {
      if (x !== cx) { bp.set(x, 6, 0, "glass_pane"); bp.set(x, 6, D - 1, "glass_pane"); }
    }
    bp.set(0, 6, cz, "glass_pane"); bp.set(W - 1, 6, cz, "glass_pane");
    bp.set(cx, 6, 0, "glass_pane");
    // Небольшой балкон над входом.
    bp.box(cx - 2, 4, -2, cx + 2, 4, -1, P.floor);
    bp.box(cx - 2, 5, -2, cx + 2, 5, -2, P.fence);
    bp.set(cx, 5, -2, "air");
  }

  if (roof === "gable") addGableRoof(bp, 0, 0, W - 1, D - 1, roofY, P.roof, 1);
  else if (roof === "pyramid") addHippedRoof(bp, 0, 0, W - 1, D - 1, roofY, P.roof, 4);
  else {
    bp.box(-1, roofY, -1, W, roofY, D, P.roof);
    bp.ring(-1, -1, W, D, roofY + 1, P.wall);
  }

  // Крыльцо с колоннами и дорожкой.
  bp.box(cx - 2, 0, -4, cx + 2, 0, -1, P.floor);
  for (const x of [cx - 2, cx + 2]) {
    bp.set(x, 1, -3, P.frame); bp.set(x, 2, -3, P.frame); bp.set(x, 3, -3, P.frame);
  }
  bp.box(cx - 3, 3, -4, cx + 3, 3, -2, P.roof);
  bp.box(cx - 1, 0, -6, cx + 1, 0, -5, "stone_bricks");

  // Дымоход и оконные цветники.
  const chx = W - 2, chz = D - 2;
  for (let y = 2; y <= roofY + 3; y++) bp.set(chx, y, chz, "stone_bricks");
  bp.set(chx, roofY + 4, chz, "cobblestone");
  for (const x of [2, W - 3]) {
    bp.set(x, 1, 1, "oak_leaves");
    bp.set(x, 1, D - 2, "oak_leaves");
  }
  bp.set(cx, 0, -7, "glowstone");
  return bp;
}

function makeMansion(variant) {
  if (variant === 1) {
    const bp = new BP("Особняки", "Особняк «Модерн» 31×25 — две галереи, панорамные окна, терраса");
    const wall = "white_concrete", trim = "black_concrete", glass = "glass_pane";
    const rects = [[4, 4, 26, 20], [0, 8, 8, 17], [22, 8, 30, 17]];
    for (const [x1, z1, x2, z2] of rects) {
      bp.box(x1, 0, z1, x2, 0, z2, "stone_bricks");
      bp.box(x1 + 1, 0, z1 + 1, x2 - 1, 0, z2 - 1, "quartz_block");
      bp.walls(x1, z1, x2, z2, 1, 4, wall);
      for (const [x, z] of [[x1, z1], [x2, z1], [x1, z2], [x2, z2]])
        for (let y = 1; y <= 4; y++) bp.set(x, y, z, trim);
    }
    // Панорамные окна на первом этаже.
    for (let x = 7; x <= 23; x += 2) {
      for (let y = 2; y <= 3; y++) { bp.set(x, y, 4, glass); bp.set(x, y, 20, glass); }
    }
    for (let z = 7; z <= 17; z += 2) {
      for (let y = 2; y <= 3; y++) { bp.set(4, y, z, glass); bp.set(26, y, z, glass); }
    }
    bp.carve(14, 1, 4, 16, 3, 4);
    bp.carve(8, 1, 12, 8, 2, 13); bp.carve(22, 1, 12, 22, 2, 13);

    // Второй этаж — центральная жилая часть.
    bp.box(6, 5, 6, 24, 5, 18, "quartz_block");
    bp.walls(6, 6, 24, 18, 6, 9, wall);
    for (const [x, z] of [[6, 6], [24, 6], [6, 18], [24, 18]])
      for (let y = 6; y <= 9; y++) bp.set(x, y, z, trim);
    for (let x = 8; x <= 22; x += 2) {
      bp.set(x, 7, 6, glass); bp.set(x, 8, 6, glass);
      bp.set(x, 7, 18, glass); bp.set(x, 8, 18, glass);
    }
    bp.carve(14, 6, 6, 16, 8, 6);
    // Передняя терраса с ограждением.
    bp.box(10, 5, 2, 20, 5, 5, "quartz_block");
    bp.ring(10, 2, 20, 5, 6, "glass_pane");
    bp.carve(14, 6, 5, 16, 6, 5);

    // Плоские ступенчатые крыши и навесы над боковыми крыльями.
    bp.box(3, 5, 3, 27, 5, 21, trim);
    bp.box(5, 10, 5, 25, 10, 19, trim);
    bp.ring(5, 5, 25, 19, 11, wall);
    bp.box(1, 5, 7, 7, 5, 18, trim);
    bp.box(23, 5, 7, 29, 5, 18, trim);

    // Входная стеклянная галерея и лестница.
    bp.box(11, 0, 0, 19, 0, 4, "stone_bricks");
    for (const x of [11, 19]) for (let y = 1; y <= 4; y++) bp.set(x, y, 2, trim);
    bp.box(12, 4, 0, 18, 4, 4, "quartz_block");
    bp.box(14, 0, -2, 16, 0, -1, "light_blue_concrete");

    // Бассейн-декор из голубого бетона и низкие клумбы.
    bp.box(4, 0, -2, 5, 0, -1, "light_blue_concrete");
    bp.ring(3, -3, 7, 1, 0, "quartz_block");
    for (const [x, z] of [[1, 4], [29, 21]]) {
      bp.box(x, 0, z, x + 1, 0, z + 1, "stone_bricks");
    }
    for (const z of [-5, -4]) bp.box(13, 0, z, 17, 0, z, "stone_bricks");
    return bp;
  }

  // Большой каменно-деревянный особняк: центральный двухэтажный корпус,
  // два крыла, высокие угловые башни, балкон и парадный вход.
  const bp = new BP("Особняки", "Особняк «Королевский» 31×25 — два этажа, башни, балкон, парадный вход");
  const stone = "stone_bricks", wall = "spruce_planks", beam = "dark_oak_log", roof = "dark_oak_planks";
  const wings = [[5, 5, 25, 20, 5], [0, 8, 10, 18, 3], [20, 8, 30, 18, 3]];
  for (const [x1, z1, x2, z2, top] of wings) {
    bp.box(x1, 0, z1, x2, 0, z2, stone);
    bp.box(x1 + 1, 0, z1 + 1, x2 - 1, 0, z2 - 1, "spruce_planks");
    bp.walls(x1, z1, x2, z2, 1, top, wall);
    for (const [x, z] of [[x1, z1], [x2, z1], [x1, z2], [x2, z2]])
      for (let y = 1; y <= top; y++) bp.set(x, y, z, beam);
    // Разделительные балки и парные окна.
    for (let x = x1 + 3; x < x2 - 1; x += 4) {
      bp.set(x, 2, z1, "glass_pane"); bp.set(x, 3, z1, "glass_pane");
      bp.set(x, 2, z2, "glass_pane"); bp.set(x, 3, z2, "glass_pane");
    }
    for (let z = z1 + 3; z < z2 - 1; z += 4) {
      bp.set(x1, 2, z, "glass_pane"); bp.set(x1, 3, z, "glass_pane");
      bp.set(x2, 2, z, "glass_pane"); bp.set(x2, 3, z, "glass_pane");
    }
  }
  // Связи между тремя корпусами и центральный вход.
  bp.carve(10, 1, 12, 10, 3, 14);
  bp.carve(20, 1, 12, 20, 3, 14);
  bp.carve(14, 1, 5, 16, 3, 5);

  // Верхний этаж центрального корпуса.
  bp.box(7, 5, 7, 23, 5, 18, "spruce_planks");
  bp.walls(7, 7, 23, 18, 6, 10, wall);
  for (const [x, z] of [[7, 7], [23, 7], [7, 18], [23, 18]])
    for (let y = 6; y <= 10; y++) bp.set(x, y, z, beam);
  for (let x = 9; x <= 21; x += 3) {
    bp.set(x, 8, 7, "glass_pane"); bp.set(x, 9, 7, "glass_pane");
    bp.set(x, 8, 18, "glass_pane"); bp.set(x, 9, 18, "glass_pane");
  }
  bp.carve(14, 6, 7, 16, 8, 7);

  // Главная кровля центрального корпуса — четыре ступени.
  addHippedRoof(bp, 7, 7, 23, 18, 11, roof, 3);
  // Кровли боковых крыльев.
  addHippedRoof(bp, 0, 8, 10, 18, 5, roof, 2);
  addHippedRoof(bp, 20, 8, 30, 18, 5, roof, 2);

  // Две высокие башни по фасаду.
  for (const [tx, tz] of [[1, 6], [27, 6]]) {
    bp.box(tx, 0, tz, tx + 2, 0, tz + 2, stone);
    bp.walls(tx, tz, tx + 2, tz + 2, 1, 7, stone);
    for (const [x, z] of [[tx, tz], [tx + 2, tz], [tx, tz + 2], [tx + 2, tz + 2]])
      for (let y = 1; y <= 7; y++) bp.set(x, y, z, beam);
    bp.set(tx + 1, 3, tz, "glass_pane"); bp.set(tx + 1, 4, tz, "glass_pane");
    bp.set(tx, 3, tz + 1, "glass_pane"); bp.set(tx, 4, tz + 1, "glass_pane");
    bp.ring(tx, tz, tx + 2, tz + 2, 8, stone);
    bp.set(tx + 1, 9, tz + 1, roof);
  }

  // Парадное крыльцо, балкон и колонны.
  bp.box(11, 0, 0, 19, 0, 5, stone);
  bp.box(12, 0, 1, 18, 0, 4, "spruce_planks");
  for (const x of [12, 18]) for (const z of [1, 4])
    for (let y = 1; y <= 5; y++) bp.set(x, y, z, beam);
  bp.box(12, 5, 0, 18, 5, 5, roof);
  bp.box(10, 5, 3, 20, 5, 5, "spruce_planks");
  bp.ring(10, 3, 20, 5, 6, "oak_fence");
  bp.carve(14, 6, 5, 16, 6, 5);
  bp.box(13, 0, -2, 17, 0, -1, stone);
  bp.box(12, 0, -4, 18, 0, -3, "cobblestone");

  // Дымоходы, фонари и аккуратная входная дорожка.
  for (const [x, z] of [[6, 17], [24, 17]]) {
    for (let y = 6; y <= 13; y++) bp.set(x, y, z, stone);
    bp.set(x, 14, z, "cobblestone");
  }
  for (const [x, z] of [[10, 1], [20, 1], [1, 4], [29, 4]]) bp.set(x, 1, z, "glowstone");
  for (const x of [9, 10, 20, 21]) {
    bp.set(x, 0, -5, stone);
    bp.set(x, 1, -5, "oak_leaves");
  }
  for (let z = -7; z <= -1; z++) bp.set(15, 0, z, "stone_bricks");
  return bp;
}

function makeCastle(variant) {
  const S = variant === 1 ? 25 : 19;
  const bp = new BP("Замки", variant === 1 ? "Замок большой 25×25" : "Замок малый 19×19");
  const W = "stone_bricks", F = "cobblestone";
  const M = S - 1;
  bp.walls(0, 0, M, M, 0, 4, W);
  for (let i = 0; i <= M; i += 2) { bp.set(i, 5, 0, W); bp.set(i, 5, M, W); bp.set(0, 5, i, W); bp.set(M, 5, i, W); }
  const tower = (tx, tz) => {
    bp.box(tx, 0, tz, tx + 4, 0, tz + 4, F);
    bp.walls(tx, tz, tx + 4, tz + 4, 1, 5, W);
    for (let i = 0; i <= 4; i += 2) { bp.set(tx + i, 6, tz, W); bp.set(tx + i, 6, tz + 4, W); bp.set(tx, 6, tz + i, W); bp.set(tx + 4, 6, tz + i, W); }
    bp.set(tx + 2, 2, tz, "glass_pane"); bp.set(tx, 2, tz + 2, "glass_pane");
  };
  tower(0, 0); tower(M - 4, 0); tower(0, M - 4); tower(M - 4, M - 4);
  const cx = Math.floor(M / 2);
  bp.carve(cx - 1, 1, 0, cx + 1, 3, 0);                 // ворота
  for (let x = cx - 1; x <= cx + 1; x++) bp.set(x, 4, 0, "dark_oak_planks");
  bp.carve(2, 1, 4, 2, 2, 4); bp.carve(M - 2, 1, 4, M - 2, 2, 4); // входы в передние башни
  bp.carve(2, 1, M - 4, 2, 2, M - 4); bp.carve(M - 2, 1, M - 4, M - 2, 2, M - 4);
  // донжон
  const k1 = cx - 4, k2 = cx + 4, kz1 = Math.floor(M / 2) - 2, kz2 = kz1 + 8;
  bp.box(k1, 0, kz1, k2, 0, kz2, F);
  bp.walls(k1, kz1, k2, kz2, 1, 5, W);
  for (let x = k1; x <= k2; x += 2) { bp.set(x, 6, kz1, W); bp.set(x, 6, kz2, W); }
  for (let z = kz1; z <= kz2; z += 2) { bp.set(k1, 6, z, W); bp.set(k2, 6, z, W); }
  bp.carve(cx, 1, kz1, cx, 3, kz1);
  for (const x of [k1 + 2, k2 - 2]) { bp.set(x, 3, kz1, "glass_pane"); bp.set(x, 3, kz2, "glass_pane"); }
  bp.set(cx, 3, kz2 - 1, "glowstone");
  return bp;
}

function makeFarm(kind) {
  const S = 27;
  const names = { potato: "Ферма картошки большая 27×27", carrot: "Ферма моркови большая 27×27", wart: "Ферма незер-нароста большая 27×27" };
  const bp = new BP("Фермы", names[kind], { lift: 0, noFill: false });
  for (let x = 0; x < S; x++) {
    for (let z = 0; z < S; z++) {
      if (kind === "wart") {
        bp.set(x, 0, z, "soul_sand");
        bp.set(x, 1, z, "nether_wart", "plant");
      } else if (x % 9 === 4 && z % 9 === 4) {
        bp.set(x, 0, z, "water", "water");
      } else {
        bp.set(x, 0, z, "farmland", "till");
        bp.set(x, 1, z, kind, "plant");
      }
    }
  }
  return bp;
}

// статуя по трафарету: строки сверху вниз, depth — толщина
function makeStatue(name, rows, legend, depth, baseW) {
  const bp = new BP("Статуи", name);
  const W = Math.max(baseW, ...rows.map((r) => r.length));
  const total = W + 2, dd = depth + 2;
  bp.box(0, 0, 0, total - 1, 0, dd - 1, "stone_bricks");
  const ox = 1 + Math.floor((W - Math.max(...rows.map((r) => r.length))) / 2);
  rows.forEach((row, ri) => {
    const y = rows.length - ri;
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === ".") continue;
      for (let z = 0; z < depth; z++) bp.set(ox + i, y, 1 + z, legend[ch]);
    }
  });
  return bp;
}

const STATUES = () => [
  makeStatue("Статуя: меч в камне", [".I.", ".I.", ".I.", ".I.", "GGG", ".H."], { I: "iron_block", G: "gold_block", H: "dark_oak_log" }, 1, 5),
  makeStatue("Статуя: обелиск", ["..S..", ".SSS.", ".SSS.", "SSSSS", "SSSSS", "SSSSS"], { S: "polished_andesite" }, 3, 5),
  makeStatue("Статуя: крипер", ["GGGG", "KGGK", "GKKG", ".GG.", ".GG.", "GGGG"], { G: "lime_concrete", K: "black_concrete" }, 3, 5),
  makeStatue("Статуя: рыцарь", [".III.", ".IKI.", "IIIII", ".III.", ".I.I.", ".I.I."], { I: "iron_block", K: "black_concrete" }, 3, 5),
  makeStatue("Статуя: сердце", ["RR.RR", "RRRRR", ".RRR.", "..R.."], { R: "red_concrete" }, 3, 5),
  makeStatue("Статуя: дерево", [".LLL.", "LLLLL", "LLLLL", ".LLL.", "..T..", "..T.."], { L: "oak_leaves", T: "oak_log" }, 3, 5),
];

function makeOthers() {
  const out = [];
  { // колодец
    const bp = new BP("Прочее", "Колодец с крышей");
    bp.walls(0, 0, 2, 2, 0, 1, "cobblestone");
    bp.set(1, 0, 1, "water", "water");
    for (const [x, z] of [[0, 0], [2, 0], [0, 2], [2, 2]]) { bp.set(x, 2, z, "oak_fence"); bp.set(x, 3, z, "oak_fence"); }
    bp.box(0, 4, 0, 2, 4, 2, "oak_planks");
    out.push(bp);
  }
  { // беседка
    const bp = new BP("Прочее", "Беседка 5×5");
    bp.box(0, 0, 0, 4, 0, 4, "oak_planks");
    for (const [x, z] of [[0, 0], [4, 0], [0, 4], [4, 4]]) for (let y = 1; y <= 3; y++) bp.set(x, y, z, "oak_log");
    for (let i = 1; i <= 3; i++) { bp.set(i, 1, 4, "oak_fence"); bp.set(0, 1, i, "oak_fence"); bp.set(4, 1, i, "oak_fence"); if (i !== 2) bp.set(i, 1, 0, "oak_fence"); }
    bp.box(0, 4, 0, 4, 4, 4, "spruce_planks"); bp.box(1, 5, 1, 3, 5, 3, "spruce_planks"); bp.set(2, 6, 2, "spruce_planks");
    out.push(bp);
  }
  { // башня
    const bp = new BP("Прочее", "Сторожевая башня 5×5");
    bp.box(0, 0, 0, 4, 0, 4, "cobblestone");
    bp.walls(0, 0, 4, 4, 1, 5, "stone_bricks");
    for (let i = 0; i <= 4; i += 2) { bp.set(i, 6, 0, "stone_bricks"); bp.set(i, 6, 4, "stone_bricks"); bp.set(0, 6, i, "stone_bricks"); bp.set(4, 6, i, "stone_bricks"); }
    bp.carve(2, 1, 0, 2, 2, 0); bp.set(2, 3, 4, "glass_pane"); bp.set(0, 3, 2, "glass_pane"); bp.set(4, 3, 2, "glass_pane"); bp.set(2, 5, 2, "glowstone");
    out.push(bp);
  }
  { // фонтан
    const bp = new BP("Прочее", "Фонтан 7×7");
    bp.ring(0, 0, 6, 6, 0, "stone_bricks"); bp.ring(0, 0, 6, 6, 1, "stone_bricks");
    bp.box(1, 0, 1, 5, 0, 5, "stone");
    for (let y = 0; y <= 3; y++) bp.set(3, y, 3, "stone_bricks");
    bp.set(3, 4, 3, "water", "water");
    out.push(bp);
  }
  { // конюшня
    const bp = new BP("Прочее", "Конюшня 11×5");
    bp.box(0, 0, 0, 10, 0, 4, "oak_planks");
    bp.walls(0, 0, 10, 4, 1, 3, "spruce_planks");
    bp.carve(1, 1, 0, 9, 3, 0);
    for (const x of [0, 5, 10]) for (let y = 1; y <= 3; y++) bp.set(x, y, 0, "oak_log");
    for (const x of [3, 7]) for (let z = 1; z <= 3; z++) bp.set(x, 1, z, "oak_fence");
    bp.box(0, 4, 0, 10, 4, 4, "dark_oak_planks"); bp.box(0, 5, 1, 10, 5, 3, "dark_oak_planks");
    out.push(bp);
  }
  { // амбар
    const bp = new BP("Прочее", "Амбар 9×13");
    bp.box(0, 0, 0, 8, 0, 12, "oak_planks");
    bp.walls(0, 0, 8, 12, 1, 4, "dark_oak_planks");
    for (const [x, z] of [[0, 0], [8, 0], [0, 12], [8, 12]]) for (let y = 1; y <= 4; y++) bp.set(x, y, z, "oak_log");
    bp.carve(3, 1, 0, 5, 3, 0);
    for (const z of [3, 6, 9]) { bp.set(0, 2, z, "glass_pane"); bp.set(8, 2, z, "glass_pane"); }
    bp.box(0, 5, 0, 8, 5, 12, "spruce_planks"); bp.box(1, 6, 0, 7, 6, 12, "spruce_planks");
    out.push(bp);
  }
  { // мост
    const bp = new BP("Прочее", "Мост 3×15", { noFill: true });
    bp.box(0, 0, 0, 2, 0, 14, "oak_planks");
    for (let z = 0; z <= 14; z++) { bp.set(0, 1, z, "oak_fence"); bp.set(2, 1, z, "oak_fence"); }
    out.push(bp);
  }
  { // ограда
    const bp = new BP("Прочее", "Ограда 15×15 с воротами");
    bp.ring(0, 0, 14, 14, 0, "oak_fence");
    bp.set(7, 0, 0, "air");
    out.push(bp);
  }
  { // маяк
    const bp = new BP("Прочее", "Маяк 5×5");
    bp.box(0, 0, 0, 4, 0, 4, "stone_bricks");
    bp.walls(0, 0, 4, 4, 1, 2, "white_concrete");
    bp.walls(1, 1, 3, 3, 3, 5, "white_concrete");
    bp.carve(2, 1, 0, 2, 2, 0);
    bp.box(1, 6, 1, 3, 6, 3, "glowstone");
    out.push(bp);
  }
  return out;
}

function buildCatalog() {
  const list = [];
  const sizes = [[9, 7], [9, 9], [11, 9], [11, 11], [13, 9], [15, 11]];
  const roofs = ["pyramid", "gable", "flat"];
  for (let i = 1; i <= 24; i++) {
    const [w, d] = sizes[(i - 1) % sizes.length];
    list.push(makeHouse(i, w, d, PAL_KEYS[(i - 1) % PAL_KEYS.length], roofs[Math.floor((i - 1) / 2) % 3]));
  }
  list.push(makeMansion(0), makeMansion(1), makeCastle(0), makeCastle(1));
  list.push(makeFarm("potato"), makeFarm("carrot"), makeFarm("wart"));
  list.push(...STATUES(), ...makeOthers());
  list.forEach((bp, i) => { bp.id = i + 1; });
  const over = list.filter((bp) => bp.cells.size > 2304);
  if (over.length) throw new Error(`AutoBuild: превышен лимит 36 стаков: ${over.map((b) => `${b.name} (${b.cells.size})`).join(", ")}`);
  return list;
}

// ---- материалы ----
function materialsOf(bp) {
  const m = new Map();
  let hoe = false;
  for (const c of bp.entries()) {
    const it = itemFor(c);
    if (c.op === "till") { hoe = true; m.set("dirt", (m.get("dirt") || 0) + 1); continue; } // худший случай: земля не подходит
    m.set(it, (m.get(it) || 0) + 1);
  }
  return { items: m, hoe };
}

function fmtStacks(n) {
  const s = Math.floor(n / 64), r = n % 64;
  return s > 0 ? `${n} (${s} ст.${r ? " + " + r : ""})` : `${n}`;
}

// ---- поворот ----
function rotateCell(x, z, w, d, r) {
  switch (r & 3) {
    case 1: return [d - 1 - z, x];
    case 2: return [w - 1 - x, d - 1 - z];
    case 3: return [z, w - 1 - x];
    default: return [x, z];
  }
}

// ============================================================================
//                                МОДУЛЬ
// ============================================================================
function computeRotation(eye, target) {
  const dx = target.x - eye.x, dy = target.y - eye.y, dz = target.z - eye.z;
  const dXZ = Math.sqrt(dx * dx + dz * dz);
  return new utils.Vector2((Math.atan2(-dy, dXZ) * 180) / Math.PI, (Math.atan2(-dx, dz) * 180) / Math.PI);
}
function faceToward(eye, pos) {
  const ex = eye.x - (pos.x + 0.5), ey = eye.y - (pos.y + 0.5), ez = eye.z - (pos.z + 0.5);
  const ax = Math.abs(ex), ay = Math.abs(ey), az = Math.abs(ez);
  if (ay >= ax && ay >= az) return ey > 0 ? 1 : 0;
  if (ax >= az) return ex > 0 ? 5 : 4;
  return ez > 0 ? 3 : 2;
}
const nameOf = (b) => { try { return String((b && b.name) || "").toLowerCase().replace("minecraft:", ""); } catch (_) { return ""; } };
const itemNameOf = (st) => { try { return String((st && st.definition && st.definition.name) || "").toLowerCase().replace("minecraft:", ""); } catch (_) { return ""; } };

const LIQ = /^(water|flowing_water|lava|flowing_lava)$/;
const DANGER = /cactus|magma|fire|campfire|sweet_berry|wither_rose|powder_snow|cobweb|web/;
const REPLACEABLE = /^(short_grass|tallgrass|tall_grass|fern|large_fern|deadbush|dead_bush|snow_layer|vine|double_plant|red_flower|yellow_flower)$|flower$|^seagrass$/;
const INTERACTABLE = /chest|barrel|table|furnace|smoker|door|trapdoor|gate|button|lever|bed|anvil|shulker|hopper|dispenser|dropper|bell|loom|note_block|jukebox|cauldron|brewing|enchant|lectern|grindstone|stonecutter|beacon|composter|sign/;
const ONLY_FROM_BELOW = /_log$|_wood$|stem$|hyphae$|quartz_block$|pillar|_slab$|^glowstone$|lantern/;
const TILLABLE = /^(dirt|grass_block|grass_path|dirt_path)$/;

const CAT0 = buildCatalog();

defineModule(
  { name: "AutoBuild", togglable: true, defaultState: false },
  {
    build: { type: "enum", name: "Постройка", values: CAT0.map((b) => `${b.id}. ${b.name}`), def: `${CAT0[0].id}. ${CAT0[0].name}` },
    startAction: { type: "trigger", name: "▶ НАЧАТЬ СТРОИТЬ" },
    pauseAction: { type: "trigger", name: "Ⅱ ПАУЗА" },
    resumeAction: { type: "trigger", name: "▶ ПРОДОЛЖИТЬ" },
    stopAction: { type: "trigger", name: "■ ОСТАНОВИТЬ" },
    setCenterAction: { type: "trigger", name: "◎ ВЗЯТЬ МОЮ ПОЗИЦИЮ КАК ЦЕНТР" },
    matsAction: { type: "trigger", name: "▤ ПОКАЗАТЬ МАТЕРИАЛЫ" },
    statusText: { type: "string", name: "Состояние", def: "Ожидание" },
    ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`m${i + 1}`, { type: "string", name: `Материалы ${i + 1}`, def: "" }])),
    rotation: { type: "number", name: "Поворот (×90°)", def: 0, min: 0, max: 3, step: 1 },
    useCoords: { type: "boolean", name: "Строить по центру из меню", def: false },
    cx: { type: "number", name: "Центр: X", def: 0, min: -30000000, max: 30000000, step: 1 },
    cy: { type: "number", name: "Центр: Y (блок земли)", def: 64, min: -64, max: 320, step: 1 },
    cz: { type: "number", name: "Центр: Z", def: 0, min: -30000000, max: 30000000, step: 1 },
    digSite: { type: "boolean", name: "Копать и выравнивать площадку", def: true },
    margin: { type: "number", name: "Запас площадки вокруг (блоки)", def: 1, min: 0, max: 3, step: 1 },
    reach: { type: "number", name: "Дальность взаимодействия", def: 4.5, min: 3, max: 5.5, step: 0.5 },
    placeDelay: { type: "number", name: "Задержка установки (тики)", def: 1, min: 1, max: 6, step: 1 },
    aimWait: { type: "number", name: "Ожидание наведения (тики)", def: 1, min: 1, max: 4, step: 1 },
    jitter: { type: "number", name: "Разброс задержки (±тики)", def: 0, min: 0, max: 2, step: 1 },
    spareSlot: { type: "number", name: "Слот хотбара при заполненном хотбаре (1-9)", def: 9, min: 1, max: 9, step: 1 },
    announce: { type: "boolean", name: "Подробные сообщения в чат", def: false },
  },
  (ctx) => {
    const catalog = buildCatalog();
    const getPlayer = () => ctx.session?.entityState?.localPlayer;
    const getController = () => ctx.session?.itemState?.controller;
    const level = () => ctx.session?.levelState;
    const dbg = (m) => { try { console.log("[AutoBuild]", m); } catch (_) {} };
    const say = (m, force) => { if (!force && !ctx.options.announce.value) return; try { ctx.session.sendChatMessage(`§6[AutoBuild]§r ${m}`); } catch (_) {} };
    const setStatus = (m) => { try { ctx.options.statusText.value = String(m).replace(/§./g, ""); } catch (_) {} };
    const rnd = (base) => { const j = ctx.options.jitter.value; return j <= 0 ? base : Math.max(1, base + Math.floor(Math.random() * (2 * j + 1)) - j); };

    // ---------- состояние ----------
    let active = false;
    let phase = "idle";      // idle | goto | prep | work | wait_mat | paused
    let run = null;
    let cur = null;
    let opI = 0, tries = 0, wait = 0, breakTicks = 0, verifyWait = 0;
    let cooldown = 0;
    let aim = null, aimKey = "", aimTicks = 0;
    let invStage = 0, invSrc = -1, invDest = -1, weOpenedInv = false;
    let lastWarn = 0, lastPct = -1, prepList = [], prepI = 0, pausedFrom = null;
    let autoToolPrev = null;
    // Baritone
    let walking = false, walkTicks = 0, walkFail = false, gotoResult = null;
    let pendingStart = null, savedSettings = null, lastSel = -1, menuTick = 0;
    let walkGoal = null, arriveT = 0, stillT = 0, lastWp = null, evSeen = 0;
    let scaffoldMode = false;

    // ---------- Baritone ----------
    // session.baritone создаётся при первом чтении (бросает, если нет StartGame или в клиенте нет Baritone).
    // session.hasBaritone — только «уже создан», поэтому как проверку доступности его использовать нельзя.
    const hasB = () => { try { return !!ctx.session.baritone; } catch (_) { return false; } };
    const hasBBuilt = () => { try { return !!ctx.session.hasBaritone; } catch (_) { return false; } };
    const bar = () => ctx.session.baritone;
    const unwrap = (o) => (o && typeof o === "object" && "value" in o ? o.value : o);

    function setScaffoldMode(on) {
      scaffoldMode = !!on;
      try { if (hasBBuilt()) bar().setSettings({ allowBreak: false, allowPlace: !!on, allowParkourPlace: false }); } catch (e) { dbg(`режим высоты: ${e}`); }
    }
    function walkTo(x, y, z, range, scaffold = false) {
      if (!hasB()) return false;
      try { bar().cancel(); } catch (_) {}
      try {
        setScaffoldMode(scaffold);
        bar().setGoalAndPath({ type: "near", x, y, z, range });
        walking = true; walkTicks = 0; walkFail = false;
        walkGoal = { x, y, z, range, scaffold };
        arriveT = 0; stillT = 0; lastWp = null;
        clearAim();
        return true;
      } catch (e) { setScaffoldMode(false); dbg(`baritone: ${e}`); return false; }
    }
    function stopWalk() {
      walking = false; walkFail = false;
      setScaffoldMode(false);
      try { if (hasBBuilt()) bar().cancel(); } catch (_) {}
    }
    // Свой контроль ходьбы: не зависим от формата событий Baritone.
    // "ok" — стоим у цели, "stuck" — Baritone остановился (дошёл/сдался), d — расстояние до цели.
    function pollWalk(p) {
      if (!walking || !walkGoal) return null;
      const g = walkGoal, pos = p.position;
      const d = Math.hypot(pos.x - (g.x + 0.5), pos.z - (g.z + 0.5));
      if (d <= g.range + 0.9 && Math.abs(pos.y - g.y) <= 2) { if (++arriveT >= 6) return { s: "ok", d }; } else arriveT = 0;
      if (lastWp && Math.hypot(pos.x - lastWp.x, pos.z - lastWp.z) + Math.abs(pos.y - lastWp.y) < 0.05) {
        if (++stillT >= 80) return { s: "stuck", d };
      } else { stillT = 0; lastWp = { x: pos.x, y: pos.y, z: pos.z }; }
      return null;
    }
    function onPath(e) {
      if (evSeen < 8 && ctx.options.announce.value) { // диагностика только по запросу
        evSeen++;
        let raw = ""; try { raw = typeof e === "string" ? e : JSON.stringify(e); } catch (_) { raw = String(e); }
        say(`§8[событие Baritone] §7${String(raw).slice(0, 120)}`);
      }
      if (!active || !walking) return;
      let n = "";
      try { n = String(typeof e === "string" ? e : (e && (e.type || e.name || e.event)) || e).toUpperCase(); } catch (_) {}
      if (n.includes("AT_GOAL")) {
        walking = false;
        setScaffoldMode(false);
        if (phase === "goto") gotoResult = "ok";
      } else if (n.includes("CALC_FAILED")) {
        walking = false;
        setScaffoldMode(false);
        if (phase === "goto") gotoResult = "fail"; else walkFail = true;
      }
      // CANCELED игнорируем: мы сами отменяем старую цель перед новой
    }

    // ---------- мир ----------
    const bAt = (x, y, z) => { try { return level().getBlock(x, y, z); } catch (_) { return null; } };
    const nmAt = (x, y, z) => nameOf(bAt(x, y, z));
    function isPass(x, y, z) {
      const b = bAt(x, y, z); if (!b) return false;
      const n = nameOf(b);
      if (n === "air") return true;
      if (LIQ.test(n) || DANGER.test(n)) return false;
      const cs = b.meta && b.meta.collisionShape;
      return !!cs && cs.length === 0;
    }
    function isFloor(x, y, z) {
      const b = bAt(x, y, z); if (!b) return false;
      const n = nameOf(b);
      if (n === "air" || LIQ.test(n) || DANGER.test(n)) return false;
      const cs = b.meta && b.meta.collisionShape;
      return !!cs && cs.length > 0;
    }
    const canStand = (x, y, z) => isPass(x, y, z) && isPass(x, y + 1, z) && isFloor(x, y - 1, z);
    const eyeOf = (p) => p.eyePosition || new utils.Vector3(p.position.x, p.position.y + REACH_Y_EYE, p.position.z);
    const R = () => ctx.options.reach.value - 0.3;

    // ---------- поворот ----------
    function setAim(x, y, z) {
      aim = new utils.Vector3(x + 0.5, y + 0.5, z + 0.5);
      const k = KEY(x, y, z);
      if (k === aimKey) aimTicks++; else { aimKey = k; aimTicks = 0; }
    }
    const aimed = () => aimTicks >= ctx.options.aimWait.value;
    function clearAim() { aim = null; aimKey = ""; aimTicks = 0; }

    // ---------- инвентарь ----------
    function invCount(item) {
      const p = getPlayer(); const c = p && p.inventory && p.inventory.content; if (!c) return 0;
      let n = 0;
      for (let i = 0; i < Math.min(36, c.length); i++) if (c[i] && itemNameOf(c[i]) === item) n += c[i].amount;
      return n;
    }
    const invHasPred = (p, pred) => { const c = p.inventory.content; for (let i = 0; i < Math.min(36, c.length); i++) if (c[i] && pred(itemNameOf(c[i]))) return true; return false; };

    function openInv(p) {
      const it = ctx.session.itemState;
      if (it.openForm) return false;
      const c = it.openContainer;
      if (c && c !== p.inventory) return false;
      if (c !== p.inventory) it.simulateOpenInventory();
      weOpenedInv = true;
      return true;
    }
    function closeInv() {
      if (!weOpenedInv) return;
      weOpenedInv = false;
      try { ctx.session.itemState.closeContainer(); } catch (e) { dbg(`закрытие инвентаря: ${e}`); }
    }
    // -1 — идёт перенос, -2 — предмета нет в инвентаре, иначе слот хотбара
    function ensureHotbar(p, pred, allowSpare = true) {
      const c = p.inventory.content;
      for (let i = 0; i < 9; i++) if (c[i] && pred(itemNameOf(c[i]))) return i;
      let dest = -1;
      for (let i = 0; i < 9; i++) if (!c[i]) { dest = i; break; }
      if (dest === -1) { if (!allowSpare) return -3; dest = ctx.options.spareSlot.value - 1; }
      for (let i = 9; i < 36; i++) {
        if (c[i] && pred(itemNameOf(c[i]))) {
          try {
            if (!openInv(p)) { cooldown = 10; return -1; }
            invStage = 1; invSrc = i; invDest = dest; cooldown = rnd(3);
          } catch (e) { dbg(`инвентарь: ${e}`); closeInv(); invStage = 0; cooldown = 10; }
          return -1;
        }
      }
      return -2;
    }
    function holdSlot(p, slot) {
      if (p.inventory.clientSelectedSlot === slot) return true;
      p.inventory.setHotbarSlot(slot, true);
      cooldown = rnd(2);
      return false;
    }
    function stepInv(p) {
      if (cooldown > 0) { cooldown--; return; }
      if (invStage === 1) {
        const c = p.inventory.content;
        if (c && c[invSrc]) { try { getController().moveItem(p.inventory, invSrc, p.inventory, invDest); } catch (e) { dbg(`перенос: ${e}`); } }
        invStage = 2; cooldown = rnd(3);
      } else { closeInv(); invStage = 0; cooldown = rnd(3); }
    }

    // ---------- AutoTool ----------
    function setAutoTool(on) {
      try {
        const m = moduleManager.getModule("Auto Tool") || moduleManager.getModule("AutoTool");
        if (!m) return;
        if (on) { if (autoToolPrev === null) autoToolPrev = m.state.value; m.state.value = true; }
        else if (autoToolPrev !== null) { m.state.value = autoToolPrev; autoToolPrev = null; }
      } catch (_) {}
    }

    // ---------- план работ ----------
    function makePlan(bp, ox, oy, oz, rot) {
      const b = bp.bounds();
      const W = b.w, D = b.d;
      const cells = [];
      for (const c of bp.entries()) {
        const [rx, rz] = rotateCell(c.x - b.x1, c.z - b.z1, W, D, rot);
        cells.push({ x: ox + rx, y: oy + bp.lift + c.y, z: oz + rz, b: c.b, op: c.op });
      }
      const w2 = rot & 1 ? D : W, d2 = rot & 1 ? W : D;
      const baseY = oy;
      const queue = [];
      const margin = ctx.options.margin.value;
      const maxY = Math.max(...cells.map((c) => c.y)) + 1;

      let dig = 0, fill = 0;
      if (ctx.options.digSite.value) {
        const clear = [];
        for (let x = ox - margin; x < ox + w2 + margin; x++) {
          for (let z = oz - margin; z < oz + d2 + margin; z++) {
            for (let y = baseY + 1; y <= maxY; y++) {
              const n = nmAt(x, y, z);
              if (n && n !== "air" && !LIQ.test(n)) clear.push({ k: "clear", x, y, z });
            }
          }
        }
        clear.sort((a, c) => c.y - a.y || a.x - c.x || (a.x % 2 ? c.z - a.z : a.z - c.z));
        dig = clear.length;
        queue.push(...clear);
        if (!bp.noFill) {
          const cols = new Set(cells.filter((c) => c.y === baseY + bp.lift).map((c) => `${c.x},${c.z}`));
          const fills = [];
          for (const col of cols) {
            const [x, z] = col.split(",").map(Number);
            for (let y = baseY; y >= baseY - 3; y--) {
              const n = nmAt(x, y, z);
              if (n === "air" || LIQ.test(n) || REPLACEABLE.test(n)) fills.push({ k: "fill", x, y, z, b: "@filler" });
              else break;
            }
          }
          fills.sort((a, c) => a.y - c.y || a.x - c.x || a.z - c.z);
          fill = fills.length;
          queue.push(...fills);
        }
      }

      const byY = new Map();
      for (const c of cells) { if (!byY.has(c.y)) byY.set(c.y, []); byY.get(c.y).push(c); }
      for (const y of [...byY.keys()].sort((a, c) => a - c)) {
        const row = byY.get(y);
        row.sort((a, c) => a.x - c.x || (a.x % 2 ? c.z - a.z : a.z - c.z));
        for (const c of row) queue.push({ k: "put", x: c.x, y: c.y, z: c.z, b: c.b, op: c.op, defer: 0 });
      }
      return { queue, dig, fill, cells };
    }

    const FILLER_ITEMS = ["dirt", "cobblestone", "netherrack", "stone"];
    function fillerItem() {
      // Это совпадает с допустимыми временными блоками Baritone по умолчанию.
      for (const n of FILLER_ITEMS) if (invCount(n) > 0) return n;
      return null;
    }
    function fillerCount() { return FILLER_ITEMS.reduce((sum, n) => sum + invCount(n), 0); }

    function itemOfTask(t) {
      if (t.k === "fill") return fillerItem();
      if (t.op === "water") return "water_bucket";
      return t.b;
    }

    function needTotals(cells, fillN) {
      const need = new Map();
      let hoe = false;
      for (const c of cells) {
        if (c.op === "till") {
          hoe = true;
          if (!TILLABLE.test(nmAt(c.x, c.y, c.z))) need.set("dirt", (need.get("dirt") || 0) + 1);
        } else need.set(itemFor(c), (need.get(itemFor(c)) || 0) + 1);
      }
      return { need, hoe, fillN };
    }

    // ---------- шаги задачи ----------
    function chooseSupport(t) {
      const cand = [[0, -1, 0, 1], [-1, 0, 0, 5], [1, 0, 0, 4], [0, 0, -1, 3], [0, 0, 1, 2], [0, 1, 0, 0]];
      const fromBelow = ONLY_FROM_BELOW.test(t.item || "");
      for (const [dx, dy, dz, face] of cand) {
        if (fromBelow && face !== 1) continue;
        const sx = t.x + dx, sy = t.y + dy, sz = t.z + dz;
        if (!isFloor(sx, sy, sz)) continue;
        if (INTERACTABLE.test(nmAt(sx, sy, sz))) continue;
        return { x: sx, y: sy, z: sz, face };
      }
      return null;
    }

    const bodyHits = (c, t) => c.x === t.x && c.z === t.z && (t.y === c.y || t.y === c.y + 1);

    // Не разрешаем стоять в целевой клетке, задевать её хитбоксом или стоять прямо на ней.
    // Последний случай важен для пола: раньше скрипт мог пытаться заменить блок под ногами.
    function playerOccupiesTarget(px, py, pz, t) {
      const halfWidth = 0.30;
      const height = 1.80;
      const overlapsXZ = px + halfWidth > t.x && px - halfWidth < t.x + 1 &&
                         pz + halfWidth > t.z && pz - halfWidth < t.z + 1;
      if (!overlapsXZ) return false;
      const overlapsBody = py + height > t.y && py < t.y + 1;
      const standingOnTarget = Math.floor(py + 0.01) - 1 === t.y;
      return overlapsBody || standingOnTarget;
    }

    // ищем безопасную позицию; {here:true} возвращается только если игрок не занимает целевой блок
    function findStand(p, t, tx, ty, tz, avoidFloor = true) {
      const ok = (cx, cy, cz, px, py, pz, slack) => {
        const dx = px - (tx + 0.5), dy = py + REACH_Y_EYE - (ty + 0.5), dz = pz - (tz + 0.5);
        if (Math.sqrt(dx * dx + dy * dy + dz * dz) > R() - slack) return false;
        if (bodyHits({ x: cx, y: cy, z: cz }, t)) return false;
        if (playerOccupiesTarget(px, py, pz, t)) return false;
        if (avoidFloor && cx === t.x && cy - 1 === t.y && cz === t.z) return false;
        return true;
      };
      const cx = Math.floor(p.position.x), cy = Math.floor(p.position.y + 0.01), cz = Math.floor(p.position.z);
      if (ok(cx, cy, cz, p.position.x, p.position.y, p.position.z, 0)) return { here: true };
      const cands = [];
      for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) for (let dy = -7; dy <= 5; dy++) {
        const x = tx + dx, y = ty + dy, z = tz + dz;
        if (!canStand(x, y, z)) continue;
        if (!ok(x, y, z, x + 0.5, y, z + 0.5, 0.8)) continue; // запас: Baritone остановится в пределах range
        cands.push({ x, y, z, s: Math.abs(x - cx) + Math.abs(z - cz) + Math.abs(y - cy) });
      }
      if (!cands.length) return null;
      cands.sort((a, b) => a.s - b.s);
      return { cell: cands[0] };
    }

    function failTask(why) {
      if (!run || !cur) return;
      run.failed++;
      cur.lastError = why;
      cur.sub = null;
      run.failedTasks.push(cur);
      if (run.failMsgs < 8) {
        run.failMsgs++;
        if (ctx.options.announce.value) say(`§cПовторю блок ${cur.x} ${cur.y} ${cur.z}: ${why}`);
      }
      setStatus(`Отложен блок ${cur.x} ${cur.y} ${cur.z}: ${why}`);
      cur = null;
    }
    function deferTask(why) {
      if (cur.defer === undefined) cur.defer = 0;
      if (++cur.defer <= 10) { run.queue.push(cur); cur = null; } else failTask(why);
    }

    function nextTask() {
      cur = null;
      if (run.qi >= run.queue.length) {
        if (run.failedTasks.length && run.retryPass < 3) {
          const retry = run.failedTasks;
          run.failedTasks = [];
          run.retryPass++;
          run.failed = 0;
          run.queue = retry.map((t) => ({ ...t, defer: 0, walks: 0, scaffoldTried: false, sub: null, lastError: undefined }));
          run.qi = 0;
          setStatus(`Дополнительный проход ${run.retryPass}/3: исправляю ${run.queue.length} проблемных блоков`);
        } else {
          finish();
          return;
        }
      }
      cur = run.queue[run.qi++];
      opI = 0; tries = 0; breakTicks = 0; verifyWait = 0;
      cur.walks = 0; cur.sub = null;
      cur.item = itemOfTask(cur);
      const n = nmAt(cur.x, cur.y, cur.z);
      cur.ops = [];
      if (cur.k === "clear") {
        if (n === "air" || LIQ.test(n)) { cur = null; run.done++; return; }
        cur.ops = ["break"];
      } else {
        if (cur.k === "fill") { if (!(n === "air" || LIQ.test(n) || REPLACEABLE.test(n))) { cur = null; run.done++; return; } cur.ops = ["place"]; }
        else if (cur.op === "till") {
          if (n === "farmland") { cur = null; run.done++; return; }
          if (!TILLABLE.test(n)) { if (!(n === "air" || LIQ.test(n) || REPLACEABLE.test(n))) cur.ops.push("break"); cur.ops.push("placeDirt"); }
          cur.ops.push("till");
        } else if (cur.op === "plant") {
          if (n !== "air" && !REPLACEABLE.test(n)) { cur = null; run.done++; return; }
          cur.ops = ["plant"];
        } else if (cur.op === "water") {
          if (n === "water" || n === "flowing_water") { cur = null; run.done++; return; }
          if (n !== "air" && !LIQ.test(n)) cur.ops.push("break");
          cur.ops.push("water");
        } else {
          if (n === cur.b) { cur = null; run.done++; return; }
          if (!(n === "air" || LIQ.test(n) || REPLACEABLE.test(n))) cur.ops.push("break");
          cur.ops.push("place");
        }
      }
    }

    function finish() {
      const failed = run.failedTasks.length;
      const built = run.bp.name;
      const done = run.done;
      phase = "idle"; clearAim(); setAutoTool(false); stopWalk();
      setStatus(failed
        ? `Завершено: ${built}; сделано ${done}, осталось ${failed} блоков — проверь площадку/чанки/материалы`
        : `Готово без пропусков: ${built}; ${done} задач`);
      if (failed) say(`§e«${built}»: сделано ${done}, осталось ${failed} блоков. Проверь препятствия и загруженность чанков.`);
      else say(`§aГотово без пропусков: «${built}», ${done} задач.`);
      run = null; cur = null;
    }

    function matWarn(item) {
      const now = Date.now();
      if (now - lastWarn < 15000) return;
      lastWarn = now;
      setStatus(`Не хватает: ${ru(item)} — положи в инвентарь, продолжу автоматически`);
      say(`§eНе хватает: §f${ru(item)}§e. Положи в инвентарь — продолжу сам.`);
    }

    function tryScaffoldToTask(p, t) {
      if (!t || t.scaffoldTried) return false;
      const filler = fillerItem();
      if (!filler) { phase = "wait_mat"; matWarn("земля/булыжник для подъёма"); return true; }
      // Baritone получает цель рядом с блоком и может сам поставить временную опору/столб.
      if (!walkTo(t.x, t.y - 2, t.z, 1.5, true)) return false;
      t.scaffoldTried = true;
      setStatus(`Поднимаюсь к высоте ${t.y} с временными блоками`);
      return true;
    }

    function doTask(p) {
      if (cur.k === "fill") {
        cur.item = fillerItem();
        if (!cur.item) { phase = "wait_mat"; matWarn("земля или булыжник для засыпки"); return; }
      }
      const op = cur.ops[opI];
      if (!op) { run.done++; cur = null; return; }

      const tx = cur.x, ty = cur.y, tz = cur.z;
      let sx = cur.x, sy = cur.y, sz = cur.z, face = 1, kind = "place";
      if (op === "break") kind = "break";
      else if (op === "till") { kind = "use"; face = 1; }
      else if (op === "plant" || op === "water") { kind = "use"; sy = cur.y - 1; face = 1; }

      const needItem = op === "break" ? null : op === "till" ? "hoe" : op === "placeDirt" ? "dirt" : op === "plant" ? cur.b : op === "water" ? "water_bucket" : cur.item;
      if (kind === "place") {
        const sup = chooseSupport({ x: tx, y: ty, z: tz, item: needItem });
        if (!sup) {
          if (tryScaffoldToTask(p, cur)) return;
          deferTask("нет опоры даже после поиска временной опоры");
          return;
        }
        sx = sup.x; sy = sup.y; sz = sup.z; face = sup.face;
      }
      // Для любой операции запрещаем стоять на целевой клетке — особенно при замене пола,
      // посадке и установке блока прямо под игроком.
      const st = findStand(p, { x: tx, y: ty, z: tz }, sx, sy, sz, true);
      if (!st) {
        if (tryScaffoldToTask(p, cur)) return;
        deferTask("не достать даже с подъёмом");
        return;
      }
      if (!st.here) {
        if (++cur.walks > 8) {
          if (tryScaffoldToTask(p, cur)) return;
          deferTask("не дойти");
        } else if (!walkTo(st.cell.x, st.cell.y, st.cell.z, 1)) {
          if (tryScaffoldToTask(p, cur)) return;
          deferTask("не дойти");
        }
        return;
      }

      // материал и слот
      if (needItem) {
        const pred = needItem === "hoe" ? (n) => n.endsWith("_hoe") : (n) => n === needItem;
        const have = needItem === "hoe" ? invHasPred(p, pred) : invCount(needItem) > 0;
        if (!have) {
          phase = "wait_mat";
          matWarn(cur.k === "fill" && !cur.item ? "dirt" : needItem);
          return;
        }
        const slot = ensureHotbar(p, pred);
        if (slot === -1) return;
        if (slot < 0) { phase = "wait_mat"; matWarn(needItem); return; }
        if (!holdSlot(p, slot)) return;
      }

      setAim(sx, sy, sz);
      if (!aimed()) return;

      // Повторно проверяем позицию непосредственно перед действием: игрок мог сдвинуться,
      // пока скрипт поворачивал камеру/ждал тик. Не ломаем и не ставим блок под игроком.
      const finalStand = findStand(p, { x: tx, y: ty, z: tz }, sx, sy, sz, true);
      if (!finalStand || !finalStand.here) {
        clearAim();
        if (finalStand && finalStand.cell && walkTo(finalStand.cell.x, finalStand.cell.y, finalStand.cell.z, 1)) return;
        if (tryScaffoldToTask(p, cur)) return;
        deferTask("игрок оказался над целевым блоком — ищу другую позицию");
        return;
      }

      const bc = p.breakingController;
      if (kind === "break") {
        if (!bc || !bc.canInjectBreak()) return;
        bc.startBreak({ x: tx, y: ty, z: tz }, faceToward(eyeOf(p), { x: tx, y: ty, z: tz }), ctx.options.reach.value + 1);
        cur.sub = "breaking"; breakTicks = 0;
        return;
      }
      try { p.swingItem(); } catch (_) {}
      p.interactBlock(new utils.Vector3(sx, sy, sz), face, undefined, true);
      cur.sub = "verify"; verifyWait = rnd(1);
    }

    function checkResult() {
      const op = cur.ops[opI];
      const n = nmAt(cur.x, cur.y, cur.z);
      let ok = false;
      if (op === "break") ok = n === "air" || LIQ.test(n);
      else if (op === "till") ok = n === "farmland";
      else if (op === "plant") ok = n !== "air" && !REPLACEABLE.test(n);
      else if (op === "water") ok = n === "water" || n === "flowing_water";
      else if (op === "placeDirt") ok = n === "dirt" || n === "grass_block";
      else if (cur.k === "fill") ok = !(n === "air" || LIQ.test(n) || REPLACEABLE.test(n));
      else ok = n === cur.b;
      if (ok) { opI++; tries = 0; cur.sub = null; cooldown = rnd(op === "break" ? 2 : ctx.options.placeDelay.value); if (!cur.ops[opI]) { run.done++; cur = null; progress(); } return; }
      if (++tries >= 5) { failTask(`${op} не удалось после 5 попыток`); return; }
      cur.sub = null; aimTicks = 0; cooldown = rnd(3);
    }

    function progress() {
      const pct = Math.floor((run.done / run.total) * 10) * 10;
      if (pct !== lastPct) { lastPct = pct; setStatus(`${run.bp.name}: ${pct}% (${run.done}/${run.total}), повторов: ${run.failed}`); say(`§7Готово §f${pct}%§7 (${run.done}/${run.total})`); }
    }

    // ---------- главный цикл ----------
    function step() {
      const p = getPlayer();
      if (!p || !p.position || !p.inventory) return;
      if (phase === "idle" || phase === "paused") { clearAim(); return; }

      if (phase === "goto") {
        const pr = pollWalk(p);
        if (pr && walking) {
          stopWalk();
          gotoResult = pr.d <= walkGoal.range + 3 ? "ok" : "fail";
        }
        if (gotoResult === "ok") { gotoResult = null; beginPlan(); return; }
        if (gotoResult === "fail") {
          gotoResult = null; phase = "idle"; pendingStart = null; setAutoTool(false);
          setStatus("Baritone не нашёл путь к месту — возможно, чанки не загружены или путь закрыт");
          say("§cBaritone не нашёл путь к месту постройки (чанки не загружены или нет пути).");
          return;
        }
        if (++walkTicks > 3600) {
          stopWalk(); phase = "idle"; pendingStart = null; setAutoTool(false);
          setStatus("Путь к месту слишком долгий — строительство отменено");
          say("§cСлишком долго иду к месту — отмена.");
        }
        return;
      }

      if (invStage > 0) { stepInv(p); return; }
      if (cooldown > 0) { cooldown--; if (aimKey) aimTicks++; return; }

      if (phase === "prep") {
        if (prepI >= prepList.length) { phase = "work"; return; }
        const r = ensureHotbar(p, prepList[prepI].pred, false);
        if (r === -1) return;
        prepI++;
        return;
      }

      if (phase === "wait_mat") {
        if (++wait % 40 !== 0) return;
        phase = "work";
        return;
      }

      if (!run) { phase = "idle"; return; }
      if (!cur) { nextTask(); if (!cur) return; }

      // Baritone ведёт нас на позицию
      if (walking) {
        if (pollWalk(p)) { stopWalk(); return; } // дошли или Baritone встал — дальше решит doTask
        if (++walkTicks > 1200) {
          stopWalk();
          if (cur && tryScaffoldToTask(p, cur)) return;
          deferTask("долго иду");
        }
        return;
      }
      if (walkFail) {
        walkFail = false;
        if (cur && tryScaffoldToTask(p, cur)) return;
        deferTask("Baritone: пути нет даже с временной опорой");
        return;
      }

      if (cur.sub === "breaking") {
        const bc = p.breakingController;
        if (bc && bc.breaking) {
          setAim(bc.breaking.x, bc.breaking.y, bc.breaking.z);
          if (++breakTicks > 120) { bc.abortBreak(); cur.sub = null; tries++; if (tries >= 3) failTask("долго ломается"); }
          return;
        }
        cur.sub = "verify"; verifyWait = 2;
      }
      if (cur.sub === "verify") {
        if (verifyWait-- > 0) return;
        checkResult();
        return;
      }
      doTask(p);
    }

    // ---------- вывод материалов ----------
    function printInfo(id) {
      const bp = catalog[id - 1];
      if (!bp) { setStatus("Нет такой постройки"); return; }
      refreshMenu(id);
    }

    // ---------- материалы в меню под выбором постройки ----------
    function refreshMenu(id) {
      const bp = catalog[id - 1];
      const lines = [];
      if (bp) {
        const m = materialsOf(bp);
        const arr = [...m.items.entries()].sort((a, c) => c[1] - a[1]);
        const total = bp.cells.size;
        lines.push(`ИТОГО: ${total} блоков / ${Math.ceil(total / 64)} стаков из 36`);
        for (const [k, v] of arr) lines.push(`${ru(k)}: ${fmtStacks(v)} (есть ${invCount(k)})`);
        if (m.hoe) lines.push("Инструмент: мотыга — 1");
      }
      if (lines.length > 10) { const rest = lines.length - 9; lines.length = 9; lines.push(`…ещё ${rest} видов материалов`); }
      for (let i = 0; i < 10; i++) {
        const o = ctx.options[`m${i + 1}`];
        const line = lines[i] || "";
        try { if (o && o.value !== line) o.value = line; } catch (_) {}
      }
    }


    function selectedId() {
      const v = String(ctx.options.build.value || "");
      return Math.max(1, parseInt(v, 10) || 1);
    }

    function startBuild(id, rot) {
      const p = getPlayer();
      if (!p || !p.position) { setStatus("Игрок ещё не загружен"); return; }
      if (phase !== "idle") { setStatus("Сначала останови или дождись текущую постройку"); return; }
      if (!hasB()) { setStatus("Встроенный Baritone недоступен"); return; }
      const bp = catalog[id - 1];
      if (!bp) { setStatus("Нет такой постройки в каталоге"); return; }
      if (rot === undefined || Number.isNaN(rot)) rot = ctx.options.rotation.value;
      rot = Math.max(0, Math.min(3, Math.floor(rot)));
      const b = bp.bounds();
      const w2 = rot & 1 ? b.d : b.w, d2 = rot & 1 ? b.w : b.d;
      const cx = Math.floor(ctx.options.cx.value), cy = Math.floor(ctx.options.cy.value), cz = Math.floor(ctx.options.cz.value);
      let ox, oy, oz;
      const useC = ctx.options.useCoords.value;
      if (useC) {
        ox = cx - Math.floor(w2 / 2); oy = cy; oz = cz - Math.floor(d2 / 2);
      } else {
        ox = Math.floor(p.position.x) - Math.floor(w2 / 2);
        oy = Math.floor(p.position.y + 0.01) - 1;
        oz = Math.floor(p.position.z) - Math.floor(d2 / 2);
      }
      pendingStart = { bp, rot, ox, oy, oz };
      refreshMenu(id);
      setStatus(`Подготовка: ${bp.name} (${bp.cells.size} блоков, ${Math.ceil(bp.cells.size / 64)} стаков)`);
      const dist = Math.hypot(p.position.x - (ox + w2 / 2), p.position.z - (oz + d2 / 2));
      setAutoTool(true);
      if (dist > 20) {
        gotoResult = null;
        if (!walkTo(ox + Math.floor(w2 / 2), oy + 1, oz + Math.floor(d2 / 2), 5)) {
          pendingStart = null; setAutoTool(false); setStatus("Не удалось запустить Baritone"); return;
        }
        phase = "goto";
        setStatus("Baritone идёт к центру постройки…");
      } else {
        beginPlan();
      }
    }

    function beginPlan() {
      const ps = pendingStart; pendingStart = null;
      const p = getPlayer();
      if (!ps || !p) { phase = "idle"; setAutoTool(false); return; }
      const { bp, rot, ox, oy, oz } = ps;
      const plan = makePlan(bp, ox, oy, oz, rot);
      const totalBlocks = plan.cells.length + plan.fill;
      if (totalBlocks > 2304) {
        phase = "idle"; setAutoTool(false);
        setStatus(`Отмена: площадка требует ${totalBlocks} блоков (${Math.ceil(totalBlocks / 64)} стаков), лимит 36 стаков`);
        return;
      }
      const totals = needTotals(plan.cells, plan.fill);
      const missing = [];
      for (const [k, v] of totals.need) { const h = invCount(k); if (h < v) missing.push(`${ru(k)} −${v - h}`); }
      if (totals.hoe && !invHasPred(p, (n) => n.endsWith("_hoe"))) missing.push("Мотыга −1");
      if (plan.fill > 0 && fillerCount() < plan.fill)
        missing.push(`Земля/булыжник −${plan.fill - fillerCount()} для засыпки`);
      run = {
        bp, ox, oy, oz, queue: plan.queue, qi: 0,
        total: plan.queue.length, done: 0, failed: 0,
        failedTasks: [], retryPass: 0, failMsgs: 0
      };
      lastPct = -1; cur = null; cooldown = 0; wait = 0; invStage = 0; walkFail = false;
      setStatus(`Строю ${bp.name}: ${plan.cells.length} блоков, копать ${plan.dig}, засыпать ${plan.fill}`);
      if (missing.length && ctx.options.announce.value)
        say(`§eНе хватает: §f${missing.join("§e, §f")}§e. Остановлюсь на этих материалах и продолжу после пополнения.`, true);
      prepList = [{ pred: (n) => n.endsWith("_pickaxe") }, { pred: (n) => n.endsWith("_shovel") }, { pred: (n) => n.endsWith("_axe") }];
      if (totals.hoe) prepList.push({ pred: (n) => n.endsWith("_hoe") });
      [...totals.need.entries()].sort((a, c) => c[1] - a[1]).slice(0, 6).forEach(([k]) => prepList.push({ pred: (n) => n === k }));
      prepI = 0;
      phase = "prep";
    }

    function resumeBuild() {
      if (phase !== "paused") return;
      const prev = pausedFrom || "work";
      phase = prev;
      if (prev === "goto" && pendingStart) {
        const { bp, rot, ox, oy, oz } = pendingStart;
        const b = bp.bounds();
        const w = rot & 1 ? b.d : b.w, d = rot & 1 ? b.w : b.d;
        if (!walkTo(ox + Math.floor(w / 2), oy + 1, oz + Math.floor(d / 2), 5)) {
          phase = "idle"; pendingStart = null; setAutoTool(false); setStatus("Не удалось возобновить путь Baritone"); return;
        }
      }
      setStatus("Продолжаю строительство");
    }

    function hardStop() {
      run = null; cur = null; phase = "idle"; pendingStart = null; gotoResult = null;
      stopWalk(); clearAim(); setAutoTool(false); setStatus("Остановлено");
    }

    // ---------- кнопки меню ----------
    function setPlayerCenter() {
      const p = getPlayer(); if (!p || !p.position) return;
      const x = Math.floor(p.position.x), y = Math.floor(p.position.y + 0.01) - 1, z = Math.floor(p.position.z);
      try { ctx.options.cx.value = x; ctx.options.cy.value = y; ctx.options.cz.value = z; ctx.options.useCoords.value = true; } catch (e) { dbg(`центр: ${e}`); }
      setStatus(`Центр сохранён: ${x} ${y} ${z}`);
    }
    ctx.options.startAction.subscribe(() => { if (active) startBuild(selectedId()); });
    ctx.options.pauseAction.subscribe(() => { if (active && phase !== "idle" && phase !== "paused") { pausedFrom = phase; phase = "paused"; stopWalk(); setStatus("Пауза"); } });
    ctx.options.resumeAction.subscribe(() => { if (active) resumeBuild(); });
    ctx.options.stopAction.subscribe(() => { if (active) hardStop(); });
    ctx.options.setCenterAction.subscribe(() => { if (active) setPlayerCenter(); });
    ctx.options.matsAction.subscribe(() => { if (active) { refreshMenu(selectedId()); setStatus(`Материалы: ${catalog[selectedId() - 1]?.name || "—"}`); } });

    ctx.onEnable(() => {
      active = true;
      if (hasB()) {
        try { bar().events.on("path_event", onPath); } catch (e) { dbg(`events.on: ${e}`); }
        try {
          const s = bar().getSettings();
          savedSettings = { allowBreak: unwrap(s.allowBreak), allowPlace: unwrap(s.allowPlace), allowParkourPlace: unwrap(s.allowParkourPlace) };
          bar().setSettings({ allowBreak: false, allowPlace: false, allowParkourPlace: false }); // обычный маршрут; временные опоры включаются только при необходимости
        } catch (e) { dbg(`settings: ${e}`); }
        setStatus("Включено. Выбери постройку и нажми НАЧАТЬ СТРОИТЬ.");
      } else {
        setStatus("Baritone недоступен: дождись входа в мир и перезапусти модуль.");
      }
      lastSel = selectedId();
      refreshMenu(lastSel);
    });
    ctx.onDisable(() => {
      active = false;
      hardStop();
      try { const p = getPlayer(); if (p && p.rotationScheduler) p.rotationScheduler.cancel(ctx); if (p && p.breakingController && p.breakingController.breaking) p.breakingController.abortBreak(); } catch (_) {}
      closeInv(); invStage = 0;
      if (hasBBuilt()) {
        try { bar().events.off("path_event", onPath); } catch (_) {}
        if (savedSettings) {
          const rest = {};
          for (const k of Object.keys(savedSettings)) if (savedSettings[k] !== undefined) rest[k] = savedSettings[k];
          try { bar().setSettings(rest); } catch (_) {}
        }
      }
      savedSettings = null;
    });

    ctx.on("tick", () => {
      if (!active) return;
      try {
        const sel = selectedId();
        if (sel !== lastSel) { lastSel = sel; refreshMenu(sel); setStatus(`Выбрано: ${catalog[sel - 1]?.name || "—"}`); }
        else if (++menuTick % 20 === 0) refreshMenu(sel);
      } catch (e) { dbg(`menu: ${e}`); }
      try { step(); } catch (e) { dbg(`tick: ${e}`); cooldown = 20; }
    });

    // поворот к блоку — только когда Baritone не ведёт (иначе он сам рулит камерой)
    ctx.on("movement_tick", () => {
      try {
        const p = getPlayer();
        if (!p || !p.position || !p.rotationScheduler) return;
        if (active && aim && !walking && phase !== "idle" && phase !== "goto") p.rotationScheduler.request(computeRotation(eyeOf(p), aim), utils.SchedulerPriority.High, ctx, 100);
        else p.rotationScheduler.cancel(ctx);
      } catch (_) {}
    });
  },
);

// для тестов вне клиента
export { buildCatalog, materialsOf, rotateCell };
