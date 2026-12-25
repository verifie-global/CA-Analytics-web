import { chromium } from "playwright-core";
import assert from "node:assert/strict";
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
 agents:[],departments:[],languages:[],topics:[{name:"Card payments",count:4}],critical:4,overdue:2,contradictions:0,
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
   const titles=page.locator(".db-widget-title");
   assert.equal(await titles.count(),4);
   for(const title of await titles.all()){
     const icon=title.locator(".db-icon svg");
     assert.ok(await icon.isVisible());
     assert.ok(await title.evaluate(h=>h.scrollWidth<=h.clientWidth+1));
   }
   if(width===1366||width===390){
     const clip=await titles.evaluateAll(headings=>{
       const rects=headings.map(h=>h.closest('article').getBoundingClientRect());
       const x=Math.min(...rects.map(b=>b.left)),y=Math.min(...rects.map(b=>b.top));
       return {x:x+window.scrollX,y:y+window.scrollY,width:Math.max(...rects.map(b=>b.right))-x,height:Math.max(...rects.map(b=>b.bottom))-y};
     });
     const data=(await page.screenshot({clip,fullPage:true,type:"jpeg",quality:80})).toString("base64");
     for(let i=0;i<data.length;i+=3000)console.log("SHOT"+width+" "+data.slice(i,i+3000));
   }
 }
}finally{await browser.close()}

