import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveEncodeURL, resolveEncodeTrack} from '../docs/encode-urls.mjs';

const portal = (id, extension='bigWig') => `https://www.encodeproject.org/files/${id}/@@download/${id}.${extension}`;

test('catalogue downloads resolve through static S3 metadata, retaining display settings and sharing shard requests', async () => {
  const requests=[];
  const fetcher=async url=>{
    requests.push(String(url));
    return {ok:true,json:async()=>({
      ENCFFA00001:'2020/07/23/d37ff369-d331-400c-9e2a-200841f1bb2c/ENCFFA00001.bigWig',
      ENCFFA00002:'2021/10/28/250e0b48-1abb-4c3b-b832-d814768c87f0/ENCFFA00002.bam',
    })};
  };
  const configs=await Promise.all([
    resolveEncodeTrack({url:portal('ENCFFA00001'),name:'HAP1',color:'red',metadata:{assay:'RNA'}},fetcher),
    resolveEncodeTrack({url:portal('ENCFFA00002','bam'),indexURL:portal('ENCFFA00002','bam.bai')},fetcher),
  ]);
  assert.equal(configs[0].url,'https://encode-public.s3.amazonaws.com/2020/07/23/d37ff369-d331-400c-9e2a-200841f1bb2c/ENCFFA00001.bigWig');
  assert.equal(configs[0].name,'HAP1');assert.deepEqual(configs[0].metadata,{assay:'RNA'});
  assert.equal(configs[1].indexURL,configs[1].url+'.bai');
  assert.equal(requests.length,1);assert.match(requests[0],/\/encode-s3\/A.json$/);
  assert.equal(requests.some(url=>url.includes('encodeproject.org')),false);
});

test('existing S3, other remote, and local File-like sources retain their URLs',async()=>{
  const fetcher=()=>{throw new Error('Unexpected request');};
  const local={name:'track.bw'};
  for(const url of ['https://encode-public.s3.amazonaws.com/a.bw','https://example.org/a.bw',local]) {
    assert.equal((await resolveEncodeTrack({url},fetcher)).url,url);
  }
});

test('failed static lookups can be retried and missing accessions give a useful error',async()=>{
  await assert.rejects(resolveEncodeURL(portal('ENCFFB00001'),async()=>({ok:false,status:503})),/503/);
  await assert.rejects(resolveEncodeURL(portal('ENCFFB00001'),async()=>({ok:true,json:async()=>({})})),/unavailable for ENCFFB00001/);
});

test('bundled lookup covers every pinned catalogue file and resolves representative categories',async()=>{
  const {readFile,readdir}=await import('node:fs/promises');
  const directory=new URL('../docs/encode-s3/',import.meta.url);
  const manifest=JSON.parse(await readFile(new URL('manifest.json',directory),'utf8'));
  assert.deepEqual(manifest.missing,[]);
  assert.equal(manifest.mappedTracks,manifest.catalogueTracks);
  let count=0;
  for(const filename of await readdir(directory)) {
    if(filename==='manifest.json')continue;
    count+=Object.keys(JSON.parse(await readFile(new URL(filename,directory),'utf8'))).length;
  }
  assert.equal(count,manifest.mappedTracks);
  const fetcher=async url=>({ok:true,json:async()=>JSON.parse(await readFile(url,'utf8'))});
  for(const [id,extension] of [['ENCFF168NAA','bigWig'],['ENCFF259AAM','bigWig'],['ENCFF326UVQ','bedpe.gz'],['ENCFF579UOL','hic']]) {
    const url=await resolveEncodeURL(portal(id,extension),fetcher);
    assert.equal(new URL(url).hostname,'encode-public.s3.amazonaws.com');
    assert.ok(url.endsWith(`/${id}.${extension}`));
  }
});
