// func_autotile.js — RPG Maker MV autotile（自動拼接地形）第一階段：A1 水域 + A2 地面
// 存法：oro1 JSON {img:"img/tilesets/Outside_A2.png", tileX:地形種類編號, tileY:-1}
// tileY=-1 是 autotile 標記；鄰居關係繪圖時即時計算，舊地形（tileY>=0）不受影響。
(function () {
  "use strict";

  // A2 地面：32 種，素材區 96x144，依序由左到右、由上到下
  var A2_OUTSIDE = [
    "草地", "泥土（草地）", "道路（草地）", "石板路A", "草叢", "路緣石", "木柵欄", "裂縫",
    "泥土", "草地（泥土）", "道路（泥土）", "石板路A（雪）", "枯草叢", "路緣石（雪）", "金屬柵欄", "污土",
    "沙地", "草地（沙地）", "道路（沙地）", "石板路B", "草叢（沙地）", "坑洞", "石柵欄", "青苔",
    "雪地", "泥土（雪）", "道路（雪）", "地毯", "草叢（雪）", "坑洞（雪）", "木柵欄（雪）", "毒沼澤"
  ];
  var A2_INSIDE = [
    "木地板A", "石板地A", "地毯A", "榻榻米", "坑洞A（木地板）", "石台A", "地板裂縫", "桌子A",
    "木地板B", "石板地B", "地毯B", "地毯C", "坑洞B（木地板）", "石台B", "地板污漬", "桌子B",
    "石板地C", "石板地D", "地毯D", "魔王城地板", "坑洞C（石板地）", "石台C", "地板青苔", "桌子C",
    "石板地E", "石板地F", "地毯E", "地毯F", "坑洞D", "石台D", "鐵絲網", "桌子D"
  ];
  // A2 不可通行種類（其餘可通行）
  var A2_BLOCKED = {
    "img/tilesets/Outside_A2.png": [6, 14, 21, 22, 29, 30],
    "img/tilesets/Inside_A2.png": [4, 7, 12, 15, 20, 23, 28, 30, 31]
  };

  // A1 水域：完整岸邊種類＋覆蓋型（深水、蓮葉、水草、枯木，透明處露第一層；瀑布為垂直拼接，之後再做）
  // blockX/blockY 為素材區左上角；animated 表示有 3 幀水面動畫（每幀右移 96px）
  var A1_DEFS = {
    "img/tilesets/Outside_A1.png": [
      { name: "池塘（草地）", bx: 0, by: 0, passable: 3 },
      { name: "池塘（雪地）", bx: 384, by: 0, passable: 3 },
      { name: "水渠", bx: 384, by: 144, passable: 3 },
      { name: "池塘（泥土）", bx: 0, by: 288, passable: 3 },
      { name: "池塘（沙地）", bx: 0, by: 432, passable: 3 },
      { name: "毒沼澤", bx: 384, by: 432, passable: 3 },
      { name: "深水", bx: 0, by: 144, passable: 3 },
      { name: "蓮葉", bx: 288, by: 0, passable: 3, animated: false },
      { name: "水草", bx: 288, by: 144, passable: 3, animated: false },
      { name: "枯木", bx: 672, by: 432, passable: 0, animated: false }
    ],
    "img/tilesets/Inside_A1.png": [
      { name: "水渠A", bx: 0, by: 0, passable: 3 },
      { name: "水池A（石邊）", bx: 384, by: 0, passable: 3 },
      { name: "水池B（木邊）", bx: 384, by: 144, passable: 3 },
      { name: "水渠B", bx: 0, by: 288, passable: 3 },
      { name: "水池C（石邊）", bx: 384, by: 288, passable: 3 },
      { name: "溫泉", bx: 0, by: 432, passable: 3 }
    ]
  };

  function isAutotile(info) {
    return !!info && Number(info.tileY) === -1 &&
      (/_A[12]\.png$/.test(info.img || ""));
  }

  function kindDef(img, kind) {
    kind = Math.trunc(Number(kind) || 0);
    if (/_A2\.png$/.test(img)) {
      var names = img.indexOf("Inside") >= 0 ? A2_INSIDE : A2_OUTSIDE;
      if (kind < 0 || kind >= 32) return null;
      return {
        name: names[kind],
        bx: (kind % 8) * 96,
        by: Math.floor(kind / 8) * 144,
        animated: false,
        passable: (A2_BLOCKED[img] || []).indexOf(kind) >= 0 ? 0 : 1
      };
    }
    var list = A1_DEFS[img];
    if (!list || kind < 0 || kind >= list.length) return null;
    var d = list[kind];
    return { name: d.name, bx: d.bx, by: d.by, animated: d.animated !== false, passable: d.passable };
  }

  function kindCount(img) {
    if (/_A2\.png$/.test(img)) return 32;
    return (A1_DEFS[img] || []).length;
  }

  // 四個小角在素材區（4x6 個 24px 小格）的位置，依鄰居決定
  // n = {W,E,N,S,NW,NE,SW,SE} 是否同種地形
  function quarters(n) {
    return [
      // 左上
      (!n.W && !n.N) ? [0, 0] : (n.W && !n.N) ? [1, 2] : (!n.W && n.N) ? [0, 3] :
        (!n.NW) ? [2, 0] : [1, 3],
      // 右上
      (!n.E && !n.N) ? [1, 0] : (n.E && !n.N) ? [2, 2] : (!n.E && n.N) ? [3, 3] :
        (!n.NE) ? [3, 0] : [2, 3],
      // 左下
      (!n.W && !n.S) ? [0, 1] : (n.W && !n.S) ? [1, 5] : (!n.W && n.S) ? [0, 4] :
        (!n.SW) ? [2, 1] : [1, 4],
      // 右下
      (!n.E && !n.S) ? [1, 1] : (n.E && !n.S) ? [2, 5] : (!n.E && n.S) ? [3, 4] :
        (!n.SE) ? [3, 1] : [2, 4]
    ];
  }

  var OFFSETS = [[0, 0], [24, 0], [0, 24], [24, 24]];

  function drawWithNeighbors(c, imgEl, img, kind, n, dx, dy) {
    var def = kindDef(img, kind);
    if (!def) return false;
    var frame = def.animated ? (Math.floor(Date.now() / 500) % 3) : 0;
    var qs = quarters(n);
    for (var i = 0; i < 4; i++) {
      c.drawImage(imgEl,
        def.bx + frame * 96 + qs[i][0] * 24,
        def.by + qs[i][1] * 24,
        24, 24,
        dx + OFFSETS[i][0], dy + OFFSETS[i][1], 24, 24);
    }
    return true;
  }

  // 同種判定：同 z、同層、同圖檔、同種類（跨土地主人也接合）
  function sameKind(gx, gy, gz, level, img, kind) {
    if (typeof builtTiles === "undefined" || !builtTiles.get) return false;
    var t = builtTiles.get(gx + "," + gy + "," + gz);
    var info = t && t[level];
    return !!info && info.img === img &&
      Number(info.tileY) === -1 && Math.trunc(Number(info.tileX)) === Math.trunc(Number(kind));
  }

  // 疊圖型地面（路緣石、柵欄、裂縫、污土、青苔等）有透明部分，
  // MV 是疊在下層地面上；這裡先墊一層草地（小世界墊木地板），
  // 免得透明處露出土地黑色底色。坑洞中央本來就該是黑的，不墊。
  var NO_UNDERLAY = {
    "img/tilesets/Outside_A2.png": [21, 29],
    "img/tilesets/Inside_A2.png": [4, 12, 20, 28]
  };
  function drawUnderlay(c, imgEl, img, kind, dx, dy) {
    if (!/_A2\.png$/.test(img)) return;
    if ((NO_UNDERLAY[img] || []).indexOf(Math.trunc(Number(kind))) >= 0) return;
    // 草地/木地板種類 0 的內部小角，拼滿一格
    var qs = [[1, 3], [2, 3], [1, 4], [2, 4]];
    for (var i = 0; i < 4; i++) {
      c.drawImage(imgEl, qs[i][0] * 24, qs[i][1] * 24, 24, 24,
        dx + OFFSETS[i][0], dy + OFFSETS[i][1], 24, 24);
    }
  }

  function drawAutotileCell(c, imgEl, info, gx, gy, gz, level, dx, dy) {
    // 自動地形放在第二層，透明處露出第一層地基，不墊假底圖
    var img = info.img, kind = info.tileX;
    var n = {
      W: sameKind(gx - 1, gy, gz, level, img, kind),
      E: sameKind(gx + 1, gy, gz, level, img, kind),
      N: sameKind(gx, gy - 1, gz, level, img, kind),
      S: sameKind(gx, gy + 1, gz, level, img, kind),
      NW: sameKind(gx - 1, gy - 1, gz, level, img, kind),
      NE: sameKind(gx + 1, gy - 1, gz, level, img, kind),
      SW: sameKind(gx - 1, gy + 1, gz, level, img, kind),
      SE: sameKind(gx + 1, gy + 1, gz, level, img, kind)
    };
    return drawWithNeighbors(c, imgEl, img, kind, n, dx, dy);
  }

  // 選單預覽：畫 2x2，讓學生看到拼接後的樣子
  function drawPreview(c, imgEl, img, kind, dx, dy) {
    var cells = [
      [{ W: 0, E: 1, N: 0, S: 1, NW: 0, NE: 0, SW: 0, SE: 1 }, 0, 0],
      [{ W: 1, E: 0, N: 0, S: 1, NW: 0, NE: 0, SW: 1, SE: 0 }, 48, 0],
      [{ W: 0, E: 1, N: 1, S: 0, NW: 0, NE: 1, SW: 0, SE: 0 }, 0, 48],
      [{ W: 1, E: 0, N: 1, S: 0, NW: 1, NE: 0, SW: 0, SE: 0 }, 48, 48]
    ];
    for (var i = 0; i < cells.length; i++) {
      drawUnderlay(c, imgEl, img, kind, dx + cells[i][1], dy + cells[i][2]);
      drawWithNeighbors(c, imgEl, img, kind, cells[i][0], dx + cells[i][1], dy + cells[i][2]);
    }
  }

  // 第一層自動地形圖檔（依大小世界）
  function sheetsForZ(z) {
    return z > 0
      ? [{ name: "水域", src: "img/tilesets/Inside_A1.png" },
         { name: "地面", src: "img/tilesets/Inside_A2.png" }]
      : [{ name: "水域", src: "img/tilesets/Outside_A1.png" },
         { name: "地面", src: "img/tilesets/Outside_A2.png" }];
  }

  window.Autotile = {
    isAutotile: isAutotile,
    kindDef: kindDef,
    kindCount: kindCount,
    quarters: quarters,
    drawCell: drawAutotileCell,
    drawPreview: drawPreview,
    sheetsForZ: sheetsForZ
  };
})();
