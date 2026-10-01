import puppeteer from "puppeteer-core";
const out="/Users/abensurbenjamin/Projects/kairo/mockups/labo-wordmark/_verif/";
const b=await puppeteer.launch({executablePath:"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",headless:"new"});
const errs=[];
for(const [n,setup] of [["actuelle",""],["cut",'h.dataset.cut="0.55,0.15"'],["tight",'h.classList.add("tight","sq")'],["cutlong",'h.dataset.cut="0.42,0.14"']]){
 const p=await b.newPage();await p.setViewport({width:1440,height:820});p.on("pageerror",e=>errs.push(e.message));
 await p.goto("http://127.0.0.1:8817/snap/tech.html",{waitUntil:"networkidle0"});
 await p.evaluate(s=>{const h=document.documentElement;h.classList.add("txt");const st=document.createElement("style");st.textContent=":root{--wf:'Host Grotesk';--ww:600}";document.head.appendChild(st);eval(s);return window.kwm()},setup);
 await new Promise(r=>setTimeout(r,800));
 await p.screenshot({path:out+"rac-"+n+".png",clip:{x:40,y:90,width:760,height:400}});await p.close();}
console.log("errors:",errs.join("|")||"none");await b.close();
