# 人口像元×完整行政边界×模型网格 → 区域MDA8 ------------------------------------
# 初次建立权重较慢；人口、边界、模型网格不变时复用，不随每日批次重算。
# 在OVB根目录运行：Rscript --vanilla 04_forecast/01_code/atlas_runtime/03_build_regions.R 2026-12-11
Sys.setlocale("LC_CTYPE","English_United States.utf8")
Sys.setenv(OGR_GEOJSON_MAX_OBJ_SIZE="0")
ROOT<-normalizePath(".",winslash="/");WEB<-file.path(ROOT,"06_boundary_web");CODE<-file.path(ROOT,"04_forecast/01_code/atlas_runtime");PUB<-WEB
.libPaths(c(file.path(CODE,"lib/R"),.libPaths()))
suppressPackageStartupMessages({library(terra);library(sf);library(exactextractr);library(jsonlite);library(digest);library(data.table)})
setDTthreads(1);sf_use_s2(FALSE)
batch<-commandArgs(TRUE)[1];stopifnot(!is.na(as.Date(batch)))
input<-file.path(ROOT,"04_forecast/03_results/multi_source_mda8",batch)
cache<-file.path(ROOT,"04_forecast/03_results/population_admin_exact_native")
dir.create(cache,recursive=TRUE,showWarnings=FALSE)
popfile<-file.path(ROOT,"04_forecast/02_data/global_pop_2026_CN_1km_R2025A_UA_v1.tif")
pop<-rast(popfile);popsha<-digest(file=popfile,algo="sha256")
models<-c("cams","silam","nasa")
data<-setNames(lapply(models,function(m)readRDS(file.path(input,m,"mda8.rds"))),models)
grids<-lapply(data,`[[`,"grid")
catalog<-fromJSON(file.path(PUB,"gb-analysis/catalog.json"),simplifyVector=FALSE)
writej<-function(x,p){dir.create(dirname(p),recursive=TRUE,showWarnings=FALSE);write_json(x,p,auto_unbox=TRUE,na="null",digits=8)}
signature<-digest(list(popsha,lapply(data,`[[`,"source_signature"),rule="population_pixel_admin_exact_native_v1"),algo="sha256")
relative<-paste0("/forecasts/",batch,"_",substr(signature,1,12))
export<-file.path(PUB,substring(relative,2));dir.create(export,recursive=TRUE,showWarnings=FALSE)
weight_rule<-"native 30-arcsecond population; exact administrative coverage fraction; source-native regular grid; uniform population inside each population pixel; no region-centre fallback"

# 1. 将人口像元中心对应到原生网格，浮点坐标仅按名义规则网格精度规范化 ----------
# 三家0.2/0.25/0.4度格边界与30角秒像元边界按名义角度整除。
# 接缝环绕；不把180°两端人口重复计入，不把人口平均成浓度。
grid_index<-function(x,y,g){
 dx<-round(g$dx,6);dy<-round(g$dy,6)
 lon0<-round(g$lon0/dx)*dx;lat0<-round(g$lat0/dy)*dy
 col<-floor(((x-(lon0-dx/2))%%360)/dx+1e-9)%%g$nx
 row<-floor(((lat0+dy/2)-y)/dy+1e-9)
 idx<-as.integer(row*g$nx+col+1L);idx[row<0|row>=g$ny]<-NA_integer_;idx
}
for(g in grids){
 stopifnot(max(abs(g$lon-(round(g$lon0,5)+seq.int(0,g$nx-1)*round(g$dx,6))))<1e-4,
           max(abs(g$lat-(round(g$lat0,5)-seq.int(0,g$ny-1)*round(g$dy,6))))<1e-4)
}
grid_signature<-digest(list(popsha,grids,rule=weight_rule))
popcache<-file.path(cache,"native_grid_populations.rds")
if(!file.exists(popcache)||!identical(readRDS(popcache)$signature,grid_signature)){
 totals<-lapply(grids,function(g)numeric(g$nx*g$ny));source_total<-0
 readStart(pop)
 for(row in seq.int(1,nrow(pop),by=128)){
  nr<-min(128,nrow(pop)-row+1);v<-readValues(pop,row=row,nrows=nr)
  keep<-which(is.finite(v)&v>0);people<-v[keep];source_total<-source_total+sum(people)
  cells<-as.double((row-1))*ncol(pop)+keep;xy<-xyFromCell(pop,cells)
  for(m in models){
   idx<-grid_index(xy[,1],xy[,2],grids[[m]]);stopifnot(!anyNA(idx))
   sums<-rowsum(people,idx,reorder=FALSE);i<-as.integer(rownames(sums));totals[[m]][i]<-totals[[m]][i]+sums[,1]
  }
  if(row%%1024==1){cat("Population rows",row,"/",nrow(pop),"\n");flush.console()}
 }
 readStop(pop)
 validation<-list(source_population=source_total,target_population=lapply(totals,sum),relative_difference=lapply(totals,function(v)abs(sum(v)-source_total)/source_total))
 stopifnot(all(unlist(validation$relative_difference)<1e-8))
 saveRDS(list(signature=grid_signature,population=totals,validation=validation),popcache,compress=FALSE)
 writej(validation,file.path(cache,"population_conservation.json"))
}

# 2. 逐片读取网页保留的完整边界；不使用显示概览进行分析 ----------------------
parts_for<-function(meta){
 path<-file.path(ROOT,"04_forecast/02_data",substring(meta$localPath,2))
 index<-fromJSON(path,simplifyVector=FALSE)
 if(index$type=="FeatureCollection")return(list(list(direct=path)))
 stopifnot(index$type=="AtlasBoundaryParts",index$geometry_policy=="full_resolution_no_simplification")
 index$parts
}
read_part<-function(part){
 if(!is.null(part$direct))return(st_read(part$direct,quiet=TRUE))
 texts<-vapply(part$chunks,function(chunk){
  p<-file.path(ROOT,"04_forecast/02_data",substring(chunk$url,2));stopifnot(identical(digest(file=p,algo="sha256"),chunk$sha256))
  con<-gzfile(p,"rt",encoding="UTF-8");on.exit(close(con));paste(readLines(con,warn=FALSE),collapse="\n")
 },character(1))
 text<-paste0(texts,collapse="");p<-tempfile(fileext=".geojson")
 on.exit(unlink(p),add=TRUE);writeLines(enc2utf8(text),p,useBytes=TRUE)
 f<-st_read(p,quiet=TRUE);stopifnot(nrow(f)==part$feature_count);f
}

# 3. 每个区域仅提取一次1km像元，再分别汇总至三家网格 --------------------------
# 精确交叠是人口像元内的面积比例近似，不是整块浓度网格的面积权重。
make_weights<-function(f){
 stopifnot(nrow(f)==1L)
 invalid<-!st_is_valid(f)
 if(any(invalid))f<-st_make_valid(f)
 raw<-exact_extract(pop,f,include_xy=TRUE,include_cell=FALSE,progress=FALSE)[[1]]
 missing_cells<-sum(!is.finite(raw$value)&raw$coverage_fraction>0)
 use<-is.finite(raw$value)&raw$value>0&is.finite(raw$coverage_fraction)&raw$coverage_fraction>0
 d<-raw[use,,drop=FALSE];people<-d$value*d$coverage_fraction
 total<-sum(people)
 tables<-lapply(models,function(m){
  idx<-grid_index(d$x,d$y,grids[[m]])
  good<-is.finite(idx)
  if(!any(good))return(list(indices=integer(),population=numeric(),weights=numeric()))
  sums<-rowsum(people[good],idx[good],reorder=FALSE);i<-as.integer(rownames(sums));p<-sums[,1]
  stopifnot(abs(sum(p)-total)<=max(1e-6,total*1e-10))
  list(indices=i,population=p,weights=if(total>0)p/total else p)
 });names(tables)<-models
 list(id=as.character(f$shapeID[1]),name=as.character(f$shapeName[1]),population=total,
      missing_population_pixels=missing_cells,geometry_repaired=any(invalid),models=tables)
}
source_dates<-as.character(as.Date(batch)+1:3)
layer_checks<-list();world_rows<-setNames(lapply(models,function(m)list()),models)
keys<-unlist(lapply(names(catalog),function(iso)paste0(iso,"/ADM",intersect(names(catalog[[iso]]),c("0","1","2")))))
# 小国先完成，便于检查；最终所有608层均完成后才发布。
keys<-keys[order(vapply(keys,function(k){v<-strsplit(k,"/ADM",fixed=TRUE)[[1]];as.integer(catalog[[v[1]]][[v[2]]]$actualRegionCount)},integer(1)))]
for(position in seq_along(keys)){
 key<-keys[position];a<-strsplit(key,"/ADM",fixed=TRUE)[[1]];iso<-a[1];lev<-a[2];meta<-catalog[[iso]][[lev]]
 wf<-file.path(cache,iso,paste0("ADM",lev,".rds"));dir.create(dirname(wf),recursive=TRUE,showWarnings=FALSE)
 weights_signature<-digest(list(grid_signature,meta$geometrySourceSHA256,meta$localPath,rule=weight_rule))
 if(file.exists(wf)&&identical(readRDS(wf)$signature,weights_signature)){
  weights<-readRDS(wf)$regions
 }else{
  weights<-list()
  for(part in parts_for(meta)){
   f<-read_part(part)
   stopifnot("shapeID"%in%names(f),!anyDuplicated(f$shapeID))
   for(i in seq_len(nrow(f)))weights[[length(weights)+1L]]<-make_weights(f[i,])
   rm(f);gc(FALSE)
  }
  ids<-vapply(weights,`[[`,character(1),"id");stopifnot(!anyDuplicated(ids),length(ids)==as.integer(meta$actualRegionCount))
  saveRDS(list(signature=weights_signature,method=weight_rule,population_sha256=popsha,regions=weights),wf,compress=FALSE)
 }
 for(m in models){
  regions<-lapply(weights,function(r){
   w<-r$models[[m]];vals<-data[[m]]$values[w$indices,,drop=FALSE]
   good<-is.finite(vals);coverage<-if(length(w$indices))as.numeric(crossprod(w$weights,good))else rep(0,3)
   value<-rep(NA_real_,3)
   for(k in 1:3)if(r$population>0&&coverage[k]>=1-1e-10)value[k]<-sum(w$weights*vals[,k])
   list(id=r$id,name=r$name,population=r$population,grid_count=length(w$indices),
        values=as.list(value),valid_population_fraction=as.list(coverage),method="population_pixel_intersection")
  })
  dest<-file.path(export,m,iso,paste0("ADM",lev,".json"))
  writej(list(batch_date=batch,source=m,layer=key,source_signature=data[[m]]$source_signature,
              dates=as.list(source_dates),weights_signature=weights_signature,regions=regions),dest)
  if(lev=="0")world_rows[[m]]<-c(world_rows[[m]],regions)
 }
 layer_checks[[key]]<-list(regions=length(weights),population=sum(vapply(weights,`[[`,numeric(1),"population")),
  repaired_geometry_count=sum(vapply(weights,`[[`,logical(1),"geometry_repaired")))
 cat("ADMIN",position,"/",length(keys),key,"regions",length(weights),"\n");flush.console()
}

# 4. 全球ADM0沿用实际显示的shapeID；同一层独立，不推断跨层从属关系 -------------
world<-fromJSON(file.path(PUB,"gb-analysis/world.geojson"),simplifyVector=FALSE)
for(m in models){
 ids<-vapply(world_rows[[m]],`[[`,character(1),"id")
 display<-lapply(world$features,function(f){
  at<-match(f$properties$shapeID,ids)
  if(!is.na(at))return(world_rows[[m]][[at]])
  # 有概览但没有对应完整ADM0源时，保持无结果，不能拿别的区域替代。
  list(id=f$properties$shapeID,name=f$properties$name,population=NA_real_,grid_count=0,
       values=as.list(rep(NA_real_,3)),valid_population_fraction=as.list(rep(0,3)),method="no_matching_full_boundary")
 })
 writej(list(batch_date=batch,source=m,layer="world",source_signature=data[[m]]$source_signature,
             dates=as.list(source_dates),regions=display),file.path(export,m,"world.json"))
}
metadata<-list(cams=list(name="CAMS",initialization_utc=paste0(batch,"T00:00:00Z"),resolution="0.4°",unit_conversion="kg/kg × 1.184 × 10^9"),
 silam=list(name="SILAM",initialization_utc=NA_character_,resolution="0.2°",unit_conversion="native µg/m³ (EU), unchanged"),
 nasa=list(name="NASA GEOS-CF",initialization_utc=paste0(batch,"T09:00:00Z"),resolution="0.25°",unit_conversion="mol/mol × 10^9 × 47.998 / 24.47"))
for(m in models){metadata[[m]]$base_url<-paste0(relative,"/",m);metadata[[m]]$source_signature<-data[[m]]$source_signature}
release<-list(status="ready",schema_version=2,batch_date=batch,target_dates=as.list(source_dates),leads=as.list(1:3),
 sources=metadata,source_signature=signature,units="ug/m3",statistic="population_weighted_grid_local_day_MDA8",
 timezone_method="old ZONE, floor, fixed standard time; all ±180 use two-side rule; abs(latitude)>89 NA",
 day_method="24 valid hours and 17 within-day complete eight-hour windows",population_method=weight_rule,
 colour_scale=list(min=0,max=200,clamp_colours_only=TRUE,missing="light_grey"),
 created_at=format(Sys.time(),"%Y-%m-%dT%H:%M:%S%z"),health_risk_status="pending_method_revision")
writej(layer_checks,file.path(cache,paste0("layer_validation_",batch,".json")))
writej(release,file.path(export,"release.json"))
writej(list(passed=TRUE,batch_date=batch,layers=length(keys),regions=sum(vapply(layer_checks,`[[`,integer(1),"regions")),
 sources=as.list(models),complete_local_dates=as.list(source_dates),population_method=weight_rule),file.path(export,"validation.json"))
# 独立核查脚本04通过后才切换latest.json；此处仅完成候选结果。
cat("CANDIDATE_COMPLETE",batch,relative,"; awaiting independent validation\n")
