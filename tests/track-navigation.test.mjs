import test from 'node:test';
import assert from 'node:assert/strict';
import {dragRegion, installTrackNavigation} from '../docs/track-navigation.mjs';
const frame = {chr:'chr1', start:1000, bpPerPixel:2, getChromosome:()=>({bpLength:1800})};

test('drag converts both directions to BED coordinates and clamps viewport and chromosome edges',()=>{
  assert.deepEqual(dragRegion(frame,500,40,140),{chr:'chr1',start:1080,end:1280});
  assert.deepEqual(dragRegion(frame,500,140,40),{chr:'chr1',start:1080,end:1280});
  assert.deepEqual(dragRegion(frame,500,-20,550),{chr:'chr1',start:1000,end:1800});
  assert.equal(dragRegion(frame,500,40,42),undefined);
});

function fixture() {
  const target = () => ({handlers:new Map(),addEventListener(k,v){this.handlers.set(k,v);},removeEventListener(k){this.handlers.delete(k);},appendChild(){},classList:{add(){}},remove(){this.removed=true;},style:{},setAttribute(){}});
  const doc=target(), win=target(), root=target(), column=target(), element=target(), zooms=[], events=new Map();
  doc.defaultView=win;doc.createElement=target;root.ownerDocument=doc;
  element.getBoundingClientRect=()=>({left:50,width:500});element.parentElement=column;
  const viewport={viewportElement:element,referenceFrame:{...frame}};
  const browser={root,trackViews:[{track:{id:'ruler'},viewports:[]},{track:{id:'signal'},viewports:[viewport]}],referenceFrameList:[viewport.referenceFrame],genome:{getChromosomeName:chr=>chr},calculateViewportWidth:()=>500,async zoomWithScaleFactor(...args){zooms.push(args);},on(k,v){events.set(k,v);},off(k){events.delete(k);}};
  const dispose=installTrackNavigation(browser);
  const event=(x,extra={})=>({shiftKey:true,button:0,clientX:x,target:{closest:()=>false},composedPath:()=>[element],preventDefault(){this.prevented=true;},stopImmediatePropagation(){},...extra});
  return {doc,win,root,browser,viewport,zooms,events,dispose,event,down:e=>root.handlers.get('mousedown')(e),up:e=>doc.handlers.get('mouseup')(e)};
}
test('Shift-drag zooms its own frame and latches Shift at gesture start',()=>{
  const f=fixture();f.down(f.event(100));f.up(f.event(200,{shiftKey:false}));
  assert.deepEqual(f.zooms,[[0.2,1200,f.viewport.referenceFrame]]);
});
test('ordinary drag and label clicks retain their native handlers',()=>{
  const f=fixture();const ordinary=f.event(100,{shiftKey:false});f.down(ordinary);assert.equal(ordinary.prevented,undefined);
  const label=f.event(100,{target:{closest:()=>true}});f.down(label);assert.equal(label.prevented,undefined);
  f.up(f.event(200));assert.deepEqual(f.zooms,[]);
});
test('Escape, changed loci, whole-genome views and tiny gestures preserve the view',()=>{
  const f=fixture();f.down(f.event(100));f.doc.handlers.get('keydown')(f.event(100,{key:'Escape'}));f.up(f.event(200));
  f.down(f.event(100));f.events.get('locuschange')();f.up(f.event(200));
  f.down(f.event(100));f.viewport.referenceFrame.start++;f.up(f.event(200));
  f.down(f.event(100));f.up(f.event(101));
  f.viewport.referenceFrame.chr='all';f.down(f.event(100));f.up(f.event(200));
  assert.deepEqual(f.zooms,[]);f.dispose();assert.equal(f.doc.handlers.size,0);assert.equal(f.root.handlers.size,0);
});

test('Shift-drag on the ruler is left to IGV for ROI creation',()=>{
  const f=fixture();f.browser.trackViews[1].track.id='ruler';
  const event=f.event(100);f.down(event);f.up(f.event(200));
  assert.equal(event.prevented,undefined);assert.deepEqual(f.zooms,[]);
});
