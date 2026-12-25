// Passes a table from one page to another on the same site, inside the browser. Nothing is uploaded.
// Workbench: LfcHandoff.open('<LFC-Gatlas address>', {title, names, cols})   (call it straight from the click)
// LFC-Gatlas: const t = await LfcHandoff.take()   (null when the page was opened on its own)
(function(root){'use strict';
const db=()=>new Promise((ok,no)=>{const r=indexedDB.open('lfc-handoff',1);r.onupgradeneeded=()=>r.result.createObjectStore('t');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
const run=async f=>{const d=await db();try{return await new Promise((ok,no)=>{const tx=d.transaction('t','readwrite');const out=f(tx.objectStore('t'));tx.oncomplete=()=>ok(out&&out.result);tx.onerror=tx.onabort=()=>no(tx.error||Error('The browser could not keep the table. It may be out of room.'))})}finally{d.close()}};
const OLD=864e5;
const sweep=()=>run(s=>{const c=s.openCursor();c.onsuccess=()=>{const x=c.result;if(!x)return;if(Date.now()-x.value.at>OLD)x.delete();x.continue()}});
const put=async(id,table)=>{if(typeof table.csv==='string'){await sweep();return run(s=>s.put({at:Date.now(),title:table.title||'',csv:table.csv},id))}const names=table.names.slice();const rows=names.length?table.cols[names[0]].length:0;const cols={};for(const n of names)cols[n]=Array.from(table.cols[n],v=>v===null||v===undefined?'':String(v));
 await sweep();await run(s=>s.put({at:Date.now(),title:table.title||'',names,cols,rows,uneven:0},id))};
// The new tab is opened at once (pop-up blockers allow that only during the click) and told where to go when the table is stored.
const open=(url,table,win=root)=>{const id=crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random().toString(36).slice(2);const tab=win.open('','_blank');if(tab)tab.opener=null;
 return put(id,table).then(()=>{const to=url.split('#')[0]+'#own='+id;if(tab)tab.location.replace(to);else win.location.assign(to);return id},e=>{if(tab)tab.close();throw e})};
const take=async()=>{const m=/[#&]own=([\w.-]+)/.exec(location.hash);if(!m)return null;let got;await run(s=>{const g=s.get(m[1]);g.onsuccess=()=>{got=g.result;s.delete(m[1])}});history.replaceState(null,'',location.pathname+location.search);if(!got)throw Error('The table from the Workbench is no longer waiting. Send it again.');return got};
root.LfcHandoff={put,open,take}})(window);
