// Zrzuty sylwetki z biegu botów (tests/poza.ts), sam uruchamia Vite.
// node scripts/poza.mjs <out.png|trace> rider from to every widoki [bok] [seed] [upadek po s, 0 = bez] [banda]
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
import { chromium } from 'playwright';
import { createServer } from 'vite';
const server=await createServer({root,logLevel:'error',server:{port:0,hmr:false}});await server.listen();
const port=server.httpServer.address().port;
const [,,out,rider='0',from='0',to='10',every='1',views='tyl,bok',px='420',seed='7',fall,fence]=process.argv;
const br=await chromium.launch({channel:'chrome',args:['--use-angle=d3d11','--ignore-gpu-blocklist']});
try{
const p=await br.newPage({viewport:{width:+px,height:+px}});p.on('pageerror',e=>console.log('ERR',String(e)));p.on('console',m=>m.type()==='error'&&console.log('CON',m.text()));
await p.goto(`http://localhost:${port}/tests/poza.html`);await p.waitForFunction(()=>window.poza);await p.waitForTimeout(1500);
if(out==='trace'){for(const r of await p.evaluate(([r,t,s])=>poza.trace(r,t,s),[+rider,+to,+seed]))console.log(r.join('\t'))}
else{const n=views.split(',');await p.evaluate(()=>poza.run(0,0.1,0.3,0.1,['gra']));await p.waitForTimeout(1500);
const s=await p.evaluate(a=>poza.run(...a),[+rider,+from,+to,+every,n,+seed,+fall||undefined,fence==='banda']);
const c=Math.ceil(s.length/n.length);
const q=await br.newPage({viewport:{width:c*(+px+3),height:500}});
const cells=n.flatMap(v=>s.filter(x=>x.view===v)).map(x=>`<div style="position:relative"><img style="display:block;width:${px}px" src="${x.url}"><b style="position:absolute;left:2px;top:2px;background:#000a">${x.info}</b></div>`).join('');
await q.setContent(`<body style="margin:0;background:#222;display:grid;grid-template-columns:repeat(${c},${px}px);gap:3px;font:13px sans-serif;color:#ff0">${cells}`);await q.screenshot({path:out,fullPage:true});}
}finally{await br.close();await server.close()}process.exit(0);
