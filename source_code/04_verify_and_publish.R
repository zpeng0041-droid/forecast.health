# 独立复算小时窗口、核查区域权重，最后切换本地发布指针 --------------------------
# 本脚本不调用02中的滚动和；直接按日期查24小时，再逐窗求均值。
Sys.setlocale("LC_CTYPE","English_United States.utf8")
suppressPackageStartupMessages({library(ncdf4);library(jsonlite);library(digest)})
ROOT<-normalizePath(".",winslash="/");WEB<-file.path(ROOT,"06_boundary_web");CODE<-file.path(ROOT,"04_forecast/01_code/atlas_runtime");PUB<-WEB
batch<-commandArgs(TRUE)[1];input<-file.path(ROOT,"04_forecast/03_results/multi_source_mda8",batch)
models<-c("cams","silam","nasa");popfile<-file.path(ROOT,"04_forecast/02_data/global_pop_2026_CN_1km_R2025A_UA_v1.tif")
data<-setNames(lapply(models,function(m)readRDS(file.path(input,m,"mda8.rds"))),models)
signature<-digest(list(digest(file=popfile,algo="sha256"),lapply(data,`[[`,"source_signature"),rule="population_pixel_admin_exact_native_v1"),algo="sha256")
relative<-paste0("/forecasts/",batch,"_",substr(signature,1,12));folder<-file.path(PUB,substring(relative,2))
rawroot<-file.path(ROOT,"04_forecast/02_data")
if(.Platform$OS.type=="windows")rawroot<-file.path(Sys.getenv("LOCALAPPDATA"),"Temp/OVB_atlas_raw_data")
set.seed(20261212);checks<-list()
for(m in models){
 d<-data[[m]];g<-d$grid;off<-readRDS(file.path(input,m,"timezone.rds"))$offset
 good<-which(is.finite(off));groups<-split(good,off[good])
 chosen<-unique(c(vapply(groups,function(ix)ix[ceiling(length(ix)/2)],integer(1)),sample(good,min(25,length(good))),
   intersect(which(rep(g$lon,g$ny)== -180),good)[seq_len(min(10,length(intersect(which(rep(g$lon,g$ny)== -180),good))))]))
 chosen<-chosen[is.finite(chosen)];col<-(chosen-1L)%%g$nx+1L;row<-(chosen-1L)%/%g$nx+1L
 series<-matrix(NA_real_,length(chosen),129,dimnames=list(NULL,as.character(0:128)))
 paths<-file.path(rawroot,sub("^04_forecast/02_data/","",d$input$files$path))
 if(m=="cams"){
  source(file.path(CODE,"grib_native.R"),encoding="UTF-8")
  raw<-ovb_grib_values(paths[1]);orig<-readRDS(file.path(ROOT,"04_forecast/03_results/population_admin_0p4/population_grid_2026.rds"))
  orig<-orig[order(orig$api_index),];orig$lon[abs(abs(orig$lon)-180)<1e-4]<- -180
  key<-function(x,y)paste(round(x,5),round(y,5),sep="_")
  ind<-match(key(g$lon[col],g$lat[row]),key(orig$lon,orig$lat));stopifnot(!anyNA(ind))
  for(h in 0:119)series[,as.character(h)]<-raw[ind,h%/%3+1]*1.184e9
  rm(raw)
 }else{
  for(p in paths){
   z<-nc_open(p);x<-ncvar_get(z,"lon");y<-ncvar_get(z,"lat");x[abs(abs(x)-180)<1e-4]<- -180
   ix<-vapply(g$lon[col],function(v)which.min(abs(x-v)),integer(1));iy<-vapply(g$lat[row],function(v)which.min(abs(y-v)),integer(1))
   n<-z$dim$time$len
   for(k in seq_len(n)){
    u<-ncatt_get(z,"time","units")$value;unit<-strsplit(u," since ",fixed=TRUE)[[1]]
    origin<-as.POSIXct(sub(" UTC$","",unit[2]),tz="UTC");tv<-ncvar_get(z,"time")[k]
    seconds<-switch(unit[1],seconds=tv,minutes=tv*60,hours=tv*3600)
    t<-as.numeric(difftime(origin+seconds,as.POSIXct(paste(batch,"00:00:00"),tz="UTC"),units="hours"))
    h<-if(m=="silam")t-1 else t-.5;stopifnot(abs(h-round(h))<1e-7)
    if(m=="silam")a<-ncvar_get(z,"O3",start=c(1,1,k),count=c(-1,-1,1))else a<-ncvar_get(z,"O3")
    values<-a[cbind(ix,iy)];if(m=="nasa")values<-values*1e9*47.998/24.47
    series[,as.character(round(h))]<-values
   }
   nc_close(z)
  }
 }
 for(i in seq_along(chosen))for(lead in 1:3){
  h<-lead*24-off[chosen[i]]+0:23
  v<-series[i,as.character(h)];stopifnot(length(v)==24,all(is.finite(v)))
  means<-vapply(0:16,function(start)mean(v[start+1:8]),numeric(1))
  expected<-max(means);actual<-d$values[chosen[i],lead];error<-abs(expected-actual)
  stopifnot(is.finite(actual),error<1e-7)
  checks[[length(checks)+1L]]<-data.frame(source=m,index=chosen[i],longitude=g$lon[col[i]],latitude=g$lat[row[i]],offset=off[chosen[i]],lead=lead,independent=expected,published=actual,absolute_error=error)
 }
 cat("Independent hourly check passed:",m,length(chosen)*3,"comparisons\n");flush.console()
}
checks<-do.call(rbind,checks);write.csv(checks,file.path(input,"independent_hourly_checks.csv"),row.names=FALSE)
if("--grid-only"%in%commandArgs(TRUE)){
 write_json(list(passed=TRUE,signature=signature,comparisons=nrow(checks),maximum_absolute_error=max(checks$absolute_error)),
            file.path(input,"independent_grid_validation.json"),auto_unbox=TRUE,pretty=TRUE,digits=15)
 quit(status=0)
}
stopifnot(file.exists(file.path(folder,"release.json")))
release<-fromJSON(file.path(folder,"release.json"),simplifyVector=FALSE)
catalog<-fromJSON(file.path(PUB,"gb-analysis/catalog.json"),simplifyVector=FALSE)
keys<-c("world",unlist(lapply(names(catalog),function(iso)paste0(iso,"/ADM",intersect(names(catalog[[iso]]),c("0","1","2"))))))
counts<-list()
for(m in models){
 n<-missing<-0L
 for(key in keys){
  path<-file.path(folder,m,paste0(key,".json"));stopifnot(file.exists(path))
  x<-fromJSON(path,simplifyVector=FALSE)
  stopifnot(x$batch_date==batch,x$source==m,x$source_signature==data[[m]]$source_signature)
  ids<-vapply(x$regions,`[[`,character(1),"id");stopifnot(!anyDuplicated(ids))
  for(r in x$regions){
   stopifnot(length(r$values)==3,length(r$valid_population_fraction)==3)
   for(k in 1:3){
    v<-r$values[[k]];q<-r$valid_population_fraction[[k]]
    if(is.null(v)){missing<-missing+1L;next}
    stopifnot(is.finite(v),v>=0,is.finite(q),q>=1-1e-8,r$population>0)
   }
  }
  n<-n+length(x$regions)
 }
 counts[[m]]<-list(regions_including_world=n,missing_values=missing)
}
population<-fromJSON(file.path(ROOT,"04_forecast/03_results/population_admin_exact_native/population_conservation.json"))
stopifnot(all(unlist(population$relative_difference)<1e-8))
validation<-list(passed=TRUE,batch_date=batch,target_dates=as.list(as.character(as.Date(batch)+1:3)),sources=as.list(models),
 independent_grid_day_comparisons=nrow(checks),maximum_absolute_error=max(checks$absolute_error),regional_checks=counts,
 population_conservation=population,signature=signature)
write_json(validation,file.path(folder,"validation.json"),auto_unbox=TRUE,pretty=TRUE,na="null",digits=15)
pointer<-file.path(PUB,"forecasts/latest.json");tmp<-paste0(pointer,".pending")
write_json(release,tmp,auto_unbox=TRUE,na="null",digits=15)
if(file.exists(pointer))file.copy(pointer,paste0(pointer,".previous"),overwrite=TRUE)
stopifnot(file.rename(tmp,pointer))
write_json(list(local_only=TRUE,online_updated=FALSE,github_uploaded=FALSE,batch_date=batch,
 target_dates=validation$target_dates,sources=validation$sources,validation_passed=TRUE,
 independent_comparisons=nrow(checks),maximum_absolute_error=max(checks$absolute_error),
 population_method=release$population_method,health_risk_status="pending_method_revision",
 local_url="http://127.0.0.1:8767/",automatic_schedule_created=FALSE),
 file.path(CODE,"docs/STATUS.json"),auto_unbox=TRUE,pretty=TRUE,na="null",digits=15)
cat("VERIFIED_RELEASE_PUBLISHED_LOCALLY",batch,"\n")
