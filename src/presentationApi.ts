import { request } from "./api";
import type { AppSettings } from "./types";
import type { Deck, Detail, Library, PresentationSpec, Template } from "./presentationModel";

export function presentationApi(settings:AppSettings) {
  const base="/api/companies/"+encodeURIComponent(settings.companyId)+"/presentations";
  const run=(id:string)=>base+"/runs/"+encodeURIComponent(id);
  const template=(id:string)=>base+"/templates/"+encodeURIComponent(id);
  const json=<T>(path:string,body:unknown,method="POST")=>request<T>(settings,path,{
    method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store"
  });
  return {
    library:(signal?:AbortSignal)=>request<Library>(settings,base,{signal,cache:"no-store"}),
    save:(spec:PresentationSpec,source?:Template)=>source
      ?json<Template>(template(source.id),{spec,version:source.version},"PUT")
      :json<Template>(base+"/templates",{spec}),
    remove:(source:Template)=>request<void>(settings,template(source.id),{method:"DELETE"},new URLSearchParams({version:source.version})),
    preview:(spec:PresentationSpec)=>json<Deck>(base+"/preview",{spec}),
    plan:(spec:PresentationSpec,prompt:string)=>json<PresentationSpec>(base+"/plan",{spec,prompt}),
    generate:(spec:PresentationSpec,templateId?:string)=>json<Detail>(base+"/generate",{spec,templateId}),
    detail:(id:string,signal?:AbortSignal)=>request<Detail>(settings,run(id),{signal,cache:"no-store"}),
    approve:(id:string)=>request<void>(settings,run(id)+"/approve",{
      method:"POST",headers:{"Content-Type":"application/json"},body:"{}"
    },undefined,async()=>undefined),
    download:async(id:string,format:"pdf"|"pptx")=>{
      const blob=await request<Blob>(settings,run(id)+"/"+format,{cache:"no-store"},undefined,response=>response.blob());
      const link=document.createElement("a");
      link.href=URL.createObjectURL(blob);
      link.download="SatisfAI-"+id+"."+format;
      link.click();
      window.setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    }
  };
}
export type PresentationApi=ReturnType<typeof presentationApi>;
