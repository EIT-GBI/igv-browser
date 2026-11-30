"""Build static ENCODE S3 lookups using cloud_metadata.url, as in encode_track_spec.

Run from any directory. Downloads resume from --cache; output is docs/encode-s3.
"""
import argparse, csv, datetime, gzip, io, json, pathlib, subprocess, tempfile
import concurrent.futures, urllib.parse
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--cache',type=pathlib.Path,default=pathlib.Path(tempfile.gettempdir())/'igv-encode-s3-build')
args=parser.parse_args()
root=args.cache;root.mkdir(parents=True,exist_ok=True)
revision='790d5262e517133c03a152fdd7548b701290a947'
assemblies=['GRCh38','hg19','mm10','mm9','ce10','ce11','dm3','dm6']
base=f'https://raw.githubusercontent.com/igvteam/igv-data/{revision}/data/encode/'
def download(args):
 url,path=args
 if path.exists() and path.with_suffix(path.suffix+'.ok').exists():return path
 subprocess.run(['curl','-fsSL','--retry','2','--max-time','900',url,'-o',str(path)],check=True)
 path.with_suffix(path.suffix+'.ok').touch()
 print('Downloaded',path.name,path.stat().st_size,flush=True)
 return path
inventory=download((f'https://api.github.com/repos/igvteam/igv-data/contents/data/encode?ref={revision}',root/'catalogues.json'))
listing=json.loads(inventory.read_text())
names=[x['name'] for x in listing if x['name'].endswith('.txt.gz') and x['name'].split('.')[0] in assemblies]
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
 paths=list(pool.map(download,[(base+n,root/n) for n in names]))
needed={}
for path in paths:
 for row in csv.DictReader(io.StringIO(gzip.decompress(path.read_bytes()).decode()),delimiter='\t'):
  needed[row['Accession']]=row['HREF']
print('Catalogue accessions',len(needed),flush=True)
# Report exports include every format for the supported assemblies, with two selected columns.
def report(assembly):
 url='https://www.encodeproject.org/report.tsv?'+urllib.parse.urlencode([('type','File'),('assembly',assembly),('field','accession'),('field','cloud_metadata.url')])
 return download((url,root/(assembly+'.tsv')))
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
 paths=list(pool.map(report,assemblies))
mapping={}
for path in paths:
 with path.open() as f:
  next(f)
  for row in csv.DictReader(f,delimiter='\t'):
   accession=row['Accession'];url=row.get('cloud_metadata.url','')
   if accession in needed and url.startswith('https://encode-public.s3.amazonaws.com/'):
    mapping[accession]=url.removeprefix('https://encode-public.s3.amazonaws.com/').split('?')[0]
missing=sorted(set(needed)-mapping.keys())
(root/'missing.json').write_text(json.dumps(missing))
print('Mapped',len(mapping),'Missing',len(missing),flush=True)
# Query older records omitted from assembly filters individually.
def fill(accession):
 path=root/(accession+'.json')
 try:
  download(('https://www.encodeproject.org/files/'+accession+'/?format=json',path))
  obj=json.loads(path.read_text());url=obj.get('cloud_metadata',{}).get('url') or obj.get('s3_uri','').replace('s3://encode-public/','https://encode-public.s3.amazonaws.com/')
  if url.startswith('https://encode-public.s3.amazonaws.com/'):return accession,url.removeprefix('https://encode-public.s3.amazonaws.com/').split('?')[0]
 except Exception as e:print(accession,str(e),flush=True)
 return accession,None
if len(missing)>2000:raise RuntimeError('Too many missing records; inspect export filters before individual requests')
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
 for accession,path in pool.map(fill,missing):
  if path:mapping[accession]=path
missing=sorted(set(needed)-mapping.keys())
(root/'missing.json').write_text(json.dumps(missing))
out=pathlib.Path(__file__).resolve().parents[1]/'docs'/'encode-s3';out.mkdir(exist_ok=True)
shards={}
for accession,path in sorted(mapping.items()):shards.setdefault(accession[5],{})[accession]=path
for shard,values in shards.items():(out/(shard+'.json')).write_text(json.dumps(values,separators=(',',':'))+'\n')
summary={'catalogueTracks':len(needed),'mappedTracks':len(mapping),'missing':missing,'generated':datetime.date.today().isoformat(),'catalogueRevision':revision,'source':'ENCODE file cloud_metadata.url; official igvteam/igv-data catalogues'}
(out/'manifest.json').write_text(json.dumps(summary,indent=2)+'\n')
print(json.dumps(summary),flush=True)
if missing:raise RuntimeError('Unmapped catalogue files remain')
