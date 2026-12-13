# OpenAQ站点：单小时缺口插值、当地日MDA8、三参考500次AF模拟 -----------------
Sys.setlocale("LC_CTYPE","English_United States.utf8")
suppressPackageStartupMessages({library(ncdf4);library(jsonlite);library(digest)})
a<-commandArgs(TRUE);batch<-a[1];bgdir<-a[2];ROOT<-normalizePath(".",winslash="/")
CODE<-file.path(ROOT,"04_forecast/01_code/atlas_runtime");WEB<-file.path(ROOT,"06_boundary_web")
OUT<-file.path(ROOT,"04_forecast/03_results/station_AF",batch)
input<-fromJSON(file.path(OUT,"station_inputs.json"),simplifyVector=FALSE);stations<-input$stations;n<-length(stations);stopifnot(n==input$n_stations,n>0)
base<-file.path(ROOT,"04_forecast/03_results/multi_source_mda8",batch)
M<-readRDS(file.path(ROOT,"03_erf/03_results/ns3_ns3_lag0_6_select/ERF3D_model.rds"))
sim<-readRDS(file.path(base,"health_risk/simulation_draws.rds"));draws<-sim$ERF_draws;choice<-sim$background_member_by_draw;stopifnot(nrow(draws)==500)
RAW<-file.path(Sys.getenv("LOCALAPPDATA"),"Temp/OVB_atlas_raw_data");epoch<-as.POSIXct(paste(batch,"00:00:00"),tz="UTC")
lon<-vapply(stations,`[[`,numeric(1),"longitude");lat<-vapply(stations,`[[`,numeric(1),"latitude")
obs<-matrix(NA_real_,n,6);background<-matrix(NA_real_,n,14);checks<-list();maps<-list()
G<-function(x)as.numeric(vapply(1:3,function(k)approx(M$x_grid,M$G_grid[,k],xout=pmin(pmax(x,0),300),rule=2)$y,numeric(1)))
refZ<-function(x)as.numeric(kronecker(G(x),colSums(M$C)))
fixed_refs<-c(fixed70=70,fixed100=100)
eta_refs<-lapply(fixed_refs,function(x)as.numeric(draws%*%refZ(x)))
summaryAF<-function(eta){v<- -100*expm1(-eta);stopifnot(all(is.finite(v)));list(mean=mean(v),lower=unname(quantile(v,.025)),upper=unname(quantile(v,.975)))}
for(i in 1:n){
 s<-stations[[i]];factor<-if(s$original_unit=="ppm")1e3*47.998/24.47 else if(s$original_unit=="ppb")47.998/24.47 else if(s$original_unit%in%c("µg/m³","ug/m3"))1 else stop("Unknown station unit")
 for(k in 1:6){
  day<-input$history_local_dates[[k]];rows<-Filter(function(r)substr(r$local_from,1,10)==day,s$hourly)
  hour<-vapply(rows,function(r)as.integer(substr(r$local_from,12,13)),integer(1));v<-vapply(rows,`[[`,numeric(1),"value")*factor
  stopifnot(length(v)==24,identical(sort(hour),0:23),all(is.finite(v)&v>=0))
  v<-v[order(hour)];obs[i,k]<-max(vapply(0:16,function(j)mean(v[j+1:8]),numeric(1)))
 }
 stations[[i]]$history_mda8<-as.list(obs[i,]);stations[[i]]$hourly<-NULL
 stations[[i]]$forecasts<-list();stations[[i]]$observed_hours_per_day<-s$observed_hours_per_day;stations[[i]]$imputed_hours_per_day<-s$imputed_hours_per_day;stations[[i]]$flagged_hours<-0L
}
# 按站点所在的0.75°原始背景格取12月值，不做人口加权、不平滑插值。
for(j in 1:14){
 e<-new.env();load(file.path(bgdir,sim$members$file[j]),e);stopifnot(e$background_metadata$scenario=="hist-nat")
 gx<-(floor(((lon+.375)%%360)/.75)%%480)*.75;gy<-90-floor((90+.375-lat)/.75)*.75
 key<-function(x,y)paste(round(x%%360,5),round(y,5),sep="_")
 at<-match(key(gx,gy),key(e$obs_coords$lon,e$obs_coords$lat));stopifnot(!anyNA(at))
 background[,j]<-e$final_attributed_O3[at,12];rm(e)
}
stopifnot(all(is.finite(background)&background>=0))
read_times<-function(z){u<-strsplit(ncatt_get(z,"time","units")$value," since ",fixed=TRUE)[[1]];as.POSIXct(sub(" UTC$","",u[2]),tz="UTC")+ncvar_get(z,"time")*switch(u[1],seconds=1,minutes=60,hours=3600)}
for(model in c("cams","silam","nasa")){
 d<-readRDS(file.path(base,model,"mda8.rds"));g<-d$grid;dx<-round(g$dx,6);dy<-round(g$dy,6)
 x0<-round(g$lon0/dx)*dx;y0<-round(g$lat0/dy)*dy
 col<-as.integer(floor(((lon-(x0-dx/2))%%360)/dx+1e-9)%%g$nx+1L)
 row<-as.integer(floor((y0+dy/2-lat)/dy+1e-9)+1L);stopifnot(all(row>=1L&row<=g$ny))
 series<-matrix(NA_real_,n,129,dimnames=list(NULL,as.character(0:128)))
 paths<-file.path(RAW,sub("^04_forecast/02_data/","",d$input$files$path))
 if(model=="cams"){
  source(file.path(CODE,"grib_native.R"),encoding="UTF-8");raw<-ovb_grib_values(paths[1])
  native<-readRDS(file.path(ROOT,"04_forecast/03_results/population_admin_0p4/population_grid_2026.rds"));native<-native[order(native$api_index),]
  native$lon[abs(abs(native$lon)-180)<1e-4]<- -180
  key<-function(x,y)paste(round(x,5),round(y,5),sep="_")
  index<-match(key(g$lon[col],g$lat[row]),key(native$lon,native$lat));stopifnot(!anyNA(index))
  for(h in 0:119)series[,h+1L]<-raw[index,h%/%3+1]*1.184e9
  rm(raw,native)
 }else{
  z<-nc_open(paths[1]);x<-ncvar_get(z,"lon");y<-ncvar_get(z,"lat");x[abs(abs(x)-180)<1e-4]<- -180;nc_close(z)
  ix<-vapply(g$lon[col],function(v)which.min(abs(x-v)),integer(1));iy<-vapply(g$lat[row],function(v)which.min(abs(y-v)),integer(1))
  for(p in paths){
   z<-nc_open(p);times<-read_times(z);starts<-as.numeric(difftime(times,epoch,units="hours"))-if(model=="silam")1 else .5
   stopifnot(all(abs(starts-round(starts))<1e-7))
   for(k in seq_along(starts)){
    h<-as.integer(round(starts[k]));v<-if(model=="silam")ncvar_get(z,"O3",start=c(1,1,k),count=c(-1,-1,1))else ncvar_get(z,"O3")
    v<-v[cbind(ix,iy)];if(model=="nasa")v<-v*1e9*47.998/24.47
    series[,h+1L]<-v
   }
   nc_close(z)
  }
 }
 for(i in 1:n){
  s<-stations[[i]];future<-numeric(3);utc_starts<-numeric(3)
  for(lead in 1:3){
   day<-as.character(as.Date(batch)+lead);start<-as.POSIXct(paste(day,"00:00:00"),tz=s$timezone)
   utc_h<-as.numeric(difftime(start,epoch,units="hours"));stopifnot(abs(utc_h-(24*lead-s$offset_hours))<1e-7)
   h<-utc_h+0:23;v<-series[i,as.character(h)];stopifnot(length(v)==24,all(is.finite(v)&v>=0))
   future[lead]<-max(vapply(0:16,function(j)mean(v[j+1:8]),numeric(1)));utc_starts[lead]<-utc_h
  }
  xall<-c(obs[i,],future);af<-setNames(lapply(c(names(fixed_refs),"histnat"),function(x)list(mean=numeric(3),lower=numeric(3),upper=numeric(3))),c(names(fixed_refs),"histnat"))
  Zbg<-t(vapply(background[i,],refZ,numeric(9)));eta_bg<-rowSums(Zbg[choice,,drop=FALSE]*draws)
  for(lead in 1:3){
   xx<-xall[6L+lead-0:6];Z<-Reduce(`+`,lapply(0:6,function(l)as.numeric(kronecker(G(xx[l+1]),M$C[l+1,]))))
   eta<-as.numeric(draws%*%Z)
   diffs<-c(lapply(eta_refs,function(ref)eta-ref),list(histnat=eta-eta_bg))
   for(ref in names(diffs)){
    summary<-summaryAF(diffs[[ref]])
    for(k in names(summary))af[[ref]][[k]][lead]<-summary[[k]]
    for(sim_index in c(1L,250L,500L)){
     W<-matrix(draws[sim_index,],3,byrow=TRUE)%*%t(M$C);exact<-0
     rv<-if(ref=="histnat")background[i,choice[sim_index]] else fixed_refs[[ref]]
     for(l in 0:6)exact<-exact+sum((G(xx[l+1])-G(rv))*W[,l+1])
     err<-abs(exact-diffs[[ref]][sim_index]);stopifnot(err<1e-10)
     checks[[length(checks)+1L]]<-data.frame(station=s$id,source=model,lead=lead,reference=ref,simulation=sim_index,error=err)
    }
   }
  }
  stations[[i]]$forecasts[[model]]<-list(mda8=as.list(future),af=lapply(af,function(ref)lapply(ref,as.list)),grid=list(longitude=g$lon[col[i]],latitude=g$lat[row[i]],resolution_degrees=dx),local_hours=as.list(rep(24L,3)),local_windows=as.list(rep(17L,3)))
  stations[[i]]$natural_background_mean<-mean(background[i,]);stations[[i]]$background_grid<-list(longitude=((gx[i]+180)%%360)-180,latitude=gy[i])
 }
 maps[[model]]<-list(signature=d$source_signature)
 cat("STATION_FORECAST_AF_COMPLETE",model,n,"stations\n");flush.console()
}
checks<-do.call(rbind,checks);write.csv(checks,file.path(OUT,"independent_station_AF_checks.csv"),row.names=FALSE)
signature<-digest(list(input$sqlite_sha256,obs,background,lapply(maps,`[[`,"signature"),draws,choice,rule="OpenAQ_local_min20_gap1_linear_observed_neighbours_refs70_100_histnat_v2"),algo="sha256")
result<-list(status="ready",batch_date=batch,station_signature=signature,n_stations=n,history_dates=input$history_local_dates,target_dates=as.list(as.character(as.Date(batch)+1:3)),
 history_source="OpenAQ fixed-station observations with isolated-hour linear interpolation",selection=input$selection,imputation=input$imputation,imputed_hours=input$imputed_hours,timezone_method="OpenAQ station local timezone; original UTC intervals checked; forecast hourly intervals converted to the same station timezone",statistic="local-day MDA8, 24 valid hours and 17 complete windows",unit_conversion="ppm *1000*47.998/24.47; native ug/m3 unchanged",n_simulations=500,references=as.list(c("histnat","fixed70","fixed100")),background_members=as.list(sim$members$file),
 negative_AF_retained=TRUE,no_population_weighting=TRUE,forecast_bias_correction_applied=FALSE,stations=stations)
validation<-list(passed=TRUE,batch_date=batch,n_stations=n,history_days=6,expected_hours_per_station=144,imputed_hours=input$imputed_hours,flagged_hours=0,n_simulations=500,independent_AF_checks=nrow(checks),maximum_logRR_error=max(checks$error),station_signature=signature)
write_json(result,file.path(OUT,"station_results.json"),auto_unbox=TRUE,na="null",digits=10)
write_json(validation,file.path(OUT,"validation.json"),auto_unbox=TRUE,pretty=TRUE)
saveRDS(list(observed_MDA8=obs,background=background,station_results=result),file.path(OUT,"station_results.rds"))
dir.create(file.path(WEB,"stations"),showWarnings=FALSE)
stopifnot(file.copy(file.path(OUT,"station_results.json"),file.path(WEB,"stations",paste0(batch,".json")),overwrite=TRUE))
write_json(validation,file.path(WEB,"stations/validation.json"),auto_unbox=TRUE,pretty=TRUE)
cat("STATION_AF_VERIFIED",n,"\n")