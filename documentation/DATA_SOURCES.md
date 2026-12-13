# 三源网站的数据来源

- CAMS全球预报：00 UTC，最低模型层137，0.4°，0—120小时每3小时。
- FMI SILAM全球表层预报：0.2°，d0—d4小时平均，原始ug/m3(EU)。
- NASA GEOS-CF v2：09 UTC，AQC最低模型层72，0.25°，120个小时平均。
- WorldPop：global_pop_2026_CN_1km_R2025A_UA_v1.tif，2026年年度人口估计，约1km，R2025A v1 alpha。
- 时区：用户的World_Time_Zones.shp数值ZONE，非tzid新版文件。
- 边界：geoBoundaries gbOpen，完整版本与原始许可由public/gb-analysis/catalog.json、sources_and_licences.json、完整分片索引保留。

原始预报：04_forecast/02_data/cams_live、silam_live、geos_cf_live。
原始文件校验：04_forecast/02_data/multi_source_manifests/批次日期。
网格MDA8及独立检查：04_forecast/03_results/multi_source_mda8/批次日期。
人口与行政权重：04_forecast/03_results/population_admin_exact_native。
网页区域值：public/forecasts；唯一发布指针latest.json。

CAMS转换为kg/kg×1.184e9；NASA为mol/mol×1e9×47.998/24.47；SILAM原值不动。参考条件不强称一致。
完整流程见METHODS.md。本版不调用旧七日AF、再分析背景或ERF；Health risk待后续确认，不把旧AF结果回填。
