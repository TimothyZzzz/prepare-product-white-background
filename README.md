# 家具电商白底图 Skill

用同款实拍确认结构，用核准色样确定颜色，再按产品类型选择机位、独立特写和尺寸图模板。适用于固定式扶手椅、可调躺椅、单件和套组。

[下载最新安装包](https://github.com/TimothyZzzz/prepare-product-white-background/releases/latest) · [制作与验收规则](skills/prepare-product-white-background/SKILL.md) · [素材与离线工具](skills/prepare-product-white-background/references/resources.md)

## 安装或更新

1. 在 Releases 的 Assets 中下载名称以 `prepare-product-white-background-v` 开头的安装 ZIP。压缩包只有一层同名 Skill 文件夹。
2. 将解压后的完整 `prepare-product-white-background` 放入用户目录下的 `.agents/skills/`。只在一个项目使用时，可放到该项目的 `.agents/skills/`。更新前可将旧版备份到技能目录之外。
3. 在 Skill 文件夹中运行 `node scripts/verify.cjs`。确认自检通过后，重启 Codex 加载更新。

已克隆此仓库时，直接复制 [skills/prepare-product-white-background](skills/prepare-product-white-background) 即可。将本次产品原片、尺寸表、色样与输出目录放在 Skill 之外。

## 试用

> 使用 $prepare-product-white-background 制作这款扶手椅的浅灰色白底图。先读取我提供的 SKU 和尺寸表，对照实拍核实木脚与靠背结构。使用核准的浅灰色色样，先校准主图，再制作其余适用视图，交付前检查蓝框、织纹和标注。

自检和核心离线工具需要 Node.js 18 或以上版本。生成与精修图片需使用当前环境的图像编辑工具。生成材质、正面透视或支脚对照板还需要 `sharp`。包内附有独立特写验收工具。

在仓库根目录可用下列命令检查安装包、试跑固定椅主图及复测两类面料。

```sh
cd skills/prepare-product-white-background
node scripts/verify.cjs
node scripts/build-prompt.cjs references/S0287-main.json
node scripts/measure-fabric.cjs
node scripts/measure-velvet.cjs
```

## v2026.12.29 更新

- 固定式座椅的尺寸全部集中在一张整椅线稿上。移除侧面小图，核对每个端点与同值不同项，外实内虚，椅脚只标高度。
- 细节图独立取景。D1 拍扶手和坐垫交接，D2 有独立卖点时拍底框与支撑。正式文件名依次为 `AI-Detail(1).png`、`AI-Detail (2).png`。旧名称仍可作为输入，交付检查按新名称执行。
- 42083671 黑色亮面 PU 款按实物遮挡保留银白色铆钉，整椅与特写统一检查。

## v2026.12.24 更新

- **[麻布 13 色校对](skills/prepare-product-white-background/references/fabric-density.md)**　按完整纹理名、色号或原色样匹配 104 张参考图的 1,105 个取样区。分别核对颜色、明暗、纹路方向与间距。米白 `Fabric_麻布_facr_cream_米白` 沿用 42051272 和 0.33，其余 12 色以 0.34 起步，按同色同部位实测值复核。
- **[缝线与滚边](skills/prepare-product-white-background/references/seam-review.md)**　支持只读核对 `seam-review/v1` 人工标记，检查原图版本、线段范围和保留区域。S0293 扶手前端保留连续布面，坐垫前缘的浅缝与下方间隙分开处理。
- **[椅腿与后背](skills/prepare-product-white-background/references/d013577-s0285.md)**　整椅实拍决定脚型、安装位置、露出量和遮挡，细节实拍决定漆色、木纹和光泽。补充 S0285 车木脚与后背转角实例，分别检查方锥脚和圆锥脚的直边、收口与中轴。
- **[扶手受光](skills/prepare-product-white-background/references/generation.md#扶手受光检查)**　按本款实拍的光源与遮挡核对侧面明暗，跨款复用材质时保留本款的自然阴影。

## v2026.12.22-r2 更新

- **S0290 粉色**　仅将 [42083748 的 vlpi 绒面](skills/prepare-product-white-background/references/d013577-s0290.md)相对未提亮基准调亮 10%。以包内的正面校样为准，定稿不重复提亮。当前特写按下方链接中的独立取景规则制作。
- **素色绒布**　保留 0.08 基础比例。按 [S0283 同倍率对照](skills/prepare-product-white-background/references/velvet-density.md#素色绒面的条纹检查)检查纵横明暗带、斜向刷痕和交叉纹，分别在 100% 和 200% 查看整体与细节。
- **交付目录**　以[销售 SKU](skills/prepare-product-white-background/references/generation.md#按-sku-建文件夹)命名文件夹，保留前导零。生成图和原色样分别按 `42083748/AI-WBG-Front.png` 和 `42083748/WBG-Material.png` 保存。
- **支脚**　检查方锥脚的安装中轴是否垂直，再逐条检查两侧轮廓和转角棱线是否笔直。保留实物上宽下窄的形状和底角。

## 材质及验收基准

| 适用范围 | 织纹或皮纹基础比例 | 1600 px 整件图上的色样边长 | 参考 |
| --- | ---: | ---: | --- |
| [Fabric_麻布 米白 facr](skills/prepare-product-white-background/references/fabric-density.md) | 0.33 | 528 px | 42051272 |
| [Fabric_麻布 其余颜色](skills/prepare-product-white-background/references/fabric-density.md) | 0.34 起步 | 544 px | 优先使用同色样片，通用参考为 42051375 |
| [Velvet_绒布](skills/prepare-product-white-background/references/velvet-density.md) | 0.08 | 128 px | 42060917 |
| [S0281 的 PU 包面](skills/prepare-product-white-background/references/d013577-s0281.md) | 0.21 | 336 px | 42083673 |

从原色样按上表比例缩放一次。按目标 SKU 色样核对颜色和光泽，指定亮度以该 SKU 的核准校样为准。[独立特写](skills/prepare-product-white-background/references/detail.md)按实际放大倍率核对纹理。

- [构图与支脚](skills/prepare-product-white-background/references/single-sofa.md)采用长焦弱透视，核对直装脚的中轴、可见长度、漆面木纹及后背接缝。
- [尺寸图](skills/prepare-product-white-background/references/wbg-size.md)的外部尺寸线用实线，内部用虚线。椅脚只标竖直高度，避免标注彼此交叉，整组居中。
- [坐姿图](skills/prepare-product-white-background/references/wbg-size-silhouette.md)将人椅排入蓝框，左下角使用身高图标、双向箭头及 `180-185 cm`。
- 生成图统一加 `AI-` 前缀。材质图直接复制原色样，保留扩展名和文件内容，名称为 `WBG-Material`。

## 重新打包

在仓库根目录运行 `python tools/package_skill.py`。脚本调用 Node.js 自检，按 [文件清单](skills/prepare-product-white-background/references/package-files.json) 逐项核对，再将 ZIP 和 SHA-256 校验文件写入 `dist/`。脚本使用 Python 3.9 或以上版本的标准库，默认保留已有的同版本文件。同日发布新修订时，在日期后加修订号，例如 `2026.12.22-r2`。

仓库含产品参考素材。使用本款已获准的实拍和数据，避免将客户项目资料、私人照片、访问凭据或整套材质库放进发布清单。
