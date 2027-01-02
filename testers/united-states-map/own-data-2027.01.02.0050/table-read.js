// Reads a CSV file for "Your data" with our text-columns module: every cell stays text, exactly as OwnData.read gives it.
// Anything the module does not take (uneven rows, one column only, a list, odd line ends, a broken quote) goes to OwnData.read, so answers and messages stay the same.
(function(root){'use strict';
const sepOf=t=>{let sep=',';const seen={'\t':0,',':0,';':0,'|':0};let q=false,start=true;for(let i=0;i<t.length;i++){const h=t[i];if(q){if(h==='"'){if(t[i+1]==='"')i++;else q=false}continue}if(h==='\n'||h==='\r')return sep1(seen);if(h==='"'&&start)q=true;start=Object.hasOwn(seen,h);if(start)seen[h]++}return null};
const sep1=seen=>{let sep=',',most=0;for(const s in seen)if(seen[s]>most){most=seen[s];sep=s}return sep};
const loneReturn=u=>{for(let i=u.indexOf(13);i>=0;i=u.indexOf(13,i+1))if(u[i+1]!==10)return true;return false};
// a hidden byte order mark anywhere but the very start
const innerMark=u=>{for(let i=u.indexOf(0xEF,u[0]===0xEF&&u[1]===0xBB&&u[2]===0xBF?3:0);i>=0;i=u.indexOf(0xEF,i+1))if(u[i+1]===0xBB&&u[i+2]===0xBF)return true;return false};
const quick=(u,O)=>{const T=root.TextColumns;if(!T||!T.ready())return null;const head=new TextDecoder().decode(u.subarray(0,65536)).replace(/^\uFEFF/,'');if(/^\s*(\[|$)/.test(head))return null;
 const sep=sepOf(head);if(!sep||loneReturn(u)||innerMark(u))return null;let t;try{t=T.parse(u,{delimiter:sep,_text:true,_shareLater:false})}catch{return null}if(t.columns.length<2||!t.count||t.count>=O.MAX)return null;
 return{names:O.columnNames(t.names),cols:t.columns.map(c=>c.values),rows:t.count}};
root.TableRead=async(file,O)=>{const t=quick(new Uint8Array(await file.arrayBuffer()),O);if(!t)return O.read(await file.text());const cols={};t.names.forEach((k,i)=>cols[k]=t.cols[i]);return{names:t.names,cols,rows:t.rows,uneven:0}};
if(typeof module!=='undefined')module.exports=root.TableRead})(typeof window!=='undefined'?window:globalThis);
