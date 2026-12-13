# 从已验证的行政区历史和500次抽样计算70/100参考，并发布九日浓度序列。
Sys.setlocale("LC_CTYPE","English_United States.utf8")
CODE<-file.path(normalizePath(".",winslash="/"),"04_forecast/01_code/atlas_runtime")
.libPaths(c(file.path(CODE,"lib/R"),.libPaths()))
suppressPackageStartupMessages({library(jsonlite);library(digest);library(matrixStats)})
batch<-commandArgs(TRUE)[1];ROOT<-normalizePath(".",winslash="/");WEB<-file.path(ROOT,"06_boundary_web")
base<-file.path(ROOT,"04_forecast/03_results/multi_source_mda8",batch,"health_risk")
inputs<-readRDS(file.path(base,"regional_AF_and_inputs.rds"));sim<-readRDS(file.path(base,"simulation_draws.rds"))
M<-readRDS(file.path(ROOT,"03_erf/03_results/ns3_ns3_lag0_6_select/ERF3D_model.rds"));draws<-sim$ERF_draws
release<-fromJSON(file.path(WEB,"forecasts/latest.json"),simplifyVector=FALSE);stopifnot(release$batch_date==batch,nrow(draws)==500)
G<-function(x){x<-pmin(pmax(as.numeric(x),0),300);matrix(vapply(1:3,function(k)approx(M$x_grid,M$G_grid[,k],xout=x,rule=2)$y,numeric(length(x))),ncol=3)}
refZ<-function(x)as.numeric(kronecker(as.numeric(G(x)),colSums(M$C)))
refs<-c(fixed70=70,fixed100=100);refeta<-lapply(refs,function(x)as.numeric(draws%*%refZ(x)))
stat<-function(eta){a<- -100*expm1(-eta);q<-rowQuantiles(a,probs=c(.025,.975),drop=FALSE);list(mean=rowMeans(a),lower=q[,1],upper=q[,2])}
writej<-function(x,p){dir.create(dirname(p),recursive=TRUE,showWarnings=FALSE);write_json(x,p,auto_unbox=TRUE,na="null",digits=8)}
signature<-digest(list(previous=release$health_risk$af_signature,references=refs,draws=draws,rule="regional_series_reference_update_v2"),algo="sha256")
pending<-file.path(base,"reference_payloads");paths<-list();checks<-list();count<-0L
for(layer in names(inputs)){
 hist<-inputs[[layer]]$history
 for(source in c("cams","silam","nasa")){
  target<-file.path(WEB,substring(release$sources[[source]]$base_url,2),paste0(layer,".json"))
  d<-fromJSON(target,simplifyVector=FALSE);ids<-vapply(d$regions,`[[`,character(1),"id");at<-match(ids,rownames(hist));stopifnot(!anyNA(at))
  h<-hist[at,,drop=FALSE];future<-t(vapply(d$regions,function(r)vapply(r$values,function(v)if(!length(v))NA_real_ else as.numeric(v),numeric(1)),numeric(3)));x<-cbind(h,future)
  af<-setNames(lapply(names(refs),function(n)list(mean=matrix(NA_real_,nrow(x),3),lower=matrix(NA_real_,nrow(x),3),upper=matrix(NA_real_,nrow(x),3))),names(refs))
  for(lead in 1:3){
   Z<-matrix(0,nrow(x),9)
   for(l in 0:6){gg<-G(x[,6L+lead-l]);for(v in 1:3)for(u in 1:3)Z[,(v-1)*3+u]<-Z[,(v-1)*3+u]+gg[,v]*M$C[l+1,u]}
   eta<-Z%*%t(draws)
   for(ref in names(refs)){
    diff<-sweep(eta,2,refeta[[ref]],"-");ss<-stat(diff)
    for(k in names(ss))af[[ref]][[k]][,lead]<-ss[[k]]
    good<-which(is.finite(ss$mean))
    if(length(good))for(si in c(1L,250L,500L)){
     i<-good[1];W<-matrix(draws[si,],3,byrow=TRUE)%*%t(M$C);exact<-0
     for(l in 0:6)exact<-exact+sum((G(x[i,6L+lead-l])-G(refs[[ref]]))*W[,l+1])
     err<-abs(exact-diff[i,si]);stopifnot(err<1e-10)
     checks[[length(checks)+1L]]<-data.frame(layer,source,lead,reference=ref,simulation=si,error=err)
    }
   }
  }
  for(i in seq_along(d$regions)){
   natural<-d$regions[[i]]$af$histnat
   d$regions[[i]]$af<-c(list(histnat=natural),lapply(af,function(r)lapply(r,function(mat)as.list(mat[i,]))))
   d$regions[[i]]$history_mda8<-as.list(h[i,])
  }
  d$history_dates<-as.list(as.character(as.Date(batch)+(-5:0)));d$series_dates<-as.list(as.character(as.Date(batch)+(-5:3)))
  d$af_signature<-signature
  q<-file.path(pending,source,paste0(layer,".json"));writej(d,q);paths[[length(paths)+1L]]<-list(from=q,to=target);count<-count+1L
 }
 if(count%%60==0||layer=="world"){cat("REFERENCE_SERIES",count,"payloads",layer,"\n");flush.console()}
}
checks<-do.call(rbind,checks);stopifnot(nrow(checks)>0,max(checks$error)<1e-10)
write.csv(checks,file.path(base,"reference_independent_checks.csv"),row.names=FALSE)
for(p in paths)stopifnot(file.copy(p$from,p$to,overwrite=TRUE))
release$health_risk$reference_options<-as.list(c("histnat","fixed70","fixed100"));release$health_risk$fixed_reference_ugm3<-as.list(c(70,100));release$health_risk$af_signature<-signature
release$health_risk$series_available<-TRUE
validation<-list(passed=TRUE,batch_date=batch,references=as.list(c("histnat","fixed70","fixed100")),n_simulations=500,payloads=count,independent_comparisons=nrow(checks),maximum_logRR_error=max(checks$error),historical_series=TRUE)
writej(validation,file.path(base,"reference_validation.json"))
folder<-file.path(WEB,substring(dirname(release$sources$cams$base_url),2))
writej(validation,file.path(folder,"reference_validation.json"));writej(release,file.path(folder,"release.json"));writej(release,file.path(WEB,"forecasts/latest.json"))
cat("REFERENCE_SERIES_VERIFIED",count,"\n")
