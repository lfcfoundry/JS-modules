// Tilted 3D map view with a moving camera. Copyright (c) 2026 LFC Foundry. MIT License.
// Work in progress (working file name; no product name chosen). Uses: geo-grid.js (LFC grid files). No outside libraries.
(function(G){'use strict';
const R=Math.PI/180;
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),sm=(a,b,t)=>{const x=clamp((t-a)/(b-a));return x*x*(3-2*x)},mix=(a,b,t)=>a+(b-a)*t;
const back=x=>{x=clamp(x);const c=1.5;return 1+(c+1)*Math.pow(x-1,3)+c*Math.pow(x-1,2)};
// monotone cubic through [time,value] keys: no stop-and-start between keys
function curve(K,t){const n=K.length;if(t<=K[0][0])return K[0][1];if(t>=K[n-1][0])return K[n-1][1];
 const d=i=>(K[i+1][1]-K[i][1])/(K[i+1][0]-K[i][0]);const m=i=>{if(i==0||i==n-1)return 0;const a=d(i-1),b=d(i);return a*b<=0?0:2/(1/a+1/b)};
 let i=0;while(t>K[i+1][0])i++;const h=K[i+1][0]-K[i][0],s=(t-K[i][0])/h,s2=s*s,s3=s2*s;
 return (2*s3-3*s2+1)*K[i][1]+(s3-2*s2+s)*h*m(i)+(-2*s3+3*s2)*K[i+1][1]+(s3-s2)*h*m(i+1)}

// equal-area cone, y grows north
function cone(p1,p2,p0,l0){const n=(Math.sin(p1*R)+Math.sin(p2*R))/2,C=Math.cos(p1*R)**2+2*n*Math.sin(p1*R),rh0=Math.sqrt(C-2*n*Math.sin(p0*R))/n;
 return{n,C,rh0,l0,pr(lon,lat){const d=((lon-l0+540)%360)-180,rho=Math.sqrt(C-2*n*Math.sin(lat*R))/n,t=n*d*R;return[rho*Math.sin(t),rh0-rho*Math.cos(t)]},
  inv(x,y){const rho=Math.hypot(x,rh0-y),t=Math.atan2(x,rh0-y);return[((l0+t/n/R+540)%360)-180,Math.asin(clamp((C-(rho*n)**2)/(2*n),-1,1))/R]}}}
// ---- distance fields (exact Euclidean, two passes)
function edt(f,w,h){const N=Math.max(w,h),g=new Float64Array(N),d=new Float64Array(N),v=new Int32Array(N),z=new Float64Array(N+1);
 const line=(n)=>{let k=0;v[0]=0;z[0]=-1e20;z[1]=1e20;for(let q=1;q<n;q++){let s;for(;;){const p=v[k];s=(g[q]+q*q-g[p]-p*p)/(2*q-2*p);if(s>z[k])break;k--}v[++k]=q;z[k]=s;z[k+1]=1e20}k=0;for(let q=0;q<n;q++){while(z[k+1]<q)k++;const p=v[k];d[q]=(q-p)*(q-p)+g[p]}};
 for(let x=0;x<w;x++){for(let y=0;y<h;y++)g[y]=f[y*w+x];line(h);for(let y=0;y<h;y++)f[y*w+x]=d[y]}
 for(let y=0;y<h;y++){for(let x=0;x<w;x++)g[x]=f[y*w+x];line(w);for(let x=0;x<w;x++)f[y*w+x]=d[x]}return f}
function signed(inside,w,h,unit){const a=new Float64Array(w*h),b=new Float64Array(w*h);for(let i=0;i<w*h;i++){a[i]=inside[i]?0:1e12;b[i]=inside[i]?1e12:0}edt(a,w,h);edt(b,w,h);const o=new Float32Array(w*h);for(let i=0;i<w*h;i++)o[i]=(Math.sqrt(a[i])-Math.sqrt(b[i]))*unit;return o}
const canvas=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c};
// ---- projected shapes on a canvas. box = [x0,x1,y0,y1] in map units
function trace(c,P,rings,box,w,h,close=true){const[x0,x1,y0,y1]=box,kx=w/(x1-x0),ky=h/(y1-y0);for(const r of rings){
  if(r.every(p=>p[0]<-40&&p[0]>-180)&&!r.some(p=>p[0]<-165&&p[1]>50))continue;if(r.every(p=>p[1]<-5))continue;
  for(let i=0;i<r.length;i++){const a=r[i],[x,y]=P.pr(a[0],a[1]),X=(x-x0)*kx,Y=(y1-y)*ky;i?c.lineTo(X,Y):c.moveTo(X,Y)}if(close)c.closePath()}}
function maskOf(P,rings,box,w,h){const cv=canvas(w,h),c=cv.getContext('2d',{willReadFrequently:true});c.beginPath();trace(c,P,rings,box,w,h);c.fillStyle='#fff';c.fill('evenodd');return cv}
const bits=cv=>{const d=cv.getContext('2d',{willReadFrequently:true}).getImageData(0,0,cv.width,cv.height).data,o=new Uint8Array(cv.width*cv.height);for(let i=0;i<o.length;i++)o[i]=d[i*4+3]>127;return o};
// ---- bake the land picture from LFC grid files
async function bake(P,box,W,land,lakes,rivers,files){const[X0,X1,Y0,Y1]=box,H=Math.round(W*(Y1-Y0)/(X1-X0)),E={},BX=[-90e6,10e6,190e6,90e6];
 for(const k in files){const g=await G.Geo.openGrid(files[k]);E[k]=await g.view(BX,g.levels[0].perDegree,{most:1<<27})}
 const h=E.h,s=1/h.step||24,vw=h.width,vh=h.height,west=-90,north=90,step=vw/280;
 const sample=(V,lon,lat)=>{if(lon<-135)lon+=360;let x=(lon-west)*step-.5,y=(north-lat)*step-.5;x=x<0?0:x>vw-1.001?vw-1.001:x;y=y<0?0:y>vh-1.001?vh-1.001:y;const i=x|0,j=y|0,fx=x-i,fy=y-j,a=V[j*vw+i],b=V[j*vw+i+1],c=V[(j+1)*vw+i],d=V[(j+1)*vw+i+1];return(a+(b-a)*fx)*(1-fy)+(c+(d-c)*fx)*fy};
 const N=W*H,el=new Float32Array(N),rgb=[new Uint8Array(N),new Uint8Array(N),new Uint8Array(N)];
 for(let j=0;j<H;j++){const y=Y1-(j+.5)*(Y1-Y0)/H;for(let i=0;i<W;i++){const[lon,lat]=P.inv(X0+(i+.5)*(X1-X0)/W,y),k=j*W+i;el[k]=sample(E.h.cells,lon,lat);if(lat>83.7||(lat>81.5&&el[k]<60)||(lon<-75&&lon>-165))el[k]=-3000;rgb[0][k]=sample(E.r.cells,lon,lat);rgb[1][k]=sample(E.g.cells,lon,lat);rgb[2][k]=sample(E.b.cells,lon,lat)}}
 const landCv=maskOf(P,land,box,W,H);{const c=landCv.getContext('2d');c.globalCompositeOperation='destination-out';c.beginPath();trace(c,P,lakes,box,W,H);c.fill('evenodd')}
 const m=bits(landCv),px=(X1-X0)/W*6371000;
 // distance to the coast and a smoothed height, both at a quarter of the size
 const w4=W>>2,h4=H>>2,m4=new Uint8Array(w4*h4),e4=new Float32Array(w4*h4),s4=new Float32Array(w4*h4);for(let j=0;j<h4;j++)for(let i=0;i<w4;i++){const k=(j*4+2)*W+i*4+2;m4[j*w4+i]=m[k];e4[j*w4+i]=Math.max(el[k],0);s4[j*w4+i]=Math.min(el[k],0)}
 const blur=(a,r)=>{const t=new Float32Array(a.length);for(let pass=0;pass<3;pass++){for(let y=0;y<h4;y++){let v=0;for(let x=-r;x<=r;x++)v+=a[y*w4+clamp(x,0,w4-1)];for(let x=0;x<w4;x++){t[y*w4+x]=v/(2*r+1);v+=a[y*w4+Math.min(w4-1,x+r+1)]-a[y*w4+Math.max(0,x-r)]}}for(let x=0;x<w4;x++){let v=0;for(let y=-r;y<=r;y++)v+=t[clamp(y,0,h4-1)*w4+x];for(let y=0;y<h4;y++){a[y*w4+x]=v/(2*r+1);v+=t[Math.min(h4-1,y+r+1)*w4+x]-t[Math.max(0,y-r)*w4+x]}}}return a};
 const broad=blur(Float32Array.from(e4),4),sea4=blur(s4,2);
 const dist=new Float64Array(w4*h4);for(let i=0;i<dist.length;i++)dist[i]=m4[i]?0:1e12;edt(dist,w4,h4);for(let i=0;i<dist.length;i++)dist[i]=Math.sqrt(dist[i])*4;
 const at4=(a,i,j)=>{let x=i/4-.5,y=j/4-.5;x=x<0?0:x>w4-1.001?w4-1.001:x;y=y<0?0:y>h4-1.001?h4-1.001:y;const p=x|0,q=y|0,fx=x-p,fy=y-q,k=q*w4+p;return(a[k]*(1-fx)+a[k+1]*fx)*(1-fy)+(a[k+w4]*(1-fx)+a[k+w4+1]*fx)*fy};
 const sun=(az,alt)=>[Math.sin(az*R)*Math.cos(alt*R),Math.cos(az*R)*Math.cos(alt*R),Math.sin(alt*R)];
 const S1=sun(315,40),S2=sun(350,50),S3=sun(300,35),S4=sun(315,45);
 const lit=(gx,gy,L)=>Math.max(0,Math.min(1,(-gx*L[0]-gy*L[1]+L[2])/Math.sqrt(gx*gx+gy*gy+1)))/L[2];
 const out=canvas(W,H),oc=out.getContext('2d'),img=oc.createImageData(W,H),D=img.data;
 const deep=[.035,.095,.15],shal=[.11,.27,.34],tone=[1,.97,.9];let seed=1;
 for(let j=0;j<H;j++)for(let i=0;i<W;i++){const k=j*W+i,p=k*4,l=i?k-1:k,r=i<W-1?k+1:k,u=j?k-W:k,d=j<H-1?k+W:k;let c0,c1,c2;
  if(m[k]){const gx=(Math.max(el[r],0)-Math.max(el[l],0))/(2*px)*9,gy=(Math.max(el[u],0)-Math.max(el[d],0))/(2*px)*9;
   const bx=(at4(broad,i+6,j)-at4(broad,i-6,j))/(12*px)*22,by=(at4(broad,i,j-6)-at4(broad,i,j+6))/(12*px)*22;
   const hs=Math.min(1.45,.6*lit(gx,gy,S1)+.25*lit(gx,gy,S2)+.15*lit(bx,by,S3));
   let a=rgb[0][k]/255,b=rgb[1][k]/255,c=rgb[2][k]/255;const lum=a*.3+b*.55+c*.15,f=v=>clamp((clamp((v-lum)*1.35+lum)-.5)*1.12+.47);
   const sh=.3+.72*hs,snow=clamp((el[k]-2600)/1800)*.6,sn=clamp(hs,0,1.2);
   c0=f(a)*tone[0]*sh*(1-snow)+snow*sn*.95;c1=f(b)*tone[1]*sh*(1-snow)+snow*sn*.96;c2=f(c)*tone[2]*sh*(1-snow)+snow*sn;}
  else{const ds=at4(dist,i,j),depth=clamp(-el[k]/5000),t=clamp(1-depth*3)*.45+Math.exp(-ds/45)*.55;
   const sx=(at4(sea4,i+4,j)-at4(sea4,i-4,j))/(8*px),sy=(at4(sea4,i,j-4)-at4(sea4,i,j+4))/(8*px),sh=.85+.15*lit(sx,sy,S4)*1;
   let w=0;for(const[per,am]of[[11,.1],[26,.06],[48,.04]])w+=clamp(1-Math.abs(ds-per)/1.6)*am;
   c0=(deep[0]+(shal[0]-deep[0])*t)*sh+w*.45;c1=(deep[1]+(shal[1]-deep[1])*t)*sh+w*.7;c2=(deep[2]+(shal[2]-deep[2])*t)*sh+w*.75;}
  seed=(seed*48271)%2147483647;const nz=(seed/2147483647-.5)*9;
  D[p]=c0*255+nz;D[p+1]=c1*255+nz;D[p+2]=c2*255+nz;D[p+3]=255}
 oc.putImageData(img,0,0);oc.lineJoin='round';
 oc.beginPath();trace(oc,P,rivers,box,W,H,false);oc.strokeStyle='rgba(41,84,110,.55)';oc.lineWidth=2;oc.stroke();
 oc.beginPath();trace(oc,P,land,box,W,H);trace(oc,P,lakes,box,W,H);oc.strokeStyle='rgba(140,184,189,.6)';oc.lineWidth=2;oc.stroke();
 const hw=W>>2,hh=H>>2,height=new Uint8Array(hw*hh*4);for(let j=0;j<hh;j++)for(let i=0;i<hw;i++){const k=(j*4+2)*W+i*4+2,v=m[k]?Math.pow(clamp(el[k]/5000),.8)*255:0;height[(j*hw+i)*4]=v;height[(j*hw+i)*4+3]=255}
 return{image:out,height,hw,hh,land:landCv,H}}
G.TiltMap={clamp,sm,mix,back,curve,cone,edt,signed,canvas,trace,maskOf,bits,bake};
})(window);
