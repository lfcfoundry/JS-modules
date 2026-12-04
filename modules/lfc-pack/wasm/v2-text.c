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
