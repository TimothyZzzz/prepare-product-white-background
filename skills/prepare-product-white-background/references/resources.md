# 素材选择和离线工具

## 接手新产品

把整个 `prepare-product-white-background` 文件夹放进可访问的项目。支持项目技能的环境可以放在 `.agents/skills/` 下，其他环境直接打开包内 [SKILL.md](../SKILL.md)。不要只复制入口文件。把新产品的实拍与已核实的尺寸放在包外，按本次任务指定输出位置。

以下是可直接使用的任务示例。

> 读取 prepare-product-white-background/SKILL.md。用我提供的实拍核对这款扶手椅能否调躺，先给出主图的主源、同名机位参考、需要保留的细节，再制作主图。保持产品颜色和比例，缺少证据的图型单列。

制作前核对本款证据。下表各图仅用作对应目的，旧样图与当前规范冲突时以当前规范为准。点击图名可查看具体文件。表中路径以包根目录为起点。

## 机位、构图和版式

| 用途 | 随包目录或示例 | 使用限制 |
| --- | --- | --- |
| 固定式单人椅 | `assets/templates/42074195/`，含[前斜主图](../assets/templates/42074195/WBG-Angle-Main.png)、[正面](../assets/templates/42074195/WBG-Front.png)、[正侧](../assets/templates/42074195/WBG-Side.png)、[后斜](../assets/templates/42074195/WBG-Back.png)、[四格](../assets/templates/42074195/AI-Detail.png) | 仅借机位和分格。拆包回弹示意不代表可调躺 |
| 躺椅版式 | `assets/templates/42051155/`，含[四格](../assets/templates/42051155/Detail.png)、[运动叠影](../assets/templates/42051155/WBG-Function%20%281%29.png)、[状态和用途](../assets/templates/42051155/WBG-Function%20%282%29.png)、[尺寸](../assets/templates/42051155/WBG-Size-EU.png) 等 11 张 | 先核实同侧机构、状态和用途，不照搬动作 |
| 同款换色 | [42051156 主图](../assets/templates/42051156/WBG-Angle-Main.png) 与[共用尺寸图](../assets/templates/42051156/WBG-Size-EU.png) | 仅在相同市场、结构、尺寸和标注内容均一致时复用 |
| 单椅、沙发、套组 | `assets/cameras/D011792/` 下有 9 个案例目录，按[机位索引](d011792-camera.md)选同名图 | 6 款单件各 4 视图，2 款套组各 3 视图，另有 1 张蓝色面料误判样本 |
| 坐姿线稿 | [黑色躺椅线稿](../assets/examples/42071203/review/WBG-Size-Silhouette.png) 与[专用规则](wbg-size-silhouette.md) | 另提供本款已许可坐姿源图。底稿独立验收，再放置[身高标注](templates/height-180-185.png)，默认 `180-185 cm`。随包参考图只用于核对姿态、构图和线条 |
| 蓝框 | [内缘模板](../scripts/color-match/蓝框模板.png) 和[判定规则](blue-frame.md) | 只供测量，不合成到成图 |

## 按款式选取实拍与核对资料

| 案例 | 原始证据 | 校对资料 |
| --- | --- | --- |
| [S0281](d013577-s0281.md) | [黑漆木脚直立实拍](../assets/examples/S0281/supports/4594.png)和[侧光实拍](../assets/examples/S0281/supports/4596.png)核对漆面木纹，后斜图另查[扶手与靠背交接实拍](d013577-s0281.md#后斜图的扶手与靠背交接) | [黑色定稿](../assets/examples/S0281/publ/AI-WBG-Angle-Main.png)所在目录含四视图与 Detail，全色系共用 [0.21 皮纹配置](s0281-density.json)，分别使用自己的色样 |
| [S0285](d013577-s0285.md) | [前斜整椅](../assets/examples/S0285/source/1258.jpg)、[后斜整椅](../assets/examples/S0285/source/1250.jpg)和[正后整椅](../assets/examples/S0285/source/1252.jpg)核对遮挡与转角 | [脚部细节](../assets/examples/S0285/supports/4585.png)只核对 P280350891 的漆色、木纹和光泽 |
| [S0287](d013577-s0287.md) | `assets/examples/S0287/source/` 有 8 张按原编号命名的空椅实拍，另有[深灰布样](../assets/examples/S0287/fabric.png) | [细节实拍 4583](../assets/examples/S0287/supports/4583.png)核对 P280350892 的黑漆和木纹。[黑漆脚主图](../assets/examples/S0287/black-legs/WBG-Angle-Main.png)仅供整组对照 |
| [42071203](sku-42071203.md) | `assets/examples/42071203/source/` 有 13 张无人物实拍、[纹理图](../assets/examples/42071203/source/aaa.png)和[法线图](../assets/examples/42071203/source/Normal.jpeg) | [主图](../assets/examples/42071203/review/WBG-Angle-Main.png)、[侧图](../assets/examples/42071203/review/WBG-Side.png)、[PVC 试样](../assets/examples/42071203/review/PVC-V3.png)仅供复核。[12 项尺寸记录](42071203-measurements.csv)用于校样，宽深方向和带袋侧展开资料仍待核 |

真人实拍和内部底面照片未随包提供。坐姿与比例必须取自当前任务的授权素材。主图、背图示例和构图检查均不依赖这些照片。

## 材质与接缝

- [麻布 13 色](fabric-density.md)按完整纹理名检索，随包保留对应部位的原尺寸样片。米白保留 42051272 的原有五张图，42051375 的浅灰参考供未登记的麻布使用。只把核准的原色样复制为 WBG-Material。
- [人工缝线校对](seam-review.md)支持导出的 seam-review/v1 文件，也可直接看图。S0293 随包保留正面浅缝局部，复核裁切时不改变原接缝反差。

## 运行和验证

阅读规则、模板和样图不需要安装软件。命令使用 Node.js 18 或以上版本，在含 SKILL.md 的目录执行。脚本可离线复制核准色样、组装英文提示词、检查构图、排版四格和输出尺寸 SVG 标注层。实际制作或修图需要接收方可用的图像编辑工具。包内没有模型、密钥或联网服务。

```sh
node scripts/verify.cjs
node scripts/build-prompt.cjs references/S0287-main.json
node scripts/output-name.cjs --sku 42083717 WBG-Front Detail WBG-Material
node scripts/build-prompt.cjs references/42071203-main.json
node scripts/build-prompt.cjs references/42071203-back.json
node scripts/check-frame.cjs assets/cameras/D011792/42040987/WBG-Front.png
```

自检核对清单、脚本和示例，完整解压后应显示通过。修改过的资源会显示校验值不同。保留包内原例，将新任务 JSON 放在产品目录。图片路径相对该 JSON，也可以用 `@assets/` 访问包内资源，比如 `"reference": "@assets/cameras/D011792/42040987/WBG-Back.png"`。固定单椅省略 reference。返回的 images 是当前电脑上的实际传图顺序，换电脑后重新组装。

成品[按销售 SKU 分目录](generation.md#按-sku-建文件夹)。下列示例中的 `S0287` 是父目录，`42083717` 是深灰色的 SKU ID，实际任务按核实结果替换。

材质图按[色样复制与验收](generation.md#色样复制与验收)处理。直接复制当前 SKU 的核准色样，保留扩展名，交付为 `WBG-Material`，不加 `AI-`。

坐姿图可用[独立排版脚本](../scripts/layout-silhouette.cjs)处理 1600 px 无字底稿。可选的[正面对照](single-sofa.md#正面透视对照)和[支脚对照](single-sofa.md#支脚同宽对照)工具使用 Node.js 和 sharp。没有 sharp 时按同一组测量位置人工复核。

以下两条命令会写新文件。第一条传入四张自己准备好的 sRGB 近景，顺序为左上、右上、左下、右下。第二条用[演示坐标](measure-example.json)生成透明标注层，需叠加在同尺寸产品线稿上。示例数字只用于验证排版。

```sh
node scripts/layout-sofa-detail.cjs --sku 42083717 TL.png TR.png BL.png BR.png "S0287"
node scripts/export-dimensions.cjs references/measure-example.json marks.svg
```

四格工具可直接读取方向已校正的 sRGB PNG 或 JPEG。若环境已有可用的 sharp，可自动处理旋转和色彩转换。其他格式请先转成上述标准输入。尺寸排版默认使用[字形数据](../assets/fonts/poppins-dimensions.json)，由随包的 [Poppins Bold](../assets/fonts/Poppins-Bold.ttf) 提取。仅在需要重新提取字形时才需在带 WPF 的 Windows 环境中运行 [PowerShell 脚本](../scripts/dimension-font.ps1)。

保留 [Poppins 授权说明](../assets/fonts/OFL.txt) 与 [JPEG 解码器许可](../scripts/color-match/jpeg-decoder.LICENSE.txt)。案例图片供机位、结构和版式核对，不作为其他产品的素材。
