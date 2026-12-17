# Ozone Forecast Atlas

本文件夹为 GitHub Pages 上传根目录。复制目录内全部文件（含 .github 和 .nojekyll）至仓库根目录，保留仓库自己的 .git。替换旧版时清除旧网站文件，不要覆盖 .git。Pages 的 Source 选择 GitHub Actions。工作流只部署已计算的快照，不执行每日更新。

本地预览请在本目录运行 python -m http.server 8767 --bind 127.0.0.1 并访问 http://127.0.0.1:8767/ 。直接双击 HTML 无法读取数据包。浏览器需支持 DecompressionStream。

- 2026-12-12 批次，目标当地日 12 月 13–15 日（+1、+2、+3）。
- 全球 ADM0/1/2，Equal Earth 和 Globe。浓度使用 0–200 µg/m³ 连续青绿色，AF 使用 2、4、6、8% 分界的橙红色。灰色表示无数据。
- 先按 WorldPop 人口像元与 Terrae 项目区域交叠比例加权原生网格当地日 MDA8，再对行政区七日序列计算 AF。固定 70、100 或 14 个 hist-nat 背景成员。500 次有符号模拟均值，区间为第 2.5 和 97.5 百分位。
- 地图采用项目自定义分区。详见 boundaries.txt 及站内 Methods & about，公开发布前请核查地图表示、数据许可和署名要求。


Natural background: 125 draws per model (CESM2, FGOALS-g3, MRI-ESM2-0, NorESM2-LM), uniform sampling within each model. NASA GEOS-CF supplies regional history.
