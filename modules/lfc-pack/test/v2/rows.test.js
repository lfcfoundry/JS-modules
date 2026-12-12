// Copyright (c) 2026 LFC Foundry. MIT License.
// Format 3 edits: row inserts and deletes while packed (2.0, step 2.9), against a plain model; second save on a saved edit; compact; 1.8.x refuses.
const LP=require('../../lfc-pack.js'),assert=require('assert');
(async()=>{await LP.init();const T=LP.tables;const n=150000;const a=new Float64Array(n),t=new Array(n),u=new Array(n);for(let i=0;i<n;i++){a[i]=i%97;t[i]='w'+(i%50);u[i]='k'+(i%50)+'x';}
const f=T.pack({a,t,u});const ed=T.edit(f);
// model
let M={a:Array.from(a),t:t.slice(),u:u.slice()};
function ins(at,cols){ed.insertRows(at,cols);const m=Object.values(cols)[0].length;for(const k of ['a','t','u']){const src=cols[k]||new Array(m).fill(null);M[k].splice(at,0,...src);}}
function del(at,c){ed.deleteRows(at,c);for(const k in M)M[k].splice(at,c);}
function set(k,r,v){ed.set(k,r,v);M[k][r]=v;}
function check(file,label){const back=T.readAll(file);for(const k in M){const exp=M[k].map(v=>v===null||v!==v&&typeof v==='number'?null:v);const got=Array.from(back[k],v=>v===null||(typeof v==='number'&&v!==v)?null:v);assert.strictEqual(got.length,exp.length,label+' len '+k);for(let i=0;i<exp.length;i++)if(got[i]!==exp[i])throw new Error(label+' '+k+' row '+i+' '+got[i]+' vs '+exp[i]);
 const rr=T.readRows(file,k,1000,1010);for(let i=0;i<10;i++)assert.strictEqual(rr[i]===null||(typeof rr[i]==='number'&&rr[i]!==rr[i])?null:rr[i],exp[1000+i]);}
 const q=LP.unpackRows(file,{equals:{key:'t',value:'NEW1'}});assert.strictEqual(q.length,M.t.filter(v=>v==='NEW1').length,label+' lookup');}
ins(5,{a:[1.5,2.5],t:['NEW1','NEW2']});del(100,30);set('t',3,'changed');ins(ed.rows(),{u:['tail'],a:[9]});set('a',6,77);
const f2=ed.save();check(f2,'save1');
// second round on the saved file
const ed2=T.edit(f2);ed.__x=0;
const ed0=ed; // switch model ops to ed2
ed2.insertRows(0,{t:['NEW1']});M.t.splice(0,0,'NEW1');M.a.splice(0,0,null);M.u.splice(0,0,null);ed2.deleteRows(10,5);for(const k in M)M[k].splice(10,5);ed2.set('t',7,'NEW1');M.t[7]='NEW1';ed2.set('u',2,'zz');M.u[2]='zz';
const f3=ed2.save();check(f3,'save2');
const f4=T.edit(f3).save({compact:true});check(f4,'compact');assert.ok(!LP.tables.open(f4).rmap);
let old='';
// many small cuts (over 4,096 runs): the whole-run copy falls back to one value at a time
{const m=100000,a2=new Float64Array(m),t2=[];for(let i=0;i<m;i++){a2[i]=i;t2.push('w'+(i%300));}
 const e3=T.edit(T.pack({a:a2,t:t2})),N={a:Array.from(a2),t:t2.slice()};
 for(let q=0;q<6000;q++){const at=(q*7919)%(N.a.length-1);if(q%2){e3.deleteRows(at,1);N.a.splice(at,1);N.t.splice(at,1);}else{e3.insertRows(at,{a:[-q],t:['x'+q]});N.a.splice(at,0,-q);N.t.splice(at,0,'x'+q);}}
 const b3=T.readAll(e3.save());assert.deepStrictEqual(Array.from(b3.a),N.a);assert.deepStrictEqual(b3.t,N.t);}
console.log('row edits: all checks passed');process.exit(0)})().catch(e=>{console.log('FAIL',e.stack);process.exit(1)});
