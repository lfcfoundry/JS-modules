/* text.c: word finding and sorting for LFCP format 2 text columns (wasm32, no libc).
 * Copyright (c) 2026 LFC Foundry. MIT License.
 * dedup(): rows are byte ranges in one buffer (len 0xFFFFFFFF = null). Writes a code per row (first-seen word ids;
 * null = k) and each word's offset and length; returns k. sortw2(): orders word ids by their bytes. front(): front-codes words. unfront(): rebuilds front-coded words. */
typedef unsigned int u32; typedef unsigned char u8; typedef unsigned long long u64;
#define NUL 0xFFFFFFFFu
static u32 grow(u32 end){ u32 have=(u32)__builtin_wasm_memory_size(0)*65536u; if(end<=have) return 1; return __builtin_wasm_memory_grow(0,(end-have+65535u)/65536u)!=(__SIZE_TYPE__)-1; }
__attribute__((export_name("ensure"))) u32 ensure(u32 end){ return grow(end); }
static inline u32 ld32(const u8*p){ u32 v; __builtin_memcpy(&v,p,4); return v; }
static inline u32 hashb(const u8*p,u32 n){
  u32 h=0x811c9dc5u^n,i=0;
  for(;i+4<=n;i+=4){ h^=ld32(p+i); h*=0x01000193u; h^=h>>15; }
  for(;i<n;i++){ h^=p[i]; h*=0x01000193u; }
  h^=h>>16; h*=0x85ebca6bu; h^=h>>13; return h;
}
static inline int same(const u8*a,const u8*b,u32 n){ u32 i=0; for(;i+4<=n;i+=4) if(ld32(a+i)!=ld32(b+i)) return 0; for(;i<n;i++) if(a[i]!=b[i]) return 0; return 1; }
/* tab: cap u32 slots (cap power of 2), filled with NUL by the caller (or here). wh: word hashes scratch (n). */
__attribute__((export_name("dedup"))) u32 dedup(u32 n,const u8*all,const u32*off,const u32*len,u32*codes,u32*wOff,u32*wLen,u32*wh,u32*tab,u32 cap){
  u32 mask=cap-1,k=0,nulls=0;
  for(u32 i=0;i<cap;i++) tab[i]=NUL;
  for(u32 i=0;i<n;i++){
    u32 l=len[i]; if(l==NUL){ codes[i]=NUL; nulls++; continue; }
    const u8*p=all+off[i]; u32 h=hashb(p,l),s=h&mask,id;
    for(;;){ id=tab[s];
      if(id==NUL){ tab[s]=id=k; wOff[k]=off[i]; wLen[k]=l; wh[k]=h; k++; break; }
      if(wh[id]==h && wLen[id]==l && same(all+wOff[id],p,l)) break;
      s=(s+1)&mask; }
    codes[i]=id;
  }
  if(nulls) for(u32 i=0;i<n;i++) if(codes[i]==NUL) codes[i]=k;
  return k;
}
/* sortw2() (1.5.2; replaces the merge sort sortw, same order, 32 -> 12 ms on 66,596 SEC labels): words are sorted 8 bytes at a time (a radix sort of
 * 8-byte big-endian keys), then each run of words that share those 8 bytes is sorted on the next 8. keys and keys2 have
 * k u64 slots each (8-aligned). Words are distinct (dedup), so the order is total: plain byte order, a word before any longer word it starts. */
static inline u64 keyat(const u8*p,u32 l,u32 d){
  u32 r=l-d; if(r>=8){ u64 v; __builtin_memcpy(&v,p+d,8); return __builtin_bswap64(v); }
  u64 v=0; for(u32 i=0;i<r;i++) v|=(u64)p[d+i]<<(56-8*i); return v;
}
static inline int cmpd(const u8*all,const u32*wOff,const u32*wLen,u32 a,u32 b,u32 d){
  const u8*x=all+wOff[a]+d,*y=all+wOff[b]+d; u32 la=wLen[a]-d,lb=wLen[b]-d,m=la<lb?la:lb;
  for(u32 i=0;i<m;i++){ if(x[i]!=y[i]) return (int)x[i]-(int)y[i]; }
  return la<lb?-1:la>lb?1:0;
}
static void msortd(u32*ids,u32*tmp,u32 n,const u8*all,const u32*wOff,const u32*wLen,u32 d){
  for(u32 s=0;s<n;s+=16){ u32 e=s+16<n?s+16:n; for(u32 i=s+1;i<e;i++){ u32 v=ids[i],j=i; while(j>s && cmpd(all,wOff,wLen,ids[j-1],v,d)>0){ ids[j]=ids[j-1]; j--; } ids[j]=v; } }
  u32 *a=ids,*b=tmp;
  for(u32 w=16;w<n;w<<=1){
    for(u32 s=0;s<n;s+=2*w){ u32 m=s+w<n?s+w:n,e=s+2*w<n?s+2*w:n,i=s,j=m,o=s;
      while(i<m&&j<e) b[o++]= cmpd(all,wOff,wLen,a[j],a[i],d)<0 ? a[j++] : a[i++];
      while(i<m) b[o++]=a[i++]; while(j<e) b[o++]=a[j++]; }
    u32*t=a;a=b;b=t;
  }
  if(a!=ids) for(u32 i=0;i<n;i++) ids[i]=a[i];
}
static u32 HIST[256];
static void rsort(u32*ids,u32*tmp,u64*keys,u64*keys2,u32 n,const u8*all,const u32*wOff,const u32*wLen,u32 d){
  if(d>=512){ msortd(ids,tmp,n,all,wOff,wLen,d); return; }
  for(u32 i=0;i<n;i++){ u32 w=ids[i]; keys[i]=keyat(all+wOff[w],wLen[w],d); }
  u64*ka=keys,*kb=keys2; u32*ia=ids,*ib=tmp;
  if(n<64){   /* small runs: insertion sort on the keys (1.5.5: byte compares here took most of 125 ms on 829,411 taxi times) */
    for(u32 i=1;i<n;i++){ u64 kv=keys[i]; u32 v=ids[i],j=i; while(j>0 && keys[j-1]>kv){ keys[j]=keys[j-1]; ids[j]=ids[j-1]; j--; } keys[j]=kv; ids[j]=v; }
  } else for(u32 sh=0;sh<64;sh+=8){
    for(u32 c=0;c<256;c++) HIST[c]=0;
    for(u32 i=0;i<n;i++) HIST[(ka[i]>>sh)&255]++;
    if(HIST[(ka[0]>>sh)&255]==n) continue;
    u32 sum=0; for(u32 c=0;c<256;c++){ u32 t=HIST[c]; HIST[c]=sum; sum+=t; }
    for(u32 i=0;i<n;i++){ u32 c=(ka[i]>>sh)&255,o=HIST[c]++; kb[o]=ka[i]; ib[o]=ia[i]; }
    u64*tk=ka;ka=kb;kb=tk; u32*ti=ia;ia=ib;ib=ti;
  }
  if(ia!=ids){ for(u32 i=0;i<n;i++){ ids[i]=ia[i]; keys[i]=ka[i]; } }
  /* runs of equal keys: words that end within these 8 bytes come first, shorter first; the rest go on 8 bytes deeper */
  for(u32 s=0;s<n;){
    u32 e=s+1; u64 kv=keys[s]; while(e<n && keys[e]==kv) e++;
    if(e-s>1){
      u32 q=s;
      for(u32 i=s;i<e;i++){ u32 w=ids[i]; if(wLen[w]<=d+8) tmp[q++]=w; }
      u32 nd=q-s;
      for(u32 i=s;i<e;i++){ u32 w=ids[i]; if(wLen[w]>d+8) tmp[q++]=w; }
      for(u32 i=s;i<e;i++) ids[i]=tmp[i];
      for(u32 i=s+1;i<s+nd;i++){ u32 v=ids[i],j=i; while(j>s && wLen[ids[j-1]]>wLen[v]){ ids[j]=ids[j-1]; j--; } ids[j]=v; }
      if(e-s-nd>1) rsort(ids+s+nd,tmp+s+nd,keys+s+nd,keys2+s+nd,e-s-nd,all,wOff,wLen,d+8);
    }
    s=e;
  }
}
__attribute__((export_name("sortw2"))) void sortw2(u32 k,const u8*all,const u32*wOff,const u32*wLen,u32*ids,u32*tmp,u64*keys,u64*keys2){
  for(u32 i=0;i<k;i++) ids[i]=i;
  rsort(ids,tmp,keys,keys2,k,all,wOff,wLen,0);
}
/* front() (1.5.5): front-codes words in the order ord (a word shares its start with the word before, except at every
 * block-th word): writes the shared lengths and the new lengths as unsigned LEB128 varints (pv, sv) and the new bytes
 * (sb), and their three lengths to lens. The same bytes as frontWords + varints in JS. */
static inline u32 leb(u8*o,u32 v){ u32 n=0; while(v>=128){ o[n++]=(u8)(v|128); v>>=7; } o[n++]=(u8)v; return n; }
__attribute__((export_name("front"))) void front(u32 k,const u8*all,const u32*wOff,const u32*wLen,const u32*ord,u32 block,u8*pv,u8*sv,u8*sb,u32*lens){
  u32 pp=0,sp=0,bp=0,pl=0; const u8*prev=all;
  for(u32 i=0;i<k;i++){
    u32 w=ord[i],l=wLen[w],m=(i&(block-1))?(pl<l?pl:l):0,j=0; const u8*p=all+wOff[w];
    while(j<m && prev[j]==p[j]) j++;
    pp+=leb(pv+pp,j); sp+=leb(sv+sp,l-j); if(l>j) __builtin_memcpy(sb+bp,p+j,l-j); bp+=l-j; prev=p; pl=l;
  }
  lens[0]=pp; lens[1]=sp; lens[2]=bp;
}
/* unfront(): rebuilds front-coded words. pre[i] bytes are shared with the word before, then sl[i] new bytes come from
 * suf. Writes the words one after another at out; returns the total length. */
__attribute__((export_name("unfront"))) u32 unfront(u32 k,const u32*pre,const u32*sl,const u8*suf,u8*out){
  u32 p=0,q=0,last=0;
  for(u32 i=0;i<k;i++){ u32 a=pre[i],b=sl[i]; if(a) __builtin_memcpy(out+p,out+last,a); __builtin_memcpy(out+p+a,suf+q,b); q+=b; last=p; p+=a+b; }
  return p;
}
/* dates(): n fixed-form date-times (format 1's W forms: f bit 1 no fraction, bit 2 space instead of T, bit 4 six fraction
 * digits) back to back in all (len NUL = null, adds no bytes) -> epoch ms (us for bit 4) in out, NaN for null. Returns the
 * null count, or NUL when a value is not exactly that form or not a real date-time from 1970 on (the checks of flat.js dateAt).
 * Format 3 (2.0): bit 16 = every text ends in Z, bit 32 = years 1 to 1969 are taken too (negative numbers). */
static inline int dg(const u8*p,int k){ int r=0; for(;k>0;k--,p++){ u32 c=(u32)*p-48u; if(c>9u) return -1; r=r*10+(int)c; } return r; }
static const u8 DIM[12]={31,28,31,30,31,30,31,31,30,31,30,31};
__attribute__((export_name("dates"))) u32 dates(u32 n,const u8*all,const u32*lens,u32 f,double*out){
  u32 z=(f&16)?1:0, w=((f&4)?26:(f&1)?19:23)+z, nf=(f&1)?0:(f&4)?6:3, nulls=0, o=0; int y0=(f&32)?1:1970; u8 sep=(f&2)?32:84; int last=-1; long long day=0;
  for(u32 i=0;i<n;i++){
    u32 l=lens[i]; if(l==NUL){ out[i]=__builtin_nan(""); nulls++; continue; }
    if(l!=w) return NUL;
    const u8*p=all+o; o+=w;
    if(p[4]!=45||p[7]!=45||p[10]!=sep||p[13]!=58||p[16]!=58||(nf&&p[19]!=46)||(z&&p[w-1]!=90)) return NUL;
    int y=dg(p,4),mo=dg(p+5,2),d=dg(p+8,2),h=dg(p+11,2),mi=dg(p+14,2),se=dg(p+17,2),fr=nf?dg(p+20,(int)nf):0;
    if(y<y0||mo<1||mo>12||d<1||h<0||h>23||mi<0||mi>59||se<0||se>59||fr<0) return NUL;
    int key=(y*100+mo)*100+d;
    if(key!=last){
      int leap=(y%4==0&&(y%100!=0||y%400==0)); if(d>DIM[mo-1]+(mo==2&&leap)) return NUL;
      int yy=mo<=2?y-1:y, era=yy/400, yoe=yy-era*400, doy=(153*(mo+(mo>2?-3:9))+2)/5+d-1, doe=yoe*365+yoe/4-yoe/100+doy;
      day=((long long)era*146097+doe-719468)*86400000LL; last=key;
    }
    long long t=day+((long long)(h*60+mi)*60+se)*1000LL;
    if(f&4){ t=t*1000LL+fr; if(t>9007199254740991LL||t<-9007199254740991LL) return NUL; } else t+=fr;
    out[i]=(double)t;
  }
  return nulls;
}
/* dedup8(): ids of n 8-byte keys, one per distinct key (date numbers on read: one text per distinct value). tab: 2 * cap u32
 * slots (cap a power of 2, at least 2n). Whole numbers in [lo, lo + cap) are looked up directly in the first cap slots (1.6.0:
 * taxi times of one month are seconds within a few million of each other, and a direct slot skips the hashing, the probes
 * and the read back of the key); the rest (other numbers, NaN, outliers) go through a hash table in the second cap slots,
 * cleared only when the first such key turns up. Writes ids per row and each distinct key's first row; returns the count. */
__attribute__((export_name("dedup8"))) u32 dedup8(u32 n,const u64*keys,u32*ids,u32*first,u32*tab,u32 cap,double lo){
  u32 mask=cap-1,k=0,*ht=tab+cap,hc=0; const double*dv=(const double*)keys; double dc=(double)cap;
  for(u32 i=0;i<cap;i++) tab[i]=NUL;
  for(u32 i=0;i<n;i++){
    double r=dv[i]-lo; u32 id;
    if(r>=0.0 && r<dc){ u32 s=(u32)r; if((double)s==r){ id=tab[s]; if(id==NUL){ tab[s]=id=k; first[k++]=i; } ids[i]=id; continue; } }
    if(!hc){ for(u32 j=0;j<cap;j++) ht[j]=NUL; hc=1; }
    u64 x=keys[i]; u32 h=(u32)(x^(x>>29))*0x9E3779B1u; h^=(u32)(x>>32)*0x85EBCA77u; h^=h>>15; u32 s=h&mask;
    for(;;){ id=ht[s]; if(id==NUL){ ht[s]=id=k; first[k++]=i; break; } if(keys[first[id]]==x) break; s=(s+1)&mask; }
    ids[i]=id;
  }
  return k;
}
/* dtext(): n stored date numbers (form f as in dates(); bit 8: whole seconds) -> their texts, each followed by a 0 byte, in
 * out (w + 1 bytes apiece). Day and time are split in doubles and the calendar works on 32-bit numbers (dateCol in flat.js
 * does the same with 64-bit steps; this is the read path of format 2 date columns). Returns 1 if a value is out of range
 * or not whole, else 0. Bits 16 and 32 as in dates(). */
static const char D2[201]="00010203040506070809101112131415161718192021222324252627282930313233343536373839404142434445464748495051525354555657585960616263646566676869707172737475767778798081828384858687888990919293949596979899";
__attribute__((export_name("dtext"))) u32 dtext(u32 n,const double*v,u32 f,u8*out){
  u32 sec=f&8, us=f&4, nf=(f&1)?0:us?6:3, z=(f&16)?1:0, w=((f&4)?26:(f&1)?19:23)+z; u8 sep=(f&2)?32:84; int lastDay=-2147483647; u8 ymd[10]; if(f>63) return 1;
  double unit=sec?1.0:us?1e6:1e3, lim=us?9007199254740991.0:253402300799999.0, scale=sec?(us?1e6:1e3):1.0, low=!(f&32)?0.0:us?-9007199254740991.0:-62135596800000.0;
  for(u32 i=0;i<n;i++,out+=w+1){
    double x=v[i]; if(!(x*scale>=low) || x*scale>lim || (double)(long long)x!=x) return 1;
    double dd=__builtin_floor(x/(86400.0*unit)); int day=(int)dd; double r=x-dd*86400.0*unit;   /* exact: whole numbers below 2^53 */
    u32 s_,fr=0;
    if(sec) s_=(u32)r; else { double q=__builtin_floor(r/unit); s_=(u32)q; fr=(u32)(r-q*unit); }
    if(us&&sec) fr=0;
    if(day!=lastDay){
      lastDay=day; int z=day+719468, era=(z>=0?z:z-146096)/146097; u32 doe=(u32)(z-era*146097), yoe=(doe-doe/1460+doe/36524-doe/146096)/365; int y=(int)yoe+era*400; u32 doy=doe-(365*yoe+yoe/4-yoe/100), mp=(5*doy+2)/153, d=doy-(153*mp+2)/5+1, mo=mp<10?mp+3:mp-9; if(mo<=2) y++;
      if(y>9999||y<1) return 1;
      ymd[0]=D2[2*(y/100)]; ymd[1]=D2[2*(y/100)+1]; ymd[2]=D2[2*(y%100)]; ymd[3]=D2[2*(y%100)+1]; ymd[4]=45; ymd[5]=D2[2*mo]; ymd[6]=D2[2*mo+1]; ymd[7]=45; ymd[8]=D2[2*d]; ymd[9]=D2[2*d+1];
    }
    u32 hh=s_/3600, mm=(s_-hh*3600)/60, ss=s_-hh*3600-mm*60;
    __builtin_memcpy(out,ymd,10); out[10]=sep; out[11]=D2[2*hh]; out[12]=D2[2*hh+1]; out[13]=58; out[14]=D2[2*mm]; out[15]=D2[2*mm+1]; out[16]=58; out[17]=D2[2*ss]; out[18]=D2[2*ss+1];
    if(nf){ out[19]=46; if(nf==3){ out[20]=(u8)(48+fr/100); out[21]=D2[2*(fr%100)]; out[22]=D2[2*(fr%100)+1]; }
      else { u32 a=fr/1000,b=fr%1000; out[20]=(u8)(48+a/100); out[21]=D2[2*(a%100)]; out[22]=D2[2*(a%100)+1]; out[23]=(u8)(48+b/100); out[24]=D2[2*(b%100)]; out[25]=D2[2*(b%100)+1]; } }
    if(z) out[w-1]=90;
    out[w]=0;
  }
  return 0;
}
