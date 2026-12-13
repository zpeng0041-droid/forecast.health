# NASA GEOS-CF 的 analysis 是怎样生成的

当前网站使用GEOS-CF v2的fcst预报。本次没有接入或替换为ana数据。

GEOS-CF的ana是近实时分析/回放，不是将地面站臭氧插值到网格，也不能直接称为实测值。
系统把GEOS天气系统与GEOS-Chem等化学模块耦合。分析阶段将气象场约束到GEOS-IT已分析的气象状态（meteorological replay）。
v2还直接同化Aura MLS的平流层臭氧廓线和Aura OMI的臭氧总柱观测，以6小时为增量，由GEOS-Chem提供背景臭氧场。
之后从每日09 UTC初始状态启动120小时自由预报。业务流程描述的回放窗口从前一天09 UTC开始；具体文件覆盖时段仍需读取time，不能只看目录日期。

ana与长期统一系统重新处理的再分析概念不同；使用时应写近实时分析产品，并注明版本。
卫星廓线、总柱约束也不表示每个近地面网格都有站点观测直接校正，近地面O3仍有化学、输送和排放误差。

如后续以ana作为网站历史暴露，需选近地面AQC小时平均产品，读取实际时间戳并按相同单位、固定时区和17窗MDA8方法处理。
只有发布时已可获得的文件才能用于实时系统；缺失时不能把后来发布的分析回填后声称当时已知。

官方来源：
- https://gmao.gsfc.nasa.gov/gmao-products/geos-cf/system-description_geos-cf/
- https://gmao.gsfc.nasa.gov/gmao-products/geos-cf/data-access_geos-cf/
- https://gmao.gsfc.nasa.gov/gmao-products/geos-cf/
