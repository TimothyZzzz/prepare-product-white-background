/*!
 * color-core.js — 渲染图 × 基准色样 颜色匹配评分核心
 * ------------------------------------------------------------------
 * 零依赖，浏览器 (<script src>) 与 Node (require) 通用。
 *
 * 设计原则（对应需求）：
 *  1. 以 WBG-Material.png 为基准色样，只比"颜色"。
 *  2. 不评价清晰度 / 模糊感 —— 全流程不含任何锐度、边缘、频谱指标。
 *  3. 不评价贴图 UV 比例 / 纹理密度 —— 所有统计量都在"降采样 + 可选平滑"之后计算，
 *     对纹理频率不敏感（Detail 图默认使用更强平滑）。
 *  4. 颜色空间使用 CIELAB / CIEDE2000（D65），符合人眼感知。
 */
(function (root, factory) {
  if (typeof module === 'object' && typeof module.exports === 'object') {
    module.exports = factory();
  } else {
    root.ColorCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = '1.0.0';

  /* ------------------------------------------------------------------ *
   * 工具自带蓝框模板（`蓝框模板.png`，1600×1600）的内边缘，实测值。
   * 构图检测需要一个"产品边界"；一旦模板取不到（没起本地服务、直接双击
   * index.html 打开、--allow 没包含工具目录、模板文件被移走……），整批图就会
   * 全部变成"未检测到蓝框"。所以除读取真实模板外，再内置这一份默认值兜底。
   * 数值与命令行版实测一致（x 1.75%~98.12%，y 1.75%~98.12%）。
   * ------------------------------------------------------------------ */
  var BUILTIN_FRAME = { x0: 0.0175, y0: 0.0175, x1: 0.9812, y1: 0.9812 };

  /* ------------------------------------------------------------------ *
   * 容差档位：自动判定只拦"明显不对"的情况；肉眼看着差不多就算通过。
   *   strict  —— 严格：给设计复核用，抓细微差异
   *   visual  —— 肉眼标准（默认）：以正常看图/放大核对时的可见差异为准
   *   loose   —— 宽松：只拦明显问题
   * 数值都可在界面/命令行里再单独覆盖。
   * ------------------------------------------------------------------ */
  var PRESETS = {
    strict: {
      label: '严格',
      bands: { hue: { tol: 0.5, limit: 4.0 }, chroma: { tol: 1.5, limit: 10.0 }, light: { tol: 3.0, limit: 18.0 }, dist: { tol: 1.5, limit: 12.0 } },
      composePressTol: 0.5, composeFitTol: 1, composeFillMin: 20
    },
    visual: {
      label: '肉眼标准',
      bands: { hue: { tol: 1.0, limit: 6.0 }, chroma: { tol: 2.5, limit: 14.0 }, light: { tol: 5.0, limit: 22.0 }, dist: { tol: 2.5, limit: 15.0 } },
      composePressTol: 2.0, composeFitTol: 2, composeFillMin: 18
    },
    loose: {
      label: '宽松',
      bands: { hue: { tol: 1.5, limit: 8.0 }, chroma: { tol: 4.0, limit: 18.0 }, light: { tol: 7.0, limit: 26.0 }, dist: { tol: 4.0, limit: 18.0 } },
      composePressTol: 3.0, composeFitTol: 3, composeFillMin: 15
    }
  };

  /** 取某个容差档位的参数补丁（可再叠加各自的覆盖） */
  function presetPatch(name) {
    var pr = PRESETS[name] || PRESETS.visual;
    return {
      bands: JSON.parse(JSON.stringify(pr.bands)),
      composePressTol: pr.composePressTol,
      composeFitTol: pr.composeFitTol,
      composeFillMin: pr.composeFillMin
    };
  }

  /* ------------------------------------------------------------------ *
   * 默认参数
   * ------------------------------------------------------------------ */
  var DEFAULT_PARAMS = {
    // --- 采样与预处理 ---
    gridMax: 512,            // 采样网格长边像素数（越大越慢，512 已足够稳定）
    blurRadius: 1,           // 常规图平滑半径（网格像素），抑制纹理/噪点差异
    detailBlurRadius: 2,     // Detail 图平滑半径（更不敏感于贴图 UV 比例）
    // --- 背景分割 ---
    bgTolerance: 14,         // 背景连通域颜色容差（RGB 曼哈顿距离，约 ΔE00≈2~3）
    minFgRatio: 0.02,        // 前景占比低于此值视为分割失败 → 回退整图并打标记
    sideTrim: 2,             // 取样边框宽度（判定背景用）
    // --- 材质像素筛选 ---
    dropNeutral: 'auto',     // 剔除近中性像素（金属脚/阴影/白边）：auto | on | off
    neutralRatio: 0.30,      // 阈值 = max(2.5, neutralRatio × 基准彩度) 当基准彩度≥10 时启用
    neutralMaxC: 8,          // 阈值上限：高饱和材质的暗部彩度也会下降，不能被一路放大后当成"近中性"删掉
    neutralRefMinC: 10,      // 基准彩度低于该值（灰/米白材质）时 auto 不剔除
    /* 低彩度材质（白/灰/米白/浅木色）专用：材质本身就是"中性色"，没法用彩度判中性，
       于是改用**明度**判 —— 比基准中位明度暗超过该值、且彩度也不高的像素
       （黑色底座、金属脚、深色木腿、深色阴影）不是这个材质，从颜色采样中剔除。
       0 = 关闭。构图检测不受影响（它用的是整机轮廓 productMask）。 */
    neutralDropDark: 25,     // ΔL* 阈值
    neutralDropDarkMaxC: 12, // 且这些像素的彩度要低于该值（避免把材质本体上的深色花纹一起删）
    // --- 异色区域剔除（标注线、虚影、道具等非材质颜色） ---
    dropOutlier: 'auto',     // auto | off：把"离基准色很远且占比不大"的色簇从统计中剔除
    outlierMinDE: 15,        // 与基准色 ΔE00 超过该值算"异色"
    outlierMinC: 8,          // 且彩度差超过该值才算"异色"（避免把同一材质的暗部/阴影也剔掉）
    outlierMinHue: 12,       // 有彩色材质：改用"色相差 ΔH*"判定，超过该值才算异色（阴影同色相 → 不会被剔）
    outlierMaxShare: 0.35,   // 且该异色色簇占比低于该值时剔除（超过则视为材质本体差异，保留）
    /* 基准是黑/白/灰（无彩色，C* < 8）时专用：材质本身没有色相，
       图里突然出现的大块彩色（木纹、金属、木腿、道具）**必然是别的东西**，
       哪怕占到一半以上也要剔。否则近中性材质最容易被这类大块彩色污染。 */
    outlierNeutralShare: 0.6,   // 近中性基准：单个异色色簇的占比上限
    outlierNeutralDrop: 0.85,   // 近中性基准：最多允许剔除的比例
    outlierMaxDrop: 0.60,    // 最多剔除的像素比例上限，超过则放弃剔除（防误删材质）
    // --- 手部/肤色剔除（Detail (2) 这类"手压坐垫"示意图里，手不是材质） ---
    dropSkin: 'auto',        // auto | off；仅当基准色本身不是肤色时生效
    /* 肤色检测范围（收窄到真正的皮肤区间，避免把暖白/棕褐材质的受光面误判） */
    skinL: [50, 92], skinC: [10, 40], skinH: [30, 58],
    /* 基准色若落在这个"宽泛暖肤色区"，说明材质本身就接近肤色 → 该 SKU 关闭手部剔除 */
    protectL: [40, 95], protectC: [8, 60], protectH: [18, 82],
    /* 手部像素占比 ≥ 该值 → 判定为"手部示意图"（Detail (2) 手压坐垫、WBG-Function 手摸面料…）。
       注意：过曝的手背可能接近中性白（实测某图手背 C*=1.6），色相上跟白色材质无法区分，
       所以判据用"被识别为肤色的像素占比"（这些像素都是与材质差得够远的），阈值放宽到 25%。 */
    skinMaxShare: 0.25,
    skinMinDE: 12,           // 且该色簇与基准色的 ΔE00 必须超过该值才算"手"（避免把材质受光面误当手删掉）
    skinProtectDE: 22,       // 材质本身接近肤色时（保护状态）要求更强的证据才判为"手"
    // --- 代表色估计 ---
    reprMode: 'median',      // median | mean | lit
    // --- 权重（自动归一化） ---
    // 色相是"是不是同一个颜色"的决定性因素，权重最高且容差最紧；
    // 明度受光照影响最大、权重最低。
    weights: { hue: 0.55, chroma: 0.20, light: 0.10, dist: 0.15 },
    /* 近中性基准（黑 / 白 / 灰）的权重档：
       这类材质的 ΔH* 天然≈0（色相差没有意义，色相分几乎恒为满分），
       真正能区分的是明度与彩度。所以按"基准彩度"在下面两档之间平滑过渡：
         基准彩度 0（纯灰）   → 色相 0.05 / 彩度 0.20 / 明度 0.50 / 分布 0.25
         基准彩度 ≥10（有彩色）→ 用上面 weights 的设定（色相为主）
       中间按 k = 基准彩度 / neutralWeightChroma 线性插值。 */
    neutralWeightChroma: 10,
    neutralWeights: { hue: 0.05, chroma: 0.20, light: 0.50, dist: 0.25 },
    // --- 容差带：d<=tol 得满分 100，d>=limit 得 0，中间线性 ---
    // 默认按"肉眼标准"档；色相带最窄（偏一点就明显掉分）
    bands: {
      hue:    { tol: 1.0, limit: 6.0 },   // ΔH*（彩度加权色相差）
      chroma: { tol: 2.5, limit: 14.0 },  // ΔC* 彩度差
      light:  { tol: 5.0, limit: 22.0 },  // ΔL* 明度差（渲染受光照影响，容差最宽）
      dist:   { tol: 2.5, limit: 15.0 }   // 分布一致性（L/C 分位数 Wasserstein-1 均值）
    },
    // --- 文件角色规则（按顺序匹配） ---
    refPattern: 'material',  // 基准色样文件名关键字（正则，不区分大小写）
    /* 场景图（Mood / AI 场景图）默认**不参与颜色评分**，整张按"忽略"处理
       （它们带背景与场景光，色差天然偏大，会干扰 SKU 均分）。
       需要时可在网页侧栏「场景图（Mood）是否计分」或命令行 --score-mood 打开。 */
    scoreMood: false,
    // --- 规格检测：尺寸 / DPI ---
    specEnabled: true,
    specMinWidth: 1600,      // 最小宽度（像素）
    specMinHeight: 1600,     // 最小高度（像素）
    specMinDPI: 300,         // 最小分辨率（DPI，取自 PNG pHYs / JPEG JFIF）
    /* DPI 处理：off = 只打印不参与判定（默认）；warn = 不达标只提示；strict = 不达标算不达标 */
    specDpiMode: 'off',
    /* --- 抠图 / 背景干净度检测（独立项，只查 WBG* 产品图，不计分）---
       标准：白底图里"远离产品"的背景必须是严格纯白 255,255,255，
       否则说明抠图不干净、有阴影/渐变/彩色杂边；带透明通道的图改查透明区是否干净。 */
    cutoutEnabled: true,
    cutoutPrefix: 'WBG',        // 只检查文件名以此开头的图（不区分大小写，空 = 全部检查）
    cutoutEdgeIgnore: 5,        // 与产品轮廓距离 ≤ 这么多个采样点的背景不参与判定（避开边缘抗锯齿与少量溢色）
    cutoutMinPixels: 4,         // 残留像素少于该数量视为零星噪点：照常打印，但不判 ❌
    cutoutColorChroma: 8,       // 背景残留的彩度 > 该值算"彩色杂边"，否则算"灰/阴影"
    cutoutMinorDev: 3,          // 最大偏差 ≤ 该值且占比很小时 → 只算"极轻微"（不算不合格）
    cutoutMinorShare: 0.005,    // "极轻微"允许的最大占比（0.5%）
    cutoutInnerSemiMax: 0.02,   // 带透明通道时：产品内部半透明像素占比 > 该值 → 抠图不干净
    // --- 构图合规检测（蓝框 = 产品边界）---
    composeEnabled: true,
    composeRoles: ['angle', 'ortho', 'render', 'function'],  // 参与构图检测的角色（细节图/尺寸图/场景图默认不检）
    composePressTol: 2.0,    // ① 压线容差：产品边距 ≤ -该值(%) 判为压线（肉眼容差，默认 2%）
    composeFitTol: 2,        // ② 双边贴合阈值：上下或左右两边留白都 ≤ 该值(%) 视为"贴合"
    composeFillMin: 18,      // ② 非贴合轴填充比下限(%)：产品在另一轴的尺寸占蓝框内尺寸的比例
    composeMinPressPixels: 8,// ① 压线判定需至少这么多个边缘像素真的越界（避免单个杂散像素造成误判）
    composeFrame: null,      // 蓝框模板几何（相对坐标 0~1）：{x0,y0,x1,y1}；渲染图自带蓝框时无需提供
    composeBlueMin: 0.005,   // 蓝框像素占比低于该值视为没有蓝框
    rules: [
      { role: 'ignore',    label: '尺寸/线稿图', scored: false, re: /(^|[^a-z])(size|silhouette|dimension|dim|line[-_ ]?art|spec)([^a-z]|$)|尺寸|线稿/i },
      { role: 'reference', label: '基准色样',   scored: false, re: /material|swatch|[(（]?色样|材质/i },
      /* 蓝框/构图模板：只是检查用的参考素材，不参与评分、也不算 SKU 内容 */
      { role: 'template',  label: '蓝框模板',   scored: false, ignore: true, re: /蓝框|构图模板|frame[-_ ]?template|blue[-_ ]?frame|template|模板/i },
      { role: 'function',  label: '功能示意图', scored: true,  re: /function|功能示意|functional|功能图/i },
      { role: 'detail',    label: '细节图',     scored: true,  re: /detail|close[-_ ]?up|macro|细节/i },
      { role: 'angle',     label: '角度图',     scored: true,  re: /angle|角度|perspective/i },
      { role: 'ortho',     label: '正交视图',   scored: true,  re: /front|back|side|top|left|right|正视图|侧视图|背视图/i },
      { role: 'mood',      label: '场景图',     scored: true,  re: /mood|scene|ambient|场景/i },
      { role: 'render',    label: '渲染图',     scored: true,  re: /.*/ }
    ],
    minMaterialPixels: 120,  // 材质像素少于该数量 → 判定"图内无基准材质"
    materialMatchThreshold: 15, // 主色簇与基准的最小 ΔE00 超过该值 → 判定"图内未检出基准材质"
    materialCoverageMin: 0.25,  // 与基准色接近的主色簇合计占比低于该值 → 同样判定"未检出基准材质"
    /* 除了"颜色像不像"，还要求材质成片：认证标志 / 图标 / 线稿 / 文字这类图，
       浅色背景被扣掉后只剩细小的描边与内孔，仍可能凑出"接近基准色"的簇。
       与基准色接近的像素，最大连通块占整图比例低于该值 → 判定"图内未检出基准材质"。*/
    materialMinBlob: 0.02,
    grades: [
      { min: 90, grade: 'A', label: '优秀' },
      { min: 80, grade: 'B', label: '良好' },
      { min: 70, grade: 'C', label: '可接受' },
      { min: 0,  grade: 'D', label: '不合格' }
    ],
    kmeans: { k: 5, iters: 12, sample: 12000 }
  };

  /* ------------------------------------------------------------------ *
   * 色彩数学
   * ------------------------------------------------------------------ */
  var D65 = [0.95047, 1.0, 1.08883];
  var LAB_M = [0.4124564, 0.3575761, 0.1804375,
               0.2126729, 0.7151522, 0.0721750,
               0.0193339, 0.1191920, 0.9503041];
  var INV_M = [3.2404542, -1.5371385, -0.4985314,
               -0.9692660, 1.8760108, 0.0415560,
               0.0556434, -0.2040259, 1.0572252];
  var DEG = Math.PI / 180;

  function srgbToLinear(v) {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }
  function linearToSrgb(v) {
    var s = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
    return s;
  }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  function rgbToLab(r, g, b) {
    var R = srgbToLinear(r), G = srgbToLinear(g), B = srgbToLinear(b);
    var X = (LAB_M[0] * R + LAB_M[1] * G + LAB_M[2] * B) / D65[0];
    var Y = (LAB_M[3] * R + LAB_M[4] * G + LAB_M[5] * B) / D65[1];
    var Z = (LAB_M[6] * R + LAB_M[7] * G + LAB_M[8] * B) / D65[2];
    var fx = X > 0.008856 ? Math.cbrt(X) : (7.787 * X + 16 / 116);
    var fy = Y > 0.008856 ? Math.cbrt(Y) : (7.787 * Y + 16 / 116);
    var fz = Z > 0.008856 ? Math.cbrt(Z) : (7.787 * Z + 16 / 116);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }

  function labToRgb(L, a, b) {
    var fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
    var X = (fx * fx * fx > 0.008856 ? fx * fx * fx : (fx - 16 / 116) / 7.787) * D65[0];
    var Y = (fy * fy * fy > 0.008856 ? fy * fy * fy : (fy - 16 / 116) / 7.787) * D65[1];
    var Z = (fz * fz * fz > 0.008856 ? fz * fz * fz : (fz - 16 / 116) / 7.787) * D65[2];
    var R = INV_M[0] * X + INV_M[1] * Y + INV_M[2] * Z;
    var G = INV_M[3] * X + INV_M[4] * Y + INV_M[5] * Z;
    var B = INV_M[6] * X + INV_M[7] * Y + INV_M[8] * Z;
    return [clamp(Math.round(255 * linearToSrgb(clamp(R, 0, 1))), 0, 255),
            clamp(Math.round(255 * linearToSrgb(clamp(G, 0, 1))), 0, 255),
            clamp(Math.round(255 * linearToSrgb(clamp(B, 0, 1))), 0, 255)];
  }

  function toLch(L, a, b) {
    var C = Math.sqrt(a * a + b * b);
    var h = Math.atan2(b, a) / DEG;
    if (h < 0) h += 360;
    return { L: L, C: C, h: h };
  }

  /** CIEDE2000 色差（kL=kC=kH=1） */
  function deltaE00(L1, a1, b1, L2, a2, b2) {
    var C1 = Math.sqrt(a1 * a1 + b1 * b1);
    var C2 = Math.sqrt(a2 * a2 + b2 * b2);
    var Cbar = (C1 + C2) / 2;
    var Cbar7 = Math.pow(Cbar, 7);
    var G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + Math.pow(25, 7))));
    var a1p = (1 + G) * a1, a2p = (1 + G) * a2;
    var C1p = Math.sqrt(a1p * a1p + b1 * b1);
    var C2p = Math.sqrt(a2p * a2p + b2 * b2);
    var h1p = Math.atan2(b1, a1p) / DEG; if (h1p < 0) h1p += 360;
    var h2p = Math.atan2(b2, a2p) / DEG; if (h2p < 0) h2p += 360;
    var dLp = L2 - L1, dCp = C2p - C1p, dhp = 0;
    if (C1p * C2p !== 0) {
      dhp = h2p - h1p;
      if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360;
    }
    var dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(dhp * DEG / 2);
    var Lbp = (L1 + L2) / 2, Cbp = (C1p + C2p) / 2;
    var hbp;
    if (C1p * C2p === 0) hbp = h1p + h2p;
    else if (Math.abs(h1p - h2p) <= 180) hbp = (h1p + h2p) / 2;
    else hbp = (h1p + h2p + 360) / 2;
    var T = 1 - 0.17 * Math.cos((hbp - 30) * DEG) + 0.24 * Math.cos(2 * hbp * DEG)
          + 0.32 * Math.cos((3 * hbp + 6) * DEG) - 0.20 * Math.cos((4 * hbp - 63) * DEG);
    var dTheta = 30 * Math.exp(-Math.pow((hbp - 275) / 25, 2));
    var Cbp7 = Math.pow(Cbp, 7);
    var Rc = 2 * Math.sqrt(Cbp7 / (Cbp7 + Math.pow(25, 7)));
    var Sl = 1 + (0.015 * Math.pow(Lbp - 50, 2)) / Math.sqrt(20 + Math.pow(Lbp - 50, 2));
    var Sc = 1 + 0.045 * Cbp, Sh = 1 + 0.015 * Cbp * T;
    var Rt = -Math.sin(2 * dTheta * DEG) * Rc;
    return Math.sqrt(Math.pow(dLp / Sl, 2) + Math.pow(dCp / Sc, 2) + Math.pow(dHp / Sh, 2)
      + Rt * (dCp / Sc) * (dHp / Sh));
  }

  /* ------------------------------------------------------------------ *
   * 参数合并
   * ------------------------------------------------------------------ */
  function mergeParams(p) {
    var out = {};
    for (var k in DEFAULT_PARAMS) if (Object.prototype.hasOwnProperty.call(DEFAULT_PARAMS, k)) out[k] = DEFAULT_PARAMS[k];
    if (p) for (var k2 in p) if (Object.prototype.hasOwnProperty.call(p, k2)) out[k2] = p[k2];
    out.weights = assign({}, DEFAULT_PARAMS.weights, (p && p.weights) || null);
    out.neutralWeights = assign({}, DEFAULT_PARAMS.neutralWeights, (p && p.neutralWeights) || null);
    out.bands = assign({}, DEFAULT_PARAMS.bands, (p && p.bands) || null);
    out.kmeans = assign({}, DEFAULT_PARAMS.kmeans, (p && p.kmeans) || null);
    out.rules = (p && p.rules) || DEFAULT_PARAMS.rules;
    out.grades = (p && p.grades) || DEFAULT_PARAMS.grades;
    return out;
  }
  function assign(target) {
    for (var i = 1; i < arguments.length; i++) {
      var src = arguments[i];
      if (!src) continue;
      for (var k in src) if (Object.prototype.hasOwnProperty.call(src, k)) target[k] = src[k];
    }
    return target;
  }

  /* ------------------------------------------------------------------ *
   * 采样网格：盒式平均降采样（等效轻度低通，天然弱化纹理频率差异）
   * ------------------------------------------------------------------ */
  function buildGrid(data, width, height, maxSide) {
    maxSide = maxSide || 512;
    var scale = Math.max(1, Math.ceil(Math.max(width, height) / maxSide));
    var w = Math.max(1, Math.floor(width / scale));
    var h = Math.max(1, Math.floor(height / scale));
    var rgba = new Uint8ClampedArray(w * h * 4);
    for (var gy = 0; gy < h; gy++) {
      for (var gx = 0; gx < w; gx++) {
        var r = 0, g = 0, b = 0, a = 0, n = 0;
        var y0 = gy * scale, y1 = Math.min(height, y0 + scale);
        var x0 = gx * scale, x1 = Math.min(width, x0 + scale);
        for (var y = y0; y < y1; y++) {
          var row = y * width;
          for (var x = x0; x < x1; x++) {
            var o = (row + x) * 4;
            r += data[o]; g += data[o + 1]; b += data[o + 2]; a += data[o + 3]; n++;
          }
        }
        var d = (gy * w + gx) * 4;
        rgba[d] = r / n; rgba[d + 1] = g / n; rgba[d + 2] = b / n; rgba[d + 3] = a / n;
      }
    }
    return { w: w, h: h, rgba: rgba, scale: scale };
  }

  /** 可分离盒式模糊（对 RGB 通道），用于弱化纹理频率差异 */
  function blurGrid(grid, radius) {
    radius = Math.round(radius || 0);
    if (radius < 1) return grid;
    var w = grid.w, h = grid.h, src = grid.rgba;
    var tmp = new Float32Array(w * h * 3);
    var out = new Uint8ClampedArray(w * h * 4);
    var x, y, i, k, sum0, sum1, sum2, cnt;
    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) {
        sum0 = sum1 = sum2 = 0; cnt = 0;
        for (k = -radius; k <= radius; k++) {
          var xx = x + k; if (xx < 0 || xx >= w) continue;
          i = (y * w + xx) * 4;
          sum0 += src[i]; sum1 += src[i + 1]; sum2 += src[i + 2]; cnt++;
        }
        i = (y * w + x) * 3;
        tmp[i] = sum0 / cnt; tmp[i + 1] = sum1 / cnt; tmp[i + 2] = sum2 / cnt;
      }
    }
    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) {
        sum0 = sum1 = sum2 = 0; cnt = 0;
        for (k = -radius; k <= radius; k++) {
          var yy = y + k; if (yy < 0 || yy >= h) continue;
          i = (yy * w + x) * 3;
          sum0 += tmp[i]; sum1 += tmp[i + 1]; sum2 += tmp[i + 2]; cnt++;
        }
        var d = (y * w + x) * 4;
        out[d] = sum0 / cnt; out[d + 1] = sum1 / cnt; out[d + 2] = sum2 / cnt;
        out[d + 3] = src[d + 3];
      }
    }
    return { w: w, h: h, rgba: out, scale: grid.scale };
  }

  /* ------------------------------------------------------------------ *
   * 背景识别 + 连通域分割
   * ------------------------------------------------------------------ */
  function borderIndices(grid, trim, region) {
    var w = grid.w, h = grid.h, idx = [], x, y;
    if (region) {
      var rx0 = Math.max(0, region.x0), ry0 = Math.max(0, region.y0);
      var rx1 = Math.min(w - 1, region.x1), ry1 = Math.min(h - 1, region.y1);
      var rt = Math.max(1, Math.min(trim || 2, Math.floor(Math.min(rx1 - rx0 + 1, ry1 - ry0 + 1) / 4)));
      for (var t = 0; t < rt; t++) {
        for (x = rx0; x <= rx1; x++) { idx.push((ry0 + t) * w + x); idx.push((ry1 - t) * w + x); }
        for (y = ry0 + t; y <= ry1 - t; y++) { idx.push(y * w + rx0 + t); idx.push(y * w + rx1 - t); }
      }
      return idx;
    }
    trim = Math.max(1, Math.min(trim || 2, Math.floor(Math.min(w, h) / 4)));
    for (var t = 0; t < trim; t++) {
      for (x = 0; x < w; x++) { idx.push(t * w + x); idx.push((h - 1 - t) * w + x); }
      for (y = t; y < h - t; y++) { idx.push(y * w + t); idx.push(y * w + w - 1 - t); }
    }
    return idx;
  }

  function medianOf(arr) {
    if (!arr.length) return 0;
    arr.sort(function (a, b) { return a - b; });
    var m = arr.length >> 1;
    return arr.length % 2 ? arr[m] : (arr[m - 1] + arr[m]) / 2;
  }

  /**
   * 判定背景类型：
   *   transparent —— 边框以透明像素为主（渲染图带 Alpha）
   *   white       —— 边框为高亮近中性色（白底/浅灰底）→ 用连通域去掉背景
   *   none        —— 全幅色样（无背景），整图即材质
   */
  function detectBackground(grid, params, region) {
    var idx = borderIndices(grid, params.sideTrim, region);
    var rs = [], gs = [], bs = [], transparent = 0, opaque = 0;
    for (var i = 0; i < idx.length; i++) {
      var o = idx[i] * 4;
      if (grid.rgba[o + 3] < 250) { transparent++; continue; }
      opaque++;
      rs.push(grid.rgba[o]); gs.push(grid.rgba[o + 1]); bs.push(grid.rgba[o + 2]);
    }
    var total = idx.length || 1;
    if (transparent / total >= 0.25) return { type: 'transparent', color: null, dispersion: 0 };
    if (!opaque) return { type: 'transparent', color: null, dispersion: 0 };

    var mr = medianOf(rs.slice()), mg = medianOf(gs.slice()), mb = medianOf(bs.slice());
    var disp = 0;
    for (var j = 0; j < rs.length; j++) {
      disp += Math.abs(rs[j] - mr) + Math.abs(gs[j] - mg) + Math.abs(bs[j] - mb);
    }
    disp /= rs.length;
    /* 标注线/虚影可能压到画面边框，会让整圈边框的颜色离散度变大，
       所以不能只看"离散度低"，改看"近白像素在边框上的占比"，并用它们的中位数当背景色。 */
    var wr = [], wg = [], wb = [];
    for (var k = 0; k < rs.length; k++) {
      var labP = rgbToLab(rs[k], gs[k], bs[k]);
      if (labP[0] > 92 && Math.sqrt(labP[1] * labP[1] + labP[2] * labP[2]) < 6) {
        wr.push(rs[k]); wg.push(gs[k]); wb.push(bs[k]);
      }
    }
    if (wr.length / rs.length >= 0.5) {
      var bgr = medianOf(wr), bgg = medianOf(wg), bgb = medianOf(wb);
      return { type: 'white', color: [bgr, bgg, bgb], dispersion: disp, borderWhiteShare: wr.length / rs.length };
    }
    return { type: 'none', color: [mr, mg, mb], dispersion: disp };
  }

  /** 从边框向内做 4 邻域区域生长，仅标记与背景主色相近的连通像素 */
  function floodFillBackground(grid, bgColor, tolerance, region) {
    var w = grid.w, h = grid.h, rgba = grid.rgba;
    var mask = new Uint8Array(w * h);       // 1 = 背景
    var stack = new Int32Array(w * h);
    var sp = 0, x, y, i, o;
    var rx0 = region ? Math.max(0, region.x0) : 0, ry0 = region ? Math.max(0, region.y0) : 0;
    var rx1 = region ? Math.min(w - 1, region.x1) : w - 1, ry1 = region ? Math.min(h - 1, region.y1) : h - 1;
    function near(idx) {
      var q = idx * 4;
      if (rgba[q + 3] < 250) return true;
      var d = Math.abs(rgba[q] - bgColor[0]) + Math.abs(rgba[q + 1] - bgColor[1]) + Math.abs(rgba[q + 2] - bgColor[2]);
      return d <= tolerance;
    }
    for (x = rx0; x <= rx1; x++) {
      var top = ry0 * w + x, bot = ry1 * w + x;
      if (!mask[top] && near(top)) { mask[top] = 1; stack[sp++] = top; }
      if (!mask[bot] && near(bot)) { mask[bot] = 1; stack[sp++] = bot; }
    }
    for (y = ry0; y <= ry1; y++) {
      var le = y * w + rx0, ri = y * w + rx1;
      if (!mask[le] && near(le)) { mask[le] = 1; stack[sp++] = le; }
      if (!mask[ri] && near(ri)) { mask[ri] = 1; stack[sp++] = ri; }
    }
    while (sp > 0) {
      i = stack[--sp];
      x = i % w; y = (i - x) / w;
      if (x > rx0) { var a = i - 1; if (!mask[a] && near(a)) { mask[a] = 1; stack[sp++] = a; } }
      if (x < rx1) { var b2 = i + 1; if (!mask[b2] && near(b2)) { mask[b2] = 1; stack[sp++] = b2; } }
      if (y > ry0) { var c = i - w; if (!mask[c] && near(c)) { mask[c] = 1; stack[sp++] = c; } }
      if (y < ry1) { var d2 = i + w; if (!mask[d2] && near(d2)) { mask[d2] = 1; stack[sp++] = d2; } }
    }
    void o;
    return mask;
  }

  /* ------------------------------------------------------------------ *
   * 统计量
   * ------------------------------------------------------------------ */
  var QUANTILE_POINTS = 101;

  function quantileCurve(values, n) {
    n = n || QUANTILE_POINTS;
    var out = new Float64Array(n);
    var m = values.length;
    if (!m) return out;
    for (var i = 0; i < n; i++) {
      var pos = (m - 1) * i / (n - 1);
      var lo = Math.floor(pos), hi = Math.ceil(pos);
      out[i] = lo === hi ? values[lo] : values[lo] + (values[hi] - values[lo]) * (pos - lo);
    }
    return out;
  }

  function quantileSorted(sorted, p) {
    var m = sorted.length;
    if (!m) return 0;
    var pos = (m - 1) * clamp(p, 0, 1);
    var lo = Math.floor(pos), hi = Math.ceil(pos);
    return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  }

  /** 对 mask 选中的像素做统计（Lab + LCh + 分位数 + 主色簇） */
  function collectStats(grid, mask, params) {
    var w = grid.w, h = grid.h, rgba = grid.rgba;
    var Ls = [], As = [], Bs = [], Cs = [], Rs = [], Gs = [], Bch = [];
    var n = 0;
    for (var i = 0; i < w * h; i++) {
      if (!mask[i]) continue;
      var o = i * 4;
      var r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
      var lab = rgbToLab(r, g, b);
      Ls.push(lab[0]); As.push(lab[1]); Bs.push(lab[2]);
      Cs.push(Math.sqrt(lab[1] * lab[1] + lab[2] * lab[2]));
      Rs.push(r); Gs.push(g); Bch.push(b);
      n++;
    }
    var stats = {
      n: n,
      coverage: n / (w * h),
      median: null, mean: null, lit: null, repr: null,
      quantiles: { L: new Float64Array(QUANTILE_POINTS), C: new Float64Array(QUANTILE_POINTS) },
      quantileLevels: [1, 5, 10, 25, 50, 75, 90, 95, 99],
      levels: {}, clusters: [], dominantRGB: null
    };
    if (!n) return stats;

    var Lsort = Ls.slice().sort(function (a, b) { return a - b; });
    var Csort = Cs.slice().sort(function (a, b) { return a - b; });
    var medL = medianSorted(Lsort), meda = medianSorted(As.slice().sort(num)), medb = medianSorted(Bs.slice().sort(num));
    var meanL = arrMean(Ls), meana = arrMean(As), meanb = arrMean(Bs);
    var meanC = arrMean(Cs);

    var l75 = quantileSorted(Lsort, 0.75);
    var litL = 0, lita = 0, litb = 0, litn = 0;
    for (var j = 0; j < n; j++) {
      if (Math.abs(Ls[j] - l75) <= 2) { litL += Ls[j]; lita += As[j]; litb += Bs[j]; litn++; }
    }
    if (!litn) { litL = medL; lita = meda; litb = medb; litn = 1; }

    stats.median = { L: medL, a: meda, b: medb };
    stats.mean = { L: meanL, a: meana, b: meanb };
    stats.lit = { L: litL / litn, a: lita / litn, b: litb / litn };
    stats.medianC = Math.sqrt(meda * meda + medb * medb);
    stats.meanC = meanC;
    stats.maxL = Lsort[Lsort.length - 1];
    stats.minL = Lsort[0];
    stats.quantiles.L = quantileCurve(Lsort);
    stats.quantiles.C = quantileCurve(Csort);
    for (var q = 0; q < stats.quantileLevels.length; q++) {
      var p = stats.quantileLevels[q] / 100;
      stats.levels['L' + stats.quantileLevels[q]] = quantileSorted(Lsort, p);
    }
    stats.repr = pickRepr(stats, params);
    stats.reprRGB = labToRgb(stats.repr.L, stats.repr.a, stats.repr.b);
    stats.lch = toLch(stats.repr.L, stats.repr.a, stats.repr.b);
    stats.clusters = kmeansClusters(grid, mask, params);
    stats.dominantRGB = stats.clusters.length ? stats.clusters[0].rgb : stats.reprRGB;
    return stats;
  }

  function num(a, b) { return a - b; }
  function arrMean(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : 0; }
  function medianSorted(sorted) {
    var m = sorted.length;
    if (!m) return 0;
    return m % 2 ? sorted[(m - 1) >> 1] : (sorted[m / 2 - 1] + sorted[m / 2]) / 2;
  }
  function pickRepr(stats, params) {
    var mode = params.reprMode || 'median';
    if (mode === 'mean') return stats.mean;
    if (mode === 'lit') return stats.lit;
    return stats.median;
  }

  /** 主色簇（仅用于界面展示：Top 色块） */
  function kmeansClusters(grid, mask, params) {
    var w = grid.w, h = grid.h, rgba = grid.rgba;
    var pts = [], i, o;
    var total = 0;
    for (i = 0; i < w * h; i++) if (mask[i]) total++;
    if (!total) return [];
    var stride = Math.max(1, Math.floor(total / (params.kmeans.sample || 12000)));
    var seen = 0;
    for (i = 0; i < w * h; i++) {
      if (!mask[i]) continue;
      if (seen++ % stride) continue;
      o = i * 4;
      var lab = rgbToLab(rgba[o], rgba[o + 1], rgba[o + 2]);
      pts.push([lab[0], lab[1], lab[2], rgba[o], rgba[o + 1], rgba[o + 2]]);
    }
    if (!pts.length) return [];
    var k = Math.min(params.kmeans.k || 5, pts.length);
    pts.sort(function (a, b) { return a[0] - b[0]; });
    var cent = [];
    for (i = 0; i < k; i++) {
      var p = pts[Math.floor((pts.length - 1) * (i + 0.5) / k)];
      cent.push([p[0], p[1], p[2]]);
    }
    var assignArr = new Int32Array(pts.length);
    for (var it = 0; it < (params.kmeans.iters || 12); it++) {
      var sums = [], counts = [];
      for (i = 0; i < k; i++) { sums.push([0, 0, 0]); counts.push(0); }
      for (i = 0; i < pts.length; i++) {
        var best = 0, bd = Infinity;
        for (var c = 0; c < k; c++) {
          var dL = pts[i][0] - cent[c][0], da = pts[i][1] - cent[c][1], db = pts[i][2] - cent[c][2];
          var d = dL * dL + da * da + db * db;
          if (d < bd) { bd = d; best = c; }
        }
        assignArr[i] = best; counts[best]++;
        sums[best][0] += pts[i][0]; sums[best][1] += pts[i][1]; sums[best][2] += pts[i][2];
      }
      for (c = 0; c < k; c++) if (counts[c]) {
        cent[c] = [sums[c][0] / counts[c], sums[c][1] / counts[c], sums[c][2] / counts[c]];
      }
    }
    var agg = [];
    for (i = 0; i < k; i++) agg.push({ share: 0, rgb: [0, 0, 0], lab: cent[i] });
    for (i = 0; i < pts.length; i++) {
      var a2 = agg[assignArr[i]];
      a2.share++;
      a2.rgb[0] += pts[i][3]; a2.rgb[1] += pts[i][4]; a2.rgb[2] += pts[i][5];
    }
    var out = [];
    for (i = 0; i < k; i++) if (agg[i].share) {
      out.push({
        share: agg[i].share / pts.length,
        rgb: [Math.round(agg[i].rgb[0] / agg[i].share), Math.round(agg[i].rgb[1] / agg[i].share), Math.round(agg[i].rgb[2] / agg[i].share)],
        lab: agg[i].lab
      });
    }
    out.sort(function (a, b) { return b.share - a.share; });
    return out;
  }

  /* ------------------------------------------------------------------ *
   * 单图分析
   * ------------------------------------------------------------------ */
  /**
   * 剔除"异色区域"：与基准色差得远、且占比不大的色簇。
   * 典型对象：WBG-Function 里的紫色标注箭头、灰色虚影、道具/手等。
   * 直接修改 mask，返回被剔除的像素数。
   */
  function dropOutlierClusters(grid, mask, clusters, p) {
    if (!p.refLab || !clusters.length) return { dropped: 0, skinDropped: 0 };
    var useOutlier = p.dropOutlier !== 'off';
    var useSkin = p.dropSkin !== 'off';
    if (!useOutlier && !useSkin) return { dropped: 0, skinDropped: 0 };
    var ref = p.refLab;
    var outlier = [];
    var skin = [];
    var totalPix = 0, i, o, lab, best, bd, c, d, dL, da, db;
    for (i = 0; i < mask.length; i++) if (mask[i]) totalPix++;
    if (!totalPix) return { dropped: 0, skinDropped: 0 };
    var refC = Math.sqrt(ref[1] * ref[1] + ref[2] * ref[2]);
    var refH = Math.atan2(ref[2], ref[1]) / DEG; if (refH < 0) refH += 360;
    var refIsSkin = inBox(ref[0], refC, refH, p.protectL, p.protectC, p.protectH);
    /* 最大色簇永远保留：它代表图里的主要颜色，哪怕这个颜色本身就不对，
       那种情况应当给出低分，而不是被判成"没有材质"。 */
    var mainIdx = 0;
    for (c = 1; c < clusters.length; c++) if (clusters[c].share > clusters[mainIdx].share) mainIdx = c;
    /* 图里是否已经有一个"和基准色很接近"的色簇（ΔE00 ≤ 材质匹配阈值）。
       如果有，说明材质明明就在图里，那么"最大色簇永远保留"这条就不该再保护
       大块异色（木纹 / 木腿 / 金属 / 道具）——否则近中性材质会被木纹这类大块彩色顶掉。 */
    var hasRefMatch = false;
    for (c = 0; c < clusters.length; c++) {
      if (c === mainIdx) continue;
      var deMatch = deltaE00(ref[0], ref[1], ref[2], clusters[c].lab[0], clusters[c].lab[1], clusters[c].lab[2]);
      if (deMatch <= p.materialMatchThreshold) { hasRefMatch = true; break; }
    }
    var willDrop = 0, willDropSkin = 0;
    for (c = 0; c < clusters.length; c++) {
      var clC = Math.sqrt(clusters[c].lab[1] * clusters[c].lab[1] + clusters[c].lab[2] * clusters[c].lab[2]);
      var clH = Math.atan2(clusters[c].lab[2], clusters[c].lab[1]) / DEG; if (clH < 0) clH += 360;
      /* 手部/肤色：基准色本身不是肤色时才剔除（保护米色/浅棕等本身接近肤色的材质） */
      var dRef = deltaE00(ref[0], ref[1], ref[2], clusters[c].lab[0], clusters[c].lab[1], clusters[c].lab[2]);
      /* 材质本身接近肤色时（保护状态）要求更强的证据才算"手"，避免把材质受光面误删 */
      var skinMinDE = refIsSkin ? p.skinProtectDE : p.skinMinDE;
      var isHand = useSkin && dRef > skinMinDE && isSkinLab(clusters[c].lab[0], clC, clH, p);
      skin.push(isHand);
      if (isHand) { willDropSkin += clusters[c].share; outlier.push(false); continue; }
      /* 最大色簇默认保留；但"近中性基准 + 图里已有匹配色簇"时不保护（见上面的说明） */
      var protectMain = (c === mainIdx) && !(refC < 8 && hasRefMatch);
      if (protectMain || !useOutlier) { outlier.push(false); continue; }
      /* 异色判定：
         · 基准是有彩色材质 → 看"色相差 ΔH*"。同一材质的暗部/阴影色相不变，只是变暗变灰，
           不会被误判；标注线/道具这些换色的才会被剔（ΔH* 大）。
         · 基准是黑/白/灰（无彩色）→ 看"是否突然出现彩色"或"是否被淡化变很亮"（虚影）。 */
      var isOut;
      if (refC >= 8) {
        var dHue = Math.abs(refH - clH); if (dHue > 180) dHue = 360 - dHue;
        var dHstar = 2 * Math.sqrt(Math.max(refC * clC, 0)) * Math.sin(dHue * DEG / 2);
        /* ① 换色（标注线/道具）：色相差大
           ② 变淡的虚影：同色相但彩度只剩不到 40%，且不比材质更暗（阴影比材质暗 → 不算） */
        var ghost = clC < 0.4 * refC && dRef > p.outlierMinDE && clusters[c].lab[0] >= ref[0] - 5;
        isOut = dHstar > p.outlierMinHue || ghost;
      } else {
        /* 基准是黑/白/灰：突然出现彩色（C* > 12）就不是这个材质。
           这类"彩色异物"（木纹/木腿/金属/道具）在大件家具上可能占很大面积，
           所以占比上限用 outlierNeutralShare（默认 0.6）而不是 0.35。 */
        isOut = clC > 12 || (clusters[c].lab[0] - ref[0]) > 30;
        isOut = isOut && clusters[c].share < p.outlierNeutralShare;
        outlier.push(isOut);
        if (isOut) willDrop += clusters[c].share;
        continue;
      }
      isOut = isOut && clusters[c].share < p.outlierMaxShare;
      outlier.push(isOut);
      if (isOut) willDrop += clusters[c].share;
    }
    /* 至少要留下一个色簇：若所有色簇都被剔掉，把最大的那个还原，避免统计量为空 */
    var keptAny = false;
    for (c = 0; c < clusters.length; c++) if (!skin[c] && !outlier[c]) { keptAny = true; break; }
    if (!keptAny) { outlier[mainIdx] = false; skin[mainIdx] = false; }
    if (willDrop <= 0 && willDropSkin <= 0) return { dropped: 0, skinDropped: 0 };
    /* 安全阀：剔除量过大说明可能是整体色偏而非标注，放弃剔除 */
    var dropCap = refC >= 8 ? p.outlierMaxDrop : Math.max(p.outlierMaxDrop, p.outlierNeutralDrop);
    if (willDrop > dropCap) { willDrop = 0; for (c = 0; c < outlier.length; c++) outlier[c] = false; }

    var dropped = 0, skinDropped = 0;
    for (i = 0; i < mask.length; i++) {
      if (!mask[i]) continue;
      o = i * 4;
      lab = rgbToLab(grid.rgba[o], grid.rgba[o + 1], grid.rgba[o + 2]);
      best = 0; bd = Infinity;
      for (c = 0; c < clusters.length; c++) {
        dL = lab[0] - clusters[c].lab[0]; da = lab[1] - clusters[c].lab[1]; db = lab[2] - clusters[c].lab[2];
        d = dL * dL + da * da + db * db;
        if (d < bd) { bd = d; best = c; }
      }
      if (skin[best]) { mask[i] = 0; skinDropped++; }
      else if (outlier[best]) { mask[i] = 0; dropped++; }
    }
    return { dropped: dropped, skinDropped: skinDropped };
  }

  /** CIELAB 肤色判定（L*、C*、色相角已在调用处算好） */
  function isSkinLab(L, C, h, p) {
    return inBox(L, C, h, p.skinL, p.skinC, p.skinH);
  }
  function inBox(L, C, h, boxL, boxC, boxH) {
    return L >= boxL[0] && L <= boxL[1] && C >= boxC[0] && C <= boxC[1] &&
      h >= boxH[0] && h <= boxH[1];
  }

  /**
   * @param {{data:Uint8ClampedArray|Uint8Array,width:number,height:number}} img
   * @param {object} params
   */
  /** 对已降采样的网格做分析（Web UI 会缓存网格，改参数时只需重跑这一步） */
  function analyzeGrid(rawGrid, params) {
    var p = mergeParams(params);
    var flags = [];
    var grid = blurGrid(rawGrid, p.blurRadius);
    /* 先看有没有蓝框模板叠加层：有的话只在蓝框内部做背景分割
       （否则"边框是蓝色的"会让白底检测彻底失效） */
    var blueFramePre = p.composeEnabled ? detectBlueFrame(grid, p) : null;
    var region = (blueFramePre && blueFramePre.found) ? blueFramePre.inner : null;
    var bg = detectBackground(grid, p, region);
    var mask = new Uint8Array(grid.w * grid.h);
    var i, method = bg.type;
    if (bg.type === 'transparent') {
      for (i = 0; i < mask.length; i++) mask[i] = grid.rgba[i * 4 + 3] >= 250 ? 1 : 0;
    } else if (bg.type === 'white') {
      var bgMask = floodFillBackground(grid, bg.color, p.bgTolerance, region);
      for (i = 0; i < mask.length; i++) mask[i] = bgMask[i] ? 0 : 1;
    } else {
      for (i = 0; i < mask.length; i++) mask[i] = 1;
    }
    /* 蓝框以外一律不算产品 */
    if (region) {
      for (var yy = 0; yy < grid.h; yy++) {
        for (var xx = 0; xx < grid.w; xx++) {
          if (xx < region.x0 || xx > region.x1 || yy < region.y0 || yy > region.y1) mask[yy * grid.w + xx] = 0;
        }
      }
    }
    var fgRatio = 0;
    for (i = 0; i < mask.length; i++) if (mask[i]) fgRatio++;
    fgRatio /= mask.length;
    if (fgRatio < p.minFgRatio) {
      flags.push({ code: 'segmentation_failed', level: 'warn', text: '前景占比过低（' + (fgRatio * 100).toFixed(1) + '%），已回退为整图统计' });
      for (i = 0; i < mask.length; i++) mask[i] = 1;
      method = 'fullframe-fallback';
      fgRatio = 1;
    }

    /* 蓝框是模板叠加层，不属于产品：检测到就把蓝框像素从材质里剔掉，
       否则蓝色会被当成"材质颜色"参与评分。 */
    var blueFrame = null, blueStripped = 0;
    if (p.composeEnabled) {
      blueFrame = detectBlueFrame(grid, p);
      if (blueFrame && blueFrame.found) {
        blueStripped = stripBluePixels(grid, mask);
        if (blueStripped) {
          flags.push({ code: 'blue_frame', level: 'info', text: '检测到蓝框模板叠加层，已剔除 ' + blueStripped + ' 个蓝框像素（不计入颜色评分）' });
        }
      }
    }
    /* 构图检测要用"产品完整轮廓"（含金属腿、深色阴影、道具等非材质像素），
       所以在做材质筛选之前先快照一份；颜色评分仍只用材质像素。 */
    var productMask = new Uint8Array(mask);

    // 材质像素筛选：有彩色基准材质时，剔除近中性像素（金属脚/阴影/白边）
    var neutralDropped = 0, darkDropped = 0;
    if (p.neutralRefChroma != null) {
      var useNeutral = p.dropNeutral === 'on' ||
        (p.dropNeutral === 'auto' && p.neutralRefChroma >= p.neutralRefMinC);
      if (useNeutral) {
        /* 阈值封顶：高饱和材质（如 C*=57 的橙红）其自身暗部彩度也会掉到 20 以下，
           若按 0.3×基准彩度 线性放大阈值，会把产品阴影一起删掉 → 上限 8，只删真正的近中性像素。 */
        var thr = Math.min(Math.max(2.5, p.neutralRatio * p.neutralRefChroma), p.neutralMaxC);
        for (i = 0; i < mask.length; i++) {
          if (!mask[i]) continue;
          var o = i * 4;
          var lab = rgbToLab(grid.rgba[o], grid.rgba[o + 1], grid.rgba[o + 2]);
          if (Math.sqrt(lab[1] * lab[1] + lab[2] * lab[2]) < thr) { mask[i] = 0; neutralDropped++; }
        }
        if (neutralDropped) {
          flags.push({ code: 'neutral_dropped', level: 'info', text: '已剔除 ' + neutralDropped + ' 个近中性像素（金属/阴影/白边）' });
        }
      } else if (p.dropNeutral !== 'off' && p.neutralDropDark > 0 && p.refLab) {
        /* 低彩度材质（米白/灰/白）：彩度判不出"中性"，改用明度判 ——
           比基准中位明度暗超过 neutralDropDark 且彩度不高的像素（黑色底座/金属脚/深色木腿）
           从颜色采样里剔除。构图仍按整机轮廓（含腿）判定，不受这里影响。 */
        var lim = p.refLab[0] - p.neutralDropDark;
        for (i = 0; i < mask.length; i++) {
          if (!mask[i]) continue;
          var o3 = i * 4;
          var lab3 = rgbToLab(grid.rgba[o3], grid.rgba[o3 + 1], grid.rgba[o3 + 2]);
          var c3 = Math.sqrt(lab3[1] * lab3[1] + lab3[2] * lab3[2]);
          if (lab3[0] < lim && c3 < p.neutralDropDarkMaxC) { mask[i] = 0; darkDropped++; }
        }
        if (darkDropped) {
          flags.push({
            code: 'dark_part_dropped', level: 'info',
            text: '已剔除 ' + darkDropped + ' 个明显比材质暗的像素（黑色底座/金属脚/深色木腿）'
          });
        }
      }
    }
    var stats = collectStats(grid, mask, p);
    /* 剔除异色区域（标注线/虚影/道具），再用剩下的材质像素重算统计量 */
    var beforePixels = stats.n;
    var dropRes = dropOutlierClusters(grid, mask, stats.clusters, p);
    var outlierDropped = dropRes.dropped;
    var skinDropped = dropRes.skinDropped;
    if (outlierDropped > beforePixels * 0.02) {
      stats = collectStats(grid, mask, p);
      flags.push({
        code: 'outlier_dropped', level: 'info',
        text: '已剔除 ' + outlierDropped + ' 个异色像素（占材质像素 ' +
          (outlierDropped / beforePixels * 100).toFixed(1) + '%，如标注线/虚影/道具），不计入颜色评分'
      });
    } else {
      outlierDropped = 0;
    }
    if (skinDropped > beforePixels * 0.02) {
      if (!outlierDropped) stats = collectStats(grid, mask, p);
      flags.push({
        code: 'skin_dropped', level: 'info',
        text: '已剔除 ' + skinDropped + ' 个手部/肤色像素（占材质像素 ' +
          (skinDropped / beforePixels * 100).toFixed(1) + '%），不计入颜色评分'
      });
    } else {
      skinDropped = 0;
    }
    if (stats.n < p.minMaterialPixels) {
      flags.push({ code: 'no_material', level: 'error', text: '图中未检出基准材质像素（有效像素 ' + stats.n + '）' });
    }
    /* 剔除非材质内容（手/标注/虚影）后只剩零星像素 → 视为"图内没有该材质"，
       不拿这些残余像素硬算出一个看起来"匹配"的分数。 */
    var materialScarce = beforePixels > 0 && stats.n < Math.max(p.minMaterialPixels, beforePixels * 0.15);
    if (materialScarce && (outlierDropped || skinDropped)) {
      flags.push({
        code: 'material_scarce', level: 'warn',
        text: '剔除非材质内容（手部/标注/虚影）后仅剩 ' + stats.n + ' 个材质像素（原 ' + beforePixels +
          '），判定为图内没有该材质'
      });
    }
    /* 手部占了大半张图 → 这是"手压坐垫"之类的示意图，画面里并没有产品材质 */
    var skinShare = beforePixels > 0 ? skinDropped / beforePixels : 0;
    var handDiagram = p.dropSkin !== 'off' && skinShare >= p.skinMaxShare;
    if (handDiagram) {
      flags.push({
        code: 'hand_diagram', level: 'warn',
        text: '手部/肤色像素占 ' + (skinShare * 100).toFixed(0) + '%（阈值 ' + (p.skinMaxShare * 100).toFixed(0) +
          '%），判定为"手压坐垫/人物示意"图，图内没有产品材质，不按材质匹配计分'
      });
    }
    /* 构图合规检测（蓝框 = 产品边界）：只对配置的角色做 */
    var composition = null;
    if (p.composeEnabled && p.composeRoles && p.role &&
        p.composeRoles.indexOf(p.role) >= 0) {
      /* 用完整轮廓（productMask），保证椅子腿等非材质部分也计入边距/填充比 */
      composition = checkComposition({ grid: grid, mask: productMask, frame: blueFrame }, p);
      if (composition.checked && composition.verdict !== 'pass') {
        flags.push({
          code: 'composition_' + composition.verdict, level: composition.verdict === 'press' ? 'error' : 'warn',
          text: '构图' + composition.label + '：' + composition.detail
        });
      }
    }
    /* 抠图 / 背景干净度（独立项）：用"完整轮廓"判背景，只看指定前缀的图 */
    var cutout = checkCutout({ w: grid.w, h: grid.h, rgba: grid.rgba }, productMask || mask, p);
    if (cutout.checked && !cutout.ok) {
      flags.push({ code: 'cutout_' + cutout.verdict, level: 'warn', text: '抠图检查：' + cutout.label + '——' + cutout.detail });
    }
    return {
      grid: grid, mask: mask, bgType: bg.type, bgColor: bg.color, bgDispersion: bg.dispersion,
      method: method, fgRatio: fgRatio, neutralDropped: neutralDropped,
      outlierDropped: outlierDropped, skinDropped: skinDropped, materialPixels: beforePixels,
      materialScarce: materialScarce, skinShare: skinShare, handDiagram: handDiagram,
      blueFrame: blueFrame, blueStripped: blueStripped, composition: composition,
      cutout: cutout,
      productMask: productMask,
      stats: stats, flags: flags, params: p
    };
  }

  /** 从原始像素数据做完整分析 */
  function analyzeMaskedGrid(rawGrid, selectedMask, params, independent) {
    var p = mergeParams(params), grid = blurGrid(rawGrid, p.blurRadius);
    if (!selectedMask || selectedMask.length !== grid.w * grid.h) throw new Error('AI 修正 Mask 尺寸不一致');
    var mask = new Uint8Array(selectedMask.length), count = 0;
    for (var i = 0; i < mask.length; i++) {
      mask[i] = selectedMask[i] && grid.rgba[i * 4 + 3] >= 250 ? 1 : 0;
      count += mask[i];
    }
    if (count < p.minMaterialPixels) throw new Error('AI 修正 Mask 有效像素不足');
    var out = Object.assign({}, independent || analyzeGrid(rawGrid,p));
    out.grid = grid; out.mask = mask; out.stats = collectStats(grid,mask,p);
    out.method = 'ai-assisted-mask'; out.semanticMaterialConfirmed = true;
    out.materialScarce = false; out.handDiagram = false;
    out.neutralDropped = 0; out.outlierDropped = 0; out.skinDropped = 0;
    out.flags = (out.flags || []).filter(function(f) { return /^composition_|^cutout_/.test(f.code); });
    return out;
  }

  function analyzeImage(img, params) {
    var p = mergeParams(params);
    var rawGrid = buildGrid(img.data, img.width, img.height, p.gridMax);
    return analyzeGrid(rawGrid, p);
  }

  /* ------------------------------------------------------------------ *
   * 对比与评分
   * ------------------------------------------------------------------ */
  function scoreFromDelta(d, band) {
    d = Math.abs(d);
    if (d <= band.tol) return 100;
    if (d >= band.limit) return 0;
    return 100 * (1 - (d - band.tol) / (band.limit - band.tol));
  }

  function w1Distance(qa, qb) {
    var n = Math.min(qa.length, qb.length), s = 0;
    for (var i = 0; i < n; i++) s += Math.abs(qa[i] - qb[i]);
    return n ? s / n : 0;
  }

  /**
   * 对比基准色样与渲染图
   * @param {object} refAnalysis analyzeImage(WBG-Material) 的结果
   * @param {object} imgAnalysis analyzeImage(渲染图) 的结果
   * @param {object} params
   * @param {object} [cachedComparison] 仅像素分析/空间阈值不变时复用上次的空间检查
   */
  function compare(refAnalysis, imgAnalysis, params, cachedComparison) {
    var p = mergeParams(params);
    var r = refAnalysis.stats, m = imgAnalysis.stats;
    var out = {
      ok: false, score: null, grade: '-', gradeLabel: '无法评分',
      metrics: null, parts: null, flags: (imgAnalysis.flags || []).slice(), notes: []
    };
    if (!m.n || m.n < p.minMaterialPixels) {
      out.flags.push({ code: 'no_material', level: 'error', text: '图中未检出基准材质，不评分' });
      return out;
    }
    var rc = r.repr, ic = m.repr;
    var Cr = Math.sqrt(rc.a * rc.a + rc.b * rc.b);
    var Ci = Math.sqrt(ic.a * ic.a + ic.b * ic.b);
    var hr = toLch(rc.L, rc.a, rc.b).h, hi = toLch(ic.L, ic.a, ic.b).h;
    var dh = hi - hr;
    while (dh > 180) dh -= 360;
    while (dh < -180) dh += 360;
    var dL = ic.L - rc.L;
    var dC = Ci - Cr;
    var dH = 2 * Math.sqrt(Math.max(Cr * Ci, 0)) * Math.sin(Math.abs(dh) * DEG / 2);
    var dE00 = deltaE00(rc.L, rc.a, rc.b, ic.L, ic.a, ic.b);
    /* 基础量（便宜）：无论打不打分都留着，报告/表格里好展示 */
    var baseMetrics = {
      dE00: dE00, dL: dL, dC: dC, dH: dH, dh: dh,
      refLab: [rc.L, rc.a, rc.b], imgLab: [ic.L, ic.a, ic.b],
      refLCh: [rc.L, Cr, hr], imgLCh: [ic.L, Ci, hi],
      refRGB: r.reprRGB, imgRGB: m.reprRGB,
      refCoverage: r.coverage, imgCoverage: m.coverage,
      refPixels: r.n, imgPixels: m.n
    };
    /* 图内是否存在"基准材质"：检查主色簇里是否有接近基准色的区域。
        作用是把「颜色有偏差」与「图内压根没有该材质」区分开。 */
    var bestDE = Infinity, bestCluster = null, materialCoverage = 0;
    for (var ci = 0; ci < m.clusters.length; ci++) {
      var cl = m.clusters[ci];
      var de = deltaE00(rc.L, rc.a, rc.b, cl.lab[0], cl.lab[1], cl.lab[2]);
      if (de <= p.materialMatchThreshold) materialCoverage += cl.share;
      if (cl.share < 0.10) continue;   // 忽略零星小色块（手、道具、标注等）
      if (de < bestDE) { bestDE = de; bestCluster = cl; }
    }
    out.materialCoverage = materialCoverage;
    out.materialFound = !imgAnalysis.materialScarce && !imgAnalysis.handDiagram &&
      bestDE <= p.materialMatchThreshold && materialCoverage >= p.materialCoverageMin;
    out.bestClusterDE = bestDE === Infinity ? null : bestDE;
    /* 空间校验：颜色接近还不够，还要"成片"。认证标志 / 图标 / 线稿 / 水印文字
       这类图，浅色底被扣掉后只剩细小描边与内孔，常常会凑出"接近基准色"的簇
       （近白 / 近灰材质尤其容易中招），这里按最大连通块占比把它们挡掉。 */
    out.materialBlob = null;
    out.materialBlobVeto = false;
    if (out.materialFound && !imgAnalysis.semanticMaterialConfirmed) {
      /* 只改评分权重/容差时，复用同一份像素分析的空间检查结果。
         网格在大批次中可能已经释放，不能把原本的小碎块误判为成片材质。 */
      var blobRes = cachedComparison && cachedComparison.materialBlob != null
        ? { blob: cachedComparison.materialBlob, matched: cachedComparison.materialBlobMatched }
        : largestMatchBlobShare(imgAnalysis.grid, imgAnalysis.mask, [rc.L, rc.a, rc.b], p.materialMatchThreshold * 1.4);
      if (blobRes) {
        out.materialBlob = blobRes.blob;
        out.materialBlobMatched = blobRes.matched;
        if (blobRes.blob < p.materialMinBlob) {
          out.materialFound = false;
          out.materialBlobVeto = true;
        }
      }
    }
    /**
     * 未检出材质 → 默认**不打分**（分数对这类图没有意义）：
     * 连"分布差 / 分量得分 / 等级 / 诊断"都不再计算，只留判定结论与最接近的色簇信息，
     * 页面上用高亮标记提示"未检出材质"。只有打开"未检出材质也计分"时才继续算分。
     */
    // A verified semantic mask identifies the material independently of its color.
    // Wrong color must produce a score, never the old "no material" exemption.
    if (imgAnalysis.semanticMaterialConfirmed) out.materialFound = true;
    if (!out.materialFound && !p.includeNoMaterial) {
      out.flags.push({
        code: 'material_mismatch', level: 'highlight',
        text: '未检出与基准色样匹配的材质，未打分'
      });
      out.ok = true;            // 分析本身是成功的
      out.noScore = true;       // 但没有分数
      out.score = null;
      out.grade = '-';
      out.gradeLabel = '未检出材质';
      out.parts = null;
      out.metrics = baseMetrics;
      out.diagnosis = [
        '图内未检出与基准色样接近的材质，未打分（不计入 SKU 均分与最低分）',
        '最接近的主色簇 ΔE00 ' + (bestDE === Infinity ? '—' : bestDE.toFixed(1)) +
        '，同类色簇合计占比 ' + (materialCoverage * 100).toFixed(0) + '%' +
        (out.materialBlobVeto ? '，最大成片 ' + (out.materialBlob * 100).toFixed(1) + '%' : '')
      ];
      return out;
    }

    /* ---- 打分（只有"检出材质"的图才走到这里）---- */
    var distL = w1Distance(r.quantiles.L, m.quantiles.L);
    var distC = w1Distance(r.quantiles.C, m.quantiles.C);
    var dist = 0.5 * (distL + distC);
    var parts = {
      hue: scoreFromDelta(dH, p.bands.hue),
      chroma: scoreFromDelta(dC, p.bands.chroma),
      light: scoreFromDelta(dL, p.bands.light),
      dist: scoreFromDelta(dist, p.bands.dist)
    };
    /* 近中性基准（黑/白/灰）颜色几乎无色相可言，ΔH* 天然≈0，
       若仍按 55% 压色相，分数会虚高且对"深浅/发灰"不敏感。
       按基准彩度 Cr 在两档权重间插值：越接近纯灰，明度权重越高。 */
    var wts = weightsForRef(p.weights, Cr, p);
    var neutralWeightsApplied = wts !== p.weights;
    var total = 0, acc = 0;
    for (var k in parts) if (Object.prototype.hasOwnProperty.call(parts, k) && wts[k] != null) {
      total += wts[k]; acc += wts[k] * parts[k];
    }
    var score = total > 0 ? acc / total : 0;
    var gradeObj = p.grades[0];
    for (var g = 0; g < p.grades.length; g++) if (score >= p.grades[g].min) { gradeObj = p.grades[g]; break; }

    out.ok = true;
    out.score = Math.max(0, Math.min(100, score));
    out.grade = gradeObj.grade;
    out.gradeLabel = gradeObj.label;
    out.parts = parts;
    out.weights = { hue: wts.hue, chroma: wts.chroma, light: wts.light, dist: wts.dist };
    out.neutralWeightsApplied = neutralWeightsApplied;
    out.metrics = baseMetrics;
    out.metrics.distL = distL; out.metrics.distC = distC; out.metrics.dist = dist;
    if (!out.materialFound) {
      out.flags.push({
        code: 'material_mismatch', level: 'error',
        text: '图中未检出与基准色样接近的材质区域（' + (out.materialBlobVeto
          ? '只有零散小块、没有成片区域：最大成片占比 ' + (out.materialBlob * 100).toFixed(1) +
            '%，低于 ' + (p.materialMinBlob * 100).toFixed(1) + '%，像是认证标志/图标/文字；'
          : '') +
          '最接近主色簇 ΔE00 ' + (bestDE === Infinity ? '—' : bestDE.toFixed(1)) + '，同类色簇合计占比 ' +
          (materialCoverage * 100).toFixed(0) + '%，阈值 ΔE00≤' + p.materialMatchThreshold +
          ' 且占比≥' + (p.materialCoverageMin * 100).toFixed(0) + '%）'
      });
    }
    out.diagnosis = diagnose(out.metrics);
    if (!out.materialFound) {
      out.diagnosis = ['图内未检出基准材质（可能不是该材质的渲染图或细节内容不符）'].concat(out.diagnosis);
    }
    /* 近中性基准：把"为什么改了权重"讲清楚，避免看到明度差被放大时摸不着头脑 */
    if (neutralWeightsApplied) {
      out.diagnosis = out.diagnosis.concat([
        '基准色样近中性（彩度 C* ' + Cr.toFixed(1) + '），色相几乎不参与判定，已转用明度为主的权重：' +
        '明度 ' + Math.round(wts.light * 100) + '% / 彩度 ' + Math.round(wts.chroma * 100) +
        '% / 分布 ' + Math.round(wts.dist * 100) + '% / 色相 ' + Math.round(wts.hue * 100) + '%'
      ]);
    }
    return out;
  }

  /* 色相扇区（中心角度按 LCh 实际分布取）：用来把"色相角变大/变小"翻译成人话。
     例：基准是黄色（h≈95°），本图 h 更小 → 偏橙；h 更大 → 偏黄绿/偏绿。 */
  var HUE_SECTORS = [[15, '红'], [45, '橙'], [95, '黄'], [130, '黄绿'], [160, '绿'], [195, '青'], [250, '蓝'], [300, '紫'], [335, '品红']];
  /** 基准色相 refHue 朝 dir（±）偏，落到哪个颜色上去 */
  function hueNeighbor(refHue, dir) {
    var x = ((refHue % 360) + 360) % 360;
    var best = 0, bestD = 1e9;
    for (var i = 0; i < HUE_SECTORS.length; i++) {
      var d = Math.abs((((x - HUE_SECTORS[i][0]) + 540) % 360) - 180);
      if (d < bestD) { bestD = d; best = i; }
    }
    var idx = (best + (dir > 0 ? 1 : -1) + HUE_SECTORS.length) % HUE_SECTORS.length;
    return HUE_SECTORS[idx][1];
  }

  /**
   * 按"基准彩度"决定实际权重。
   * 近中性基准（黑 / 白 / 灰）的 ΔH* 天然≈0，色相分几乎恒为满分，
   * 把 55% 的权重压在它上面会让分数既不敏感也不合理；这类材质真正能区分的是
   * 明度（受光差）和彩度（发灰/发黄）。所以按基准彩度在"有彩色档"与
   * "近中性档（明度为主）"之间线性过渡，k = 基准彩度 / neutralWeightChroma。
   */
  function weightsForRef(w, refC, p) {
    /* 注意：0 是合法值（=关闭该机制），不能用 || 兜底，否则开关会失效 */
    var thr = (p && p.neutralWeightChroma != null) ? p.neutralWeightChroma : 10;
    if (!(thr > 0) || !(refC < thr)) return w;
    var n = p.neutralWeights || { hue: 0.05, chroma: 0.20, light: 0.50, dist: 0.25 };
    var k = Math.max(0, refC) / thr;
    return {
      hue: n.hue + (w.hue - n.hue) * k,
      chroma: n.chroma + (w.chroma - n.chroma) * k,
      light: n.light + (w.light - n.light) * k,
      dist: n.dist + (w.dist - n.dist) * k
    };
  }

  function diagnose(x) {
    var tips = [];
    var imgC = x.imgLCh ? x.imgLCh[1] : 0;
    var refC = x.refLCh ? x.refLCh[1] : 0;
    if (imgC < 5 || refC < 5) {
      /* 近中性（白/灰/黑）图像没有可用的色相，只按明度与彩度评价 */
      tips.push('近中性无彩色（色相不适用，按明度/彩度比较）');
    } else if (Math.abs(x.dH) > 1.5) {
      /* 说清楚"往哪个颜色偏"，而不是笼统的"偏暖/偏冷"：
         色相角变大/变小在色轮上的含义随基准色相而变（黄色变暖是偏橙、变冷是偏绿）。 */
      tips.push('色相偏' + hueNeighbor(x.refLCh ? x.refLCh[2] : 0, x.dh) + ' ' +
        Math.abs(x.dh).toFixed(1) + '°');
    }
    if (Math.abs(x.dC) > 2) tips.push('彩度' + (x.dC > 0 ? '偏艳' : '偏灰') + ' ' + Math.abs(x.dC).toFixed(1));
    if (Math.abs(x.dL) > 3) tips.push('明度' + (x.dL > 0 ? '偏亮' : '偏暗') + ' ' + Math.abs(x.dL).toFixed(1));
    if (Math.abs(x.distL) > 2.5) tips.push('明度分布' + (x.distL > 0 ? '更宽/更散' : '更窄/更平') + '（W1 ' + x.distL.toFixed(1) + '）');
    if (Math.abs(x.dC - 0) > 0 && Math.abs(x.distC) > 2.5) tips.push('彩度分布差异 ' + x.distC.toFixed(1));
    if (!tips.length) tips.push('颜色与基准色样高度一致');
    return tips;
  }

  /** 一步完成：基准 + 渲染图 → 分析 + 评分 */
  function analyzePair(refImg, imgImg, params) {
    var p = mergeParams(params);
    var ref = analyzeImage(refImg, p);
    var p2 = mergeParams(p);
    p2.neutralRefChroma = ref.stats.medianC;
    var img = analyzeImage(imgImg, p2);
    var cmp = compare(ref, img, p);
    return { ref: ref, img: img, compare: cmp };
  }

  /* ------------------------------------------------------------------ *
   * 文件角色识别 & 汇总
   * ------------------------------------------------------------------ */

  /**
   * 用户写的"文件匹配规则" → 一个正则。
   * 支持用**英文逗号**分隔多个关键字（等价于正则的 |），例如 `function,detail` ≡ `function|detail`；
   * 单个关键字里也可以用 `|`。已经写在花括号里的逗号（量词 `{1,2}`）与转义逗号 `\,` 不会被切开。
   */
  function splitPatternList(s) {
    var str = String(s == null ? '' : s);
    var parts = [], buf = '', depth = 0, cls = 0, par = 0;
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      if (ch === '\\') { buf += ch; if (i + 1 < str.length) { buf += str[i + 1]; i++; } continue; }
      if (ch === '{') depth++;
      else if (ch === '}') { if (depth > 0) depth--; }
      else if (ch === '[') cls++;
      else if (ch === ']') { if (cls > 0) cls--; }
      else if (ch === '(') par++;
      else if (ch === ')') { if (par > 0) par--; }
      /* 顶层的 , 或 | 都当作分隔符（两者等价）；"a | b" 两边多余的空格会被去掉 */
      if ((ch === ',' || ch === '|') && depth === 0 && cls === 0 && par === 0) { parts.push(buf); buf = ''; continue; }
      buf += ch;
    }
    parts.push(buf);
    return parts.map(function (x) { return x.trim(); }).filter(function (x) { return x.length > 0; });
  }

  /** 把"逗号分隔的关键字列表"编译成一个不区分大小写的正则 */
  function compileFilePattern(pattern) {
    if (pattern instanceof RegExp) return pattern;
    var parts = splitPatternList(pattern);
    if (!parts.length) return null;
    return new RegExp(parts.length === 1 ? parts[0] : parts.map(function (x) { return '(?:' + x + ')'; }).join('|'), 'i');
  }

  function classifyFile(name, params) {
    var p = mergeParams(params);
    var base = String(name).replace(/\\/g, '/');
    base = base.substring(base.lastIndexOf('/') + 1);
    var stem = base.replace(/\.[a-z0-9]+$/i, '');
    /* 用户自定义"不评分"规则优先（例如 Detail (2) 这类不含材质的示意图） */
    if (p.skipPattern) {
      var sre = compileFilePattern(p.skipPattern);
      if (sre && sre.test(stem)) return { role: 'skip', label: '已排除（自定义不评分）', scored: false, ignore: true };
    }
    /* 用户自定义基准色样关键字优先于默认规则 */
    if (p.refPattern) {
      var rre = compileFilePattern(p.refPattern);
      if (rre && rre.test(stem)) return { role: 'reference', label: '基准色样', scored: false, ignore: false };
    }
    for (var i = 0; i < p.rules.length; i++) {
      var rule = p.rules[i];
      var re = rule.re instanceof RegExp ? rule.re : new RegExp(rule.re, 'i');
      if (rule.role === 'reference') continue;   // 已由 refPattern 处理
      if (re.test(stem)) {
        /* 场景图（Mood）默认参与评分（与其它渲染图同口径）；
           仅在显式关闭 params.scoreMood（--no-score-mood / 网页下拉）时跳过 */
        if (rule.role === 'mood' && !p.scoreMood) {
          return { role: 'mood', label: '场景图（按设置不计分）', scored: false, ignore: true };
        }
        return { role: rule.role, label: rule.label, scored: !!rule.scored, ignore: rule.role === 'ignore' };
      }
    }
    return { role: 'render', label: '渲染图', scored: true, ignore: false };
  }

  /** 按角色给出平滑强度（Detail 图更强平滑 → 对贴图 UV 比例更不敏感） */
  function paramsForRole(role, params) {
    var p = mergeParams(params);
    var q = mergeParams(p);
    q.role = role;
    if (role === 'detail') {
      q.blurRadius = p.detailBlurRadius;
    }
    /* 功能示意图（WBG-Function 之类）里除了彩色标注，还常有"淡化的灰色虚影"，
       这类元素同样不是材质，按异色一并剔除（普通渲染图不做，避免连暗部/阴影一起剔掉）。 */
    if (role === 'function') {
      q.outlierMinC = 0;
    }
    return q;
  }

  /* ------------------------------------------------------------------ *
   * 目录结构解析与校验（核心业务规则）
   * ------------------------------------------------------------------ */

  /* ------------------------------------------------------------------ *
   * 规格检测：读取图片头信息（尺寸 + DPI），不依赖任何第三方库
   * ------------------------------------------------------------------ */

  /* ------------------------------------------------------------------ *
   * 构图合规检测（蓝框 = 产品边界）
   *   ① 压线：产品任意边触碰/超出蓝框内边缘（边距 ≤ -press_tol）→ 异常（阻塞）
   *   ② 单轴双边贴合 + 短轴填充达标：不压线 且（上下都 ≤ fit_tol 或 左右都 ≤ fit_tol）
   *      且 非贴合轴填充比 ≥ fill_min → 合格
   *   ③ 兜底：其余情况 → 留白过大
   * ------------------------------------------------------------------ */
  /**
   * 蓝色判定。注意：很多"蓝框模板"是半透明叠加层，会把透明区域（alpha=0）
   * 也存成蓝色 RGB —— 必须要求像素可见（alpha>0），否则会把不可见区域当成蓝带。
   */
  function isBluePixel(r, g, b, a) {
    if (a !== undefined && a < 32) return false;
    return b > 110 && (b - r) > 25 && (b - g) > 15;
  }

  /** 在图片里检测蓝色边框，返回外缘/内缘（内缘 = 产品边界） */
  function detectBlueFrame(grid, params) {
    var p = mergeParams(params);
    var w = grid.w, h = grid.h, rgba = grid.rgba, i, o;
    var x0 = w, y0 = h, x1 = -1, y1 = -1, count = 0;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        o = (y * w + x) * 4;
        if (!isBluePixel(rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3])) continue;
        count++;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    if (!count || count / (w * h) < p.composeBlueMin || x1 < 0) return { found: false, blueRatio: count / (w * h) };
    /* 蓝框应贴在画面四周：外缘不能离边界太远（否则可能只是产品上的蓝色，不是框） */
    var marginX = Math.max(2, Math.round(w * 0.05)), marginY = Math.max(2, Math.round(h * 0.05));
    if (x0 > marginX || y0 > marginY || x1 < w - 1 - marginX || y1 < h - 1 - marginY) {
      return { found: false, blueRatio: count / (w * h), reason: '蓝色像素未形成贴边边框' };
    }
    /* 从外缘向内扫描，找出蓝色带的厚度 → 内缘 */
    var blueFrac = function (isRow, idx, from, to) {
      var n = 0, t = 0, k;
      if (isRow) { for (k = from; k <= to; k++) { o = (idx * w + k) * 4; t++; if (isBluePixel(rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3])) n++; } }
      else { for (k = from; k <= to; k++) { o = (k * w + idx) * 4; t++; if (isBluePixel(rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3])) n++; } }
      return t ? n / t : 0;
    };
    var inX0 = x0, inY0 = y0, inX1 = x1, inY1 = y1;
    while (inX0 < inX1 && blueFrac(false, inX0, y0, y1) > 0.5) inX0++;
    while (inX1 > inX0 && blueFrac(false, inX1, y0, y1) > 0.5) inX1--;
    while (inY0 < inY1 && blueFrac(true, inY0, x0, x1) > 0.5) inY0++;
    while (inY1 > inY0 && blueFrac(true, inY1, x0, x1) > 0.5) inY1--;
    /* —— 更严格的特征校验，避免把"蓝色产品/蓝色背景"误当成蓝框模板 —— */
    var edgeMin = Math.min(blueFrac(true, 0, 0, w - 1), blueFrac(true, h - 1, 0, w - 1),
      blueFrac(false, 0, 0, h - 1), blueFrac(false, w - 1, 0, h - 1));
    var inner = { x0: inX0 + 1, y0: inY0 + 1, x1: inX1 - 1, y1: inY1 - 1 };
    var innerArea = Math.max(1, (inner.x1 - inner.x0 + 1) * (inner.y1 - inner.y0 + 1));
    var innerBlue = 0, ix, iy;
    for (iy = inner.y0; iy <= inner.y1; iy++) {
      for (ix = inner.x0; ix <= inner.x1; ix++) {
        o = (iy * w + ix) * 4;
        if (isBluePixel(rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3])) innerBlue++;
      }
    }
    innerBlue /= innerArea;
    var band = { left: inX0 - x0 + 1, right: x1 - inX1 + 1, top: inY0 - y0 + 1, bottom: y1 - inY1 + 1 };
    var bandMin = Math.min(band.left, band.right, band.top, band.bottom);
    var bandMax = Math.max(band.left, band.right, band.top, band.bottom);
    if (edgeMin < 0.6) return { found: false, blueRatio: count / (w * h), reason: '最外圈不是蓝色（不像模板蓝框）' };
    if (innerBlue > 0.15) return { found: false, blueRatio: count / (w * h), reason: '蓝框内部也大面积是蓝色（像是蓝色产品/蓝色背景）' };
    if (bandMin < Math.max(2, Math.min(w, h) * 0.004) || bandMax > bandMin * 4) {
      return { found: false, blueRatio: count / (w * h), reason: '蓝色带厚度不均匀或过窄（不像模板蓝框）' };
    }
    return {
      found: true, blueRatio: count / (w * h),
      outer: { x0: x0, y0: y0, x1: x1, y1: y1 },
      inner: inner, band: band, edgeBlue: edgeMin, innerBlue: innerBlue
    };
  }

  /** 把蓝框像素从 mask 里剔除（蓝框是模板图形，不是产品） */
  function stripBluePixels(grid, mask) {
    var n = 0, w = grid.w, h = grid.h, rgba = grid.rgba;
    for (var i = 0; i < w * h; i++) {
      if (!mask[i]) continue;
      var o = i * 4;
      if (isBluePixel(rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3])) { mask[i] = 0; n++; }
    }
    return n;
  }

  /** 形态学腐蚀：去掉细线（中心十字参考线等），避免它们把产品包围盒撑大 */
  function erodeMask(mask, w, h, iterations) {
    iterations = iterations || 1;
    var cur = mask, next = null;
    for (var it = 0; it < iterations; it++) {
      next = new Uint8Array(w * h);
      for (var y = 1; y < h - 1; y++) {
        for (var x = 1; x < w - 1; x++) {
          var i = y * w + x;
          if (!cur[i]) continue;
          if (cur[i - 1] && cur[i + 1] && cur[i - w] && cur[i + w]) next[i] = 1;
        }
      }
      cur = next;
    }
    return cur;
  }

  /** 形态学膨胀（把掩码往外扩）——用来剔除"贴着产品轮廓"的背景像素 */
  function dilateMask(mask, w, h, iterations) {
    iterations = iterations || 1;
    var cur = mask, next = null;
    for (var it = 0; it < iterations; it++) {
      next = new Uint8Array(w * h);
      for (var y = 1; y < h - 1; y++) {
        for (var x = 1; x < w - 1; x++) {
          var i = y * w + x;
          if (cur[i] || cur[i - 1] || cur[i + 1] || cur[i - w] || cur[i + w]) next[i] = 1;
        }
      }
      cur = next;
    }
    return cur;
  }

  /**
   * 抠图 / 背景干净度检查（独立项，不计分）
   *  - 白底图（无透明通道）：距离产品轮廓 cutoutEdgeIgnore 格以外的背景，
   *    必须**严格等于 255,255,255**；否则统计为残留（灰/阴影 or 彩色杂边）。
   *  - 带透明通道：统计透明像素与半透明像素；产品**内部**出现半透明 → 抠图不干净。
   * @param {{w:number,h:number,rgba:Uint8ClampedArray}} grid
   * @param {Uint8Array} mask 1=产品/前景，0=背景
   */
  function checkCutout(grid, mask, params) {
    var p = mergeParams(params);
    var out = {
      checked: false, ok: true, verdict: 'skip', label: '—',
      hasAlpha: false, alphaPixels: 0, semiPixels: 0, semiShare: 0, transparentPixels: 0, innerSemi: 0, innerSemiShare: 0,
      bgFarPixels: 0, pureWhite: 0, residue: 0, residueShare: 0,
      grayResidue: 0, colorResidue: 0, maxDev: 0, maxChroma: 0, bbox: null,
      transparentNonWhite: 0, detail: ''
    };
    if (!p.cutoutEnabled || !grid || !mask) return out;
    /* 只有基准色样（满幅纹理，没有背景）和蓝框模板不做抠图检查；
       尺寸/线稿图、被"不评分"规则排除的图**照样检查**（它们也是 WBG* 产品图，背景同样要干净）。 */
    if (p.role === 'reference' || p.role === 'template') return out;
    /* 只查指定前缀的图（默认 WBG，可写多个用英文逗号分隔）——文件名由调用方放进 p.fileName */
    var prefixes = splitPatternList(p.cutoutPrefix).map(function (x) { return x.toLowerCase(); });
    if (prefixes.length) {
      var fname = String(p.fileName || '').toLowerCase();
      if (!fname || !prefixes.some(function (x) { return fname.indexOf(x) === 0; })) return out;
    }
    var w = grid.w, h = grid.h, n = w * h, rgba = grid.rgba;
    var i, o;

    /* 1) 透明通道统计 */
    for (i = 0; i < n; i++) {
      var a = rgba[i * 4 + 3];
      if (a < 255) {
        out.hasAlpha = true;
        out.alphaPixels++;
        if (a === 0) {
          out.transparentPixels++;
          o = i * 4;
          if (rgba[o] !== 255 || rgba[o + 1] !== 255 || rgba[o + 2] !== 255) out.transparentNonWhite++;
        } else {
          out.semiPixels++;
          if (mask[i]) out.innerSemi++;      // 产品内部的半透明 → 抠图不干净
        }
      }
    }
    out.semiShare = out.alphaPixels ? out.semiPixels / out.alphaPixels : 0;
    out.transparentNonWhiteShare = out.transparentPixels ? out.transparentNonWhite / out.transparentPixels : 0;
    var productPixels = 0;
    for (i = 0; i < n; i++) if (mask[i]) productPixels++;
    out.innerSemiShare = productPixels ? out.innerSemi / productPixels : 0;

    /* 2) 白底图的背景残留（离产品轮廓足够远的背景） */
    if (!out.hasAlpha) {
      var near = dilateMask(mask, w, h, Math.max(1, p.cutoutEdgeIgnore));
      var bbox = { x0: w, y0: h, x1: -1, y1: -1 };
      for (i = 0; i < n; i++) {
        if (mask[i] || near[i]) continue;          // 产品 / 贴着产品的一圈，跳过
        out.bgFarPixels++;
        o = i * 4;
        var r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
        if (r === 255 && g === 255 && b === 255) { out.pureWhite++; continue; }
        out.residue++;
        var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        var dev = 255 - mn, chroma = mx - mn;
        if (dev > out.maxDev) out.maxDev = dev;
        if (chroma > out.maxChroma) out.maxChroma = chroma;
        if (chroma > p.cutoutColorChroma) out.colorResidue++; else out.grayResidue++;
        var x = i % w, y = (i - x) / w;
        if (x < bbox.x0) bbox.x0 = x; if (x > bbox.x1) bbox.x1 = x;
        if (y < bbox.y0) bbox.y0 = y; if (y > bbox.y1) bbox.y1 = y;
      }
      out.bbox = bbox.x1 < 0 ? null : bbox;
      out.residueShare = out.bgFarPixels ? out.residue / out.bgFarPixels : 0;
    }

    /* 3) 结论 */
    out.checked = true;
    if (out.hasAlpha) {
      out.verdict = out.innerSemiShare > p.cutoutInnerSemiMax ? 'alpha_dirty' : 'alpha';
      out.ok = out.verdict === 'alpha';
      out.label = out.ok ? '✅ 透明底干净' : '❌ 透明区有半透明残留';
      out.shortLabel = out.ok ? '✅ 透明底' : '❌ 透明区不干净';
      out.detail = '透明通道：全透明 ' + out.transparentPixels + ' 个像素（' +
        (100 * out.transparentPixels / n).toFixed(1) + '%），半透明 ' + out.semiPixels +
        ' 个（占透明像素 ' + (out.semiShare * 100).toFixed(1) + '%）' +
        '；产品内部半透明 ' + out.innerSemi + ' 个（占产品像素 ' + (out.innerSemiShare * 100).toFixed(2) + '%）' +
        (out.transparentNonWhite ? '；全透明区有 ' + out.transparentNonWhite + ' 个像素（' +
          (out.transparentNonWhiteShare * 100).toFixed(1) + '%）的 RGB 不是纯白 —— 正常合成到白底看不到，' +
          '但下游若把 alpha 通道丢掉，这些像素会露出来' : '；全透明区 RGB 也是纯白');
    } else if (out.residue === 0) {
      if (!out.bgFarPixels) {
        out.verdict = 'skip'; out.ok = true; out.label = '—';
        out.detail = '图内没有可用于判定的背景区域（满幅图），跳过抠图检查';
        return out;
      }
      out.verdict = 'clean';
      out.label = '✅ 纯白背景';
      out.shortLabel = '✅ 纯白';
      out.detail = '远离产品轮廓的背景共 ' + out.bgFarPixels + ' 个采样点，全部严格等于 255,255,255';
    } else {
      var whole = out.bgFarPixels > 0 && out.residue / out.bgFarPixels >= 0.9;
      /* 极轻微：偏差只有 1~3（例如 255/254/254）+ 占比极小 + 没有彩色杂边
         → 这是渲染噪点级别，肉眼不可见，照常打印但不判不合格。 */
      var minor = out.colorResidue === 0 && (
        (out.maxDev <= p.cutoutMinorDev && out.residueShare <= p.cutoutMinorShare) ||
        out.residue < p.cutoutMinPixels);
      var bad = !minor && (out.residue >= p.cutoutMinPixels || out.colorResidue > 0);
      out.verdict = bad ? (whole ? 'notwhite' : (out.colorResidue > 0 ? 'color' : 'gray')) : 'minor';
      out.ok = !bad;
      out.label = !bad ? ('⚠ 极轻微 ' + out.residue + ' 点（偏差 ≤' + out.maxDev + '，肉眼不可见）')
        : (whole ? ('❌ 背景不是纯白（整幅，偏差 ≤' + out.maxDev + '）') : (out.colorResidue > 0 ? '❌ 背景有彩色残留' : '❌ 背景有灰/阴影残留'));
      out.shortLabel = !bad ? ('⚠ 轻微 ' + out.residue + ' 点')
        : (whole ? ('❌ 整幅非纯白（偏差 ' + out.maxDev + '）') : (out.colorResidue > 0 ? '❌ 彩色残留' : '❌ 灰/阴影'));
      out.detail = '远离产品轮廓的背景共 ' + out.bgFarPixels + ' 个采样点，其中 ' + out.residue +
        ' 个不是纯白 255,255,255（' + (out.residueShare * 100).toFixed(2) + '%）：灰/阴影 ' +
        out.grayResidue + '、彩色杂边 ' + out.colorResidue +
        '；最大偏差 ' + out.maxDev + '（0=纯白），最大彩度 ' + out.maxChroma;
    }
    return out;
  }

  /**
   * 只判断"这张图要不要做抠图/背景检查"（不真的算），
   * 供调用方在图片属于"忽略"角色（尺寸/线稿/剪影）时决定是否仍要解码分析。
   */
  function shouldCheckCutout(fileName, params) {
    var p = mergeParams(params);
    if (!p.cutoutEnabled) return false;
    if (p.role === 'reference' || p.role === 'template') return false;
    var prefixes = splitPatternList(p.cutoutPrefix).map(function (x) { return x.toLowerCase(); });
    if (!prefixes.length) return true;
    var fname = String(fileName || '').toLowerCase();
    if (!fname) return false;
    return prefixes.some(function (x) { return fname.indexOf(x) === 0; });
  }

  function bboxOfMask(mask, w, h) {
    var x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        if (!mask[y * w + x]) continue;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    return x1 < 0 ? null : { x0: x0, y0: y0, x1: x1, y1: y1 };
  }

  /**
   * 与基准色接近的像素，最大"连成一片"的区域占整图的比例。
   * 用途：把"一整片材质"和"细碎描边/文字/图标/内孔"区分开——
   *   真实渲染图的材质是成片的（几十个百分点），认证标志、线稿、水印文字
   *   只有零散的小块，即使颜色凑巧接近，也不该算"图内有该材质"。
   * 用 Lab 欧氏距离做像素级预筛（比 ΔE00 快很多，空间判定够用）。
   * @returns {{matched:number, blob:number}|null} 都是 0~1 的比例
   */
  function largestMatchBlobShare(grid, mask, refLab, distLimit) {
    if (!grid || !mask || !grid.rgba || !refLab) return null;
    var w = grid.w, h = grid.h, n = w * h;
    if (!n || mask.length !== n) return null;
    var rgba = grid.rgba;
    var rl = refLab[0], ra = refLab[1], rb = refLab[2];
    var lim2 = distLimit * distLimit;
    var ok = new Uint8Array(n), seen = new Uint8Array(n);
    var matched = 0;
    for (var i = 0; i < n; i++) {
      if (!mask[i]) continue;
      var o = i * 4;
      var lab = rgbToLab(rgba[o], rgba[o + 1], rgba[o + 2]);
      var dL = lab[0] - rl, da = lab[1] - ra, db = lab[2] - rb;
      if (dL * dL + da * da + db * db <= lim2) { ok[i] = 1; matched++; }
    }
    if (!matched) return { matched: 0, blob: 0 };
    var best = 0, stack = [];
    for (var s = 0; s < n; s++) {
      if (!ok[s] || seen[s]) continue;
      var size = 0;
      stack.length = 0; stack.push(s); seen[s] = 1;
      while (stack.length) {
        var v = stack.pop(); size++;
        var x = v % w, y = (v - x) / w;
        if (x > 0 && ok[v - 1] && !seen[v - 1]) { seen[v - 1] = 1; stack.push(v - 1); }
        if (x < w - 1 && ok[v + 1] && !seen[v + 1]) { seen[v + 1] = 1; stack.push(v + 1); }
        if (y > 0 && ok[v - w] && !seen[v - w]) { seen[v - w] = 1; stack.push(v - w); }
        if (y < h - 1 && ok[v + w] && !seen[v + w]) { seen[v + w] = 1; stack.push(v + w); }
      }
      if (size > best) best = size;
    }
    return { matched: matched / n, blob: best / n };
  }

  /**
   * 构图判定
   * @param {object} ctx {grid, mask, frame} frame 可用模板几何（相对坐标）
   */
  function checkComposition(ctx, params) {
    var p = mergeParams(params);
    var grid = ctx.grid, w = grid.w, h = grid.h;
    var out = { checked: false, verdict: null, label: '', detail: '', margins: null, fill: null, frameSource: null };
    if (!p.composeEnabled) { out.label = '未启用'; return out; }

    /* 蓝框来源：给了模板就用模板（相对坐标按图尺寸换算）；没给模板才尝试从图里检测。
       蓝框只服务于构图判定，不参与颜色评分。 */
    var frame = null;
    if (p.composeFrame) {
      frame = {
        x0: Math.round(p.composeFrame.x0 * w), y0: Math.round(p.composeFrame.y0 * h),
        x1: Math.round(p.composeFrame.x1 * w), y1: Math.round(p.composeFrame.y1 * h)
      };
      out.frameSource = '模板蓝框';
    } else {
      var det = ctx.frame || detectBlueFrame(grid, p);
      if (det && det.found) { frame = det.inner; out.frameSource = '图内蓝框'; }
      else {
        out.label = '未检测到蓝框';
        out.detail = '没有提供蓝框模板，画面里也没有蓝色边框';
        return out;
      }
    }
    out.frame = frame;

    /* 产品包围盒：用材质 mask，先去蓝框像素，再腐蚀掉细线（中心十字线等） */
    var mask = new Uint8Array(ctx.mask);         // 复制，避免影响颜色统计
    stripBluePixels(grid, mask);
    var core = erodeMask(mask, w, h, 1);
    var bbox = bboxOfMask(core, w, h) || bboxOfMask(mask, w, h);
    if (!bbox) { out.label = '未检出产品'; out.detail = '画面里没有可识别的产品像素'; return out; }

    var iw = Math.max(1, frame.x1 - frame.x0), ih = Math.max(1, frame.y1 - frame.y0);
    /* 逐侧统计：产品边缘像素到该侧蓝框内边缘的距离。
       左边距 = 最靠左的产品像素到框内左边缘的距离，其余同理；
       同时数一下"越界超过容差的像素数"，用来排除单个杂散像素造成的误判。 */
    var pressPx = 0, tolX = p.composePressTol / 100 * iw, tolY = p.composePressTol / 100 * ih;
    var tolLeft = frame.x0 - tolX, tolRight = frame.x1 + tolX;
    var tolTop = frame.y0 - tolY, tolBottom = frame.y1 + tolY;
    var edgePixels = 0;
    for (var yy2 = 0; yy2 < h; yy2++) {
      for (var xx2 = 0; xx2 < w; xx2++) {
        if (!mask[yy2 * w + xx2]) continue;
        edgePixels++;
        if (xx2 < tolLeft || xx2 > tolRight || yy2 < tolTop || yy2 > tolBottom) pressPx++;
      }
    }
    var pressTolPixels = Math.max(1, p.composeMinPressPixels);
    var realPress = pressPx >= pressTolPixels;
    var left = (bbox.x0 - frame.x0) / iw * 100;
    var right = (frame.x1 - bbox.x1) / iw * 100;
    var top = (bbox.y0 - frame.y0) / ih * 100;
    var bottom = (frame.y1 - bbox.y1) / ih * 100;
    var fillX = (bbox.x1 - bbox.x0 + 1) / iw * 100;
    var fillY = (bbox.y1 - bbox.y0 + 1) / ih * 100;
    out.checked = true;
    out.margins = { left: left, right: right, top: top, bottom: bottom };
    out.fill = { x: fillX, y: fillY };
    out.bbox = bbox;
    out.pressPixels = pressPx;
    out.edgePixels = edgePixels;

    var fmt = function (v) { return (Math.round(v * 10) / 10).toFixed(1) + '%'; };
    var marginText = '上' + fmt(top) + ' 下' + fmt(bottom) + ' 左' + fmt(left) + ' 右' + fmt(right);

    /* ① 压线（阻塞） */
    var pressTol = p.composePressTol;
    var pressed = [];
    if (top <= -pressTol) pressed.push('上');
    if (bottom <= -pressTol) pressed.push('下');
    if (left <= -pressTol) pressed.push('左');
    if (right <= -pressTol) pressed.push('右');
    if (pressed.length && realPress) {
      out.verdict = 'press';
      out.label = '❌ 压线';
      out.detail = '产品' + pressed.join('/') + '边已触碰/超出蓝框内边缘（' + marginText + '，越界边缘像素 ' + pressPx + ' 个）';
      return out;
    }
    if (pressed.length && !realPress) {
      out.note = '越界像素仅 ' + pressPx + ' 个（< ' + pressTolPixels + '），视为边缘杂散像素，不判压线';
    }

    /* ② 单轴双边贴合 + 非贴合轴填充达标 */
    var fit = p.composeFitTol;
    var fitV = top <= fit && bottom <= fit;       // 上下贴合 → 看水平填充
    var fitH = left <= fit && right <= fit;       // 左右贴合 → 看垂直填充
    if (fitV || fitH) {
      var nonFit = fitV && fitH ? Math.min(fillX, fillY) : (fitV ? fillX : fillY);
      var axis = fitV && !fitH ? '上下贴合→水平填充' : (fitH && !fitV ? '左右贴合→垂直填充' : '两轴贴合→取较小填充');
      if (nonFit >= p.composeFillMin) {
        out.verdict = 'pass';
        out.label = '✅ 合格';
        out.detail = axis + ' ' + fmt(nonFit) + '（≥' + p.composeFillMin + '%）；' + marginText;
        return out;
      }
      out.verdict = 'gap';
      out.label = '❌ 留白过大';
      out.detail = axis + ' 仅 ' + fmt(nonFit) + '（< ' + p.composeFillMin + '%）；' + marginText;
      return out;
    }

    /* ③ 兜底 */
    out.verdict = 'gap';
    out.label = '❌ 留白过大';
    out.detail = '没有任何一轴双边贴合（贴合阈值 ' + fit + '%）；' + marginText;
    return out;
  }

  /** 从模板图量出蓝框内边缘的相对坐标（0~1），供套用到同版式的渲染图 */
  function frameTemplateRect(grid, params) {
    var det = detectBlueFrame(grid, params);
    if (!det.found) return null;
    return {
      x0: det.inner.x0 / grid.w, y0: det.inner.y0 / grid.h,
      x1: det.inner.x1 / grid.w, y1: det.inner.y1 / grid.h,
      outer: det.outer, inner: det.inner, band: det.band, blueRatio: det.blueRatio
    };
  }

  /* ------------------------------------------------------------------ *
   * 规格检测：读取图片头信息（尺寸 + DPI），不依赖任何第三方库
   *   PNG：IHDR 取宽高，pHYs 取物理分辨率（pixels per meter → DPI）
   *   JPEG：SOF 取宽高，JFIF APP0 取密度
   * 浏览器里传 ArrayBuffer，Node 里传 Buffer 都可以。
   * ------------------------------------------------------------------ */
  function parseImageMeta(buf) {
    var b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    var meta = { format: null, width: null, height: null, dpi: null, dpiSource: null, hasDpi: false };
    if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
      meta.format = 'png';
      var off = 8;
      while (off + 8 <= b.length) {
        var len = (b[off] << 24 | b[off + 1] << 16 | b[off + 2] << 8 | b[off + 3]) >>> 0;
        var type = String.fromCharCode(b[off + 4], b[off + 5], b[off + 6], b[off + 7]);
        var d0 = off + 8;
        if (type === 'IHDR') {
          meta.width = (b[d0] << 24 | b[d0 + 1] << 16 | b[d0 + 2] << 8 | b[d0 + 3]) >>> 0;
          meta.height = (b[d0 + 4] << 24 | b[d0 + 5] << 16 | b[d0 + 6] << 8 | b[d0 + 7]) >>> 0;
        } else if (type === 'pHYs' && len >= 9) {
          var ppx = (b[d0] << 24 | b[d0 + 1] << 16 | b[d0 + 2] << 8 | b[d0 + 3]) >>> 0;
          var ppy = (b[d0 + 4] << 24 | b[d0 + 5] << 16 | b[d0 + 6] << 8 | b[d0 + 7]) >>> 0;
          var unit = b[d0 + 8];
          if (unit === 1) {   // 1 = 米
            meta.dpi = Math.round(ppx * 0.0254 * 100) / 100;
            meta.dpiY = Math.round(ppy * 0.0254 * 100) / 100;
            meta.dpiSource = 'PNG pHYs';
            meta.hasDpi = true;
          }
        } else if (type === 'IEND') break;
        off += 12 + len;
        if (off > b.length) break;
      }
      return meta;
    }
    /* JPEG：SOF 段拿宽高，JFIF APP0 拿密度 */
    if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
      meta.format = 'jpeg';
      var i = 2;
      while (i + 4 <= b.length) {
        if (b[i] !== 0xff) { i++; continue; }
        var marker = b[i + 1];
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
        var segLen = (b[i + 2] << 8 | b[i + 3]);
        var s0 = i + 4;
        if (marker === 0xe0 && segLen >= 14) {
          var isJfif = b[s0] === 0x4a && b[s0 + 1] === 0x46 && b[s0 + 2] === 0x49 && b[s0 + 3] === 0x46;
          if (isJfif) {
            var units = b[s0 + 7];
            var xd = (b[s0 + 8] << 8 | b[s0 + 9]);
            var yd = (b[s0 + 10] << 8 | b[s0 + 11]);
            if (units === 1 && xd) { meta.dpi = xd; meta.dpiY = yd; meta.dpiSource = 'JPEG JFIF'; meta.hasDpi = true; }
            else if (units === 2 && xd) { meta.dpi = Math.round(xd * 2.54 * 100) / 100; meta.dpiY = Math.round(yd * 2.54 * 100) / 100; meta.dpiSource = 'JPEG JFIF(cm)'; meta.hasDpi = true; }
          }
        }
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc && segLen >= 7) {
          meta.height = (b[s0 + 1] << 8 | b[s0 + 2]);
          meta.width = (b[s0 + 3] << 8 | b[s0 + 4]);
        }
        if (meta.width && meta.hasDpi) break;
        i += 2 + segLen;
      }
      return meta;
    }
    return meta;
  }

  /**
   * 规格检测：最小宽度 / 最小高度 / 最小 DPI
   * @returns {{ok:boolean, issues:Array, summary:string}}
   */
  function checkSpec(meta, params) {
    var p = mergeParams(params);
    var out = { ok: true, issues: [], summary: '', meta: meta };
    if (!p.specEnabled) { out.summary = '未启用规格检测'; return out; }
    if (!meta || meta.width == null) {
      out.ok = false;
      out.issues.push({ code: 'unreadable', level: 'error', text: '无法读取图片尺寸信息' });
    } else {
      if (meta.width < p.specMinWidth) {
        out.ok = false;
        out.issues.push({ code: 'width', level: 'error', text: '宽度 ' + meta.width + ' < 最小 ' + p.specMinWidth });
      }
      if (meta.height < p.specMinHeight) {
        out.ok = false;
        out.issues.push({ code: 'height', level: 'error', text: '高度 ' + meta.height + ' < 最小 ' + p.specMinHeight });
      }
    }
    /* DPI：默认只打印、不参与达标判定（p.specDpiMode = 'off'）。
       off    —— 只打印数值，不判定（默认）
       warn   —— 不达标只提示，不影响"达标/不达标"
       strict —— 不达标算"不达标" */
    var dpiChecked = p.specDpiMode !== 'off';
    if (!meta || !meta.hasDpi) {
      if (p.specDpiMode === 'strict') {
        out.ok = false;
        out.issues.push({ code: 'dpi_missing', level: 'error', text: '文件未标注 DPI（无物理分辨率信息），无法确认 ≥ ' + p.specMinDPI });
      } else if (p.specDpiMode === 'warn') {
        out.issues.push({ code: 'dpi_missing', level: 'warn', text: '文件未标注 DPI（仅提示）' });
      } else {
        out.issues.push({ code: 'dpi_missing', level: 'info', text: '文件未标注 DPI' });
      }
    } else if (meta.dpi < p.specMinDPI) {
      if (p.specDpiMode === 'strict') {
        out.ok = false;
        out.issues.push({ code: 'dpi', level: 'error', text: 'DPI ' + meta.dpi + ' < 最小 ' + p.specMinDPI });
      } else if (p.specDpiMode === 'warn') {
        out.issues.push({ code: 'dpi', level: 'warn', text: 'DPI ' + meta.dpi + ' < ' + p.specMinDPI + '（仅提示）' });
      } else {
        out.issues.push({ code: 'dpi', level: 'info', text: 'DPI ' + meta.dpi });
      }
    }
    out.dpiChecked = dpiChecked;
    var dims = (meta && meta.width) ? (meta.width + '×' + meta.height) : '—';
    var dpiText = (meta && meta.hasDpi) ? (meta.dpi + ' DPI') : 'DPI 未标注';
    out.summary = dims + ' / ' + dpiText;
    return out;
  }

  /* ------------------------------------------------------------------ *
   * 目录结构解析与校验（核心业务规则）
   *   层级：批次根 → 项目号（D011792 之类）→ SKU 文件夹 → 图片
   *   规则：每个 SKU 文件夹内的所有图片，只与该文件夹内的 WBG-Material 对比；
   *         绝不允许跨文件夹借用基准色样；缺基准色样的 SKU 一律不评分。
   * ------------------------------------------------------------------ */
  function splitRel(rel) {
    var s = String(rel == null ? '' : rel).replace(/\\/g, '/');
    var parts = s.split('/').filter(function (x) { return x && x !== '.'; });
    var file = parts.pop() || '';
    return { dir: parts.join('/'), file: file, parts: parts };
  }

  /**
   * @param {Array<{rel:string}>} entries 每个元素至少有 rel（相对路径，'/' 分隔）
   * @param {object} params
   * @returns {{mode:string, groups:Array, issues:Array}}
   *   group = { project, sku, dir, entries, reference, images, issues }
   */
  function planStructure(entries, params) {
    var p = mergeParams(params);
    var byDir = {};
    var order = [];
    for (var i = 0; i < entries.length; i++) {
      var sp = splitRel(entries[i].rel);
      if (/\.(max|mat)$/i.test(sp.file)) continue; // 3ds Max 模型和材质库不属于待测图片
      /* 蓝框模板之类的素材文件不参与分组（只用于构图检测） */
      var preInfo = classifyFile(sp.file, p);
      if (preInfo.role === 'template') continue;
      var key = sp.dir;
      if (!byDir[key]) { byDir[key] = []; order.push(key); }
      byDir[key].push({ entry: entries[i], file: sp.file, dir: sp.dir, absPath: entries[i].absPath });
    }
    var groups = [];
    var issues = [];
    var mode = order.some(function (k) { return k !== ''; }) ? 'project-sku' : 'flat';

    order.sort(function (a, b) { return a.localeCompare(b, 'zh-Hans-CN'); });
    for (var g = 0; g < order.length; g++) {
      var dir = order[g];
      var files = byDir[dir].slice().sort(function (a, b) { return a.file.localeCompare(b.file, 'zh-Hans-CN'); });
      var segs = dir ? dir.split('/') : [];
      var rootName = p.rootName || '';
      var sku = segs.length ? segs[segs.length - 1] : (rootName || (files.length === 1 ? files[0].file.replace(/\.[a-z0-9]+$/i, '') : '（未分组）'));
      /* Only an actual D-project identifier establishes project isolation.
         Generic batch folders such as “检查” are not project IDs. Search upward
         so D011792/检查/SKU still retains its explicit project identity. */
      var project = '';
      for (var ancestor = segs.length - 2; ancestor >= 0; ancestor--) {
        if (/^D\d{4,}$/i.test(segs[ancestor])) { project = segs[ancestor]; break; }
      }
      if (!project && rootName !== sku && /^D\d{4,}$/i.test(rootName)) project = rootName;
      if (!project && /^D\d{4,}$/i.test(p.parentName || '')) project = p.parentName;
      var group = {
        project: project, sku: sku, dir: dir, entries: files,
        reference: null, images: [], issues: []
      };

      // 基准色样：只在本文件夹内找
      var refs = [];
      for (var f = 0; f < files.length; f++) {
        var info = classifyFile(files[f].file, p);
        if (info.role === 'reference') refs.push(files[f]);
        else group.images.push({ entry: files[f].entry, file: files[f].file, info: info, absPath: files[f].absPath });
      }
      if (refs.length === 1) {
        group.reference = refs[0];
      } else if (refs.length === 0) {
        group.issues.push({
          level: 'error', code: 'missing_reference', dir: dir, sku: sku, project: project,
          text: '没有色样图',
          detail: '该 SKU 文件夹内未找到基准色样（文件名需包含 "' + (p.refPattern || 'material') + '"）。当前 ' +
            files.length + ' 张图：' + files.slice(0, 8).map(function (x) { return x.file; }).join('、') +
            (files.length > 8 ? ' 等' : '') + '。本文件夹全部图片不评分，也不会借用其他文件夹的色样。'
        });
      } else {
        group.reference = refs[0];
        group.referenceCount = refs.length;
        group.issues.push({
          level: 'warn', code: 'duplicate_reference', dir: dir, sku: sku, project: project,
          text: '色样图不唯一（' + refs.length + ' 张）',
          detail: '该 SKU 文件夹内存在 ' + refs.length + ' 张基准色样：' + refs.map(function (r) { return r.file; }).join('、') +
            '。已按名称顺序取第一张：' + refs[0].file
        });
      }
      // 扁平结构下出现多张基准色样 → 无法判断图片归属，直接拒绝评分，避免跨文件对比
      if (dir === '' && refs.length > 1) {
        group.issues.push({
          level: 'error', code: 'ambiguous_flat', dir: dir, sku: sku, project: project,
          text: '缺少目录层级，无法判断图属于哪个 SKU',
          detail: '这一次选进来的图片里检测到 ' + refs.length + ' 张基准色样（' + refs.map(function (r) { return r.file; }).join('、') +
            '），无法确定以哪一张为基准色样，所以整组不评分。两种改法：① 指向**项目号文件夹**（如 D011792），工具会按每个 SKU 子文件夹各自取色样；' +
            '② 保持单层文件夹，但一个文件夹里只留一张基准色样（多张色样说明这个文件夹里混了两种材质/两组图）。'
        });
        group.reference = null;
      }
      if (group.images.length && !group.reference && !group.issues.length) {
        group.issues.push({ level: 'warn', code: 'no_image', dir: dir, sku: sku, text: '该文件夹只有基准色样，没有需要对比的图片' });
      }
      groups.push(group);
      for (var q = 0; q < group.issues.length; q++) issues.push(group.issues[q]);
    }
    return { mode: mode, groups: groups, issues: issues };
  }

  /** 汇总多张图的结果：等权平均（可传入 roleWeights 覆盖） */
  function aggregate(items, params) {
    var p = mergeParams(params);
    var ws = p.roleWeights || null;
    var sum = 0, wsum = 0, n = 0, byRole = {};
    var noMaterial = [];
    var lowest = null, highest = null;
    /* 场景图（Mood）参与计分与均分（与其它图同权）；
       "SKU 标题上的最低分"只取实际渲染图（角度/正交/细节/渲染），
       避免把带场景的 Mood 当成产品颜色的最低分提示。 */
    var lowestRender = null;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it.compare || !it.compare.ok) continue;
      /* 「图内未检出基准材质」默认不计入产品综合分，单独列出，避免污染色差评估 */
      if (!p.includeNoMaterial && it.compare.materialFound === false) {
        noMaterial.push(it);
        continue;
      }
      var w = ws && ws[it.role] != null ? ws[it.role] : 1;
      sum += it.compare.score * w; wsum += w; n++;
      (byRole[it.role] = byRole[it.role] || []).push(it.compare.score);
      if (!lowest || it.compare.score < lowest.compare.score) lowest = it;
      if (it.role !== 'mood' && (!lowestRender || it.compare.score < lowestRender.compare.score)) lowestRender = it;
      if (!highest || it.compare.score > highest.compare.score) highest = it;
    }
    var minRef = lowestRender || lowest;
    var avg = wsum > 0 ? sum / wsum : null;
    var roleAvg = {};
    for (var r in byRole) if (Object.prototype.hasOwnProperty.call(byRole, r)) {
      roleAvg[r] = arrMean(byRole[r]);
    }
    var grade = '-';
    if (avg != null) for (var g = 0; g < p.grades.length; g++) if (avg >= p.grades[g].min) { grade = p.grades[g].grade; break; }
    /* SKU 整体结论以"最低分"为准：均分会掩盖个别有问题的图 */
    var minScore = minRef ? minRef.compare.score : null;
    var minGrade = '-';
    if (minScore != null) for (var g2 = 0; g2 < p.grades.length; g2++) if (minScore >= p.grades[g2].min) { minGrade = p.grades[g2].grade; break; }
    return {
      avg: avg, grade: grade, count: n, roleAvg: roleAvg, lowest: lowest, highest: highest,
      min: minScore, minGrade: minGrade,
      minFile: minRef ? minRef.file : null, minRole: minRef ? minRef.role : null,
      minRoleLabel: minRef && minRef.roleLabel ? minRef.roleLabel : (minRef ? minRef.role : null),
      overallMin: lowest ? lowest.compare.score : null,
      overallMinFile: lowest ? lowest.file : null,
      noMaterial: noMaterial
    };
  }

  /* ------------------------------------------------------------------ *
   * 自检：合成图端到端验证（浏览器与 Node 均可运行）
   * ------------------------------------------------------------------ */
  function makeImage(w, h, fn) {
    var data = new Uint8ClampedArray(w * h * 4);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var px = fn(x, y); var o = (y * w + x) * 4;
      data[o] = px[0]; data[o + 1] = px[1]; data[o + 2] = px[2]; data[o + 3] = px.length > 3 ? px[3] : 255;
    }
    return { data: data, width: w, height: h };
  }
  function noise(x, y, seed) {
    var v = Math.sin((x * 12.9898 + y * 78.233 + seed) * 43758.5453);
    return (v - Math.floor(v)) - 0.5;
  }
  function shade(rgb, k) {
    return [clamp(Math.round(rgb[0] * k), 0, 255), clamp(Math.round(rgb[1] * k), 0, 255), clamp(Math.round(rgb[2] * k), 0, 255)];
  }

  function selfTest(params) {
    var p = mergeParams(params);
    var tests = [];
    function add(name, pass, detail) { tests.push({ name: name, pass: !!pass, detail: detail }); }
    var base = [110, 62, 34];   // 深棕色基准材质
    var W = 300, H = 300;

    // 基准色样：全幅纹理（含明暗斑点）
    var refImg = makeImage(W, H, function (x, y) {
      var tex = 1 + 0.18 * noise(x, y, 1) + 0.10 * Math.sin(x / 7) * Math.sin(y / 9);
      var g = 1 + 0.25 * noise(x * 0.5, y * 0.5, 7);
      return shade([base[0] * g, base[1] * g, base[2] * g], tex);
    });
    // 白底渲染：同色，带光照渐变 + 阴影
    var renderOk = makeImage(W, H, function (x, y) {
      if (x < 30 || x > W - 31 || y < 30 || y > H - 31) return [255, 255, 255];
      var k = 0.85 + 0.35 * (1 - y / H) + 0.05 * noise(x, y, 3);
      if (y > H - 60 && x > 50 && x < W - 50) k *= 0.75; // 阴影
      return shade([base[0], base[1], base[2]], k);
    });
    // 白底渲染：色相偏移（偏黄）
    var renderHue = makeImage(W, H, function (x, y) {
      if (x < 30 || x > W - 31 || y < 30 || y > H - 31) return [255, 255, 255];
      var k = 0.85 + 0.35 * (1 - y / H);
      return [clamp(Math.round(base[0] * k * 1.15), 0, 255), clamp(Math.round(base[1] * k * 1.05), 0, 255), clamp(Math.round(base[2] * k * 0.75), 0, 255)];
    });
    // 白底渲染：明显偏灰/偏亮
    var renderGray = makeImage(W, H, function (x, y) {
      if (x < 30 || x > W - 31 || y < 30 || y > H - 31) return [255, 255, 255];
      var k = 1.0 + 0.2 * (1 - y / H);
      return shade([base[0] * 1.05 + 30, base[1] * 1.05 + 32, base[2] * 1.05 + 34], k);
    });
    // 灰白材质（检验浅色/近中性材质的分割能力）
    var grayBase = [168, 165, 158];
    var grayRef = makeImage(W, H, function (x, y) {
      var tex = 1 + 0.06 * noise(x, y, 11);
      return shade(grayBase, tex);
    });
    var grayRender = makeImage(W, H, function (x, y) {
      if (x < 30 || x > W - 31 || y < 30 || y > H - 31) return [255, 255, 255];
      var k = 0.92 + 0.18 * (1 - y / H);
      return shade(grayBase, k);
    });
    // 无材质的图（纯白 + 手掌色块）
    var noMat = makeImage(W, H, function (x, y) {
      if (x > 90 && x < 210 && y > 90 && y < 210) return [224, 178, 160];
      return [252, 252, 252];
    });

    function run(refImgData, imgData) { return analyzePair(refImgData, imgData, p); }
    var t1 = run(refImg, renderOk);
    add('同色渲染图应得高分（≥85）', t1.compare.ok && t1.compare.score >= 85, '得分 ' + fmt(t1.compare.score));
    add('白底渲染图应正确分割出色样（覆盖率 >30%）', t1.img.fgRatio > 0.3, '前景占比 ' + fmt(t1.img.fgRatio * 100) + '%');
    add('白底渲染图应无分割失败标记', t1.img.flags.every(function (f) { return f.code !== 'segmentation_failed'; }), JSON.stringify(t1.img.flags));
    var t2 = run(refImg, renderHue);
    add('色相偏移图应显著低于同色图', t2.compare.score < t1.compare.score - 5, '偏移图 ' + fmt(t2.compare.score) + ' < 基准 ' + fmt(t1.compare.score));
    var t3 = run(refImg, renderGray);
    add('偏灰偏亮图应低于同色图', t3.compare.score < t1.compare.score, '偏灰 ' + fmt(t3.compare.score) + ' < ' + fmt(t1.compare.score));
    var t4 = run(grayRef, grayRender);
    add('浅色/近中性材质应能正确分割并高分', t4.img.fgRatio > 0.3 && t4.compare.score >= 80, '得分 ' + fmt(t4.compare.score) + '，前景 ' + fmt(t4.img.fgRatio * 100) + '%');
    var t5 = run(refImg, noMat);
    add('无基准材质的图应被标记且得分很低',
      t5.compare.materialFound === false && t5.compare.score < 55,
      'materialFound=' + t5.compare.materialFound + '，得分 ' + fmt(t5.compare.score) + '，最接近主色簇 ΔE00 ' + fmt(t5.compare.bestClusterDE));
    var t6 = run(refImg, renderOk);
    add('正常渲染图应检出基准材质', t6.compare.materialFound === true,
      'materialFound=' + t6.compare.materialFound + '，最接近主色簇 ΔE00 ' + fmt(t6.compare.bestClusterDE));
    var rolenames = classifyFile('WBG-Angle (1).png', p).role + '/' + classifyFile('WBG-Material.png', p).role + '/' +
      classifyFile('WBG-Size-EU.png', p).role + '/' + classifyFile('Detail (2).png', p).role;
    add('文件名角色识别正确', rolenames === 'angle/reference/ignore/detail', rolenames);
    var skipInfo = classifyFile('Detail (2).png', { skipPattern: 'detail\\s*\\(2\\)' });
    add('自定义“不评分”规则生效', skipInfo.role === 'skip' && skipInfo.ignore === true, '角色=' + skipInfo.role + '，忽略=' + skipInfo.ignore);
    /* 场景图（Mood）：默认参与颜色评分，但仍不占用 SKU 标题上的"最低分渲染图" */
    var moodDefault = classifyFile('Mood-Image.png', p);
    add('场景图（Mood / AI 场景图）默认不计分、整张忽略',
      moodDefault.role === 'mood' && moodDefault.scored === false && moodDefault.ignore === true,
      '角色=' + moodDefault.role + '，计分=' + moodDefault.scored + '，忽略=' + moodDefault.ignore);
    var moodOn = classifyFile('Mood-Image.png', mergeParams({ scoreMood: true }));
    add('显式打开 scoreMood 后场景图参与评分',
      moodOn.role === 'mood' && moodOn.scored === true && moodOn.ignore === false,
      '角色=' + moodOn.role + '，计分=' + moodOn.scored);
    var aggMood = aggregate([
      { role: 'angle', roleLabel: '角度图', file: 'A.png', compare: { ok: true, score: 90, materialFound: true } },
      { role: 'mood', roleLabel: '场景图', file: 'Mood-Image.png', compare: { ok: true, score: 60, materialFound: true } }
    ], {});
    add('Mood 计入均分、不计入「最低分渲染图」',
      aggMood.count === 2 && Math.abs(aggMood.avg - 75) < 1e-6 && aggMood.min === 90 && aggMood.minFile === 'A.png',
      '计分张数=' + aggMood.count + '，均分=' + fmt(aggMood.avg) + '，最低分渲染图=' + aggMood.minFile + '（' + fmt(aggMood.min) + '）');

    /* ---- 近中性基准（黑 / 白 / 灰）：色相没有意义，权重应该让给明度 ----
       近黑面料的色相角是噪声，旧口径把 55% 压在色相上，明度偏亮的图也能拿高分。 */
    var NEAR_BLACK = [30, 28, 27];                 // C* ≈ 1，典型"近黑"
    var blackRef = makeImage(W, H, function (x, y) {
      return shade(NEAR_BLACK, 1 + 0.06 * noise(x, y, 21));
    });
    var blackLighter = makeImage(W, H, function (x, y) {
      if (x < 30 || x > W - 31 || y < 30 || y > H - 31) return [255, 255, 255];
      return shade(NEAR_BLACK, 2.30);             // 明显偏亮（ΔL* ≈ +14）
    });
    var nbNew = analyzePair(blackRef, blackLighter, p);
    var nbOld = analyzePair(blackRef, blackLighter, mergeParams({ neutralWeightChroma: 0 }));
    add('近中性基准：明度偏差应比旧口径罚得更重',
      nbNew.compare.score != null && nbOld.compare.score != null &&
      nbNew.compare.score < nbOld.compare.score - 8,
      '新口径 ' + fmt(nbNew.compare.score) + ' < 旧口径 ' + fmt(nbOld.compare.score) +
      '（ΔL* ' + fmt(nbNew.compare.metrics.dL) + '）');
    add('近中性基准：权重自动转向"明度为主"',
      nbNew.compare.neutralWeightsApplied === true &&
      nbNew.compare.weights.light > nbNew.compare.weights.hue,
      '明度权重 ' + fmt(nbNew.compare.weights.light) + ' > 色相权重 ' + fmt(nbNew.compare.weights.hue) +
      '（基准彩度 C* ' + fmt(nbNew.compare.metrics.refLCh[1]) + '）');
    add('有彩色基准：仍按常规"色相为主"权重',
      t1.compare.neutralWeightsApplied === false && t1.compare.weights.hue > t1.compare.weights.light,
      '色相权重 ' + fmt(t1.compare.weights.hue) + ' > 明度权重 ' + fmt(t1.compare.weights.light) +
      '（基准彩度 C* ' + fmt(t1.compare.metrics.refLCh[1]) + '）');

    /* ---- 构图合规检测（蓝框 = 产品边界）----
       真实工作流：蓝框模板是独立文件，渲染图上不画蓝框；这里用白底+模板几何模拟 */
    var CS = 600, BAND = 30;   // 模板蓝框内边缘 30..569
    var composeImg = function (prod) {
      return makeImage(CS, CS, function (x, y) {
        if (x >= prod.x0 && x < prod.x1 && y >= prod.y0 && y < prod.y1) return [110, 62, 34];
        return [255, 255, 255];
      });
    };
    var composeParams = { role: 'angle', composeFrame: { x0: BAND / CS, y0: BAND / CS, x1: (CS - BAND) / CS, y1: (CS - BAND) / CS } };
    var cPass = analyzeImage(composeImg({ x0: 180, y0: BAND, x1: 420, y1: CS - BAND }), composeParams).composition;
    add('构图②：上下双边贴合 + 水平填充达标 → 合格', cPass.verdict === 'pass',
      cPass.label + '（' + cPass.detail + '）');
    var cPress = analyzeImage(composeImg({ x0: 180, y0: 120, x1: CS - 10, y1: 500 }), composeParams).composition;
    add('构图①：右侧超出蓝框内边缘 → 压线（阻塞，优先于②）', cPress.verdict === 'press',
      cPress.label + '（' + cPress.detail + '）');
    var cGap = analyzeImage(composeImg({ x0: 240, y0: 240, x1: 360, y1: 360 }), composeParams).composition;
    add('构图③：四周都松、无双边贴合 → 留白过大', cGap.verdict === 'gap',
      cGap.label + '（' + cGap.detail + '）');
    var cDetail = analyzeImage(composeImg({ x0: 180, y0: 120, x1: CS - 10, y1: 500 }), { role: 'detail', composeFrame: composeParams.composeFrame }).composition;
    add('细节图默认不参与构图检测', !cDetail || cDetail.checked === false, '构图结果=' + (cDetail ? cDetail.label : 'null'));
    /* 内置蓝框模板兜底：模板文件取不到时（file:// 直接打开、没起本地服务、
       --allow 没包含工具目录、模板被移走），构图检测仍要有产品边界可用，
       而不是整批图都变成"未检测到蓝框" */
    var builtinImg = composeImg({ x0: 180, y0: Math.ceil(CS * BUILTIN_FRAME.y0), x1: 420, y1: Math.floor(CS * BUILTIN_FRAME.y1) });
    var builtinAna = analyzeImage(builtinImg, Object.assign({}, composeParams, { composeFrame: BUILTIN_FRAME }));
    var builtinCmp = analyzeImage(builtinImg, Object.assign({}, composeParams, { composeFrame: BUILTIN_FRAME })).composition;
    add('内置蓝框模板兜底：不依赖外部模板文件也能判定构图',
      !!builtinCmp && builtinCmp.checked === true && builtinCmp.verdict === 'pass',
      builtinCmp ? (builtinCmp.label + '（' + builtinCmp.detail + '）') : '没有结果');
    var passed = tests.filter(function (t) { return t.pass; }).length;
    return { passed: passed, total: tests.length, tests: tests };
  }
  function fmt(v) { return v == null ? '-' : (Math.round(v * 100) / 100); }

  /* ------------------------------------------------------------------ *
   * 导出
   * ------------------------------------------------------------------ */
  return {
    VERSION: VERSION,
    PRESETS: PRESETS, presetPatch: presetPatch,
    DEFAULT_PARAMS: DEFAULT_PARAMS,
    mergeParams: mergeParams,
    rgbToLab: rgbToLab, labToRgb: labToRgb, toLch: toLch, deltaE00: deltaE00,
    buildGrid: buildGrid, blurGrid: blurGrid,
    detectBackground: detectBackground, floodFillBackground: floodFillBackground,
    collectStats: collectStats, dropOutlierClusters: dropOutlierClusters,
    analyzeImage: analyzeImage, analyzeGrid: analyzeGrid, analyzeMaskedGrid: analyzeMaskedGrid, analyzePair: analyzePair, compare: compare,
    classifyFile: classifyFile, paramsForRole: paramsForRole, aggregate: aggregate,
    planStructure: planStructure, splitRel: splitRel,
    parseImageMeta: parseImageMeta, checkSpec: checkSpec,
    detectBlueFrame: detectBlueFrame, checkComposition: checkComposition, checkCutout: checkCutout, shouldCheckCutout: shouldCheckCutout, dilateMask: dilateMask,
    frameTemplateRect: frameTemplateRect, stripBluePixels: stripBluePixels,
    BUILTIN_FRAME: BUILTIN_FRAME,
    compileFilePattern: compileFilePattern, splitPatternList: splitPatternList,
    erodeMask: erodeMask, bboxOfMask: bboxOfMask,
    scoreFromDelta: scoreFromDelta, w1Distance: w1Distance,
    selfTest: selfTest
  };
});
