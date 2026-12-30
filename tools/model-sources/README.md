# 鸿鹄 T70 模型源文件

`t70_parts.glb` 是原来位于 `public/models/t70-parts/t70_parts.glb` 的源文件，现保存在此处，避免被 Vite 自动复制到发布目录。SHA-256：`c302a57addf389b9980871d4b4233816ba7b83a4de7b4029d9fb2ecc488d610d`。

精细版运行时资源为 `public/models/inspection/t70.glb`。生成脚本读取此处的原始分件、颜色、粗糙度和法线，保留部件键，补全轮端等细节。详见[复建步骤与精度范围](../blender/INSPECTION.md)。

轻量版继续使用 `public/models/t70-parts/t70_parts_meshopt.glb`，其 SHA-256 为 `1e0d503be3761a7381ec0fa7e813abe43926deed60f04f4c40dc8013ae528472`。仓库未提供该压缩模型的可复现生成脚本，不能仅根据源文件保证重建出相同产物。移动后原始 GLB 的旧公开 URL 将不再提供；模型工坊的现用 URL 不变。
