"use strict";
(() => {
 const url="https://bazvxqrhyerqvpkdsutk.supabase.co/rest/v1/rpc/";
 const key="sb_publishable_LNIm22OhVtzCCL3f-FtCCQ_WVEzdyUP";
 const $=id=>document.getElementById(id);
 let token=null,epoch=0,objectURL=null,busy=false,controller=null;
 const pantalla=$("pantalla"),visor=$("visor");
 function syncFullscreen(){
  const supported=document.fullscreenEnabled===true&&typeof visor.requestFullscreen==="function"&&typeof document.exitFullscreen==="function";
  pantalla.hidden=visor.hidden||!supported;
  const active=document.fullscreenElement===visor;
  pantalla.setAttribute("aria-pressed",String(active));
  const label=active?"Salir de pantalla completa":"Pantalla completa";
  pantalla.setAttribute("aria-label",label);pantalla.title=label;
 }
 pantalla.addEventListener("click",async event=>{
  event.stopPropagation();
  if(pantalla.hidden||visor.hidden)return;
  try{
   if(document.fullscreenElement===visor)await document.exitFullscreen();
   else await visor.requestFullscreen();
   const frame=$("marco").querySelector("iframe");
   if(frame&&!visor.hidden){frame.focus({preventScroll:true});try{frame.contentWindow?.focus();}catch{}}
  }catch{ /* Browser declined fullscreen; never imply success. */ }
  finally{syncFullscreen();}
 });
 document.addEventListener("fullscreenchange",syncFullscreen);
 document.addEventListener("fullscreenerror",syncFullscreen);
 class AccessError extends Error{
  constructor(message,retryable=false){super(message);this.retryable=retryable;}
 }
 function waitRetry(ms,signal){
  return new Promise((resolve,reject)=>{
   if(signal?.aborted){reject(new DOMException("Cancelado","AbortError"));return;}
   const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener("abort",abort);};
   const abort=()=>{cleanup();reject(new DOMException("Cancelado","AbortError"));};
   const timer=setTimeout(()=>{cleanup();resolve();},ms);
   signal?.addEventListener("abort",abort,{once:true});
  });
 }
 async function rpc(method,args,signal,timeout=90000){
  const request=new AbortController();
  const abort=()=>request.abort();
  if(signal?.aborted)abort();else signal?.addEventListener("abort",abort,{once:true});
  const timer=setTimeout(abort,timeout);
  try{
   const r=await fetch(url+method,{method:"POST",headers:{apikey:key,"Content-Type":"application/json"},body:JSON.stringify(args),cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer",signal:request.signal});
   if(!r.ok)throw new AccessError("El servidor respondió con un error ("+r.status+").",r.status===408||r.status>=500);
   try{return await r.json();}catch(e){if(request.signal.aborted)throw e;throw new AccessError("La respuesta del servidor llegó incompleta.",true);}
  }catch(e){
   if(signal?.aborted)throw new DOMException("Cancelado","AbortError");
   if(e instanceof AccessError)throw e;
   throw new AccessError("La conexión con el servidor se interrumpió.",true);
  }finally{clearTimeout(timer);signal?.removeEventListener("abort",abort);}
 }
 async function retryRpc(method,args,signal,timeout,retries,onRetry){
  for(let attempt=0;;attempt++){
   try{return await rpc(method,args,signal,timeout);}
   catch(e){
    if(signal.aborted||!e.retryable||attempt>=retries)throw e;
    onRetry?.(attempt+1);
    await waitRetry(800*(attempt+1),signal);
   }
  }
 }
 async function revoke(t){if(t)try{await rpc("otero_deck_revoke",{p_token:t},null,10000);}catch{}}
 function close(){
  epoch++;busy=false;controller?.abort();controller=null;$("cancelar").hidden=true;const t=token;token=null;void revoke(t);
  $("marco").replaceChildren();if(objectURL){URL.revokeObjectURL(objectURL);objectURL=null;}
  $("visor").hidden=true;syncFullscreen();$("entrada").hidden=false;$("pin").value="";$("abrir").disabled=false;$("estado").textContent="Ingresá el PIN autorizado.";
  if(document.fullscreenElement)void document.exitFullscreen().catch(()=>{});
 }
 $("form").onsubmit=async event=>{
  event.preventDefault();if(busy)return;
  let pin=$("pin").value;$("pin").value="";
  if(!/^[0-9]{4}$/.test(pin))return;
  busy=true;const run=++epoch,ctl=new AbortController();controller=ctl;$("cancelar").hidden=false;$("abrir").disabled=true;$("estado").textContent="Verificando acceso…";
  let localToken=null,stage="acceso";
  try{
   const grant=await retryRpc("otero_deck_unlock",{p_pin:pin},ctl.signal,60000,1,()=>{$("estado").textContent="Conexión lenta. Reintentando acceso…";});pin="";
   if(grant?.ok===true&&typeof grant.token==="string"&&/^[0-9a-f]{64}$/.test(grant.token))localToken=grant.token;
   if(run!==epoch)return;
   if(!grant?.ok){$("estado").textContent=grant?.limitado?"Demasiados intentos. Intentá más tarde.":"PIN incorrecto o presentación no disponible.";return;}
   if(!localToken||!Number.isSafeInteger(grant.cantidad)||grant.cantidad<1||grant.cantidad>2000||!/^[0-9a-f]{64}$/.test(grant.sha256))throw Error();
   token=localToken;stage="descarga";
   const parts=new Array(grant.cantidad);
   let next=1,done=0;
   async function worker(){
    while(next<=grant.cantidad && run===epoch && !ctl.signal.aborted){
     const i=next,count=Math.min(12,grant.cantidad-i+1);next+=count;
     const batch=await retryRpc("otero_deck_batch",{p_token:localToken,p_desde:i,p_cantidad:count},ctl.signal,90000,2,()=>{$("estado").textContent="Recuperando conexión… "+Math.floor(100*done/grant.cantidad)+" %";});
     if(run!==epoch||ctl.signal.aborted)return;
     if(!batch?.ok||!Array.isArray(batch.partes)||batch.partes.length!==count)throw Error();
     for(let j=0;j<count;j++){const part=batch.partes[j];if(!part||part.posicion!==i+j||typeof part.contenido!=="string"||part.contenido.length<1||part.contenido.length>200000)throw Error();parts[i+j-1]=part.contenido;}done+=count;$("estado").textContent="Cargando presentación… "+Math.floor(100*done/grant.cantidad)+" %";
    }
   }
   try{await Promise.all(Array.from({length:Math.min(3,Math.ceil(grant.cantidad/12))},worker));}
   catch(e){ctl.abort();throw e;}
   if(run!==epoch||ctl.signal.aborted||done!==grant.cantidad)return;
   stage="integridad";$("estado").textContent="Verificando presentación…";
   if(!globalThis.crypto?.subtle)throw new AccessError("El navegador no permite verificar la integridad. Abrí el enlace en Chrome o Edge actualizado.");
   const html=parts.join("");parts.length=0;
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(html))),x=>x.toString(16).padStart(2,"0")).join("");
   if(run!==epoch)return;
   if(hash!==grant.sha256||!/^\s*<!doctype html>/i.test(html)||!/<head(?:\s[^>]*)?>/i.test(html))throw new AccessError("La presentación recibida no pasó la comprobación de integridad.");
   stage="visor";
   // Only our authenticated, digest-verified standalone deck; restrictive sandbox + CSP.
   const policy='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; media-src data:; connect-src \'none\'; object-src \'none\'; base-uri \'none\'; form-action \'none\'">';
   const safe=html.replace(/<head(?:\s[^>]*)?>/i,tag=>tag+policy);
   objectURL=URL.createObjectURL(new Blob([safe],{type:"text/html;charset=utf-8"}));
   const frame=document.createElement("iframe");frame.title="Presentación científica";frame.setAttribute("sandbox","allow-scripts");frame.setAttribute("allow","fullscreen");frame.src=objectURL;
   $("marco").replaceChildren(frame);$("entrada").hidden=true;$("visor").hidden=false;syncFullscreen();frame.tabIndex=0;frame.addEventListener("load",()=>{if(run===epoch){try{frame.focus({preventScroll:true});frame.contentWindow?.focus();}catch{}}},{once:true});try{history.pushState({presentacion:true},"",location.pathname+location.search+"#presentacion");}catch{}
  }catch(e){if(run===epoch){
   const detail=e instanceof AccessError?e.message:"No se pudo completar la operación.";
   const labels={acceso:"Error al verificar el acceso.",descarga:"Error durante la descarga.",integridad:"Error al verificar la presentación.",visor:"Error al abrir el visor."};
   $("estado").textContent=labels[stage]+" "+detail+" Volvé a intentar.";
  }}
  finally{pin="";if(token===localToken)token=null;void revoke(localToken);if(run===epoch){controller=null;busy=false;$("cancelar").hidden=true;$("abrir").disabled=false;}}
 };
 $("cancelar").onclick=close;
 addEventListener("popstate",()=>{if(!$("visor").hidden||busy)close();});
 addEventListener("pagehide",close);
})();
