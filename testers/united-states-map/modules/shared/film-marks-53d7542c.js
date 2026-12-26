/* Copyright (c) 2026 LFC Foundry. MIT License.
 * film-marks (working name) 0.1.0: the drawn marks of a history film over a moving map: words with a dark edge,
 * a white star, notes that pop out of a place, name lines that stop at their words, and army arrows that stay still
 * on the land while they grow. All positions come from the caller, so it works with any camera.
 * const m = FilmMarks({ ctx, at(lon,lat,lift)->[x,y], proj(x,y,z)->[x,y], pr(lon,lat)->[x,y], hAt(x,y), view()->camera distance })
 * Fonts: 'O' (headings) and 'S' (notes) must be loaded by the caller. Every mark is a pure function of the time. */
(function(G){G.FilmMarks=function({ctx:o,at,proj,pr,hAt,view}){
const clamp=(v,a=0,b=1)=>v<a?a:v>b?b:v,sm=(a,b,t)=>{const u=clamp((t-a)/(b-a));return u*u*(3-2*u)},mix=(a,b,u)=>a+(b-a)*u,back=x=>{x=clamp(x);return 1+2.5*Math.pow(x-1,3)+1.5*Math.pow(x-1,2)};
function text(s,x,y,size,{w=600,f='O',col='#fff',al='center',sp=0,a=1,halo=true}={}){if(a<=0)return;o.save();o.globalAlpha=a;o.font=`${w} ${size}px ${f}`;o.textAlign=al;o.letterSpacing=sp+'px';
 if(halo){o.lineJoin='round';o.strokeStyle='rgba(6,10,16,.72)';o.lineWidth=Math.max(4,size*.13);o.shadowColor='rgba(0,0,0,.8)';o.shadowBlur=14;o.strokeText(s,x,y);o.shadowBlur=0}
 o.fillStyle=col;o.fillText(s,x,y);o.restore()}
function star(x,y){o.save();o.beginPath();for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,r=i%2?7:17;o.lineTo(x+r*Math.cos(a),y+r*Math.sin(a))}o.closePath();o.shadowColor='rgba(0,0,0,.7)';o.shadowBlur=8;o.lineJoin='round';o.lineWidth=5;o.strokeStyle='#0a0f16';o.stroke();o.shadowColor='transparent';o.fillStyle='#fff';o.fill();o.restore()}
// a note that pops out of a spot on the map
function callout(t,t0,t1,lon,lat,dx,dy,head,sub,col='#ffb04a'){const a=sm(t0,t0+.25,t)*(1-sm(t1-.3,t1,t));if(a<=0)return;const[x,y]=at(lon,lat,.002),g=back((t-t0)/.4),X=x+dx*g,Y=y+dy*g,left=dx<0;
 o.save();o.globalAlpha=a;const ring=(t-t0)/.8;if(ring<1){o.strokeStyle=col;o.lineWidth=4*(1-ring);o.beginPath();o.arc(x,y,10+70*ring,0,7);o.stroke()}
 o.strokeStyle=col;o.lineWidth=3;o.beginPath();o.moveTo(x,y);o.lineTo(X,Y);o.stroke();o.font='600 44px O';const w1=o.measureText(head).width;o.font='400 27px S';const w=Math.max(w1,o.measureText(sub).width)+34,bx=left?X-w:X;
 o.shadowColor='rgba(0,0,0,.6)';o.shadowBlur=24;o.fillStyle='rgba(9,14,22,.88)';o.fillRect(bx,Y-52,w,96);o.shadowBlur=0;o.fillStyle=col;o.fillRect(left?X-6:X,Y-52,6,96);o.restore();
 text(head,bx+18,Y-4,44,{al:'left',a,halo:false});text(sub,bx+18,Y+31,27,{f:'S',w:400,al:'left',a,col:'#d8dee8',halo:false})}
// a line from a spot to its words, stopping at the edge of the words
function leader(x,y,X,Y,name,sub,size,col,a){if(a<=0)return;o.font=`600 ${size}px O`;let w=o.measureText(name).width/2;o.font='400 27px S';if(sub)w=Math.max(w,o.measureText(sub).width/2);
 const top=Y+8-size*.95,bot=sub?Y+48:Y+16,dx=X-x,dy=Y-y,cut=Math.max(0,Math.min(1,dx&&(x<X-w||x>X+w)?(Math.abs(dx)-w-8)/Math.abs(dx):0,1),dy>0?(top-4-y)/dy:dy<0?(y-bot-4)/-dy:0);
 const c=`rgb(${col.map(v=>v*255|0)})`;o.save();o.globalAlpha=a;o.beginPath();o.moveTo(x,y);o.lineTo(x+dx*cut,y+dy*cut);o.strokeStyle='rgba(6,10,16,.85)';o.lineWidth=7;o.stroke();o.strokeStyle=c;o.lineWidth=3.5;o.stroke();o.fillStyle=c;o.beginPath();o.arc(x,y,4.5,0,7);o.fill();o.restore()}
// army thrust: a tapered arrow laid over the terrain
const PATHS=new Map();
function path(pts){const key=''+pts;let P=PATHS.get(key);if(P)return P;P=[];for(let i=0;i<=240;i++){const u=i/240*(pts.length-1),k=Math.min(pts.length-2,u|0),f=u-k,p=j=>pts[clamp(j,0,pts.length-1)];
  const cr=c=>.5*(2*p(k)[c]+(-p(k-1)[c]+p(k+1)[c])*f+(2*p(k-1)[c]-5*p(k)[c]+4*p(k+1)[c]-p(k+2)[c])*f*f+(-p(k-1)[c]+3*p(k)[c]-3*p(k+1)[c]+p(k+2)[c])*f*f*f);const[x,y]=pr(cr(0),cr(1));let h=0;for(let a=-3;a<=3;a++)for(let b=-3;b<=3;b++)h+=hAt(x+a*.006,y+b*.006);P.push([x,y,h/49+.008])}
 // one gentle height line along the whole path, so the arrow does not wobble over hills
 const H=P.map((q,i)=>{let t=0,n=0;for(let k=Math.max(0,i-20);k<=Math.min(240,i+20);k++){t+=P[k][2];n++}return t/n});P.forEach((q,i)=>q[2]=H[i]);PATHS.set(key,P);return P}
function arrow(t,t0,t1,fade,pts,c0='rgba(30,32,38,.15)',c1='rgba(20,22,28,.96)'){const g=sm(t0,t1,t),a=sm(t0,t0+.3,t)*(1-sm(fade,fade+.5,t));if(a<=0||g<=.02)return;
 const P=path(pts),end=g*240,k=Math.min(239,end|0),Q=P.slice(0,k+1);Q.push(P[k].map((v,c)=>mix(v,P[k+1][c],end-k)));
 const S=Q.map(q=>proj(...q)),D=[0];for(let i=1;i<S.length;i++)D.push(D[i-1]+Math.hypot(S[i][0]-S[i-1][0],S[i][1]-S[i-1][1]));
 const len=D[D.length-1],along=d=>{let i=1;while(i<D.length-1&&D[i]<d)i++;const u=clamp((d-D[i-1])/(D[i]-D[i-1]||1));return[mix(S[i-1][0],S[i][0],u),mix(S[i-1][1],S[i][1],u)]};
 const s=.66/view(),H=38*s,head=Math.min(46*s,len*.6),body=len-head,L=[];for(let i=0;i<=54;i++)L.push(along(body*i/54));for(let i=1;i<=6;i++)L.push(along(body+head*i/6));
 const n=L.length-1,dir=(A,B)=>{const dx=B[0]-A[0],dy=B[1]-A[1],l=Math.hypot(dx,dy)||1;return[-dy/l,dx/l,dx/l,dy/l]},norm=i=>dir(along(Math.max(0,body*i/54-12*s)),along(body*i/54+12*s));
 const up=[],dn=[];for(let i=0;i<=54;i++){const[nx,ny]=norm(i),w=(3+13*i/54*Math.min(1,len/(300*s)))*s;up.push([L[i][0]+nx*w,L[i][1]+ny*w]);dn.push([L[i][0]-nx*w,L[i][1]-ny*w])}
 const b=L[54],tip=along(len),[nx,ny]=dir(b,tip);
 o.save();o.globalAlpha=a*.95;o.beginPath();[...up,[b[0]+nx*H,b[1]+ny*H],tip,[b[0]-nx*H,b[1]-ny*H],...dn.reverse()].forEach((p,i)=>i?o.lineTo(p[0],p[1]):o.moveTo(p[0],p[1]));o.closePath();
 const gr=o.createLinearGradient(L[0][0],L[0][1],tip[0],tip[1]);gr.addColorStop(0,c0);gr.addColorStop(1,c1);o.shadowColor='rgba(0,0,0,.6)';o.shadowBlur=18;o.shadowOffsetY=10;o.fillStyle=gr;o.fill();o.shadowColor='transparent';o.strokeStyle='rgba(240,236,226,.9)';o.lineWidth=2.5;o.stroke();o.restore()}
return{text,star,callout,leader,arrow}}})(typeof window!=='undefined'?window:globalThis);
