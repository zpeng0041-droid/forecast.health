# 同批次五天预报 → 三个完整当地日MDA8 ------------------------------------------
# 在OVB根目录运行：Rscript --vanilla 04_forecast/01_code/atlas_runtime/02_build_mda8.R 2026-12-11
# 采用固定ZONE；不拼接其他批次，不填缺时。原生网格与原始小时文件均保留。
Sys.setlocale("LC_CTYPE", "English_United States.utf8")
suppressPackageStartupMessages({library(ncdf4);library(terra);library(sf);library(jsonlite);library(digest)})
ROOT <- normalizePath(".", winslash="/")
WEB <- file.path(ROOT,"06_boundary_web"); CODE <- file.path(ROOT,"04_forecast/01_code/atlas_runtime")
batch <- commandArgs(TRUE)[1]
stopifnot(!is.na(as.Date(batch)))
OUT <- file.path(ROOT,"04_forecast/03_results/multi_source_mda8",batch)
dir.create(OUT,recursive=TRUE,showWarnings=FALSE)
RAW_READ <- file.path(ROOT,"04_forecast/02_data")
if(.Platform$OS.type=="windows"){
 alias<-file.path(Sys.getenv("LOCALAPPDATA"),"Temp/OVB_atlas_raw_data")
 if(!dir.exists(alias))stopifnot(isTRUE(Sys.junction(RAW_READ,alias)))
 stopifnot(identical(tolower(normalizePath(alias,winslash="/")),tolower(normalizePath(RAW_READ,winslash="/"))))
 RAW_READ<-alias
}
TZFILE <- file.path(ROOT,"02_exposure/02_data/027-全球时区矢量数据/World_Time_Zones.shp")
tz <- vect(TZFILE);tz <- project(tz,"EPSG:4326");tz$zone_index <- seq_len(nrow(tz))
tzsf <- st_as_sf(tz);sf_use_s2(FALSE)
writej <- function(x,p)write_json(x,p,auto_unbox=TRUE,na="null",digits=15,pretty=TRUE)
epoch <- as.POSIXct(paste(batch,"00:00:00"),tz="UTC")
read_nc_time <- function(z){
 u<-ncatt_get(z,"time","units")$value
 origin<-sub("^(seconds|minutes|hours) since ","",u)
 origin<-sub(" UTC$","",origin)
 factor<-if(startsWith(u,"seconds"))1 else if(startsWith(u,"minutes"))60 else if(startsWith(u,"hours"))3600 else stop("Unknown time unit")
 as.POSIXct(origin,tz="UTC")+ncvar_get(z,"time")*factor
}

# 1. 按各模型原生中心建立时区对应；所有180°端点强制执行两侧规则 ---------------
zones_for <- function(lon,lat,folder){
 signature<-digest(list(lon,lat,shp=digest(file=TZFILE),rule="all_dateline_floor_v2_lat89"))
 cache<-file.path(folder,"timezone.rds")
 if(file.exists(cache)){a<-readRDS(cache);if(identical(a$signature,signature))return(a$offset)}
 nx<-length(lon);ny<-length(lat);dx<-abs(lon[2]-lon[1]);dy<-abs(lat[2]-lat[1])
 grid<-expand.grid(lon=lon,lat=lat)
 template<-rast(ncols=nx,nrows=ny,xmin=min(lon)-dx/2,xmax=max(lon)+dx/2,
                ymin=min(lat)-dy/2,ymax=max(lat)+dy/2,crs="EPSG:4326")
 zr<-rasterize(tz,template,field="zone_index",touches=FALSE,background=NA)
 ids<-values(zr,mat=FALSE)[cellFromXY(zr,as.matrix(grid))]
 raw<-as.numeric(tz$ZONE)[as.integer(ids)]
 endpoint<-which(abs(abs(grid$lon)-180)<1e-4 & abs(grid$lat)<=89)
 audit<-data.frame()
 if(length(endpoint)){
  pts<-data.frame(lon=rep(c(-179.9999,179.9999),each=length(endpoint)),lat=rep(grid$lat[endpoint],2))
  hits<-st_intersects(st_as_sf(pts,coords=c("lon","lat"),crs=4326),tzsf)
  getzone<-function(i){v<-unique(tzsf$ZONE[hits[[i]]]);v<-v[is.finite(v)];if(length(v)==1L)as.numeric(v)else NA_real_}
  zz<-vapply(seq_along(hits),getzone,numeric(1));n<-length(endpoint)
  minus<-zz[seq_len(n)];plus<-zz[n+seq_len(n)]
  chosen<-ifelse(is.finite(minus)&is.finite(plus),minus,NA_real_)
  audit<-data.frame(index=endpoint,lon=grid$lon[endpoint],lat=grid$lat[endpoint],ZONE_before=raw[endpoint],minus=minus,plus=plus,chosen=chosen)
  raw[endpoint]<-chosen
 }
 raw[abs(grid$lat)>89]<-NA_real_
 offset<-floor(raw)
 stopifnot(all(abs(offset[is.finite(offset)])<=14))
 saveRDS(list(signature=signature,offset=offset,raw_ZONE=raw,audit=audit),cache)
 write.csv(audit,file.path(folder,"dateline_check.csv"),row.names=FALSE,na="")
 writej(list(method="World_Time_Zones numeric ZONE; floor; fixed standard time; no DST",unmatched=sum(!is.finite(offset)),
   polar_NA=sum(abs(grid$lat)>89),dateline_points=length(endpoint)),file.path(folder,"timezone_validation.json"))
 offset
}

# 2. 分别读取小时数据；统一返回按经度升序、纬度降序排列的一个小时向量 -----------
for(model in c("cams","silam","nasa")){
 folder<-file.path(OUT,model);dir.create(folder,recursive=TRUE,showWarnings=FALSE)
 manifest<-fromJSON(file.path(ROOT,"04_forecast/02_data/multi_source_manifests",batch,paste0(model,".json")))
 stopifnot(manifest$status=="downloaded",manifest$batch_date==batch)
 paths<-file.path(RAW_READ,sub("^04_forecast/02_data/","",manifest$files$path))
 source_signature<-digest(list(raw=manifest$files$sha256,rule="same_run_local17_full24_v2",timezone=digest(file=TZFILE),
   CAMS=1.184e9,NASA=1e9*47.998/24.47,SILAM="native ug/m3 EU unchanged"))
 resultfile<-file.path(folder,"mda8.rds")
 if(file.exists(resultfile)&&identical(readRDS(resultfile)$source_signature,source_signature)){
  cat(model,"existing verified computation reused\n");next
 }
 cat(model,"reading source metadata\n");flush.console()
 if(model=="cams"){
  source(file.path(CODE,"grib_native.R"),encoding="UTF-8")
  g<-readRDS(file.path(ROOT,"04_forecast/03_results/population_admin_0p4/population_grid_2026.rds"))
  g<-g[order(g$api_index),];native_lon<-g$lon[seq_len(900)];native_lon[abs(abs(native_lon)-180)<1e-4]<- -180
  native_lat<-unique(g$lat);xo<-order(native_lon);yo<-order(native_lat,decreasing=TRUE)
  lon<-native_lon[xo];lat<-native_lat[yo];raw<-ovb_grib_values(paths[1]);stopifnot(ncol(raw)==41,nrow(raw)==900*361)
  grib_order<-as.vector(matrix(seq_len(nrow(raw)),900,361)[xo,yo])
  hours<-0:119
  get_hour<-function(h)as.numeric(raw[grib_order,h%/%3+1])*1.184e9
  init_utc<-paste0(batch,"T00:00:00Z")
 }else{
  nc<-nc_open(paths[1]);native_lon<-ncvar_get(nc,"lon");native_lat<-ncvar_get(nc,"lat")
  native_lon[abs(abs(native_lon)-180)<1e-4]<- -180
  xo<-order(native_lon);yo<-order(native_lat,decreasing=TRUE)
  lon<-native_lon[xo];lat<-native_lat[yo]
  if(model=="silam"){
   stopifnot(grepl("ug/m3",nc$var$O3$units,fixed=TRUE));nc_close(nc)
   time_list<-lapply(paths,function(p){z<-nc_open(p);t<-read_nc_time(z);nc_close(z);t})
   starts<-unlist(lapply(time_list,function(t)as.numeric(difftime(t,epoch,units="hours"))-1))
   stopifnot(length(starts)==120,all(abs(starts-0:119)<1e-7))
   hours<-0:119;open_day<- -1L;nc<-NULL
   get_hour<-function(h){
    day<-h%/%24
    if(day!=open_day){if(!is.null(nc))nc_close(nc);nc<<-nc_open(paths[day+1]);open_day<<-day}
    a<-ncvar_get(nc,"O3",start=c(1,1,h%%24+1),count=c(-1,-1,1));as.vector(a[xo,yo,drop=FALSE])
   }
   init_utc<-NA_character_
  }else{
   stopifnot(nc$var$O3$units=="mol mol-1",nc$dim$lev$vals==72);nc_close(nc)
   mids<-vapply(paths,function(p){z<-nc_open(p);t<-as.numeric(difftime(read_nc_time(z),epoch,units="hours"));nc_close(z);t},numeric(1))
   ord<-order(mids);paths<-paths[ord];mids<-mids[ord]
   stopifnot(length(mids)==120,all(abs(mids-(9:128+.5))<1e-7))
   hours<-9:128
   get_hour<-function(h){z<-nc_open(paths[h-8]);a<-ncvar_get(z,"O3");nc_close(z);as.vector(a[xo,yo,drop=FALSE])*1e9*47.998/24.47}
   init_utc<-paste0(batch,"T09:00:00Z")
  }
 }
 stopifnot(!anyDuplicated(lon),all(diff(lon)>0),all(diff(lat)<0))
 grid<-list(nx=length(lon),ny=length(lat),lon=lon,lat=lat,dx=median(diff(lon)),dy=abs(median(diff(lat))),
            lon0=lon[1],lat0=lat[1],order="latitude-descending,longitude-ascending")
 offset<-zones_for(lon,lat,folder);n<-length(offset)
 groups<-split(which(is.finite(offset)),offset[is.finite(offset)])

# 3. 八小时滚动和：仅保存8列，不把全部120小时塞进内存 --------------------------
 rolling<-matrix(0,n,8);rolling_ok<-matrix(FALSE,n,8);sums<-numeric(n);counts<-integer(n)
 values<-matrix(-Inf,n,3);available<-windows<-matrix(0L,n,3)
 hourly_checks<-list()
 for(j in seq_along(hours)){
  h<-hours[j];a<-get_hour(h);stopifnot(length(a)==n)
  valid<-is.finite(a)&a>=0
  hourly_checks[[j]]<-data.frame(utc_hour_start=h,finite=sum(is.finite(a)),negative=sum(a<0,na.rm=TRUE),min=if(any(valid))min(a[valid])else NA_real_,max=if(any(valid))max(a[valid])else NA_real_)
  slot<-(j-1)%%8+1
  sums<-sums-rolling[,slot]+ifelse(valid,a,0)
  counts<-counts-as.integer(rolling_ok[,slot])+as.integer(valid)
  rolling[,slot]<-ifelse(valid,a,0);rolling_ok[,slot]<-valid
  for(k in names(groups)){
   ix<-groups[[k]];off<-as.numeric(k);d<-floor((h+off)/24)
   if(d%in%1:3)available[ix,d]<-available[ix,d]+as.integer(valid[ix])
   end_local<-h+1+off;day<-floor((end_local-1)/24);clock<-(end_local-1)%%24+1
   if(j>=8&&day%in%1:3&&clock>=8){
    good<-ix[counts[ix]==8L];windows[good,day]<-windows[good,day]+1L
    values[good,day]<-pmax(values[good,day],sums[good]/8)
   }
  }
  if(j%%24==0){cat(model,"hours checked",j,"/",length(hours),"\n");flush.console()}
 }
 if(model=="silam"&&!is.null(nc))nc_close(nc)
 values[available!=24L|windows!=17L|!is.finite(values)]<-NA_real_
 coverage<-lapply(1:3,function(k)list(lead=k,target_date=as.character(as.Date(batch)+k),
  full_day_cells=sum(available[,k]==24L&windows[,k]==17L),timezone_NA=sum(!is.finite(offset)),
  incomplete_known_timezone=sum(is.finite(offset)&(available[,k]!=24L|windows[,k]!=17L))))
 stopifnot(all(vapply(coverage,function(x)x$incomplete_known_timezone,integer(1))==0L))
 result<-list(model=model,batch_date=batch,initialization_utc=init_utc,source_signature=source_signature,grid=grid,
  values=values,available_hours=available,valid_windows=windows,units="ug/m3",leads=coverage,
  method="same run; fixed floored ZONE; 24 valid local hours; 17 complete within-day 8-hour windows",input=manifest,
  unit_conversion=switch(model,cams="kg/kg * 1.184e9",nasa="mol/mol * 1e9 * 47.998 / 24.47",silam="native ug/m3 (EU), unchanged"))
 saveRDS(result,resultfile,compress=FALSE)
 write.csv(do.call(rbind,hourly_checks),file.path(folder,"hourly_quality.csv"),row.names=FALSE)
 writej(list(passed=TRUE,batch_date=batch,source=model,source_signature=source_signature,leads=coverage,
  units=result$unit_conversion,forecast_hours=list(first=min(hours),last_end=max(hours)+1)),file.path(folder,"validation.json"))
 cat(model,"MDA8 complete; three full local days\n");flush.console()
 rm(values,rolling,rolling_ok);if(exists("raw",inherits=FALSE))rm(raw);gc()
}
