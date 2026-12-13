# Ozone Forecast Atlas

本目录06_boundary_web就是可上传GitHub的网站根目录。index.html直接位于根目录；复制目录内全部内容，含.github，不要再套一层目录。

本地预览：http://127.0.0.1:8767/；未启动时运行start_review.ps1。

- 批次2026-12-12，目标当地日13、14、15日；CAMS、SILAM、NASA GEOS-CF；+1/+2/+3。
- Health risk历史来源：NASA GEOS-CF为行政区结果；OpenAQ为201固定站点。
- OpenAQ当地7—12日每天至少20个未标记有效小时，连续缺失不超过1小时。123个小时采用左右紧邻真实观测均值补齐，无外推或NASA补值。
- 参考值仅hist-nat、70、100 µg/m³；500次有符号AF均值与95%模拟区间。Natural仅14个hist-nat成员。
- 仅Health risk显示站点和行政区的七天浓度图表；Air pollution不显示折线图。AF图表只展示当前提前档用到的七天：+1为7—13日，+2为8—14日，+3为9—15日。
- 保留Globe与Equal Earth；全球概览ADM0，选择国家后完整ADM0—2；OpenAQ国家背景ADM1＋ADM0粗线。
- Map settings仅保留操作控件，说明放Methods & about。

forecasts为已验证行政区结果；stations为站点结果和背景；source_code为公开代码副本；documentation为方法及上传说明。凭证、原始小时数据、ERF二进制和人口权重均留在上传目录外。

本次未配置定时更新、未提交或推送GitHub。使用GitHub Desktop复制后Commit，再Push origin；仓库Pages使用GitHub Actions。

放大到4级及以上，全球/大洲ADM0自动按视野加载同版本完整坐标，保留原shapeID和科学结果；真实湖泊和完整源文件中的缺口保留。首次加载取决于源站网络。完整边界通过原有固定版本链接与SHA256验证，不增加全球完整边界上传包。
