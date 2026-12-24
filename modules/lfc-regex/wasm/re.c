// LFC-regex engine. Copyright (c) 2026 LFC Foundry. MIT License.
// Lazy DFA (forward, leftmost-first; reverse, longest) + SIMD candidate finder + memoized backtracker for groups, lookaround and back references.
#include <stdint.h>
#include <wasm_simd128.h>
typedef uint8_t u8; typedef uint16_t u16; typedef uint32_t u32; typedef uint64_t u64;
#define EXP(n) __attribute__((export_name(#n)))
extern u8 __heap_base;
void *memset(void *d,int c,unsigned long n){__builtin_memset(d,c,n);return d;}
void *memcpy(void *d,const void *s,unsigned long n){__builtin_memcpy(d,s,n);return d;}
// ---- small allocator: header [size], first fit, joins neighbors on free
typedef struct Blk{u32 size;u32 free;}Blk; static u32 heap0,heapN;
static int growTo(u32 end){u32 have=__builtin_wasm_memory_size(0)<<16;if(end<=have)return 1;return __builtin_wasm_memory_grow(0,(end-have+65535)>>16)!=(unsigned long)-1;}
EXP(alloc) u32 ralloc(u32 n){n=(n+31)&~15u;if(!heap0){heap0=heapN=((u32)&__heap_base+15)&~15u;}
  u32 p=heap0;while(p<heapN){Blk*b=(Blk*)p;if(b->free){u32 q;while((q=p+b->size)<heapN&&((Blk*)q)->free)b->size+=((Blk*)q)->size;
      if(b->size>=n){if(b->size>=n+64){Blk*c=(Blk*)(p+n);c->size=b->size-n;c->free=1;b->size=n;}b->free=0;return p+16;}
      if(p+b->size>=heapN){heapN=p;break;}}p+=b->size;}
  if(!growTo(heapN+n+64))return 0;p=heapN;heapN+=n;((Blk*)p)->size=n;((Blk*)p)->free=0;return p+16;}
EXP(release) void rfree(u32 p){if(p)((Blk*)(p-16))->free=1;}
// ---- program. inst = 4 u32: op, a, b, c
enum{CHAR,SPLIT,LOOK,MATCH,CAP,RESET,JMP,BREF,AROUND,FAIL,XLOOK};   // XLOOK: a look-around whose answer for every place was worked out beforehand. a: which one*2+negative, b: next
enum{L_BOL=1,L_EOL=2,L_MBOL=4,L_MEOL=8,L_WB=16,L_NWB=32};
enum{F_START=1,F_LF=2,F_WORD=4,F_MATCH=8,F_MID=16};
typedef struct{u32 op,a,b,c;}In;
typedef struct{In*in;u32 n;u16*tri;u32 looks;}Prog;     // tri: node*256 -> 0 dead, 1 done, else node
typedef struct{u8 lo[16];u32 calls,far;}Run;            // bytes that keep a state where it is, so whole stretches can be passed 16 at a time
typedef struct{Prog*p;u8*run;Run*runs;u32 nrun,line,wide;u32 start,longest,ncls,sh;u8 cls[256];u8 rep[257];u32*trans;u32 nst,maxst;u32*soff;u32*pool;u32 npool,maxpool;u32*hash;u32 hmask;u32 init[8];u32 startLen;u32 *startEl;u32 resets;u32 noacc;u32*sp;u32*dn;u32*stk;u32*l1;u32*l2;u32 k,cb;}Dfa;
static const u8*LK;static u32 XB;EXP(setLk) void setLk(const u8*p){LK=p;}   // one byte a place: a bit for each look-around that holds there
#define UNK 0x10000000u
#define DEAD 0x20000000u
#define ACC 0x40000000u
#define MAT 0x80000000u
#define IDM 0x0fffffffu
static inline int isw(u32 b){return (b|32)-'a'<26||b-'0'<10||b=='_';}
static inline u32 ctx(int b){return b<0?F_START:(b=='\n'||b=='\r')?F_LF:isw(b)?F_WORD:0;}
static int holds(u32 k,u32 pv,u32 nx){switch(k){case L_BOL:return pv&F_START;case L_EOL:return nx&F_START;case L_MBOL:return pv&(F_START|F_LF);case L_MEOL:return nx&(F_START|F_LF);
  case L_WB:return !!(pv&F_WORD)!=!!(nx&F_WORD);default:return !!(pv&F_WORD)==!!(nx&F_WORD);}}
EXP(newProg) Prog* newProg(u32 n,u32 nodes){Prog*p=(Prog*)ralloc(sizeof(Prog));if(!p)return 0;p->in=(In*)ralloc(n*16);p->n=n;p->tri=(u16*)ralloc(nodes*512);p->looks=0;if(!p->in||!p->tri){rfree((u32)p->in);rfree((u32)p->tri);rfree((u32)p);return 0;}return p;}
EXP(progIn) u32 progIn(Prog*p){return (u32)p->in;} EXP(progTri) u32 progTri(Prog*p){return (u32)p->tri;}
EXP(freeProg) void freeProg(Prog*p){rfree((u32)p->in);rfree((u32)p->tri);rfree((u32)p);}
static void dreset(Dfa*d){memset(d->run,0,d->maxst);d->nrun=0;d->nst=0;d->npool=0;memset(d->hash,0,(d->hmask+1)*4);for(int i=0;i<8;i++)d->init[i]=UNK;d->resets++;}
EXP(freeDfa) void freeDfa(Dfa*d){rfree((u32)d->run);rfree((u32)d->runs);rfree((u32)d->trans);rfree((u32)d->soff);rfree((u32)d->pool);rfree((u32)d->hash);rfree((u32)d->sp);rfree((u32)d->dn);rfree((u32)d->stk);rfree((u32)d->l1);rfree((u32)d->l2);rfree((u32)d->startEl);rfree((u32)d);}
EXP(newDfa) Dfa* newDfa(Prog*p,u32 start,u32 longest,u32 kb,u32 k){Dfa*d=(Dfa*)ralloc(sizeof(Dfa));if(!d)return 0;memset(d,0,sizeof(Dfa));d->p=p;d->start=start;d->longest=longest;
  p->looks=0;for(u32 i=0;i<p->n;i++){if(p->in[i].op==LOOK)p->looks|=p->in[i].a;if(p->in[i].op==XLOOK)p->looks|=256;}
  // byte classes: bytes that every table node treats alike
  u32 nodes=0;for(u32 i=0;i<p->n;i++)if(p->in[i].op==CHAR&&p->in[i].b>nodes)nodes=p->in[i].b; u32 nn=p->in[0].a;(void)nodes;
  u32 nc=0;u32 sig[256];for(u32 b=0;b<256;b++){u32 h=2166136261u;for(u32 k=2;k<nn;k++)h=(h^p->tri[k*256+b])*16777619u,h^=h>>15;if(p->looks){if(p->looks&(L_WB|L_NWB))h=h*31+isw(b);if(p->looks&(L_MBOL|L_MEOL))h=h*31+(b==10||b==13);}
    u32 j;for(j=0;j<nc;j++)if(sig[j]==h){int ok=1;u32 r=d->rep[j];for(u32 k=2;k<nn&&ok;k++)ok=p->tri[k*256+b]==p->tri[k*256+r];if(ok&&p->looks)ok=(isw(b)==isw(r))&&((b==10||b==13)==(r==10||r==13));if(ok)break;}
    if(j==nc){sig[nc]=h;d->rep[nc++]=b;}d->cls[b]=j;}
  d->ncls=nc+1;u32 sh=1;while((1u<<sh)<d->ncls)sh++;d->cb=sh;d->k=k;sh+=k;d->sh=sh;                          // class nc is the end of the text
  u32 bytes=kb<<10;d->maxst=bytes/2/(4u<<sh);if(d->maxst<64)d->maxst=64;if(d->maxst>60000)d->maxst=60000;d->maxpool=bytes/8;if(d->maxpool<p->n*70)d->maxpool=p->n*70;
  d->run=(u8*)ralloc(d->maxst+16);d->runs=(Run*)ralloc(32*sizeof(Run));d->trans=(u32*)ralloc((d->maxst<<sh)*4);d->soff=(u32*)ralloc((d->maxst+1)*4);d->pool=(u32*)ralloc(d->maxpool*4);u32 hs=256;while(hs<d->maxst*2)hs*=2;d->hmask=hs-1;d->hash=(u32*)ralloc(hs*4);
  d->sp=(u32*)ralloc(p->n*4);d->dn=(u32*)ralloc(p->n*4);d->stk=(u32*)ralloc(p->n*8+64);d->l1=(u32*)ralloc(p->n*4+16);d->l2=(u32*)ralloc(p->n*4+16);d->startEl=(u32*)ralloc(p->n*4+16);d->startLen=0;
  if(!d->run||!d->runs||!d->trans||!d->soff||!d->pool||!d->hash||!d->sp||!d->dn||!d->stk||!d->l1||!d->l2||!d->startEl){freeDfa(d);return 0;}
  dreset(d);d->resets=0;return d;}
EXP(noAcc) void noAcc(Dfa*d){d->noacc=1;}
EXP(setLine) void setLine(Dfa*d,u32 line,u32 wide){d->line=line;d->wide=wide;}
static u32 dcount;
static inline int seen(Dfa*d,u32 pc){u32 s=d->sp[pc];if(s<dcount&&d->dn[s]==pc)return 1;d->sp[pc]=dcount;d->dn[dcount++]=pc;return 0;}
// adds pc and all it reaches without reading; look tests stay in the list unless known (nx>=0)
static u32 closure(Dfa*d,u32 pc,u32*out,u32 n,u32 pv,int nx){u32*st=d->stk;u32 k=0;In*in=d->p->in;st[k++]=pc;
  while(k){pc=st[--k];for(;;){if(seen(d,pc))break;In*i=in+pc;
      if(i->op==SPLIT){st[k++]=i->b;pc=i->a;continue;}if(i->op==JMP||i->op==CAP||i->op==RESET){pc=i->a;continue;}
      if(i->op==LOOK&&nx>=0){if(holds(i->a,pv,nx)){pc=i->b;continue;}break;}
      if(i->op==XLOOK&&nx>=0){if((XB>>(i->a>>1)&1)!=(i->a&1)){pc=i->b;continue;}break;}
      if(i->op==FAIL)break;out[n++]=pc;break;}}return n;}
static u32 intern(Dfa*d,u32*el,u32 n,u32 fl){u32 h=fl*0x9E3779B1u+n;for(u32 i=0;i<n;i++)h=(h^el[i])*0x01000193u,h^=h>>13;h^=h>>16;
  for(u32 j=h&d->hmask;;j=(j+1)&d->hmask){u32 s=d->hash[j];if(!s){
      if(d->nst>=d->maxst||d->npool+n+2>d->maxpool)return UNK;
      u32 id=d->nst++;d->hash[j]=id+1;d->soff[id]=d->npool;u32*q=d->pool+d->npool;q[0]=fl;q[1]=n;for(u32 i=0;i<n;i++)q[2+i]=el[i];d->npool+=n+2;
      u32*t=d->trans+(id<<d->sh);for(u32 i=0;i<(1u<<d->sh);i++)t[i]=UNK;u32 v=id<<d->sh;if(fl&F_MATCH)v|=MAT;
      else if(!d->noacc&&!(fl&F_MID)&&n==d->startLen&&n){u32 i=0;while(i<n&&el[i]==d->startEl[i])i++;if(i==n)v|=ACC;}
      return (d->trans[(id<<d->sh)+(1u<<d->sh)-1]=UNK,v);}
    u32*q=d->pool+d->soff[s-1];if(q[0]==fl&&q[1]==n){u32 i=0;while(i<n&&q[2+i]==el[i])i++;if(i==n){u32 v=(s-1)<<d->sh;if(fl&F_MATCH)v|=MAT;else if(!d->noacc&&!(fl&F_MID)&&n==d->startLen&&n){i=0;while(i<n&&el[i]==d->startEl[i])i++;if(i==n)v|=ACC;}return v;}}}}
static u32 needPv(Dfa*d,u32 f){u32 k=d->p->looks,m=0;if(k&(L_BOL|L_MBOL))m|=F_START;if(k&L_MBOL)m|=F_LF;if(k&(L_WB|L_NWB))m|=F_WORD;return f&m;}
static u32 initState(Dfa*d,u32 pv){pv=needPv(d,pv);u32 v=d->init[pv];if(v!=UNK)return v;dcount=0;u32 n=closure(d,d->start,d->l1,0,pv,-1);
  if(!d->startLen){d->startLen=n;for(u32 i=0;i<n;i++)d->startEl[i]=d->l1[i];}
  v=intern(d,d->l1,n,pv);if(v==UNK){dreset(d);v=intern(d,d->l1,n,pv);}return d->init[pv]=v;}
// one step of the subset construction. *full is set when the cache was emptied
static u32 stepSlow(Dfa*d,u32 sid,u32 c){u32 id=(sid&IDM)>>d->sh;u32*q=d->pool+d->soff[id];u32 fl=q[0],n=q[1];u32*el=q+2;Prog*p=d->p;In*in=p->in;u32 c0=c&((1u<<d->cb)-1);XB=c>>d->cb;int eoi=c0==d->ncls-1;u32 b=d->rep[c0];
  if(!(fl&F_MID)&&p->looks){int any=0;for(u32 i=0;i<n;i++){u32 o=in[el[i]&0xffff].op;if(o==LOOK||o==XLOOK){any=1;break;}}
    if(any){u32 nx=eoi?F_START:ctx(b);dcount=0;u32 m=0;for(u32 i=0;i<n;i++)m=closure(d,el[i]&0xffff,d->l1,m,fl,nx);el=d->l1;n=m;}}
  u32 nfl=0,m=0;dcount=0;int mid=0;
  for(u32 i=0;i<n;i++){u32 pc=el[i]&0xffff,node=el[i]>>16;In*x=in+pc;if(x->op==MATCH){nfl|=F_MATCH;if(!d->longest)break;continue;}if(eoi||x->op!=CHAR)continue;
    u32 t=p->tri[(node?node:x->b)*256+b];if(!t)continue;if(t==1)m=closure(d,x->a,d->l2,m,0,-1);else{mid=1;d->l2[m++]=pc|t<<16;}}
  if(!m&&!nfl)return d->trans[(sid&IDM)+c]=DEAD;
  if(mid)nfl|=F_MID;else if(!eoi)nfl|=needPv(d,ctx(b));
  u32 v=intern(d,d->l2,m,nfl);if(v==UNK){dreset(d);v=intern(d,d->l2,m,nfl);return v;}              // the old state is gone: do not link it
  if(!m)v=(v&~ACC);d->trans[(sid&IDM)+c]=v;return v;}
// ---- candidate finder: up to 3 byte positions, 8 buckets, nibble tables
typedef struct{u32 on,npos,off[3];u8 lo[3][16],hi[3][16];u8 full[3][256];u32 minLen,calls,skipped,offs,base,mask,inner,hit;u8 back[256];}Pre;
EXP(newPre) Pre* newPre(void){Pre*p=(Pre*)ralloc(sizeof(Pre));memset(p,0,sizeof(Pre));return p;}
#define NOHIT 0xffffffffu
static u32 pre(Pre*f,const u8*t,u32 p,u32 n){if(n<f->minLen)return n;u32 last=n-f->minLen,np=f->npos;
  if(p-f->base<16){u32 m=f->mask>>(p-f->base);if(m)return p+__builtin_ctz(m);p=f->base+16;}
  const u8*a=t+f->off[0],*b=t+f->off[np>1?1:0],*c=t+f->off[np>2?2:0];
  v128_t l0=wasm_v128_load(f->lo[0]),h0=wasm_v128_load(f->hi[0]),l1=wasm_v128_load(f->lo[1]),h1=wasm_v128_load(f->hi[1]),l2=wasm_v128_load(f->lo[2]),h2=wasm_v128_load(f->hi[2]),m=wasm_i8x16_splat(15),z=wasm_i8x16_splat(0);
#define SH(x,L,H) wasm_v128_and(wasm_i8x16_swizzle(L,wasm_v128_and(x,m)),wasm_i8x16_swizzle(H,wasm_u8x16_shr(x,4)))
#define HIT if(wasm_v128_any_true(r)){u32 k=~wasm_i8x16_bitmask(wasm_i8x16_eq(r,z))&0xffff;f->base=p;f->mask=k;return p+__builtin_ctz(k);}
  if(np==1)for(;p+16<=last+1;p+=16){v128_t x=wasm_v128_load(a+p),r=SH(x,l0,h0);HIT}
  else if(np==2)for(;p+16<=last+1;p+=16){v128_t x=wasm_v128_load(a+p),y=wasm_v128_load(b+p),r=wasm_v128_and(SH(x,l0,h0),SH(y,l1,h1));HIT}
  else for(;p+16<=last+1;p+=16){v128_t x=wasm_v128_load(a+p),y=wasm_v128_load(b+p),w=wasm_v128_load(c+p),r=wasm_v128_and(wasm_v128_and(SH(x,l0,h0),SH(y,l1,h1)),SH(w,l2,h2));HIT}
  for(;p<=last;p++){u32 r=f->full[0][a[p]];if(np>1)r&=f->full[1][b[p]];if(np>2)r&=f->full[2][c[p]];if(r)return p;}return n;}
// inner finder: the rare piece sits inside the match, and only bytes of 'back' can stand between the start and it. Gives the first place a match could start
static inline u32 seek(Pre*f,const u8*t,u32 p,u32 n){if(!f->inner)return f->calls++,pre(f,t,p,n);
  if(f->hit!=NOHIT&&p<=f->hit)return p;f->calls++;u32 h=pre(f,t,p,n);if(h>=n)return n;f->hit=h;while(h>p&&f->back[t[h-1]])h--;return h;}
// ---- long stretches that leave the search in the same state ("anything up to the end of the line")
#define SELF(v,s) (((v)&~(MAT|ACC))==(s))
static void runTable(Dfa*d,u32 s,Run*r){memset(r->lo,0,16);for(u32 b=0;b<128;b++)if(!SELF(d->trans[s+d->cls[b]],s))r->lo[b&15]|=1<<(b>>4);}
static Run*runOf(Dfa*d,u32 s){u8*g=d->run+(s>>d->sh);if(*g>=8)return *g==255?0:d->runs+(*g-8);if(++*g<8)return 0;if(d->nrun==32){*g=255;return 0;}Run*r=d->runs+d->nrun;*g=8+d->nrun++;r->calls=r->far=0;runTable(d,s,r);return r;}
static void runNote(Dfa*d,u32 s,Run*r,u32 far){r->far+=far;if(++r->calls==32){if(r->far<32*24)d->run[s>>d->sh]=255;r->calls=r->far=0;}}
#define EXITS(x) wasm_v128_or(wasm_i8x16_shr(x,7),wasm_i8x16_ne(wasm_v128_and(wasm_i8x16_swizzle(L,wasm_v128_and(x,m)),wasm_i8x16_swizzle(H,wasm_u8x16_shr(x,4))),z))
#define RUNV v128_t L=wasm_v128_load(r->lo);const v128_t m=wasm_i8x16_splat(15),z=wasm_i8x16_splat(0),H=wasm_i8x16_const(1,2,4,8,16,32,64,(char)128,0,0,0,0,0,0,0,0);
static u32 __attribute__((noinline)) runFwd(Dfa*d,u32 s,const u8*t,u32 p,u32 n){Run*r=runOf(d,s);if(!r)return p;u32 a=p;RUNV
  for(;;){while(p+16<=n){v128_t x=wasm_v128_load(t+p);u32 k=wasm_i8x16_bitmask(EXITS(x));if(k){p+=__builtin_ctz(k);break;}p+=16;}
    while(p<n&&t[p]<128&&!(r->lo[t[p]&15]>>(t[p]>>4)&1))p++;
    if(p<n&&t[p]<128&&SELF(d->trans[s+d->cls[t[p]]],s)){runTable(d,s,r);L=wasm_v128_load(r->lo);continue;}break;}
  runNote(d,s,r,p-a);return p;}
static u32 __attribute__((noinline)) runRev(Dfa*d,u32 s,const u8*t,u32 p,u32 p0){Run*r=runOf(d,s);if(!r)return p;u32 a=p;RUNV
  for(;;){while(p>=p0+16){v128_t x=wasm_v128_load(t+p-16);u32 k=wasm_i8x16_bitmask(EXITS(x));if(k){p-=16-(32-__builtin_clz(k));break;}p-=16;}
    while(p>p0&&t[p-1]<128&&!(r->lo[t[p-1]&15]>>(t[p-1]>>4)&1))p--;
    if(p>p0&&t[p-1]<128&&SELF(d->trans[s+d->cls[t[p-1]]],s)){runTable(d,s,r);L=wasm_v128_load(r->lo);continue;}break;}
  runNote(d,s,r,a-p);return p;}
// ---- search. text is t[0..n); returns end of the leftmost-first match at or after p, or -1
#ifndef GAIN
#define GAIN 10
#endif
static u32 __attribute__((noinline)) stay(const u32*T,const u8*cls,const u8*t,u32 p,u32 n,u32 v){while(p+1<n&&T[cls[t[p+1]]]==v)p++;return p;}
// W: the pattern has an open loop over nearly every letter, so look out for long stretches
static inline __attribute__((always_inline)) int fwdW(Dfa*d,Pre*f,const u8*t,u32 p,u32 n,const int W){u32 s=initState(d,ctx(p?t[p-1]:-1));int last=-1;const u8*cls=d->cls;const u32*T=d->trans;u32 use=f&&f->on;
  if(!d->startLen)return -1;
  for(;;){
    if((s&ACC)&&use&&last<0){u32 q=seek(f,t,p,n);if(q>=n)return -1;while(q>p&&(t[q]&0xC0)==0x80)q--;f->skipped+=q-p;if(f->calls>=512){if(f->skipped<512*GAIN){d->noacc=1;f->on=0;dreset(d);use=0;s=initState(d,ctx(p?t[p-1]:-1))&IDM;goto go;}f->calls=f->skipped=0;}if(q!=p){p=q;s=initState(d,ctx(p?t[p-1]:-1));}}
    s&=IDM;go:
    if(p>=n)break;
    u32 v=T[s+cls[t[p]]];
    while(v<UNK){s=v;p++;                                         // the hot loop, 4 bytes a turn
      if(p+4<=n){u32 o=s,a=T[s+cls[t[p]]];if(a>=UNK){v=a;break;}u32 b=T[a+cls[t[p+1]]];if(b>=UNK){s=a;p++;v=b;break;}u32 c=T[b+cls[t[p+2]]];if(c>=UNK){s=b;p+=2;v=c;break;}v=T[c+cls[t[p+3]]];s=c;p+=3;if(W&&v==s&&s==o&&d->run[s>>d->sh]!=255)p=runFwd(d,s,t,p+1,n)-1;}
      else{if(p>=n)goto end;v=T[s+cls[t[p]]];}}
    if(v==UNK)v=stepSlow(d,s,cls[t[p]]);
    if(v==DEAD)return last;
    if(v&MAT){if(W&&(v&IDM)==s){if(d->run[s>>d->sh]!=255)p=runFwd(d,s,t,p+1,n)-1;p=stay(T+s,cls,t,p,n,v);}last=p;}
    p++;s=v;
  }
end:;u32 v=T[s+d->ncls-1];if(v==UNK)v=stepSlow(d,s,d->ncls-1);if(v!=DEAD&&(v&MAT))last=n;return last;}
static int __attribute__((noinline)) fwd1(Dfa*d,Pre*f,const u8*t,u32 p,u32 n){return fwdW(d,f,t,p,n,1);}
static int __attribute__((noinline)) fwd0(Dfa*d,Pre*f,const u8*t,u32 p,u32 n){return fwdW(d,f,t,p,n,0);}
// the same with look-around answers beside the text
static int __attribute__((noinline)) fwdK(Dfa*d,Pre*f,const u8*t,u32 p,u32 n){u32 s=initState(d,ctx(p?t[p-1]:-1));int last=-1;const u8*cls=d->cls;const u32*T=d->trans;const u8*lk=LK;u32 cb=d->cb,use=f&&f->on;if(!d->startLen)return -1;
  for(;;){if((s&ACC)&&use&&last<0){u32 q=seek(f,t,p,n);if(q>=n)return -1;while(q>p&&(t[q]&0xC0)==0x80)q--;f->skipped+=q-p;if(f->calls>=512){if(f->skipped<512*GAIN){d->noacc=1;f->on=0;dreset(d);use=0;s=initState(d,ctx(p?t[p-1]:-1));}else f->calls=f->skipped=0;}if(use&&q!=p){p=q;s=initState(d,ctx(p?t[p-1]:-1));}}
    s&=IDM;u32 v;for(;;){if(p>=n)goto end;v=T[s+(cls[t[p]]|(u32)lk[p]<<cb)];if(v>=UNK)break;s=v;p++;}
    if(v==UNK)v=stepSlow(d,s,cls[t[p]]|(u32)lk[p]<<cb);if(v==DEAD)return last;if(v&MAT)last=p;p++;s=v;}
end:;u32 c=(d->ncls-1)|(u32)lk[n]<<cb,v=T[s+c];if(v==UNK)v=stepSlow(d,s,c);if(v!=DEAD&&(v&MAT))last=n;return last;}
static int __attribute__((noinline)) revK(Dfa*d,const u8*t,u32 p0,u32 e,u32 n){u32 s=initState(d,ctx(e<n?t[e]:-1))&IDM;int last=-1;u32 p=e,cb=d->cb;for(;;){u32 c=(p>0?d->cls[t[p-1]]:d->ncls-1)|(u32)LK[p]<<cb,v=d->trans[s+c];if(v>=UNK){if(v==UNK)v=stepSlow(d,s,c);if(v==DEAD)return last;if(v&MAT)last=p;}if(p<=p0)return last;p--;s=v&IDM;}}
// answers one look-around for every place in one pass: back 0 reads forward (look-behind), 1 from the end (look-ahead)
EXP(mark) void mark(Dfa*d,const u8*t,u32 n,u8*lk,u32 bit,u32 back){u32 s=initState(d,F_START)&IDM,cb=d->cb;const u8*cls=d->cls;const u32*T=d->trans;u32 E=d->ncls-1;
  if(!back)for(u32 p=0;;p++){u32 c=(p<n?cls[t[p]]:E)|(u32)lk[p]<<cb,v=T[s+c];if(v>=UNK){if(v==UNK)v=stepSlow(d,s,c);if(v==DEAD)return;if(v&MAT)lk[p]|=bit;}if(p>=n)return;s=v&IDM;}
  for(u32 p=n;;p--){u32 c=(p?cls[t[p-1]]:E)|(u32)lk[p]<<cb,v=T[s+c];if(v>=UNK){if(v==UNK)v=stepSlow(d,s,c);if(v==DEAD)return;if(v&MAT)lk[p]|=bit;}if(!p)return;s=v&IDM;}}
// the same for a look-around of a single letter: tab holds 16 bytes as in Run (plain letters), na: letters beyond plain ones count
EXP(markSet) void markSet(const u8*tab,u32 na,const u8*t,u32 n,u8*lk,u32 bit,u32 behind){const v128_t L=wasm_v128_load(tab),m=wasm_i8x16_splat(15),z=wasm_i8x16_splat(0),B_=wasm_i8x16_splat((char)bit),H=wasm_i8x16_const(1,2,4,8,16,32,64,(char)128,0,0,0,0,0,0,0,0);u32 i=0;u8*o=lk+behind;
  for(;i+16<=n;i+=16){v128_t x=wasm_v128_load(t+i),h=wasm_i8x16_ne(wasm_v128_and(wasm_i8x16_swizzle(L,wasm_v128_and(x,m)),wasm_i8x16_swizzle(H,wasm_u8x16_shr(x,4))),z);if(na)h=wasm_v128_or(h,wasm_i8x16_shr(x,7));wasm_v128_store(o+i,wasm_v128_or(wasm_v128_load(o+i),wasm_v128_and(h,B_)));}
  for(;i<n;i++)if(t[i]<128?tab[t[i]&15]>>(t[i]>>4)&1:na)o[i]|=bit;
  if(na)for(i=0;i<n;i++)if((t[i]&0xC0)==0x80)lk[i]&=~bit;}
static inline int fwd(Dfa*d,Pre*f,const u8*t,u32 p,u32 n){if(d->k)return fwdK(d,f,t,p,n);return d->wide?fwd1(d,f,t,p,n):fwd0(d,f,t,p,n);}
// start of the match that ends at e, not before p0
static inline __attribute__((always_inline)) int revW(Dfa*d,const u8*t,u32 p0,u32 e,u32 n,const int W){
  if(d->line){u32 p=e;const v128_t a=wasm_i8x16_splat(10),b=wasm_i8x16_splat(13);while(p>=p0+16){v128_t x=wasm_v128_load(t+p-16);u32 k=wasm_i8x16_bitmask(wasm_v128_or(wasm_i8x16_eq(x,a),wasm_i8x16_eq(x,b)));if(k)return p-16+(32-__builtin_clz(k));p-=16;}while(p>p0&&t[p-1]!=10&&t[p-1]!=13)p--;return p;}
  u32 s=initState(d,ctx(e<n?t[e]:-1))&IDM;int last=-1;u32 p=e;const u8*cls=d->cls;const u32*T=d->trans;
  for(;;){u32 c=p>0?cls[t[p-1]]:d->ncls-1;u32 v=T[s+c];if(v>=UNK){if(v==UNK)v=stepSlow(d,s,c);if(v==DEAD)return last;if(v&MAT)last=p;}if(p<=p0)return last;p--;v&=IDM;if(W&&v==s&&d->run[s>>d->sh]!=255){u32 q=runRev(d,s,t,p,p0);if(q<p){if(T[s+cls[t[q]]]&MAT)last=q+1;p=q;}}s=v;}}
static int rev(Dfa*d,const u8*t,u32 p0,u32 e,u32 n){if(d->k)return revK(d,t,p0,e,n);return d->wide?revW(d,t,p0,e,n,1):revW(d,t,p0,e,n,0);}
static inline u32 clen(u8 b){return b<0xC0?1:b<0xE0?2:b<0xF0?3:4;}
// all matches from *pos; writes start,end pairs; returns how many. st[0]=next search place, st[1]=1 when finished
EXP(findAll) u32 findAll(Dfa*f,Dfa*r,Pre*pf,const u8*t,u32 n,u32*out,u32 cap,u32*st){u32 p=st[0],k=0;st[1]=0;if(pf)pf->base=0x80000000u,pf->hit=NOHIT;
  u32 full=f->resets>8;while(k<cap){if(p>n){st[1]=1;break;}if(!full&&f->resets>8)break;int e=fwd(f,pf,t,p,n);if(e<0){st[1]=1;break;}int s=r?rev(r,t,p,e,n):e;out[k*2]=s;out[k*2+1]=e;k++;p=(u32)e>(u32)s?(u32)e:(u32)e<n?e+clen(t[e]):n+1;}
  st[0]=p;return k;}
// near matches: like findAll, then each match is stretched to its longest form with the same edits (x: anchored, longest)
EXP(nearAll) u32 nearAll(Dfa*f,Dfa*r,Dfa*x,const u8*t,u32 n,u32*out,u32 cap,u32*st){u32 p=st[0],k=0;st[1]=0;
  while(k<cap){if(p>n){st[1]=1;break;}int e=fwd(f,0,t,p,n);if(e<0){st[1]=1;break;}int s=rev(r,t,p,e,n);if(x&&e>s){int e2=fwd(x,0,t,s,n);if(e2>e)e=e2;}out[k*2]=s;out[k*2+1]=e;k++;p=(u32)e>(u32)s?(u32)e:(u32)e<n?e+clen(t[e]):n+1;}
  st[0]=p;return k;}
EXP(countAll) u32 countAll(Dfa*f,Dfa*r,Pre*pf,const u8*t,u32 n,u32 needStart){u32 p=0,k=0;if(pf)pf->base=0x80000000u,pf->hit=NOHIT;while(p<=n){int e=fwd(f,pf,t,p,n);if(e<0)break;k++;u32 s=needStart?(u32)rev(r,t,p,e,n):p;p=(u32)e>s?(u32)e:(u32)e<n?e+clen(t[e]):n+1;}return k;}
// one answer per value: values are t[off[i]..off[i+1]-gap); out is one byte each
EXP(testEach) u32 testEach(Dfa*f,Pre*pf,const u8*t,const u32*off,u32 cnt,u32 gap,u8*out){u32 k=0,N=off[cnt]-gap;const u8*cls=f->cls;u32 use=pf&&pf->on,hitsN=0,far=0;if(pf)pf->base=0x80000000u,pf->hit=NOHIT;memset(out,0,cnt);
  if(!initState(f,F_START)&&!f->startLen)return 0;
  for(u32 i=0;i<cnt;i++){u32 a=off[i],e=off[i+1]-gap,p=a;const u32*T=f->trans;u32 s;
    if(use){u32 q=seek(pf,t,p,N);if(q>=N)break;far+=q-p;if(++hitsN>=512){if(far<512*12)use=0;hitsN=far=0;}if(q>=e){u32 lo=i+1,st=1;while(lo<cnt&&off[lo+1]-gap<=q){lo+=1;(void)st;}i=lo;if(i>=cnt)break;a=off[i];e=off[i+1]-gap;p=a;}
      if(q>p){p=q;while(p>a&&(t[p]&0xC0)==0x80)p--;}}
    s=initState(f,ctx(p>a?t[p-1]:-1))&IDM;u8 hit=0;
    for(;p<e;p++){u32 v=T[s+cls[t[p]]];if(v>=UNK){if(v==UNK)v=stepSlow(f,s,cls[t[p]]);if(v==DEAD)goto next;if(v&MAT){hit=1;goto next;}
        if((v&ACC)&&use&&p+1<e){u32 q=seek(pf,t,p+1,N);if(q>=e)goto next;while(q>p+1&&(t[q]&0xC0)==0x80)q--;if(q>p+1){p=q-1;v=initState(f,ctx(t[p]));}}}s=v&IDM;}
    {u32 v=T[s+f->ncls-1];if(v==UNK)v=stepSlow(f,s,f->ncls-1);if(v!=DEAD&&(v&MAT))hit=1;}
    next:out[i]=hit;k+=hit;}return k;}
EXP(stats) u32 stats(Dfa*d,u32 k){return k==0?d->nst:k==1?d->resets:d->ncls;}
// ---- memoized backtracker. dir +1 reads forward, -1 backward (inside look-behind)
typedef struct{u32 pc,pos;}Job;
static u32*vis;static u32 visW,visBase,visTop,visN;   // one bit for each part of the pattern at each place, all zero between calls; visTop: the last place looked at
static u64 steps,limit;static Job*jst;static u32 jcap;static int over;
static In*BI;static const u16*BT;static const u8*B;static u32 BN;static int*CAPS;static u32 NC;static u32 memo;
static int jroom(u32 k){if(k+8<jcap)return 1;u32 nc=jcap?jcap*2:4096;Job*q=(Job*)ralloc(nc*8);if(!q){over=2;return 0;}for(u32 i=0;i<k;i++)q[i]=jst[i];rfree((u32)jst);jst=q;jcap=nc;return 1;}
#define REST 0x80000000u
static u32 foldb(u32 c){return c-'A'<26?c+32:c;}
static const u32*FOLD;static u32 KEL;EXP(setText) void setText(const u32*f,u32 k){FOLD=f;KEL=k;}
static u32 dec(const u8*q,u32*len){u32 c=*q;if(c<0x80){*len=1;return c;}if(c<0xE0){*len=2;return (c&31)<<6|(q[1]&63);}if(c<0xF0){*len=3;return (c&15)<<12|(q[1]&63)<<6|(q[2]&63);}*len=4;return (c&7)<<18|(q[1]&63)<<12|(q[2]&63)<<6|(q[3]&63);}
static u32 fold(u32 c){return c<0x20000&&FOLD?FOLD[c]:foldb(c);}
// what stands before and after a place, with the two rare line ends and the two rare word letters
static u32 pvAt(u32 p){if(!p)return F_START;u32 b=B[p-1];if(b<0x80)return ctx(b);if(p>2&&B[p-3]==0xE2&&B[p-2]==0x80&&(b==0xA8||b==0xA9))return F_LF;if(KEL&&((p>2&&B[p-3]==0xE2&&B[p-2]==0x84&&b==0xAA)||(B[p-2]==0xC5&&b==0xBF)))return F_WORD;return 0;}
static u32 nxAt(u32 p){if(p>=BN)return F_START;u32 b=B[p];if(b<0x80)return ctx(b);if(p+2<BN&&b==0xE2&&B[p+1]==0x80&&(B[p+2]==0xA8||B[p+2]==0xA9))return F_LF;if(KEL&&((p+2<BN&&b==0xE2&&B[p+1]==0x84&&B[p+2]==0xAA)||(b==0xC5&&p+1<BN&&B[p+1]==0xBF)))return F_WORD;return 0;}
static int bt(u32 pc,u32 pos,u32 base,int dir,u32*endp){u32 k=base;if(!jroom(k))return 0;jst[k].pc=pc;jst[k++].pos=pos;
  while(k>base){Job j=jst[--k];if(j.pc&REST){CAPS[j.pc&~REST]=(int)j.pos;continue;}pc=j.pc;pos=j.pos;
    for(;;){if(++steps>limit){over=1;return 0;}In*i=BI+pc;
      if(memo&&i->c){u64 bit=(u64)(pos-visBase)*visN+(i->c-1);if(pos>visTop)visTop=pos;u32 w=bit>>5,m=1u<<(bit&31);if(vis[w]&m)break;vis[w]|=m;}
      switch(i->op){
      case CHAR:{u32 node=i->b;if(dir>0){for(;;){if(pos>=BN)goto fail;u32 t=BT[node*256+B[pos++]];if(!t)goto fail;if(t==1)break;node=t;}}
        else{for(;;){if(!pos)goto fail;u32 t=BT[node*256+B[--pos]];if(!t)goto fail;if(t==1)break;node=t;}}pc=i->a;continue;}
      case SPLIT:if(!jroom(k))return 0;jst[k].pc=i->b;jst[k++].pos=pos;pc=i->a;continue;
      case JMP:pc=i->a;continue;case FAIL:goto fail;
      case LOOK:if(!holds(i->a,pvAt(pos),nxAt(pos)))goto fail;pc=i->b;continue;
      case XLOOK:if((LK[pos]>>(i->a>>1)&1)==(i->a&1))goto fail;pc=i->b;continue;
      case CAP:if(!jroom(k))return 0;jst[k].pc=REST|i->b;jst[k++].pos=CAPS[i->b];CAPS[i->b]=pos;pc=i->a;continue;
      case RESET:{u32 lo=i->b&0xffff,hi=i->b>>16;for(u32 q=lo;q<hi;q++)if(CAPS[q]!=-1){if(!jroom(k))return 0;jst[k].pc=REST|q;jst[k++].pos=CAPS[q];CAPS[q]=-1;}pc=i->a;continue;}
      case BREF:{u32 was=pos;u32 g=i->b&0xffff,ci=i->b>>16;int s=CAPS[g*2],e=CAPS[g*2+1];if(s>=0&&e>=0){steps+=(u32)(e-s)>>2;if(!ci){u32 L=e-s;if(dir>0){if(pos+L>BN)goto fail;for(u32 q=0;q<L;q++)if(B[s+q]!=B[pos+q])goto fail;pos+=L;}else{if(pos<L)goto fail;for(u32 q=0;q<L;q++)if(B[s+q]!=B[pos-L+q])goto fail;pos-=L;}}
          else if(dir>0){u32 q=s;while(q<(u32)e){if(pos>=BN)goto fail;u32 l1,l2;if(fold(dec(B+q,&l1))!=fold(dec(B+pos,&l2)))goto fail;q+=l1;pos+=l2;}}
          else{u32 q=e;while(q>(u32)s){if(!pos)goto fail;do q--;while((B[q]&0xC0)==0x80);do pos--;while((B[pos]&0xC0)==0x80);u32 l;if(fold(dec(B+q,&l))!=fold(dec(B+pos,&l)))goto fail;}}}pc=pos==was?i->c:i->a;continue;}
      case AROUND:{ // b: inner start<<2 | negative<<1 | behind
        u32 neg=i->b>>1&1,bh=i->b&1,x=0;int keep[64];u32 nk=NC<32?NC*2:64;for(u32 q=0;q<nk;q++)keep[q]=CAPS[q];u32 sm=memo;memo=0;int ok=bt(i->b>>2,pos,k,bh?-1:1,&x);memo=sm;if(over)return 0;
        if(neg){if(ok){for(u32 q=0;q<nk;q++)CAPS[q]=keep[q];goto fail;}pc=i->a;continue;}
        if(!ok)goto fail;for(u32 q=0;q<nk;q++)if(CAPS[q]!=keep[q]){if(!jroom(k))return 0;jst[k].pc=REST|q;jst[k++].pos=keep[q];}pc=i->a;continue;}
      case MATCH:*endp=pos;return 1;}
    }
    fail:;}
  return 0;}
// groups (or a whole search when the pattern needs this engine). returns 1 found, 0 none, 2 gave up (too much work)
EXP(capture) u32 capture(Prog*p,u32 start,Pre*pf,const u8*t,u32 n,u32 at,u32 search,u32 ncap,int*caps,u32 useMemo,u32 nvis,double lim){
  BI=p->in;BT=p->tri;B=t;BN=n;CAPS=caps;NC=ncap;steps=0;limit=(u64)lim;over=0;memo=useMemo;visBase=visTop=at;visN=nvis;u32 r=0;if(pf)pf->base=0x80000000u,pf->hit=NOHIT;
  if(memo){u64 w=((u64)nvis*(n+1-at)+31)/32;if(w>16u<<20){memo=0;}else{if(w>visW){rfree((u32)vis);vis=(u32*)ralloc(w*4);if(!vis){visW=0;return 2;}visW=w;memset(vis,0,w*4);}}}
  for(u32 s=at;s<=n;){if(search&&pf&&pf->on){u32 q=seek(pf,t,s,n);if(q>=n)break;while(q>s&&(t[q]&0xC0)==0x80)q--;s=q;}for(u32 q=0;q<ncap*2;q++)caps[q]=-1;u32 e=0;if(bt(start,s,0,1,&e)){caps[0]=s;caps[1]=e;r=1;break;}if(over){r=2;break;}if(!search)break;s+=s<n?clen(t[s]):1;}
  if(memo)memset(vis,0,(((u64)(visTop-at+1)*visN+31)>>5)*4);   // only the part that was used, or many finds in a long text would take time that grows with its square
  return r;}
// how much work the last capture() took, in steps of 1,024
EXP(spent) u32 spent(){return (u32)(steps>>10)+1;}
// ---- close spelling of plain words, 64 letters at once (Myers 1999, with neighbors swapped as in Hyyro 2003)
// t: one byte a letter, 10 ends an entry. For each entry with a part at most k edits from the word: its number and the fewest edits. st[0] entries so far; returns how many were written
EXP(words) u32 words(const u64*pm,u32 m,u32 k,const u8*t,u32 n,u32*out,u32 cap){u64 top=1ull<<(m-1),vp=~0ull,vn=0,d0=0,pp=0;u32 sc=m,best=m,id=0,c=0;
  for(u32 i=0;i<n;i++){u32 b=t[i];if(b==10){if(best<=k){if(c<cap){out[c*2]=id;out[c*2+1]=best;}c++;}id++;vp=~0ull;vn=0;d0=0;pp=0;sc=best=m;continue;}
    u64 x=pm[b];d0=(((x&vp)+vp)^vp)|x|vn|((((~d0)&x)<<1)&pp);u64 hp=vn|~(d0|vp),hn=d0&vp;sc+=(hp&top)!=0;sc-=(hn&top)!=0;if(sc<best)best=sc;hp<<=1;vp=(hn<<1)|~(d0|hp);vn=d0&hp;pp=x;}
  return c;}
// the same for up to 16 letters, 16 entries side by side. tb: which places of the word hold each of 48 letters (low bytes, then high bytes). d: per group its steps, 16 letters each; gl: steps of each group; an entry is at group*16 + lane
EXP(lanes) u32 lanes(const u8*tb,u32 m,u32 k,const u8*d,const u32*gl,u32 g,u32 ng,u32*out,u32 cap){v128_t T[6];for(int i=0;i<6;i++)T[i]=wasm_v128_load(tb+16*i);const v128_t top=wasm_i16x8_splat((short)(1u<<(m-1))),s16=wasm_i8x16_splat(16),K=wasm_i8x16_splat((char)k),Z=wasm_i8x16_splat(0);u32 c=0;
  for(;g<ng;g++){v128_t vp0=wasm_i8x16_splat(-1),vp1=vp0,vn0=Z,vn1=Z,d0=Z,d1=Z,p0=Z,p1=Z,sc=wasm_i8x16_splat((char)m),best=sc;
    for(u32 n=gl[g];n;n--,d+=16){v128_t a=wasm_v128_load(d),b=wasm_i8x16_sub(a,s16),e=wasm_i8x16_sub(b,s16);
      v128_t lo=wasm_v128_or(wasm_v128_or(wasm_i8x16_swizzle(T[0],a),wasm_i8x16_swizzle(T[1],b)),wasm_i8x16_swizzle(T[2],e)),hi=wasm_v128_or(wasm_v128_or(wasm_i8x16_swizzle(T[3],a),wasm_i8x16_swizzle(T[4],b)),wasm_i8x16_swizzle(T[5],e));
      v128_t x0=wasm_i8x16_shuffle(lo,hi,0,16,1,17,2,18,3,19,4,20,5,21,6,22,7,23),x1=wasm_i8x16_shuffle(lo,hi,8,24,9,25,10,26,11,27,12,28,13,29,14,30,15,31);
#define ST(x,vp,vn,D,pp,U,W) v128_t U,W;{v128_t sw=wasm_v128_and(wasm_i16x8_shl(wasm_v128_andnot(x,D),1),pp);D=wasm_v128_or(wasm_v128_or(wasm_v128_xor(wasm_i16x8_add(wasm_v128_and(x,vp),vp),vp),x),wasm_v128_or(vn,sw));v128_t hp=wasm_v128_or(vn,wasm_v128_not(wasm_v128_or(D,vp))),hn=wasm_v128_and(D,vp);U=wasm_i16x8_eq(wasm_v128_and(hp,top),top);W=wasm_i16x8_eq(wasm_v128_and(hn,top),top);hp=wasm_i16x8_shl(hp,1);vp=wasm_v128_or(wasm_i16x8_shl(hn,1),wasm_v128_not(wasm_v128_or(D,hp)));vn=wasm_v128_and(D,hp);pp=x;}
      ST(x0,vp0,vn0,d0,p0,u0,w0) ST(x1,vp1,vn1,d1,p1,u1,w1)
#undef ST
      sc=wasm_i8x16_add(wasm_i8x16_sub(sc,wasm_i8x16_narrow_i16x8(u0,u1)),wasm_i8x16_narrow_i16x8(w0,w1));best=wasm_u8x16_min(best,sc);}
    u32 h=wasm_i8x16_bitmask(wasm_u8x16_le(best,K));if(h){u8 B[16];wasm_v128_store(B,best);for(;h;h&=h-1){u32 l=__builtin_ctz(h);if(c<cap){out[c*2]=g*16+l;out[c*2+1]=B[l];}c++;}}}
  return c;}
// whole entries for lanes(): entry i is the words row[start[i]..start[i+1]), word w is cd[st[w]..st[w+1]), one space (36) between words
// first the lengths: len[i], returns the longest and puts the sum in *sum
EXP(layLen) u32 layLen(u32 n,const u32*row,const u32*start,const u32*st,u32*len,u32*sum){u32 mx=0,s=0;for(u32 i=0;i<n;i++){u32 l=0;for(u32 q=start[i];q<start[i+1];q++)l+=st[row[q]+1]-st[row[q]]+1;if(l)l--;len[i]=l;s+=l;if(l>mx)mx=l;}*sum=s;return mx;}
// then the order by length and the letters, 16 entries side by side. at: mx+2 places, by: 16 a group, gl and off: one a group. Returns the bytes used
EXP(lay) u32 lay(u32 n,const u32*row,const u32*start,const u8*cd,const u32*st,const u32*len,u32 mx,u32*at,u32*by,u32*gl,u32*off,u8*d){u32 ng=(n+15)>>4;for(u32 i=0;i<mx+2;i++)at[i]=0;for(u32 i=0;i<n;i++)at[len[i]+1]++;for(u32 i=1;i<mx+2;i++)at[i]+=at[i-1];
  for(u32 i=0;i<ng*16;i++)by[i]=~0u;for(u32 i=0;i<n;i++)by[at[len[i]]++]=i;for(u32 i=mx+1;i;i--)at[i]=at[i-1];at[0]=0;
  u32 o=0;for(u32 g=0;g<ng;g++){u32 l=g*16+16<n?g*16+16:n;l=len[by[l-1]];gl[g]=l;off[g]=o;for(u32 i=0;i<l;i++)wasm_v128_store(d+o+i*16,wasm_i8x16_splat(-1));
    for(u32 k=0;k<16;k++){u32 e=by[g*16+k];if(e==~0u)break;u8*p=d+o+k;for(u32 q=start[e];q<start[e+1];q++){if(q>start[e]){*p=36;p+=16;}u32 w=row[q];for(u32 x=st[w];x<st[w+1];x++){*p=cd[x];p+=16;}}}
    o+=l*16;}off[ng]=o;return o;}
// ---- how a word is misspelled: what q costs against up to 16 words side by side, in steps of 0.05 (255 = 12.75 or more)
// tb: for each letter 0..26 of q, what it costs in place of each of 32 letters; then what a lost letter costs (32), a lost second of a pair, an extra letter (32), an extra second of a pair, a swap, first letter, last letter, only the beginning, f for ph
typedef v128_t V;static V PA[3][66];
static void price16(const u8*tb,const u8*q,u32 n,const u8*d,u32 mx,u8*res){const u8*lo=tb+864,*ex=tb+897,*o=tb+929;V*p2=PA[0],*p=PA[1],*c=PA[2];
#define SP(x) wasm_i8x16_splat((char)(x))
#define AD wasm_u8x16_add_sat
#define MI wasm_u8x16_min
  const V L0=wasm_v128_load(lo),L1=wasm_v128_load(lo+16),pair=SP(lo[32]),sw=SP(o[1]),F=SP(o[2]),LA=SP(o[3]),RE=SP(o[4]),PH=SP(o[5]),s16=SP(16),end=SP(-1);V S0[64],S1[64],E[64],Q[64],r=end;
  p[0]=SP(0);for(u32 i=0;i<n;i++){u32 a=q[i];S0[i]=wasm_v128_load(tb+a*32);S1[i]=wasm_v128_load(tb+a*32+16);u32 e=(a&&i&&q[i-1]==a&&a<27)?o[0]:ex[a];if(!i)e+=o[2];if(i==n-1)e-=1;E[i]=SP(e);Q[i]=SP(tb[1024+i]);p[i+1]=AD(p[i],E[i]);}
  V l=SP(-2),b=wasm_v128_load(d);r=wasm_v128_or(wasm_i8x16_eq(b,end),AD(p[n],RE));r=MI(r,AD(p[n],RE));for(u32 j=0;j<mx;j++){d+=16;V nx=j+1<mx?wasm_v128_load(d):end;V k=wasm_i8x16_sub(b,SP(0));
    // letters as 1..26, all else 0 for the tables; b itself stays the exact code
    V t=wasm_v128_and(wasm_i8x16_add(k,SP(1)),wasm_u8x16_lt(k,SP(26))),u=wasm_i8x16_sub(t,s16);V lost=wasm_v128_or(wasm_i8x16_swizzle(L0,t),wasm_i8x16_swizzle(L1,u));
    lost=wasm_v128_bitselect(pair,lost,wasm_v128_and(wasm_i8x16_eq(b,l),wasm_u8x16_lt(k,SP(26))));V last=wasm_i8x16_eq(nx,end);lost=AD(lost,wasm_v128_and(last,LA));if(!j)lost=AD(lost,F);
    V ph=wasm_v128_and(wasm_i8x16_eq(b,SP(7)),wasm_i8x16_eq(l,SP(15)));V left=c[0]=AD(p[0],lost);
    for(u32 i=0;i<n;i++){V s=wasm_v128_or(wasm_i8x16_swizzle(S0[i],t),wasm_i8x16_swizzle(S1[i],u));if(!i&&!j)s=AD(s,F);V v=AD(p[i],wasm_v128_andnot(s,wasm_i8x16_eq(Q[i],b)));v=MI(v,AD(p[i+1],lost));v=MI(v,AD(left,E[i]));
      if(i&&j){V m=wasm_v128_and(wasm_v128_and(wasm_i8x16_eq(Q[i],l),wasm_i8x16_eq(Q[i-1],b)),wasm_v128_not(wasm_i8x16_eq(b,l)));v=MI(v,wasm_v128_or(AD(p2[i-1],sw),wasm_v128_not(m)));}
      if(j&&q[i]==6)v=MI(v,wasm_v128_or(AD(p2[i],PH),wasm_v128_not(ph)));c[i+1]=left=v;}
    V done=wasm_i8x16_eq(b,end),is=wasm_v128_andnot(last,done);r=MI(r,wasm_v128_or(done,wasm_v128_bitselect(c[n],AD(c[n],RE),is)));V*x=p2;p2=p;p=c;c=x;l=b;b=nx;}
  wasm_v128_store(res,r);}
static u8 GB[16*256];
// hits: the pairs written by lanes(); the edits of each become its cost
EXP(price) void price(const u8*tb,const u8*q,u32 n,const u8*d,const u32*gl,u32 g,u32*hits,u32 c){for(u32 i=0;i<c;){u32 k=c-i<16?c-i:16,mx=0;const u8*at[16];u32 len[16];
    for(u32 x=0;x<k;x++){u32 h=hits[(i+x)*2],hg=h>>4;while(g<hg)d+=gl[g++]*16;at[x]=d+(h&15);u32 e=gl[g];while(e&&at[x][(e-1)*16]==255)e--;len[x]=e;if(e>mx)mx=e;}
    if(mx>255)mx=255;if(!mx)mx=1;for(u32 x=0;x<16;x++)for(u32 y=0;y<mx;y++)GB[y*16+x]=x<k&&y<len[x]?at[x][y*16]:255;u8 r[16];price16(tb,q,n,GB,mx,r);for(u32 x=0;x<k;x++)hits[(i+x)*2+1]=r[x]|hits[(i+x)*2+1]<<8;i+=k;}}
// the same for texts one after the other: text i is t[st[i]..st[i+1]), at most 255 letters
EXP(prices) void prices(const u8*tb,const u8*q,u32 n,const u8*t,const u32*st,u32 c,u8*out){for(u32 i=0;i<c;i+=16){u32 k=c-i<16?c-i:16,mx=1;for(u32 x=0;x<k;x++){u32 e=st[i+x+1]-st[i+x];if(e>mx)mx=e;}for(u32 x=0;x<16;x++){u32 a=x<k?st[i+x]:0,e=x<k?st[i+x+1]-a:0;for(u32 y=0;y<mx;y++)GB[y*16+x]=y<e?t[a+y]:255;}u8 r[16];price16(tb,q,n,GB,mx,r);for(u32 x=0;x<k;x++)out[i+x]=r[x];}}
// ---- text helpers
// how many UTF-16 units in t[a..b)
EXP(units) u32 units(const u8*t,u32 a,u32 b){u32 k=0;while(a+16<=b){v128_t acc=wasm_i8x16_splat(0);u32 m=0;for(;m<127&&a+16<=b;m++,a+=16){v128_t x=wasm_v128_load(t+a);acc=wasm_i8x16_sub(acc,wasm_i8x16_gt(x,wasm_i8x16_splat(-65)));acc=wasm_i8x16_sub(acc,wasm_u8x16_ge(x,wasm_u8x16_splat(0xF0)));}
    v128_t s=wasm_u32x4_extadd_pairwise_u16x8(wasm_u16x8_extadd_pairwise_u8x16(acc));k+=wasm_i32x4_extract_lane(s,0)+wasm_i32x4_extract_lane(s,1)+wasm_i32x4_extract_lane(s,2)+wasm_i32x4_extract_lane(s,3);}
  for(;a<b;a++)k+=((signed char)t[a]>-65)+(t[a]>=0xF0);return k;}
EXP(toUnits) void toUnits(const u8*t,u32*o,u32 cnt,u32*st){u32 b=st[0],u=st[1];for(u32 i=0;i<cnt;i++){u32 x=o[i];u+=units(t,b,x);b=x;o[i]=u;}st[0]=b;st[1]=u;}
// bit 1: has 4-byte characters, bit 2: has U+2028/2029, bit 4: has U+017F or U+212A
static u32 scan1(const u8*t,u32 i,u32 n,u32 e){u32 r=0;for(;i<e;i++){u8 c=t[i];if(c<0xC0)continue;if(c>=0xF0)r|=1;else if(c==0xE2&&i+2<n&&t[i+1]==0x80&&(t[i+2]&0xFE)==0xA8)r|=2;else if(c==0xEF&&i+2<n&&t[i+1]==0xBF&&t[i+2]==0xBD)r|=8;else if((c==0xE2&&i+2<n&&t[i+1]==0x84&&t[i+2]==0xAA)||(c==0xC5&&i+1<n&&t[i+1]==0xBF))r|=4;}return r;}
EXP(scan) u32 scan(const u8*t,u32 n){u32 r=0,i=0;
#define EQ(x,v) wasm_i8x16_eq(x,wasm_i8x16_splat((char)(v)))
  for(;i+18<=n;i+=16){v128_t x=wasm_v128_load(t+i);if(!wasm_i8x16_bitmask(x))continue;v128_t y=wasm_v128_load(t+i+1),z=wasm_v128_load(t+i+2),e2=EQ(x,0xE2);
    v128_t h=wasm_v128_or(wasm_v128_or(wasm_u8x16_ge(x,wasm_u8x16_splat(0xF0)),wasm_v128_and(EQ(y,0xBF),wasm_v128_or(EQ(x,0xC5),wasm_v128_and(EQ(x,0xEF),EQ(z,0xBD))))),wasm_v128_and(e2,wasm_v128_or(wasm_v128_and(EQ(y,0x80),EQ(wasm_v128_and(z,wasm_u8x16_splat(0xFE)),0xA8)),wasm_v128_and(EQ(y,0x84),EQ(z,0xAA)))));
    if(wasm_v128_any_true(h))r|=scan1(t,i,n,i+16);}
  return r|scan1(t,i,n,n);}
// UTF-16 units to bytes. pairs=1 joins surrogate pairs (4 bytes), 0 keeps each half as 3 bytes
EXP(fromUnits) u32 fromUnits(const u16*s,u32 n,u8*o,u32 pairs){u8*q=o;for(u32 i=0;i<n;i++){u32 c=s[i];if(c<0x80)*q++=c;else if(c<0x800){*q++=0xC0|c>>6;*q++=0x80|(c&63);}
  else if(pairs&&c>=0xD800&&c<0xDC00&&i+1<n&&(s[i+1]&0xFC00)==0xDC00){c=0x10000+((c-0xD800)<<10)+(s[++i]-0xDC00);*q++=0xF0|c>>18;*q++=0x80|(c>>12&63);*q++=0x80|(c>>6&63);*q++=0x80|(c&63);}
  else{*q++=0xE0|c>>12;*q++=0x80|(c>>6&63);*q++=0x80|(c&63);}}return q-o;}
// 4-byte characters become two halves of 3 bytes each, in place (there is room); returns the new length
// how many 4-byte characters
EXP(fours) u32 fours(const u8*t,u32 n){u32 k=0,i=0;const v128_t f=wasm_u8x16_splat(0xF0);for(;i+16<=n;i+=16)k+=__builtin_popcount(wasm_i8x16_bitmask(wasm_u8x16_ge(wasm_v128_load(t+i),f)));for(;i<n;i++)k+=t[i]>=0xF0;return k;}
EXP(halves) u32 halves(u8*t,u32 n){u32 k=0,i=0;for(;i+16<=n;i+=16){v128_t x=wasm_v128_load(t+i);k+=__builtin_popcount(wasm_i8x16_bitmask(wasm_u8x16_ge(x,wasm_u8x16_splat(0xF0))));}for(;i<n;i++)k+=t[i]>=0xF0;u32 o=n+2*k,m=o;i=n;
  while(o!=i){if(i>=16&&!wasm_i8x16_bitmask(wasm_u8x16_ge(wasm_v128_load(t+i-16),wasm_u8x16_splat(0xF0)))&&o-i>=16){wasm_v128_store(t+o-16,wasm_v128_load(t+i-16));i-=16;o-=16;continue;}
    u8 c=t[--i];if(c<0xF0){t[--o]=c;continue;}u32 q=o;u32 cp=(c&7)<<18|(t[q+0]&63)<<12|(t[q+1]&63)<<6|(t[q+2]&63);cp-=0x10000;u32 h=0xD800+(cp>>10),l=0xDC00+(cp&1023);o=q-3;t[o]=0xED;t[o+1]=0x80|(h>>6&63);t[o+2]=0x80|(h&63);t[o+3]=0xED;t[o+4]=0x80|(l>>6&63);t[o+5]=0x80|(l&63);}
  return m;}
// 16-bit letters to bytes, plain ones 16 at a time; half pairs become U+FFFD as TextEncoder does. *fl collects what scan() would report
EXP(narrow) u32 narrow(const u16*s,u32 n,u8*o,u32*fl){u8*q=o;u32 i=0,f=0;for(;;){
    while(i+16<=n){v128_t a=wasm_v128_load(s+i),b=wasm_v128_load(s+i+8);wasm_v128_store(q,wasm_u8x16_narrow_i16x8(a,b));const v128_t h=wasm_i16x8_splat(127);u32 k=wasm_i8x16_bitmask(wasm_i8x16_narrow_i16x8(wasm_u16x8_gt(a,h),wasm_u16x8_gt(b,h)));if(k){k=__builtin_ctz(k);q+=k;i+=k;break;}q+=16;i+=16;}
    if(i>=n){*fl|=f;return q-o;}
    do{u32 c=s[i];if(c<0x80){if(i+16<=n)break;*q++=c;}else if(c<0x800){*q++=0xC0|c>>6;*q++=0x80|(c&63);if(c==0x17F)f|=4;}else{if((c&0xF800)==0xD800){if(c<0xDC00&&i+1<n&&(s[i+1]&0xFC00)==0xDC00){f|=1;c=((c&1023)<<10|(s[++i]&1023))+0x10000;*q++=0xF0|c>>18;*q++=0x80|(c>>12&63);*q++=0x80|(c>>6&63);*q++=0x80|(c&63);continue;}c=0xFFFD;}
      if(c==0x2028||c==0x2029)f|=2;if(c==0x212A)f|=4;if(c==0xFFFD)f|=8;*q++=0xE0|c>>12;*q++=0x80|(c>>6&63);*q++=0x80|(c&63);}}while(++i<n);}}

// ---- 64 letters at once: patterns made of runs of characters where every loop has one possible end (long words, names, numbers, dates).
// One bit a byte says whether it belongs to a set. A few and/or/shift steps over whole words leave the places where a match may start; each is then walked run by run.
// The idea of bit streams is from Parabix (Cameron and others); the walk and the choice of patterns are our own.
#define BW 256
#define BTAIL 8
#define BR (BW+BTAIL+2)
typedef struct{u32 kind,lo,span,node,na,r0,r1,r2;u8 L[16];}Cls;       // kind 0 table, 1 range, 2 nothing plain. na: letters beyond plain ones: 0 none, 1 all, 2 ask the table
typedef struct{u32 op,c,min,max;}Item;                                // op 0 set (counts by bytes), 1 set (counts by letters), 2 \b, 3 \B, 4 next is, 5 next is not, 6 last was, 7 last was not
typedef struct{u32 op,d,a,b;}Fop;                                     // 0 and, 1 or, 2 xor, 3 a and not b, 4 a>>b, 5 a<<1
typedef struct{u32 nc,ni,nf,from,off,word,cand,raw,any,lead,uni,base;u16*tri;u32 piv,jumps,jumped,bw;Cls c[12];Item it[40];Fop f[64];u64 cum[BW+BTAIL];u64 reg[48][BR];}Bits;
EXP(newBits) Bits*newBits(void){Bits*b=(Bits*)ralloc(sizeof(Bits));if(!b)return 0;memset(b,0,(u32)&((Bits*)0)->cum);return b;}
EXP(bitsAt) u32 bitsAt(Bits*b,u32 k){return k==0?(u32)b->c:k==1?(u32)b->it:(u32)b->f;}
static inline u64 mask4(v128_t a,v128_t b,v128_t c,v128_t d){return (u64)(u32)(wasm_i8x16_bitmask(a)|wasm_i8x16_bitmask(b)<<16)|(u64)(u32)(wasm_i8x16_bitmask(c)|wasm_i8x16_bitmask(d)<<16)<<32;}
#define V4 v128_t x0=wasm_v128_load(q),x1=wasm_v128_load(q+16),x2=wasm_v128_load(q+32),x3=wasm_v128_load(q+48);
static void __attribute__((noinline)) fillSet(const Cls*c,u64*o,const u8*q,u32 cnt){
  if(c->kind==1){const v128_t lo=wasm_i8x16_splat(c->lo),sp=wasm_i8x16_splat(c->span);for(u32 i=0;i<cnt;i++,q+=64){V4
#define IN(x) wasm_u8x16_le(wasm_i8x16_sub(x,lo),sp)
      o[i]=mask4(IN(x0),IN(x1),IN(x2),IN(x3));}}
  else if(c->kind==2)memset(o,0,cnt*8);
  else{const v128_t L=wasm_v128_load(c->L),m=wasm_i8x16_splat(15),z=wasm_i8x16_splat(0),H=wasm_i8x16_const(1,2,4,8,16,32,64,(char)128,0,0,0,0,0,0,0,0);for(u32 i=0;i<cnt;i++,q+=64){V4
#define NI(x) wasm_i8x16_eq(wasm_v128_and(wasm_i8x16_swizzle(L,wasm_v128_and(x,m)),wasm_i8x16_swizzle(H,wasm_u8x16_shr(x,4))),z)
      o[i]=~mask4(NI(x0),NI(x1),NI(x2),NI(x3));}}}
static u64 high(const u8*q){V4 return mask4(x0,x1,x2,x3);}
// words [a,b) of the window that starts at base
static void fillWords(Bits*B,const u8*t,u32 n,int a,int b){u32 nc=B->nc,base=B->base;int lim=(int)((n-base)>>6)-0;if(lim>b)lim=b;if(lim<a)lim=a;   // whole words inside the text
  for(u32 c=0;c<nc;c++)fillSet(B->c+c,B->reg[c]+1+a,t+(int)base+a*64,lim-a);
  if(B->any||B->uni){u64*l=B->reg[B->lead]+1;for(int i=a;i<lim;i++){const u8*q=t+(int)base+i*64;V4 const v128_t k=wasm_i8x16_splat(-65);l[i]=mask4(wasm_i8x16_gt(x0,k),wasm_i8x16_gt(x1,k),wasm_i8x16_gt(x2,k),wasm_i8x16_gt(x3,k));}}
  if(lim<b){u8 tmp[64];int p=(int)base+lim*64,r=(int)n-p;memset(tmp,0,64);if(r>0)memcpy(tmp,t+p,r);u64 keep=r>=64?~0ull:r>0?(1ull<<r)-1:0;
    for(u32 c=0;c<nc;c++){fillSet(B->c+c,B->reg[c]+1+lim,tmp,1);B->reg[c][1+lim]&=keep;for(int i=lim+1;i<b;i++)B->reg[c][1+i]=0;}
    if(B->any||B->uni){u64 l=0;for(int i=0;i<r;i++)l|=(u64)((signed char)tmp[i]>-65)<<i;u64*L=B->reg[B->lead]+1;L[lim]=l;for(int i=lim+1;i<b;i++)L[i]=0;}}
  if(!B->any)return;
  int stop=(int)((n-base+63)>>6);if(stop>b)stop=b;const u16*T=B->tri;
  for(int i=a;i<stop;i++){int p=(int)base+i*64;u64 h;if(p+64<=(int)n)h=high(t+p);else{h=0;for(int j=0;j<(int)n-p;j++)h|=(u64)(t[p+j]>>7)<<j;}
    if(!h)continue;for(u32 c=0;c<nc;c++){Cls*k=B->c+c;if(k->na==1)B->reg[c][1+i]|=h;else if(k->na==2){u64 o=0;
      // a letter may have begun in the word before
      u64 cont=h&~B->reg[B->lead][1+i];u32 s=0;if(cont&1){int g=p;while(g>0&&(t[g]&0xC0)==0x80)g--;u32 L=clen(t[g]);if(g+(int)L>p){u32 nd=k->node,e=1;for(u32 j=0;j<L;j++){nd=T[nd*256+t[g+j]];if(nd<2){e=nd;break;}}if(e==1&&nd==1)o|=(1ull<<(g+L-p))-1;s=g+L-p;}}
      u64 w=h&B->reg[B->lead][1+i];(void)s;while(w){u32 j=__builtin_ctzll(w);w&=w-1;u32 nd=k->node,q=p+j,L=0;for(;;){nd=T[nd*256+t[q++]];L++;if(nd<2||q>=n)break;}if(nd==1)o|=((1ull<<L)-1)<<j;}
      B->reg[c][1+i]|=o;}}}}
#define FL(E) for(int i=0;i<N;i+=2)wasm_v128_store(d+i,E);break;
static void filter(Bits*B){const int N=B->bw+BTAIL;for(u32 k=0;k<B->nf;k++){Fop*f=B->f+k;u64*d=B->reg[f->d]+1;const u64*a=B->reg[f->a]+1,*b=f->op<4?B->reg[f->b]+1:0;
#define A wasm_v128_load(a+i)
#define C_ wasm_v128_load(b+i)
  switch(f->op){case 0:FL(wasm_v128_and(A,C_)) case 1:FL(wasm_v128_or(A,C_)) case 2:FL(wasm_v128_xor(A,C_)) case 3:FL(wasm_v128_andnot(A,C_))
    case 4:{B->reg[f->a][1+N]=0;u32 s=f->b;FL(wasm_v128_or(wasm_u64x2_shr(A,s),wasm_i64x2_shl(wasm_v128_load(a+i+1),64-s)))}
    default:FL(wasm_v128_or(wasm_i64x2_shl(A,1),wasm_u64x2_shr(wasm_v128_load(a+i-1),63)))}}}
#undef A
#undef C_
static void slide(Bits*B,const u8*t,u32 n,u32 base,int first){u32 m=B->nc+1;
  if(first){B->base=base;if(base)fillWords(B,t,n,-1,B->bw+BTAIL);else{for(u32 c=0;c<48&&c<m+12;c++)B->reg[c][0]=0;if(B->any||B->uni)B->reg[B->lead][0]=0;fillWords(B,t,n,0,B->bw+BTAIL);}}
  else{B->base=base;for(u32 r=0;r<m;r++){for(int i=0;i<=BTAIL;i++)B->reg[r][i]=B->reg[r][B->bw+i];}fillWords(B,t,n,BTAIL,B->bw+BTAIL);}
  filter(B);}
static inline int inSet(const Bits*B,const Cls*k,const u8*t,u32 p,u32 n,u32*len){if(p>=n)return 0;u32 b=t[p];*len=1;if(b<128)return k->kind==1?b-k->lo<=k->span:k->kind==2?0:k->L[b&15]>>(b>>4)&1;*len=clen(b);if(k->na<2)return k->na;u32 nd=k->node;for(;;){nd=B->tri[nd*256+t[p++]];if(nd<2)return nd;if(p>=n)return 0;}}
// first place at or after p that is not in set c
static inline u32 runEnd(const Bits*B,u32 c,const u8*t,u32 p,u32 n){u32 q=p-B->base,w=q>>6;if(w<B->bw+BTAIL){const u64*m=B->reg[c]+1;u64 x=~m[w]>>(q&63);if(x)return p+__builtin_ctzll(x);for(w++;w<B->bw+BTAIL;w++)if(~m[w])return B->base+w*64+__builtin_ctzll(~m[w]);p=B->base+(B->bw+BTAIL)*64;while(p<n&&(t[p]&0xC0)==0x80)p++;}
  u32 l;while(inSet(B,B->c+c,t,p,n,&l))p+=l;return p;}
static inline int bitAt(const Bits*B,u32 c,const u8*t,u32 p,u32 n){u32 q=p-B->base;if(q<(B->bw+BTAIL)*64)return B->reg[c][1+(q>>6)]>>(q&63)&1;u32 l;return inSet(B,B->c+c,t,p,n,&l);}
static inline int back1(const Bits*B,u32 c,const u8*t,u32 p,u32 n){if(!p)return 0;p--;while(p&&(t[p]&0xC0)==0x80)p--;u32 l;return inSet(B,B->c+c,t,p,n,&l);}
static u32 far;                                                      // how far the last walk got
#define NO {far=p;return 0;}
static u32 walkFrom(const Bits*B,const Item*it,const Item*e,const u8*t,u32 p,u32 n){for(;it<e;it++)switch(it->op){
    case 0:{if(it->max==1){if(bitAt(B,it->c,t,p,n))p+=t[p]<128?1:clen(t[p]);else if(it->min)NO break;}u32 r=runEnd(B,it->c,t,p,n);u32 l=r-p;if(l<it->min){p=r;NO}p=l>it->max?p+it->max:r;break;}
    case 1:{u32 k=0,l;while(k<it->max&&inSet(B,B->c+it->c,t,p,n,&l))p+=l,k++;if(k<it->min)NO break;}
    case 2:case 3:{u32 a=p?isw(t[p-1]):0,b=p<n?isw(t[p]):0;if((a!=b)!=(it->op==2))NO break;}
    case 4:if(!bitAt(B,it->c,t,p,n))NO break;case 5:if(bitAt(B,it->c,t,p,n))NO break;
    case 8:{const Item*in=it+1,*ie=in+it->c;u32 k=0,mn=it->min&0xffff;if(it->min>>16){u32 at[5];at[0]=p;while(k<it->max){u32 q=walkFrom(B,in,ie,t,at[k],n);if(!q)break;at[++k]=q;}for(;;k--){if(k<mn){p=far;NO}u32 q=walkFrom(B,ie,e,t,at[k],n);if(q)return q;if(!k){p=far;NO}}}
      while(k<it->max){u32 q=walkFrom(B,in,ie,t,p,n);if(!q)break;p=q;k++;}if(k<mn){p=far;NO}it+=it->c;break;}
    case 6:if(!back1(B,it->c,t,p,n))NO break;default:if(back1(B,it->c,t,p,n))NO}
  return p;}
static inline u32 walk(const Bits*B,const u8*t,u32 p,u32 n){return walkFrom(B,B->it+B->from,B->it+B->ni,t,p+B->off,n);}
// a pattern whose first loop is q (piv = q+1): the bit marks where that loop ends and the next piece begins. Goes back to where the match starts; it may not start before 'low'
static inline u32 startOf(const Bits*B,const u8*t,u32 e,u32 low,u32 n){const Item*x=B->it+B->piv-1;u32 c=x->c,p=e,min0=low;const Cls*k=B->c+c;if(x->max<0x7fffffff&&e-low>x->max)low=e-x->max;
  if(p>low&&e>B->base){u32 q=p-1-B->base,w=q>>6;const u64*m=B->reg[c]+1;u64 y=~m[w]<<(63-(q&63));if(y)p-=__builtin_clzll(y);else{p-=(q&63)+1;while(w--){y=~m[w];if(y){p-=__builtin_clzll(y);break;}p-=64;}}}
  if(p<=low)p=low;else if(p<=B->base)while(p>low){u32 q=p-1,l;while(q&&(t[q]&0xC0)==0x80)q--;if(q<low||!inSet(B,k,t,q,n,&l))break;p=q;}
  while(p<e&&(t[p]&0xC0)==0x80)p++;
  if(e-p<x->min||p==e)return NOHIT;
  while(--x>=B->it){if(x->op==2){u32 a=p?isw(t[p-1]):0;if(a==isw(t[p]))return NOHIT;continue;}
    for(u32 i=0;i<x->max;i++){u32 q=p,l;if(q>min0){q--;while(q>min0&&(t[q]&0xC0)==0x80)q--;}if(q==p||!inSet(B,B->c+x->c,t,q,n,&l)){if(x->min)return NOHIT;break;}p=q;}}
  return p;}
static void cums(Bits*B,const u8*t,u32 n,u32 u){const u64*l=B->reg[B->lead]+1;for(u32 i=0;i<B->bw+BTAIL;i++){B->cum[i]=u;u+=__builtin_popcountll(l[i]);if(B->uni==2){u32 p=B->base+i*64;for(u32 j=0;j<64&&p+j<n;j+=16){if(p+j+16<=n)u+=__builtin_popcount(wasm_i8x16_bitmask(wasm_u8x16_ge(wasm_v128_load(t+p+j),wasm_u8x16_splat(0xF0))));else for(u32 q=p+j;q<n;q++)u+=t[q]>=0xF0;}}}}
static inline u32 unitAt(Bits*B,const u8*t,u32 p){u32 q=p-B->base,w=q>>6;if(w>=B->bw+BTAIL)return B->cum[B->bw+BTAIL-1]+units(t,B->base+(B->bw+BTAIL-1)*64,p);u32 u=B->cum[w]+__builtin_popcountll((B->reg[B->lead][1+w])&((1ull<<(q&63))-1));if(B->uni==2){for(u32 i=p&~63;i<p;i++)u+=t[i]>=0xF0;}return u;}
// may a match have begun before p with its first loop still running, or not begun yet? Then no jump, as its end mark lies ahead
static int midway(const Bits*B,const u8*t,u32 p,u32 n){for(u32 i=0;i<B->piv;i++)if(B->it[i].op<2&&back1(B,B->it[i].c,t,p,n))return 1;return 0;}
// uni: 0 plain text (places are bytes), 1 places become UTF-16 units, 2 the same with 4-byte letters about. st as in findAll, st[2],st[3]: a byte place and its unit place
EXP(bitsAll) u32 bitsAll(Bits*B,const u8*t,u32 n,u32*out,u32 cap,u32*st,u32 uni,Pre*f){u32 p=st[0],low=p,k=0;st[1]=0;B->uni=uni;if(!p)B->jumps=B->jumped=0;if(f)f->base=0x80000000u,f->hit=NOHIT;u32 base=p&~63u;if(p>=n){st[1]=1;return 0;}u32 ub=0;u64 lost=0;if(uni)ub=st[3]+(base>=st[2]?units(t,st[2],base):-units(t,base,st[2]));int first=1;
  B->bw=BW;u32 was=BW;
  for(;;){B->bw=BW;if(f&&f->on&&B->jumps<64&&!(B->piv&&p>low&&midway(B,t,p,n))){u32 q=seek(f,t,p,n);if(q>=n){st[1]=1;st[0]=n;return k;}B->bw=16;B->jumped+=(q-p)>>4;if(++B->jumps==64&&B->jumped>=64*48)B->jumps=B->jumped=0;if(q-base>=64){u32 nb=q&~63u;if(uni)ub+=units(t,base,nb);base=nb;first=1;p=q;while((t[p]&0xC0)==0x80&&p>base)p--;}}
    if(B->bw!=was)first=1;was=B->bw;const u32 bw=was;                      // a finder that skips far: small windows around what it finds
    slide(B,t,n,base,first);first=0;if(uni)cums(B,t,n,ub);const u64*C=B->reg[B->cand]+1,*R=B->reg[B->raw]+1;u32 stop=base+bw*64,p0=p;
    for(u32 w=(p-base)>>6;w<bw;){u32 at=base+w*64;u64 m=C[w];if(p>=at){u32 s=p-at;if(s>=64){w=(p-base)>>6;if(w>=bw)break;at=base+w*64;m=C[w];s=p-at;}m&=~0ull<<s;if(!B->piv)m|=R[w]&1ull<<s;}(void)p0;
      again:if(!m){w++;continue;}
      u32 q=at+__builtin_ctzll(m),e=walk(B,t,q,n);if(e&&B->piv){q=startOf(B,t,q,low,n);if(q==NOHIT){m&=m-1;goto again;}}if(!e){lost+=far-q;if(far-q>256&&lost>(u64)(q-st[0])*4+65536){st[0]=p<q?q:p;st[1]=2;return k;}m&=m-1;goto again;}
      if(uni){out[k*2]=q<base?ub-units(t,q,base):unitAt(B,t,q);out[k*2+1]=unitAt(B,t,e);}else{out[k*2]=q;out[k*2+1]=e;}k++;p=low=e;
      if(k==cap){st[0]=p;st[2]=base;st[3]=ub;if(p>=n)st[1]=1;return k;}
      if(e-at<64){m&=~0ull<<(e-at);if(!B->piv)m|=R[w]&1ull<<(e-at);goto again;}w=(e-base)>>6;}
    if(uni)ub=B->cum[bw];if(p<stop)p=stop;if(p>=n){st[1]=1;st[0]=p;return k;}
    if(p-stop>=bw*64){base=p&~63u;if(uni)ub+=units(t,stop,base);first=1;}else base=stop;}}
EXP(bitsSize) u32 bitsSize(void){return sizeof(Bits);}
