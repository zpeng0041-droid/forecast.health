# NASA分析历史与同批次预报衔接，生成当地7—12日的原生网格MDA8 ---------------------
Sys.setlocale("LC_CTYPE","English_United States.utf8")
suppressPackageStartupMessages({library(ncdf4);library(jsonlite);library(digest)})
ROOT<-normalizePath(".",winslash="/");CODE<-file.path(ROOT,"04_forecast/01_code/atlas_runtime")
batch<-commandArgs(TRUE)[1];stopifnot(!is.na(as.Date(batch)))
OUT<-file.path(ROOT,"04_forecast/03_results/multi_source_mda8",batch,"nasa_history")
dir.create(OUT,recursive=TRUE,showWarnings=FALSE)
manifest<-fromJSON(file.path(ROOT,"04_forecast/02_data/multi_source_manifests",batch,"nasa_analysis.json"))
forecast<-readRDS(file.path(ROOT,"04_forecast/03_results/multi_source_mda8",batch,"nasa/mda8.rds"))
g<-forecast$grid;offset<-readRDS(file.path(ROOT,"04_forecast/03_results/multi_source_mda8",batch,"nasa/timezone.rds"))$offset
stopifnot(length(offset)==g$nx*g$ny,forecast$batch_date==batch,manifest$status=="downloaded")
epoch<-as.POSIXct(paste(batch,"00:00:00"),tz="UTC")
parseutc<-function(x)as.POSIXct(x,format="%Y-%m-%dT%H:%M:%SZ",tz="UTC")
ana_h<-as.integer(difftime(parseutc(manifest$files$utc_from),epoch,units="hours"))
first_h<-as.integer(difftime(parseutc(manifest$global_required_utc_from),epoch,units="hours"))
last_h<-as.integer(difftime(parseutc(manifest$global_required_utc_to),epoch,units="hours"))-1L
hours<-first_h:last_h;stopifnot(identical(ana_h,seq.int(first_h,8L)))
rawroot<-file.path(Sys.getenv("LOCALAPPDATA"),"Temp/OVB_atlas_raw_data")
stopifnot(dir.exists(rawroot))
paths<-file.path(rawroot,sub("^04_forecast/02_data/","",manifest$files$path))
fcpaths<-file.path(rawroot,sub("^04_forecast/02_data/","",forecast$input$files$path))
needed_fc<-seq.int(9L,last_h)
signature<-digest(list(manifest$files$sha256,forecast$input$files$sha256[needed_fc-8L],
  forecast$source_signature,rule="history_ana_to_09UTC_same_batch_backfill_full24_local17_v1"),algo="sha256")
resultfile<-file.path(OUT,"mda8.rds")
if(file.exists(resultfile)&&identical(readRDS(resultfile)$source_signature,signature)){
 cat("Existing verified NASA history reused\n");quit(status=0)
}

# 1. 按原生经纬度排序；每条小时均值按其起点归属，不对半点时间进行插值。
z<-nc_open(paths[1]);lon<-ncvar_get(z,"lon");lat<-ncvar_get(z,"lat")
lon[abs(abs(lon)-180)<1e-4]<- -180;xo<-order(lon);yo<-order(lat,decreasing=TRUE)
stopifnot(max(abs(lon[xo]-g$lon))<1e-5,max(abs(lat[yo]-g$lat))<1e-5);nc_close(z)
read_hour<-function(h){
 is_ana<-h<9L
 path<-if(is_ana)paths[match(h,ana_h)]else fcpaths[h-8L]
 z<-nc_open(path);on.exit(nc_close(z))
 stopifnot(z$var$O3$units=="mol mol-1",z$dim$lev$vals==72)
 unit<-strsplit(ncatt_get(z,"time","units")$value," since ",fixed=TRUE)[[1]]
 factor<-switch(unit[1],seconds=1,minutes=60,hours=3600,stop("Unknown NASA time units"))
 mid<-as.POSIXct(sub(" UTC$","",unit[2]),tz="UTC")+ncvar_get(z,"time")*factor
 actual_h<-as.numeric(difftime(mid,epoch,units="hours"))-.5
 stopifnot(length(actual_h)==1L,abs(actual_h-h)<1e-8)
 a<-ncvar_get(z,"O3");as.vector(a[xo,yo,drop=FALSE])*1e9*47.998/24.47
}

# 2. 保存8小时滚动窗口，逐当地日检查完整24小时和17个有效窗口。
n<-length(offset);groups<-split(which(is.finite(offset)),offset[is.finite(offset)])
rolling<-matrix(0,n,8);rolling_ok<-matrix(FALSE,n,8);sums<-numeric(n);counts<-integer(n)
values<-matrix(-Inf,n,6);available<-windows<-backfill<-matrix(0L,n,6)
set.seed(20261213)
chosen<-unique(c(vapply(groups,function(ix)ix[ceiling(length(ix)/2)],integer(1)),sample(which(is.finite(offset)),30)))
check_series<-matrix(NA_real_,length(chosen),length(hours),dimnames=list(NULL,as.character(hours)))
quality<-list()
for(j in seq_along(hours)){
 h<-hours[j];a<-read_hour(h);valid<-is.finite(a)&a>=0
 check_series[,j]<-a[chosen]
 quality[[j]]<-data.frame(utc_hour_start=format(epoch+h*3600,"%Y-%m-%dT%H:%M:%SZ",tz="UTC"),
   source=if(h<9L)"analysis"else"same_batch_forecast_backfill",invalid=sum(!valid))
 slot<-(j-1L)%%8L+1L
 sums<-sums-rolling[,slot]+ifelse(valid,a,0);counts<-counts-as.integer(rolling_ok[,slot])+as.integer(valid)
 rolling[,slot]<-ifelse(valid,a,0);rolling_ok[,slot]<-valid
 for(k in names(groups)){
  ix<-groups[[k]];off<-as.numeric(k);day<-floor((h+off)/24)
  if(day%in%(-5:0)){
   col<-day+6L;available[ix,col]<-available[ix,col]+as.integer(valid[ix])
   if(h>=9L)backfill[ix,col]<-backfill[ix,col]+as.integer(valid[ix])
  }
  end_local<-h+1+off;d<-floor((end_local-1)/24);clock<-(end_local-1)%%24+1
  if(j>=8L&&d%in%(-5:0)&&clock>=8){
   good<-ix[counts[ix]==8L];col<-d+6L
   windows[good,col]<-windows[good,col]+1L;values[good,col]<-pmax(values[good,col],sums[good]/8)
  }
 }
 if(j%%24==0||j==length(hours)){cat("NASA_HISTORY_HOURS",j,"/",length(hours),"\n");flush.console()}
}
values[available!=24L|windows!=17L|!is.finite(values)]<-NA_real_
dates<-as.character(as.Date(batch)+(-5:0));colnames(values)<-colnames(backfill)<-dates

# 3. 独立按每个当地日的24小时逐窗求均值，检查滚动和及跨日日期。
checks<-list()
for(i in seq_along(chosen))for(d in -5:0){
 h<-d*24-offset[chosen[i]]+0:23;v<-check_series[i,match(h,hours)]
 stopifnot(length(v)==24L,all(is.finite(v)))
 expected<-max(vapply(0:16,function(s)mean(v[s+1:8]),numeric(1)))
 actual<-values[chosen[i],d+6L];error<-abs(expected-actual);stopifnot(error<1e-7)
 expected_backfill<-sum(h>=9L);stopifnot(backfill[chosen[i],d+6L]==expected_backfill)
 checks[[length(checks)+1L]]<-data.frame(grid_index=chosen[i],offset=offset[chosen[i]],date=dates[d+6L],
   direct_MDA8=expected,rolling_MDA8=actual,absolute_error=error,forecast_backfill_hours=expected_backfill)
}
checks<-do.call(rbind,checks)
coverage<-lapply(seq_along(dates),function(k)list(date=dates[k],complete_cells=sum(available[,k]==24L&windows[,k]==17L),
 missing_known_timezone=sum(is.finite(offset)&!is.finite(values[,k])),minimum_backfill=min(backfill[is.finite(offset),k]),maximum_backfill=max(backfill[is.finite(offset),k])))
stopifnot(all(vapply(coverage,function(x)x$missing_known_timezone,integer(1))==0L))
result<-list(batch_date=batch,dates=dates,grid=g,values=values,available_hours=available,valid_windows=windows,
 forecast_backfill_hours=backfill,source_signature=signature,units="ug/m3",analysis_cutoff_utc=manifest$analysis_cutoff_utc,
 forecast_backfill_batch_date=batch,method="NASA analysis to 09UTC; same-batch forecast thereafter; fixed floored ZONE; full24 local-day17 windows",input=manifest)
saveRDS(result,resultfile,compress=FALSE)
write.csv(checks,file.path(OUT,"independent_hourly_checks.csv"),row.names=FALSE)
write.csv(do.call(rbind,quality),file.path(OUT,"hourly_sources.csv"),row.names=FALSE)
write_json(list(passed=TRUE,batch_date=batch,dates=as.list(dates),comparisons=nrow(checks),maximum_absolute_error=max(checks$absolute_error),
 source_signature=signature,coverage=coverage,analysis_cutoff_utc=manifest$analysis_cutoff_utc,
 historical_days_may_contain_forecast=TRUE),file.path(OUT,"validation.json"),auto_unbox=TRUE,pretty=TRUE,digits=15)
cat("NASA_HISTORY_MDA8_VERIFIED",batch,"\n")