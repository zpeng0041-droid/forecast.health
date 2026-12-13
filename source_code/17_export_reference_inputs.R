# 导出R保存的同一500次抽样和行政区历史；不重拟合模型。
Sys.setlocale("LC_CTYPE","English_United States.utf8")
suppressPackageStartupMessages(library(jsonlite))
batch<-commandArgs(TRUE)[1]
base<-file.path("04_forecast/03_results/multi_source_mda8",batch,"health_risk")
a<-readRDS(file.path(base,"regional_AF_and_inputs.rds"));sim<-readRDS(file.path(base,"simulation_draws.rds"))
m<-readRDS("03_erf/03_results/ns3_ns3_lag0_6_select/ERF3D_model.rds")
write_json(list(draws=unname(sim$ERF_draws),x_grid=m$x_grid,G_grid=unname(m$G_grid),C=unname(m$C),layers=lapply(a,function(z)list(ids=rownames(z$history),history=unname(z$history)))),file.path(base,"reference_inputs.json"),auto_unbox=TRUE,na="null",digits=17)
