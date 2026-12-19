import json,sys,subprocess,concurrent.futures as cf
res=json.load(open(sys.argv[1])); rects=json.load(open(sys.argv[2]))
m={}
for iid,r in rects.items():
  for k,nid in r.items(): m[nid]=f"/home/claude/fig/{iid}-{k}.jpg"
def go(u):
  f=m[u['targetNodeId']]
  out=subprocess.run(['curl','-s','-o','/dev/null','-w','%{http_code}','-X','POST','-H','Content-Type: image/jpeg','--data-binary','@'+f,u['submitUrl']],capture_output=True,text=True).stdout
  return u['targetNodeId'],out
with cf.ThreadPoolExecutor(6) as ex:
  r=list(ex.map(go,res['uploads']))
print(r)
