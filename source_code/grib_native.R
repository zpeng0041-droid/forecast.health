# R interface to the standalone ECMWF ecCodes C library. No Python interpreter.
# The small compiled bridge only transfers a raw GRIB message to ecCodes.
# All scientific calculations remain in R. Cached Windows bridge is supplied.
ovb_eccodes_init <- function() {
  if(is.loaded("ovb_grib_decode"))return(invisible(NULL))
  library(Rcpp)
  native<-file.path(CODE,"lib/native")
  for(name in c("z","aec","openjp2","eccodes_memfs","libpng16","eccodes"))
    if(!name%in%names(getLoadedDLLs()))dyn.load(file.path(native,paste0(name,".dll")))
  bridge<-file.path(native,paste0("ovb_grib_R",R.version$major,".",strsplit(R.version$minor,".",fixed=TRUE)[[1]][1],"_",R.version$arch,".dll"))
  if(file.exists(bridge)) {dyn.load(bridge);return(invisible(NULL))}
  if(.Platform$OS.type!="windows")stop("This bundled native GRIB bridge is for Windows; configure an ecCodes-enabled R GRIB package on this platform.")
  # Rtools is needed only when rebuilding the bridge, never for ordinary runs.
  toolchains<-c("C:/rtools45","C:/rtools44")
  toolchain<-toolchains[dir.exists(toolchains)][1]
  code<-'
#include <Rcpp.h>
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
typedef void* (*new_message_fn)(void*, const void*, size_t);
typedef int (*get_size_fn)(const void*, const char*, size_t*);
typedef int (*get_array_fn)(const void*, const char*, double*, size_t*);
typedef int (*delete_fn)(void*);
struct MessageGuard { void* h; delete_fn del; ~MessageGuard(){ if(h) del(h); } };
RcppExport SEXP ovb_grib_decode(SEXP message, SEXP library_path) {
  BEGIN_RCPP
  static HMODULE module=NULL;
  if(!module) {
    std::string path=Rcpp::as<std::string>(library_path);
    int n=MultiByteToWideChar(CP_UTF8,0,path.c_str(),-1,NULL,0);
    std::vector<wchar_t> wide(n);
    MultiByteToWideChar(CP_UTF8,0,path.c_str(),-1,wide.data(),n);
    module=GetModuleHandleW(L"eccodes.dll");
    if(!module)module=LoadLibraryExW(wide.data(),NULL,LOAD_WITH_ALTERED_SEARCH_PATH);
    if(!module)Rcpp::stop("Cannot load native ecCodes DLL (Windows error %d)",(int)GetLastError());
  }
  new_message_fn create=(new_message_fn)GetProcAddress(module,"codes_handle_new_from_message_copy");
  get_size_fn sizefn=(get_size_fn)GetProcAddress(module,"codes_get_size");
  get_array_fn arrayfn=(get_array_fn)GetProcAddress(module,"codes_get_double_array");
  delete_fn del=(delete_fn)GetProcAddress(module,"codes_handle_delete");
  if(!create||!sizefn||!arrayfn||!del)Rcpp::stop("Missing ecCodes native symbols");
  Rcpp::RawVector raw(message);
  MessageGuard guard{create(NULL,raw.begin(),raw.size()),del};
  if(!guard.h)Rcpp::stop("Invalid GRIB message");
  size_t count=0;
  if(sizefn(guard.h,"values",&count)!=0)Rcpp::stop("Cannot get GRIB value count");
  Rcpp::NumericVector out(count);
  int err=arrayfn(guard.h,"values",out.begin(),&count);
  if(err)Rcpp::stop("ecCodes decoding failed: %d",err);
  return out;
  END_RCPP
}
// [[Rcpp::export]]
int ovb_bridge_version(){return 1;}
'
  if(is.na(toolchain))stop("Rtools is needed to rebuild the native R bridge.")
  sourcefile<-tempfile(fileext=".cpp");outputfile<-tempfile(fileext=".dll")
  writeLines(code,sourcefile);on.exit(unlink(c(sourcefile,outputfile)),add=TRUE)
  compiler_exe<-file.path(toolchain,"x86_64-w64-mingw32.static.posix/bin/g++.exe")
  args<-c(paste0("-B",file.path(toolchain,"x86_64-w64-mingw32.static.posix/bin/")),"-std=gnu++17","-shared","-O2","-static-libgcc","-static-libstdc++",
    paste0("-I",shQuote(file.path(R.home(),"include"))),paste0("-I",shQuote(system.file("include",package="Rcpp"))),
    shQuote(sourcefile),paste0("-L",shQuote(file.path(R.home(),"bin/x64"))),"-lR","-o",shQuote(outputfile))
  status<-system2(compiler_exe,args)
  stopifnot(status==0L,file.exists(outputfile),file.copy(outputfile,bridge,overwrite=TRUE))
  dyn.load(bridge);stopifnot(is.loaded("ovb_grib_decode"));invisible(NULL)
}
ovb_grib_values <- function(path) {
  ovb_eccodes_init()
  lib<-file.path(CODE,"lib/native/eccodes.dll")
  if(!file.exists(lib))stop("Standalone ecCodes DLL missing; see docs/SETUP.md")
  con<-file(path,"rb");on.exit(close(con));layers<-list()
  repeat {
    head<-readBin(con,"raw",16);if(!length(head))break
    stopifnot(length(head)==16,rawToChar(head[1:4])=="GRIB",as.integer(head[8])==2)
    len<-sum(as.numeric(head[9:16])*256^(7:0));stopifnot(is.finite(len),len>=20,len<=file.info(path)$size)
    body<-readBin(con,"raw",len-16);stopifnot(length(body)==len-16,rawToChar(tail(body,4))=="7777")
    layers[[length(layers)+1]]<-.Call("ovb_grib_decode",c(head,body),enc2utf8(normalizePath(lib,winslash="/")))
  }
  do.call(cbind,layers)
}
