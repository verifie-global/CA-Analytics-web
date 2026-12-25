import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const origin="https://ca-analytics.satisfai.cx";
const res=await fetch(origin+"/dashboard");
const html=await res.text();
const paths=[...html.matchAll(/(?:href|src)="(\/assets\/[^"]+\.(?:css|js))"/g)].map(x=>x[1]);
const files=await Promise.all(paths.map(p=>fetch(origin+p).then(r=>r.text())));
const assets=files.join("\n");
console.log("PUBLIC",res.status,paths,assets.includes("db-kpi-label"),assets.includes("db-period"));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
const site="http://127.0.0.1:4173";
const mock={baseUrl:site,userRole:"Admin",companyId:"1",accessToken:"fixture",apiToken:"",userId:1,permissions:{calls:"read"}};
const page=await browser.newPage();
page.setDefaultTimeout(6000);
page.on('pageerror',e=>console.log("ERROR",e.message));
await page.addInitScript(s=>localStorage.setItem("ca-analytics-settings",JSON.stringify(s)),mock);
await page.route("**/*",async route=>{
 const url=new URL(route.request().url());
 if(url.origin!==site)return route.abort();
 if(!url.pathname.startsWith("/api/"))return route.continue();
 const path=url.pathname;
 let json={items:[],total:0};
 if(path==="/api/auth/me")json={...mock,companyId:1};
 if(path.endsWith("/layouts"))json={version:0,selected:"",boards:[]};
 if(path.endsWith("/operations"))json={targets:[],groups:[],schedules:[],shared:[],shares:[],canReport:true,canShare:true};
 if(path.endsWith("/dashboard")){
 const day=url.searchParams.get("from");
 const prior=new Date(Date.parse(day)-86400000).toISOString().slice(0,10);
 json={days:[{day,calls:50,completed:45,timed:45,processedSeconds:7275,satisfaction:365,satisfactionN:45},{day:prior,calls:35,completed:30,timed:30,processedSeconds:3600,satisfaction:220,satisfactionN:30}],
 quality:[{day,qa:3350,qaN:40}],unresolved:[{day,unresolved:7}],asOf:new Date().toISOString(),
 agents:[],departments:[],languages:[],topics:[],critical:4,overdue:2,contradictions:0,
 insights:{current:50,prior:35,incomplete:true,tagged:35,priorTagged:21,ticket:"fixture",facts:[{metric:"calls",now:50}]}};
 }
 return route.fulfill({json});
});
try{
 await page.goto(site+"/dashboard");
 await page.locator(".db-minutes").waitFor();
 await page.evaluate(()=>document.fonts.ready);
 assert.match(await page.locator(".db-minutes").innerText(),/121.25/);
 await page.getByLabel("Period",{exact:true}).selectOption("30");
 await page.locator(".db-points button").nth(29).waitFor();
 assert.match(await page.locator(".db-legend").innerText(),/50/);
 for(const [width,height] of [[1366,768],[1024,768],[768,1024],[390,844],[360,800]]){
   await page.setViewportSize({width,height});
   const metrics=await page.evaluate(()=>{
   const box=q=>document.querySelector(q).getBoundingClientRect();
   const clipped=[...document.querySelectorAll(".db-page button,.db-page article,.db-page .db-filters,.db-page .db-reading,.db-page .db-grid")].filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.className);
   return {width:document.documentElement.scrollWidth,nav:box(".sidebar").height,firstTop:box(".db-kpi").top,minutes:box(".db-minutes").bottom,clipped,
     kpiValues:[...document.querySelectorAll(".db-reading strong")].map(n=>Math.round(n.getBoundingClientRect().y))};
   });
   console.log("SCREEN",width,JSON.stringify(metrics));
   assert.ok(metrics.width<=width&&metrics.firstTop<height&&metrics.clipped.length===0);
   if(width<=390){
    assert.ok(metrics.minutes<=height);
    await page.getByRole("button",{name:"Filters",exact:true}).click();
    assert.ok(await page.getByLabel("Agent",{exact:true}).isVisible());
    await page.getByRole("button",{name:"Filters",exact:true}).click();
    assert.equal(await page.getByLabel("Agent",{exact:true}).isVisible(),false);
   }
   if(width===1366||width===390){
    const data=(await page.screenshot({type:"jpeg",quality:67})).toString("base64");
    for(let i=0;i<data.length;i+=3000)console.log("SHOT"+width+" "+data.slice(i,i+3000));
   }
 }
}finally{await browser.close()}
assert.ok(res.ok&&assets.includes("db-kpi-label")&&assets.includes("db-period"));
