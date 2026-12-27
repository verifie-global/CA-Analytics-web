import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extname,resolve,sep } from 'node:path';
const browser=await chromium.launch({channel:'chrome',headless:true});
const base='http://127.0.0.1:5173/';
const name="Այց մասնաճյուղ";
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const questions=['csat','nps','ces','multiple','text'].map((type,i)=>({
  id:'item'+i,type,required:i!==4,rules:[],next:'next',prompt: i===0 ? 'Ինչպե՞ս անցավ Ձեր այցը։' : 'Որքանո՞վ է հավանական, որ մեր բանկը խորհուրդ կտաք Ձեր ընկերներին կամ գործընկերներին։',
  options:i===3?[{id:'a',label:'Արագացնել փաստաթղթերի ձևակերպումը'},{id:'b',label:'Another option'}]:[]
}));
const form={name,questions},sample={defaultLanguage:'hy',versions:{hy:form,ru:form,en:form},images:{png},appearance:{logo:{id:'png',alt:'Bank'},progress:true,accent:'#007d6b',background:'#effaf5',corners:'round',questions:{item0:{scale:'faces'},item2:{scale:'stars'}},blocks:[{id:'photo',kind:'image',anchor:'welcome',image:{id:'png',alt:'Banner',fit:'cover'}},{id:'welcome',anchor:'welcome',kind:'paragraph',text:'Կիսվեք Ձեր տպավորություններով։ Հարցումը կտևի մոտ մեկ րոպե։'}]}};
const files={'.html':'text/html','.js':'text/javascript','.css':'text/css','.ttf':'font/ttf','.svg':'image/svg+xml'};
const root=resolve('dist');
const fixtures=async r=>{
 const u=new URL(r.request().url());
 if(u.origin!==new URL(base).origin)return r.abort();
 const path=resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
 if(!path.startsWith(root+sep))return r.abort();
 try{return r.fulfill({body:readFileSync(path),contentType:files[extname(path)]})}catch{return r.abort()}
};
try{
 for(const width of [320,360,390,430,568,768,1280]){
 const p=await browser.newPage({viewport:{width,height:width===568?320:780},isMobile:width<768,hasTouch:width<768});
 p.setDefaultTimeout(6500);
 const errors=[],external=[];p.on('pageerror',e=>errors.push(e.message));
 let release;const wait=new Promise(res=>release=res);
 await p.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.pathname==='/api/public/surveys/open'){await wait;return route.fulfill({json:sample})}
   if(u.origin!==new URL(base).origin)external.push(u.origin);
   return fixtures(route);
 });
 await p.addInitScript(()=>{window.flashes=[];new MutationObserver(changes=>{
   for(const change of changes)for(const n of change.addedNodes)if(n.nodeType===1&&
    (n.matches('.satisfai-loader')||n.querySelector('.satisfai-loader')||n.matches('.ps-message')))
      window.flashes.push(n.className);
 }).observe(document,{subtree:true,childList:true})});
 await p.goto(base+'#survey='+'a'.repeat(43));
 await p.locator('main[aria-busy=true]').waitFor({state:'attached'});
 assert.equal(await p.locator('#root').innerText(),'');
 assert.equal(new URL(p.url()).hash,'');
 assert.deepEqual(external,[]);
 release();await p.locator('.ps-card h2').waitFor();
 assert.deepEqual(await p.evaluate(()=>window.flashes),[]);
 assert.equal(await p.locator('.ps-card .sp-logo').getAttribute('alt'),'Bank');
 const sizes=[];
 const fit=async()=>{
   const ui=await p.evaluate(()=>({overflow:document.documentElement.scrollWidth-innerWidth,
     targets:[...document.querySelectorAll('.sp-scale label, .sp-options label, button, select, textarea')].map(e=>{const b=e.getBoundingClientRect();return {w:b.width,h:b.height,x:b.x,end:b.right}})}));
   assert.equal(ui.overflow,0);
   for(const t of ui.targets)assert(t.w>=43.95&&t.h>=43.95&&t.x>=0&&t.end<=width+.1,JSON.stringify({width,t}));
 };
 for(let i=0;i<5;i++){
   await fit();
   if(i<3){
    const labels=p.locator('.sp-scale label');
    const rects=await labels.evaluateAll(a=>a.map(l=>l.getBoundingClientRect().top));
    const rows=[...new Set(rects)].map(y=>rects.filter(v=>v===y).length);
    assert.equal(rects.length,[5,11,7][i]);assert(rows.every(n=>n>1));sizes.push(rows.join('+'));
    await labels.last().click();
   } else if(i===3){await p.locator('.sp-options label').first().click()}
   else {await p.locator('textarea').fill('x'.repeat(150))}
   await p.locator('.sp-actions button').last().click();
 }
 await p.locator('.ps-review').waitFor();await fit();
 assert.equal(await p.locator('.ps-review li').count(),5);
 await p.locator('.ps-review button').nth(1).click();await fit();
 assert.equal(await p.locator('input:checked').count(),1);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log(width,'rows for CSAT, NPS and CES',sizes);
 await p.close();
 }
 for (const hash of ['','#join='+'a'.repeat(43),'#survey=broken']){
  const p=await browser.newPage({javaScriptEnabled:true});
  await p.route('**/*', r=>r.request().resourceType()==='script'?r.abort():fixtures(r));
  await p.goto(base+hash);
  const staff=!hash.startsWith('#survey=');
  assert.equal(await p.locator('#root .satisfai-loader').count(),Number(staff));
  assert.equal(await p.locator('head link[href*="admin.satisfai.cx"]').count(),Number(staff));
  if(staff)assert((await p.locator('#root img').getAttribute('src')).includes('/assets/'));
  await p.close();
 }
 const staff=await browser.newPage();await staff.route('**/*',fixtures);await staff.goto(base);
 await staff.locator('input[type=password]').first().waitFor({timeout:12000});
 console.log('Staff sign-in, invitation and survey initial HTML OK');
} finally {await browser.close()}