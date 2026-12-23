# Copyright (c) 2026 LFC Foundry. MIT License.
# Makes four small databases (page sizes 512 to 65536, UTF-8 and UTF-16) and what Python's own sqlite3 reads from each table. Used by run.js.
import sqlite3,json,random,os,sys
d=sys.argv[1]; random.seed(5); W=['','a','ann','é日本','🙂 x','007','12','long '*30,'x'*9000,'q"uo,te']
def val():
  k=random.randrange(9); return [None,random.randrange(-200,200),random.randrange(-2**62,2**62),random.random()*1e6,random.choice(W),random.choice(W),bytes(random.randrange(256) for _ in range(random.randrange(40))),0,1][k]
def enc(v): return {'b':v.hex()} if isinstance(v,bytes) else ({'n':repr(float(v))} if isinstance(v,(int,float)) else v)
for ps,e in ((512,'UTF-8'),(4096,'UTF-8'),(65536,'UTF-16le'),(1024,'UTF-16be')):
  f=f'{d}/t{ps}.db'
  if os.path.exists(f): os.remove(f)
  c=sqlite3.connect(f); c.execute(f'pragma page_size={ps}'); c.execute(f'pragma encoding="{e}"')
  c.execute('create table mix(a, "b c" text, /* note, here */ c integer, d real, e blob) -- end')
  c.executemany('insert into mix values(?,?,?,?,?)',[[val() for _ in range(5)] for _ in range(3000)])
  c.execute('create table k1(id integer primary key, nm text not null default \'x\')'); c.executemany('insert into k1 values(?,?)',[(i*7-900,random.choice(W)) for i in range(2000)])
  c.execute('create table k2(x text, id INTEGER, primary key(id))'); c.executemany('insert into k2 values(?,?)',[(random.choice(W),i) for i in range(500)])
  c.execute('create table wr(v text, a int, b text, w real, primary key(b,a)) without rowid'); c.executemany('insert into wr values(?,?,?,?)',[(random.choice(W),i,'k'+str(i%50),i/3) for i in range(3000)])
  c.execute('create table ad(a)'); c.executemany('insert into ad values(?)',[(i,) for i in range(300)]); c.execute("alter table ad add column t text default 5"); c.execute("alter table ad add column n int default '12'"); c.execute("alter table ad add column z"); c.execute("alter table ad add column m real default -1.5"); c.executemany('insert into ad values(?,?,?,?,?)',[(1,'u',3,4,5)]*5)
  c.execute('create table gen(a int, b int as (a*2), c int generated always as (a+1) stored, d text)'); c.executemany('insert into gen(a,d) values(?,?)',[(i,str(i)) for i in range(100)])
  c.execute('create table empty(a,b)'); c.execute('create table fk(id integer primary key desc, p int references k1(id), foreign key(p,id) references wr(a,b))'); c.executemany('insert into fk(id,p) values(?,?)',[(5,6),(7,None)])
  c.execute('create table bad(id integer primary key, t text)')   # text that is not valid in the file's encoding
  B=[b'ab\xc3',b'\xa9x',b'\xf0\x9f',b'\x99\x82ok',b'\xff',b'fine',b'\xed\xa0\x80',b'\xe2\x82',b'\xac','é🙂'.encode(),b'\xc0\x80'] if e=='UTF-8' else [x.encode(e.lower())+y for x in ('ab','é🙂','') for y in (b'',b'a')]
  c.executemany('insert into bad(t) values(cast(? as text))',[(x,) for x in B*30])
  c.commit(); o={}; c.text_factory=lambda b: b.decode('utf-8','replace')
  for t in ('mix','k1','k2','wr','ad','gen','empty','fk','bad'):
    cols=[r[1] for r in c.execute(f'pragma table_xinfo({t})') if r[6]!=2]; order='' if t=='wr' else ' order by rowid'
    o[t]=dict(cols=cols,rows=[[enc(v) for v in r] for r in c.execute(f'select {",".join(chr(34)+x+chr(34) for x in cols)} from {t}{order}')])
  json.dump(o,open(f+'.json','w')); c.close()
