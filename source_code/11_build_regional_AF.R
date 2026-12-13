# 行政区七日浓度 → 500次ERF模拟 → 固定60与hist-nat参考的AF -----------------------
Sys.setlocale("LC_CTYPE","English_United States.utf8")
suppressPackageStartupMessages({library(jsonlite);library(digest);library(MASS)})
args<-commandArgs(TRUE);batch<-args[1];BGDIR<-args[2]
if(!all(format(as.Date(batch)+(-5:3),"%m")=="12"))stop("This release uses December background; select lag-date months before running other months.")
ROOT<-normalizePath(".",winslash="/");CODE<-file.path(ROOT,"04_forecast/01_code/atlas_runtime");WEB<-file.path(ROOT,"06_boundary_web")
base<-file.path(ROOT,"04_forecast/03_results/multi_source_mda8",batch)
OUT<-file.path(base,"health_risk");dir.create(OUT,recursive=TRUE,showWarnings=FALSE)
H<-readRDS(file.path(base,"nasa_history/mda8.rds"));stopifnot(isTRUE(fromJSON(file.path(base,"nasa_history/validation.json"))$passed))
release<-fromJSON(file.path(WEB,"forecasts/latest.json"),simplifyVector=FALSE);stopifnot(release$batch_date==batch)
models<-c("cams","silam","nasa");N<-500L;REF<-60;SEED<-20261213L
model_path<-file.path(ROOT,"03_erf/03_results/ns3_ns3_lag0_6_select/ERF3D_model.rds")
M<-readRDS(model_path);stopifnot(identical(M$lags,0:6),length(M$b)==9L)
terms<-M$all_terms;b<-M$b[terms];V<-M$V[terms,terms,drop=FALSE]
stopifnot(all(is.finite(b)),all(is.finite(V)),max(abs(V-t(V)))<1e-10,min(eigen(V,symmetric=TRUE)$values)> -1e-10)
set.seed(SEED);draws<-MASS::mvrnorm(N,mu=b,Sigma=V);colnames(draws)<-terms

# 1. 严格沿用已保留的14个hist-nat成员；只读取新文件，不修改或重算原背景。
members<-read.csv(file.path(ROOT,"04_forecast/03_results/background_hist_nat_0p4_ZONE_equal_year/members.csv"),stringsAsFactors=FALSE)
stopifnot(nrow(members)==14L,all(grepl("hist-nat",members$file,fixed=TRUE)))
members$new_file<-file.path(BGDIR,members$file);stopifnot(all(file.exists(members$new_file)))
members$sha256<-vapply(members$new_file,function(p)digest(file=p,algo="sha256"),character(1))
B<-NULL;bgcoords<-NULL
for(j in 1:14){
 e<-new.env();load(members$new_file[j],envir=e)
 stopifnot(e$background_metadata$scenario=="hist-nat",attr(e$final_attributed_O3,"units")=="ug/m3")
 if(j==1){bgcoords<-e$obs_coords;B<-matrix(NA_real_,nrow(bgcoords),14)}else stopifnot(identical(e$obs_coords,bgcoords))
 B[,j]<-e$final_attributed_O3[,12];rm(e)
}
colnames(B)<-members$file
# 12月7—15日均使用12月背景；每次模拟全局采用同一成员，七天不更换成员。
member_draw<-sample.int(14,N,replace=TRUE)
saveRDS(list(seed=SEED,ERF_draws=draws,background_member_by_draw=member_draw,members=members),file.path(OUT,"simulation_draws.rds"))
write.csv(members[,c("member","file","model","sha256")],file.path(OUT,"background_members.csv"),row.names=FALSE)

# 2. 将0.25°NASA子格对应到所属0.75°背景格。整数嵌套，无平滑插值或远处补值。
g<-H$grid;xy<-expand.grid(lon=g$lon,lat=g$lat)
gx<-floor(((xy$lon+.375)%%360)/.75)%%480*.75;gy<-90-floor((90+.375-xy$lat)/.75)*.75
keyxy<-function(x,y)paste(round(x%%360,5),round(y,5),sep="_")
bg_index<-match(keyxy(gx,gy),keyxy(bgcoords$lon,bgcoords$lat));stopifnot(!anyNA(bg_index))
rm(xy,gx,gy)

# 3. 按保存模型的浓度积分基、lag基及张量列顺序求值；参考点15在风险差中抵消。
evalG<-function(x){
 z<-pmin(pmax(as.numeric(x),min(M$x_grid)),max(M$x_grid))
 ans<-vapply(seq_len(ncol(M$G_grid)),function(k)approx(M$x_grid,M$G_grid[,k],xout=z,rule=2)$y,numeric(length(z)))
 matrix(ans,nrow=length(z),ncol=ncol(M$G_grid))
}
Csum<-colSums(M$C)
refZ<-function(x){
 G<-evalG(x);Z<-matrix(0,length(x),9)
 for(v in 1:3)for(u in 1:3)Z[,(v-1L)*3L+u]<-G[,v]*Csum[u]
 Z
}
z60<-refZ(60);eta60<-as.numeric(z60%*%t(draws))
exposureZ<-function(x,lead){
 Z<-matrix(0,nrow(x),9)
 for(l in 0:6){
  G<-evalG(x[,6L+lead-l])
  for(v in 1:3)for(u in 1:3)Z[,(v-1L)*3L+u]<-Z[,(v-1L)*3L+u]+G[,v]*M$C[l+1L,u]
 }
 Z
}
statAF<-function(eta){
 a<- -100*expm1(-eta);stopifnot(all(is.finite(a)|is.na(a)))
 means<-rowMeans(a)
 if(requireNamespace("matrixStats",quietly=TRUE))q<-matrixStats::rowQuantiles(a,probs=c(.025,.975),na.rm=FALSE,type=7,drop=FALSE) else {
  q<-t(vapply(seq_len(nrow(a)),function(i)if(all(is.finite(a[i,])))quantile(a[i,],c(.025,.975),names=FALSE,type=7)else c(NA_real_,NA_real_),numeric(2)))
 }
 list(mean=means,lower=q[,1],upper=q[,2])
}
stopifnot(max(abs(exposureZ(matrix(60,1,9),1)-z60))<1e-12)

# 4. 对每个行政区先汇总历史浓度与各成员背景，使用相同的完整边界人口权重。
cache<-file.path(ROOT,"04_forecast/03_results/population_admin_exact_native")
catalog<-fromJSON(file.path(WEB,"gb-analysis/catalog.json"),simplifyVector=FALSE)
keys<-unlist(lapply(names(catalog),function(iso)paste0(iso,"/ADM",intersect(names(catalog[[iso]]),c("0","1","2")))))
world_inputs<-list();checks<-list();audit<-list();payloads<-character();results<-list()
PENDING<-file.path(OUT,"af_payloads");dir.create(PENDING,recursive=TRUE,showWarnings=FALSE)
signature<-digest(list(erf=digest(file=model_path,algo="sha256"),history=H$source_signature,bg=members$sha256,
  forecasts=release$source_signature,seed=SEED,n=N,reference=REF,rule="regional_concentration_first_signed_AF_equal_14_members_v1"),algo="sha256")
read_values<-function(regions) t(vapply(regions,function(r)vapply(r$values,function(v)if(is.null(v))NA_real_ else as.numeric(v),numeric(1)),numeric(3)))
writej<-function(x,p){dir.create(dirname(p),recursive=TRUE,showWarnings=FALSE);write_json(x,p,auto_unbox=TRUE,na="null",digits=8)}
for(position in seq_along(c(keys,"world"))){
 layer<-c(keys,"world")[position]
 if(layer!="world"){
  a<-strsplit(layer,"/ADM",fixed=TRUE)[[1]];weights<-readRDS(file.path(cache,a[1],paste0("ADM",a[2],".rds")))$regions
  hist<-matrix(NA_real_,length(weights),6);bg<-matrix(NA_real_,length(weights),14);tailhours<-matrix(NA_real_,length(weights),6)
  ids<-vapply(weights,`[[`,character(1),"id")
  for(i in seq_along(weights)){
   r<-weights[[i]];w<-r$models$nasa
   if(!length(w$indices)||r$population<=0)next
   values<-H$values[w$indices,,drop=FALSE];cover<-as.numeric(crossprod(w$weights,is.finite(values)))
   for(k in 1:6)if(cover[k]>=1-1e-10){hist[i,k]<-sum(w$weights*values[,k]);tailhours[i,k]<-sum(w$weights*H$forecast_backfill_hours[w$indices,k])}
   bv<-B[bg_index[w$indices],,drop=FALSE];bcov<-as.numeric(crossprod(w$weights,is.finite(bv)&bv>=0))
   for(k in 1:14)if(bcov[k]>=1-1e-10)bg[i,k]<-sum(w$weights*bv[,k])
  }
  if(a[2]=="0")for(i in seq_along(ids))world_inputs[[ids[i]]]<-list(hist=hist[i,],bg=bg[i,],tailhours=tailhours[i,])
 }else{
  d<-fromJSON(file.path(WEB,substring(release$sources$nasa$base_url,2),"world.json"),simplifyVector=FALSE)
  ids<-vapply(d$regions,`[[`,character(1),"id");hist<-matrix(NA_real_,length(ids),6);bg<-matrix(NA_real_,length(ids),14);tailhours<-matrix(NA_real_,length(ids),6)
  for(i in seq_along(ids)){r<-world_inputs[[ids[i]]];if(!is.null(r)){hist[i,]<-r$hist;bg[i,]<-r$bg;tailhours[i,]<-r$tailhours}}
 }
 rownames(hist)<-rownames(bg)<-rownames(tailhours)<-ids
 results[[layer]]<-list(history=hist,background=bg,history_backfill_hours=tailhours,AF=list())
 for(m in models){
  dest<-file.path(WEB,substring(release$sources[[m]]$base_url,2),paste0(layer,".json"))
  d<-fromJSON(dest,simplifyVector=FALSE);stopifnot(d$batch_date==batch,d$source_signature==release$sources[[m]]$source_signature)
  at<-match(vapply(d$regions,`[[`,character(1),"id"),ids);stopifnot(!anyNA(at))
  x<-cbind(hist[at,,drop=FALSE],read_values(d$regions));bgm<-bg[at,,drop=FALSE]
  af<-list(fixed60=list(mean=matrix(NA_real_,nrow(x),3),lower=matrix(NA_real_,nrow(x),3),upper=matrix(NA_real_,nrow(x),3)),
           histnat=list(mean=matrix(NA_real_,nrow(x),3),lower=matrix(NA_real_,nrow(x),3),upper=matrix(NA_real_,nrow(x),3)))
  for(lead in 1:3){
   Z<-exposureZ(x,lead);eta<-Z%*%t(draws)
   fixed<-sweep(eta,2,eta60,"-");natural<-eta
   for(j in 1:14){whichdraw<-which(member_draw==j);natural[,whichdraw]<-eta[,whichdraw,drop=FALSE]-refZ(bgm[,j])%*%t(draws[whichdraw,,drop=FALSE])}
   # 任一保留背景成员缺失时不丢弃成员或补远处值，该区域Natural保持缺失。
   natural[rowSums(is.finite(bgm))!=14L,]<-NA_real_
   fs<-statAF(fixed);ns<-statAF(natural)
   for(k in c("mean","lower","upper")){af$fixed60[[k]][,lead]<-fs[[k]];af$histnat[[k]][,lead]<-ns[[k]]}
   # 独立逐lag构造风险贡献，核查张量顺序、参考值与抽样成员。
   good<-which(is.finite(fs$mean)&is.finite(ns$mean))
   if(length(good)){
    i<-good[1]
    for(s in c(1L,250L,500L)){
     W<-matrix(draws[s,],nrow=3,byrow=TRUE)%*%t(M$C)
     exact<-exactbg<-0;gb<-evalG(bgm[i,member_draw[s]])
     for(l in 0:6){gg<-evalG(x[i,6L+lead-l]);exact<-exact+sum((gg-evalG(60))*W[,l+1]);exactbg<-exactbg+sum((gg-gb)*W[,l+1])}
     err<-max(abs(exact-fixed[i,s]),abs(exactbg-natural[i,s]));stopifnot(err<1e-10)
     checks[[length(checks)+1L]]<-data.frame(layer=layer,source=m,lead=lead,simulation=s,maximum_logRR_error=err)
    }
   }
   audit[[length(audit)+1L]]<-data.frame(layer=layer,source=m,lead=lead,regions=nrow(x),fixed_valid=sum(is.finite(fs$mean)),natural_valid=sum(is.finite(ns$mean)),
     concentrations_outside_model_range=sum(is.finite(x[,6L+lead-0:6])&(x[,6L+lead-0:6]<min(M$x_grid)|x[,6L+lead-0:6]>max(M$x_grid))))
  }
  for(i in seq_along(d$regions)){
   d$regions[[i]]$af<-lapply(af,function(ref)lapply(ref,function(mat)as.list(mat[i,])))
   d$regions[[i]]$natural_background_mean<-if(all(is.finite(bgm[i,])))mean(bgm[i,])else NA_real_
   d$regions[[i]]$historical_forecast_hours<-as.list(tailhours[at[i],])
  }
  d$af_signature<-signature
  pending<-file.path(PENDING,m,paste0(layer,".json"));writej(d,pending)
  payloads<-c(payloads,pending);results[[layer]]$AF[[m]]<-af
 }
 if(position%%20L==0L||layer=="world"){cat("AF_LAYER",position,"/",length(keys)+1L,layer,"\n");flush.console()}
}

# 5. 所有层通过后就地写入现有发布目录；最终才开启Health risk入口。
checks<-do.call(rbind,checks);audit<-do.call(rbind,audit)
stopifnot(nrow(checks)>0,max(checks$maximum_logRR_error)<1e-10,length(payloads)==(length(keys)+1L)*3L)
write.csv(checks,file.path(OUT,"independent_AF_checks.csv"),row.names=FALSE)
write.csv(audit,file.path(OUT,"regional_AF_validation.csv"),row.names=FALSE)
saveRDS(results,file.path(OUT,"regional_AF_and_inputs.rds"),compress=FALSE)
for(p in payloads){
 relative<-substring(p,nchar(PENDING)+2L);part<-strsplit(relative,"/",fixed=TRUE)[[1]];m<-part[1]
 target<-file.path(WEB,substring(release$sources[[m]]$base_url,2),paste(part[-1],collapse="/"))
 # Windows路径由file.path产生时按反斜杠分割。
 if(!m%in%models){part<-strsplit(relative,"\\",fixed=TRUE)[[1]];m<-part[1];target<-file.path(WEB,substring(release$sources[[m]]$base_url,2),paste(part[-1],collapse="/"))}
 stopifnot(file.exists(target),file.copy(p,target,overwrite=TRUE))
}
release$health_risk_status<-"ready"
release$health_risk<-list(status="ready",af_signature=signature,reference_options=as.list(c("fixed60","histnat")),
 fixed_reference_ugm3=60,n_simulations=N,seed=SEED,units="percent",estimator="mean of 500 signed AF draws; 2.5 and 97.5 percentiles",
 formula="100 * (1-exp(-sum_lag(F(x_lag,lag)-F(reference_lag,lag))))",spatial_method="regional population-weighted concentration first, then ERF",
 history_local_dates=as.list(H$dates),history_source="NASA GEOS-CF v2 analysis + same-batch NASA forecast backfill",
 analysis_cutoff_utc=H$analysis_cutoff_utc,historical_days_include_forecast=TRUE,
 history_forecast_backfill_batch_date=batch,background_experiment="hist-nat",background_members=as.list(members$file),
 background_member_weights=as.list(rep(1/14,14)),background_month=12,background_source="User-supplied monthly CAMS MDA8 climatology scaled by hist-nat/historical ratios; source values unchanged",
 model="ns3_ns3_lag0_6_select",erf_sha256=digest(file=model_path,algo="sha256"),
 model_evaluation_range=as.list(range(M$x_grid)),outside_range_rule="Model basis lookup limited to saved model range; input concentrations unchanged",
 colour_breaks=as.list(c(2,4,6,8)),colour_bands_are_display_categories=TRUE,negative_AF_retained=TRUE)
validation<-list(passed=TRUE,batch_date=batch,af_signature=signature,layers=length(keys)+1L,sources=as.list(models),references=as.list(c("fixed60","histnat")),
 n_simulations=N,independent_comparisons=nrow(checks),maximum_logRR_error=max(checks$maximum_logRR_error),
 history_validation_passed=TRUE,original_background_values_unchanged=TRUE,only_hist_nat=TRUE,member_count=14)
writej(validation,file.path(OUT,"validation.json"))
releasefolder<-file.path(WEB,substring(dirname(release$sources$cams$base_url),2))
writej(validation,file.path(releasefolder,"AF_validation.json"));writej(release,file.path(releasefolder,"release.json"))
pointer<-file.path(WEB,"forecasts/latest.json");writej(release,paste0(pointer,".pending"));stopifnot(file.rename(paste0(pointer,".pending"),pointer))
cat("AF_VERIFIED_AND_PUBLISHED_LOCALLY",batch,"\n")