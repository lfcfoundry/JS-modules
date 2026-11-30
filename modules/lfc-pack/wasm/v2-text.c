/* text.c: word finding and sorting for LFCP format 2 text columns (wasm32, no libc).
 * Copyright (c) 2026 LFC Foundry. MIT License.
 * dedup(): rows are byte ranges in one buffer (len 0xFFFFFFFF = null). Writes a code per row (first-seen word ids;
 * null = k) and each word's offset and length; returns k. sortw(): orders word ids by their bytes (merge sort). unfront(): rebuilds front-coded words. */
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
static inline int cmpw(const u8*all,const u32*wOff,const u32*wLen,u32 a,u32 b){
  const u8*x=all+wOff[a],*y=all+wOff[b]; u32 la=wLen[a],lb=wLen[b],m=la<lb?la:lb;
  for(u32 i=0;i<m;i++){ if(x[i]!=y[i]) return (int)x[i]-(int)y[i]; }
  return la<lb?-1:la>lb?1:0;
}
/* bottom-up merge sort of ids[0..k) by word bytes; tmp has k slots */
__attribute__((export_name("sortw"))) void sortw(u32 k,const u8*all,const u32*wOff,const u32*wLen,u32*ids,u32*tmp){
  for(u32 i=0;i<k;i++) ids[i]=i;
  /* insertion sort runs of 16 */
  for(u32 s=0;s<k;s+=16){ u32 e=s+16<k?s+16:k; for(u32 i=s+1;i<e;i++){ u32 v=ids[i],j=i; while(j>s && cmpw(all,wOff,wLen,ids[j-1],v)>0){ ids[j]=ids[j-1]; j--; } ids[j]=v; } }
  u32 *a=ids,*b=tmp;
  for(u32 w=16;w<k;w<<=1){
    for(u32 s=0;s<k;s+=2*w){ u32 m=s+w<k?s+w:k,e=s+2*w<k?s+2*w:k,i=s,j=m,o=s;
      while(i<m&&j<e) b[o++]= cmpw(all,wOff,wLen,a[j],a[i])<0 ? a[j++] : a[i++];
      while(i<m) b[o++]=a[i++]; while(j<e) b[o++]=a[j++]; }
    u32*t=a;a=b;b=t;
  }
  if(a!=ids) for(u32 i=0;i<k;i++) ids[i]=a[i];
}
/* unfront(): rebuilds front-coded words. pre[i] bytes are shared with the word before, then sl[i] new bytes come from
 * suf. Writes the words one after another at out; returns the total length. */
__attribute__((export_name("unfront"))) u32 unfront(u32 k,const u32*pre,const u32*sl,const u8*suf,u8*out){
  u32 p=0,q=0,last=0;
  for(u32 i=0;i<k;i++){ u32 a=pre[i],b=sl[i]; if(a) __builtin_memcpy(out+p,out+last,a); __builtin_memcpy(out+p+a,suf+q,b); q+=b; last=p; p+=a+b; }
  return p;
}
