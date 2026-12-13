# 重新上传和更新网站

06_boundary_web就是网站根目录，index.html直接位于根目录；没有public或github_upload外层。

你已删除旧GitHub仓库。重新创建Public仓库后，把本目录全部内容复制到新仓库根目录，包含.github、.nojekyll及file_sha256.json。不要把06_boundary_web这一层再套在网页外。GitHub Desktop中检查Changes，Commit并Push。仓库Settings → Pages → Source选择GitHub Actions，等待Publish Ozone Forecast Atlas工作流通过。

本次只整理本地文件，不自动创建仓库、提交或推送。网页包含CAMS、SILAM、NASA浓度和三套AF参考（hist-nat、70、100 µg/m³）；所有值均为预计算静态结果，GitHub Pages不会自行下载或计算数据。

下载凭证、原始预报、人口栅格、ERF二进制模型、模拟抽样及R运行库位于04_forecast等计算目录，不能复制进网站。source_code为可公开的处理代码副本，运行时需回到OVB工程和配置外部背景路径。

本地预览地址http://127.0.0.1:8767/；服务未启动时在网站根目录运行start_review.ps1。旧VBS入口已移除。全球/大洲仅ADM0；选国家后显示完整ADM0—2；保留Globe与Equal Earth。

浓度更新：04_forecast/01_code/atlas_runtime/update_forecasts.ps1 -BatchDate YYYY-MM-DD。
含健康风险的本轮12月完整更新：同目录update_health_risk.ps1 -BatchDate 2026-12-12 -BackgroundDirectory "你的o3_bg_data绝对路径"。分析不足的历史小时使用同批NASA预报补齐，页面明确标注。没有创建自动更新任务。

本轮OpenAQ站点201个，单小时缺口插值。界面不显示站点总数在来源名称中；仅Health risk页面的站点与行政区显示当前提前档实际用到的七天浓度折线；Air pollution页面不显示折线图。自动更新暂缓，网站仅在你Commit并Push后更新。
