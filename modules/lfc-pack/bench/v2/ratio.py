import json,sys
for line in open(sys.argv[1]):
    b,js=line.split(' ',1);d=json.loads(js)
    if 'err' in d: print(b,d);continue
    print(b)
    for k in d['AB']:
        a=(d['AB'][k][0]*d['BA'][k][1])**.5; p=(d['AB'][k][1]*d['BA'][k][0])**.5
        print(f"  {k:14s} old {a:8.2f} ms  new {p:8.2f} ms  new/old {p/a if a else 0:5.2f}")
