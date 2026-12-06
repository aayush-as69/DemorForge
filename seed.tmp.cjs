const {chromium}=require("playwright"); const fs=require("fs");
(async()=>{
const b=await chromium.launch({args:["--no-sandbox"]});
const p=await (await b.newContext({viewport:{width:1440,height:900}})).newPage(); const B="http://127.0.0.1:3920";
await p.goto(B+"/login"); await p.getByRole("button",{name:"No account? Register"}).click();
await p.getByLabel("Name",{exact:true}).fill("Aayush"); await p.getByLabel("Email").fill(`seed${Date.now()}@example.com`); await p.locator("input[autocomplete=new-password]").fill("correct horse battery");
await p.getByRole("button",{name:"Create account"}).click(); await p.waitForURL(B+"/");
const imgs=["02-dashboard","03-projects","07-walkthrough"].map(n=>fs.readFileSync(`/tmp/shots/${n}.png`).toString("base64"));
const out=await p.evaluate(async(imgs)=>{
 const j=async(m,u,body)=>{const r=await fetch("/api"+u,{method:m,headers:{"content-type":"application/json"},body:body?JSON.stringify(body):undefined});return r.json();};
 const pr=(await j("POST","/projects",{name:"Approvals Tool",description:"A tool that tracks approvals for operations teams with a full audit history."})).project;
 await j("POST",`/projects/${pr.id}/analyze`,{}); const an=(await j("GET",`/projects/${pr.id}/analysis`));
 await j("PUT",`/projects/${pr.id}/analysis`,{analysis:an.analysis,approve:true});
 const sc=(await j("POST",`/projects/${pr.id}/scripts`,{format:"hackathon",tone:"friendly",targetSeconds:60})).script;
 await j("POST",`/scripts/${sc.id}/approve`,{});
 await j("POST",`/scripts/${sc.id}/voiceover`,{voice:"Shivani",model:"timbre-v3.0",language:"en-IN",speed:1});
 const ids=[];
 for(let i=0;i<imgs.length;i++){const bin=Uint8Array.from(atob(imgs[i]),c=>c.charCodeAt(0));const f=new FormData();f.set("file",new Blob([bin],{type:"image/png"}),`shot${i+1}.png`);f.set("kind","screenshot");const r=await (await fetch(`/api/projects/${pr.id}/assets`,{method:"POST",body:f})).json();ids.push(r.asset?.id);await j("PUT",`/assets/${r.asset.id}`,{sceneId:sc.scenes[i+1]?.id});}
 const d=await j("POST",`/projects/${pr.id}/drafts`,{scriptId:sc.id,resolution:"1920x1080",name:"Main cut"});
 return {pid:pr.id,draft:d.draft?.id,err:d.error};
},imgs);
console.log(out);
await p.evaluate((id)=>localStorage.setItem("df_project",id),out.pid);
await p.goto(B+"/editor"); await p.waitForTimeout(2500); await p.screenshot({path:"/tmp/shots/e-editor.png"});
await p.goto(B+"/projects"); await p.waitForTimeout(1500); await p.screenshot({path:"/tmp/shots/e-projects.png"});
await p.setViewportSize({width:390,height:844}); await p.goto(B+"/editor"); await p.waitForTimeout(2000); await p.screenshot({path:"/tmp/shots/e-editor-m.png"});
await b.close();})();
