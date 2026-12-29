# Fabric_麻布按色号校对

## 匹配原色样

1. 在[完整纹理名表](texture-profiles.json)按 `材质_色号_英文名_中文名` 查找。本表包含 13 色、104 张布面图的 1,105 个原图取样框。主图、正面、侧面、后斜、旧版细节样片、两张功能图及展开图只提供与本次任务有关的布色、明暗和织纹证据。不能据此调整拍摄机位、造型、配件、姿态或决定是否制作功能图。
2. `textureName`、唯一 `swatchCode`、原文件名均可匹配。去掉日期、扩展名和 RGB 标签，保留色号、英文名、中文名。识别黑色和牛仔蓝的 `RGB[...]`、其他色的 `[RGB ...]`、粉(儿童)、白(电竞椅)、wine red 中间的空格。只读取材质字段和标为 `swatch` 的辅图，不用 SKU、机位图、工厂型号和孤立的颜色词猜色号。
3. 在[组装提示词](../scripts/build-prompt.cjs)里把核准原样作为一张 `role: swatch` 辅图传入。核对 `density.textureName`、`referenceSet`、`referenceView` 和 `swatchVerification`。原样字节一致返回 `matched`，仅名称匹配为 `name-only`，版本不同为 `review`。冲突色号需要核实。原样可按校验值识别改名后的 WBG-Material。相机示例仍在第 2 张，材质参考排在辅图后面。
4. 保留同色样片的亮暗层次，实拍决定本款光源和遮挡。[扶手受光检查](generation.md#扶手受光检查)独立进行。原色样的本色看真实像素，文件名标称值只作编号核对。WBG-Material 必须复制核准的原色样，不得复制样片合集、缩放结果或其他颜色图。

## 实测对照

按整张色样、正面坐垫前立面、正侧扶手外侧记录 RGB 中位数。明度差取布面 L* 减色样 L*。间距沿垂直于主细纹的方向测量，单位为 1600 px 整椅图中的像素。每个表格单元的两项均为正面在前、侧面在后。点击色号查看正面实测参考。

| 色号 | 颜色 | 色样 RGB | 正面 RGB | 侧面 RGB | 明度差 ΔL* | 纹路间距 px |
| --- | --- | --- | --- | --- | --- | --- |
| [fabl](../assets/examples/Fabric/samples/fabl/WBG-Front.png) | 黑 | 20 20 20 | 27 27 27 | 27 27 27 | +3.4 / +3.4 | 2.57 / 2.58 |
| [fabu](../assets/examples/Fabric/samples/fabu/WBG-Front.png) | 蓝 | 47 74 97 | 48 74 98 | 46.5 73.5 98 | +0.1 / −0.1 | 2.56 / 2.58 |
| [facr](../assets/examples/Fabric/42051272/WBG-Front.png) | 米白 | 218 205 180 | 218 206 182 | 215 202 177.5 | +0.3 / −1.1 | 2.57 / 2.58 |
| [fadb](../assets/examples/Fabric/samples/fadb/WBG-Front.png) | 深棕 | 74 62 63 | 77 64 65 | 73.5 61 61.5 | +1.0 / −0.4 | 2.56 / 2.58 |
| [fadg](../assets/examples/Fabric/samples/fadg/WBG-Front.png) | 深灰 | 97 100 98 | 97 100 98 | 94 97 95 | 0.0 / −1.2 | 2.57 / 2.58 |
| [fadr](../assets/examples/Fabric/samples/fadr/WBG-Front.png) | 深绿 | 47 81 77 | 50 85 81 | 47.5 81.5 77.5 | +1.6 / +0.2 | 2.56 / 2.58 |
| [falg](../assets/examples/Fabric/samples/falg/WBG-Front.png) | 浅灰 | 140 145 147 | 141 146 147 | 135.5 140.5 142 | +0.4 / −1.7 | 2.57 / 2.58 |
| [faly](../assets/examples/Fabric/samples/faly/WBG-Front.png) | 浅黄 | 230 200 51 | 227 197 52 | 226.5 198 55.5 | −1.0 / −0.8 | 2.57 / 2.58 |
| [fata](../assets/examples/Fabric/samples/fata/WBG-Front.png) | 灰褐 | 135 128 123 | 136 129 125 | 135 128 124 | +0.4 / 0.0 | 2.56 / 2.58 |
| [fawh](../assets/examples/Fabric/samples/fawh/WBG-Front.png) | 白 | 243 243 243 | 228 228 228 | 225 225 225 | −5.3 / −6.3 | 2.57 / 2.58 |
| [fawi](../assets/examples/Fabric/samples/fawi/WBG-Front.png) | 酒红 | 127 63 73 | 133 67 77 | 129.5 65 74 | +1.9 / +0.8 | 2.56 / 2.58 |
| [fajb](../assets/examples/Fabric/samples/fajb/WBG-Front.png) | 牛仔蓝 | 120 126 160 | 118 126 158 | 107.5 113.5 144.5 | −0.2 / −5.0 | 2.32 / 2.31 |
| [fapi](../assets/examples/Fabric/samples/fapi/WBG-Front.png) | 粉 | 235 163 192 | 233 166 194 | 229 162 191 | +0.5 / −0.9 | 2.32 / 2.31 |

- 牛仔蓝 `fajb` 和粉色 `fapi` 呈约 43° 的斜向细纹，正面跨纹间距约 2.32 px，侧面约 2.31 px。沿画面纵向量约 3.18 px，属于方向投影。不要把它当作横纹间距，也不要将色样或产品直接旋转 43°。其余 11 色的主细纹近水平。侧向压缩、转角及局部褶皱按实际分片延续。拒绝人造条带、规则点阵、过粗格纹、摩尔纹和糊面。
- 黑色和白色正面与色样有明度差，仍为中性。粉色文件名标称值 224、153、183，原色样实测中位数为 235、163、192。牛仔蓝侧面比原色样约低 5 L*。这些是参考套图的观测，色度和明暗分别比较，不能按数值整面填色。麻布粉色与 S0290 的 vlpi 绒布独立，无固定提亮。
- `Fabric_麻布_facr_cream_米白` 沿用 42051272 的[主图](../assets/examples/Fabric/42051272/WBG-Angle-Main.png)、[正面](../assets/examples/Fabric/42051272/WBG-Front.png)、[侧面](../assets/examples/Fabric/42051272/WBG-Side.png)、[后斜](../assets/examples/Fabric/42051272/WBG-Back.png)、[历史布纹样片](../assets/examples/Fabric/42051272/Detail.png)。色样纵向间距约 7.85 px，原一维方法测得的座前、侧面和正面靠背约为 2.54、2.58、2.64 px。原始映射比例 0.33 对应 528 px。上表为二维主峰，保留两种方法的读数。
- 除米白外，尚无独立线性缩放标定的 12 色保留 0.34 作为初始值，以各自同色同部位成图为准。不能用纹路间距直接代替线性比例。同一张图只应用一次缩放，[独立特写](detail.md)核对同一部位在真实取景倍率下的纹理。

## 复测与同倍率对照

[测量工具](../scripts/measure-fabric.cjs)直接运行可检查随包参考。测待验收图片时，按本款原图重新选择无接缝、反光、饰件和纯白边缘的 128 × 128 px 平整部位。坐标 JSON 为对象数组，每项包含 x、y、region、label，x 和 y 表示取样框左上角。正面用 seat 取坐垫前立面 3 处，侧面用 side 取扶手外侧 6 处。其他部位根据可用面积选点。

```powershell
node scripts/measure-fabric.cjs --texture fapi --view WBG-Front
node scripts/measure-fabric.cjs --swatch WBG-Material.png --view WBG-Side
node scripts/measure-fabric.cjs --texture Fabric_麻布_facr_cream_米白 --view WBG-Front AI-WBG-Front.png 正面取样.json
```

- 只检查随包参考时省略末尾的成品和取样文件。原色样与纹理名可一起传入，已知色号冲突时核对文件。原样文件不同且名称一致时按 review 复核版本。自定义文件名请明确指定视图，避免误用主图对照侧面。
- `color` 分别给出与同色同部位及原色样相较的明度差、色度差。`weave` 仅在有标定的正面和侧面区域估计细纹。对平面去趋势后加二维 Hann 窗，4 倍零填充，合并功率谱，在 0.21–0.48 周期/像素内找主峰。`angleDeg` 相对水平，向右下为正，`normalPx` 是跨纹间距，`verticalPx` 是纵向投影。`pitchPx` 为一维纵向复核。主峰不清时重选平坦区域并目检。测量值仅用于对照，不能单独判定合格。
- [对照脚本](../scripts/compare-material.cjs)在对应图型按 `region` 选取样片。以 100%、200% 对照，必要时放到 300%。有 `sheetPx` 的参考由 128 px 原图块组成，图块间边界和空白不属于材质。`sourceX`、`sourceY` 为校对套图原位置，`x`、`y` 为随包样片内的位置。可用登记的原图坐标指定 `referenceX`、`referenceY`。无指定时选该部位中间一块。
- 对照独立特写时逐行提供 `sourceView` 和 `magnification`。裁切时按成图宽除以来源裁切宽，独立机位按同部位实测倍率。对照框受实际样片边界限制。不要把放大特写、功能叠影、材质近摄或尺寸线稿当成整椅的纹理密度标尺。

## 未登记麻布的默认图像比例

- [配置](fabric-density.json)中的基准线性比例为 **0.34**。先将一幅正方形原色样归一到 1600 px 边长。以 1600 × 1600 px 整件白底图为例，投影前一幅色样占 **544 × 544 px**。其他分辨率按画布边长等比换算。只从原色样应用一次。
- 保留交织经纬线与纱线天然的粗细、明暗变化。按每片裁布的走向处理靠背、扶手、座面和前框。侧面、斜面自然缩短，缝线、滚边、木脚和五金单独保护。检查平铺接缝、摩尔纹、均匀点阵和抹平现象。印花和拼布的花型大小须另核实物。
- 特写记录取景倍率，按同一可见部位对照。画面里原有织纹随图放大。材质图 `WBG-Material` 保留原色样字节、扩展名和原始像素，不加 `AI-` 前缀。

## 默认参数的使用与复测

1. 在 [提示词组装](../scripts/build-prompt.cjs) 输入中标记 `"materialFamily": "Fabric_麻布"` 和实际 `swatchCode`，辅图 `details` 中的原色样标为 `"role": "swatch"`。[规则](../scripts/fabric-density.cjs)也会识别已登记的色号及材质库目录。新色可直接用材质名。通用词 fabric 或产品型号本身不触发该规则。
2. 核对返回的 `density` 中 `baseScale` 为 0.34，`normalizedPixels` 为 544，`referenceSku` 为 42051375。机位参考保留在第二张，密度参考在辅图后。已有相同参考时只用一次。已登记的浅灰 falg 单独用同色校对套图。
3. 用 [同倍率对照](../scripts/compare-material.cjs) 比较原色样、缩放样、42051375 和成品。输入中保留材质名或色号。每行 `region` 可选 `back`、`side`、`seat`、`base`。特写每行 `magnification` 填该图的局部取景倍率。分别以 100% 和 200% 查看，选择平坦且没有接缝的区域。
4. 运行 `node scripts/measure-fabric.cjs` 复核内置样本。要检测本款，运行 `node scripts/measure-fabric.cjs 成品.png 取样点.json`。取样文件采用配置中 `samples` 对应的数组格式，按当前实物画面重选左上角坐标。

## 默认参数的标定依据

42051375 的材质图与浅灰色 falg 原色样逐字节相同。色样在主织纹方向上的细线间距约 8.0–8.3 px，参考主图坐垫前立面的清晰周期约 2.78–2.84 px。靠背和靠近镜头的前框因曲面与透视略有不同。由此选用 **0.34** 作为整图的视觉比例。实物经纬线密度需要独立测量。

[测量工具](../scripts/measure-fabric.cjs)按[同一算法](../scripts/measure-density.cjs)在四个部位各取三块 128 × 128 px 区域，去除线性明暗趋势，按平均亮度归一到 145。参考图的细纹亮度残差和相邻像素亮度差均方根中位数为 5.1181 和 7.0885。这两项仅辅助判断同色成品的纹理清晰度。其他颜色按本色样的明暗与光泽验收。
