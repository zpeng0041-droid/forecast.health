# 科学计算运行位置

网站根目录：06_boundary_web，全部文件可上传。
实际下载/R计算/验证入口：04_forecast/01_code/atlas_runtime/update_forecasts.ps1。
下载凭证：同一运行目录下.dev.vars或ADS_API_KEY环境变量。不得复制到网站。
R依赖和GRIB DLL：同一运行目录下lib/R、lib/native。
完整分析边界缓存：04_forecast/02_data/gb-analysis。
预报原始数据和MDA8结果继续位于04_forecast/02_data与03_results。
网页source_code是可公开的代码副本，运行时使用上述实际路径。
Rscript使用--vanilla，不修改RStudio或文件关联；中文NetCDF路径仍通过已核查的英文目录联接读取。

健康风险入口：update_health_risk.ps1，需显式传入背景目录。09下载NASA分析，10生成混合历史当地日MDA8，11生成两参考500次模拟AF并独立核查。详情见METHODS.md。
