import assert from 'node:assert/strict';
import { test } from 'vitest';
import { reorderBlocks, snapBlock } from '@/lib/geometry';

test('블록 정렬 검증 통과', () => {
  const rows=[{x:0,y:0,width:50,height:10},{x:0,y:20,width:50,height:10}];
  assert.deepEqual(snapBlock(rows,1,0,9.2,50,50),{x:0,y:10});
  assert.deepEqual(snapBlock(rows,1,0,19.2,50,50),{x:0,y:19});
  assert.deepEqual(snapBlock([{x:0,y:0,width:10,height:10}],0,1.2,3.4,50,50),{x:0,y:3});
  assert.equal(snapBlock([{x:0,y:0,width:50,height:50},{x:0,y:0,width:10,height:10}],1,0,0,50,50),null);
  assert.equal(snapBlock([{x:0,y:0,width:60,height:5}],0,0,0,50,50),null);
});

test('블록 순서 변경 검증 통과', () => {
  const blocks=[{key:'name',x:3,y:3,width:40,height:6},{key:'sku',x:3,y:9,width:40,height:6},{key:'origin',x:3,y:15,width:40,height:6}];
  const result=reorderBlocks(blocks,0,2,50,30);
  assert.deepEqual(result!.map(x=>x.key),['sku','origin','name']);
  assert.deepEqual(result!.map(x=>x.y),[3,9,15]);
  assert.equal(blocks[0].key,'name');
  const uneven=[{key:'a',x:0,y:0,width:40,height:5},{key:'b',x:0,y:5,width:40,height:10}];
  const repacked=reorderBlocks(uneven,0,1,50,30);
  assert.deepEqual(repacked!.map(x=>x.y),[3,13]);
  assert.equal(reorderBlocks([{key:'a',x:0,y:0,width:50,height:14},{key:'b',x:0,y:14,width:50,height:16}],0,1,50,30),null);
  assert.equal(reorderBlocks(blocks,-1,1,50,30),null);
  const shuffled=[{key:'a',x:3,y:15,width:40,height:6},{key:'b',x:3,y:3,width:40,height:6},{key:'c',x:3,y:9,width:40,height:6}];
  assert.deepEqual(reorderBlocks(shuffled,0,2,50,30)!.map(x=>[x.key,x.y]),[['b',3],['c',9],['a',15]]);
});
