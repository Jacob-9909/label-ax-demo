import assert from 'node:assert/strict';
import { test } from 'vitest';
import { reorderBlocks, snapBlock } from '@/lib/geometry';
import {
  emptyTemplate, fitElementsToLabel, fitLabelToElements, freeConflicts, freeSelectionBounds,
  moveFreeSelection, scaleFreeSelection, stackElements, type DraftElement,
} from '@/features/studio/model';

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

const block = (key: DraftElement['key'], x: number, y: number, width: number, height: number): DraftElement =>
  ({ key, label: '', text: '', x, y, width, height, align: 'left' });

test('자유 배치 다중 선택 이동, 비례 크기 조절, 자동 맞춤 검증', () => {
  const draft = { ...emptyTemplate(), width: 90, height: 40, elements: [block('name', 4, 3, 40, 15), block('sku', 4, 18, 40, 15), block('origin', 4, 33, 40, 15)] };
  assert.deepEqual(freeSelectionBounds(draft.elements, [0, 1]), { x: 4, y: 3, width: 40, height: 30 });

  // stackElements shrinks proportionally when total height exceeds label height.
  const stacked = structuredClone(draft);
  assert.equal(stackElements(stacked), true);
  assert.equal(freeConflicts(stacked).size, 0);
  assert.ok(stacked.elements.every(e => Number(e.height) >= 1 && Number(e.y) + Number(e.height) <= 40.001));

  // fitElementsToLabel preserves 2D layout for non-overlapping overflowing blocks.
  const wide = { ...emptyTemplate(), width: 50, height: 30, elements: [block('name', 2, 2, 40, 12), block('sku', 42, 2, 40, 12), block('origin', 2, 20, 40, 20)] };
  assert.equal(fitElementsToLabel(wide), true);
  assert.equal(freeConflicts(wide).size, 0);
  assert.ok(Number(wide.elements[1].x) > Number(wide.elements[0].x));

  // fitElementsToLabel falls back to stacking when blocks overlap each other.
  const overlapping = { ...emptyTemplate(), width: 50, height: 30, elements: [block('name', 2, 2, 40, 16), block('sku', 10, 8, 40, 16)] };
  assert.equal(fitElementsToLabel(overlapping), true);
  assert.equal(freeConflicts(overlapping).size, 0);

  // moveFreeSelection shifts selected blocks together without overlapping unselected block.
  const group = { ...emptyTemplate(), width: 90, height: 50, elements: [block('name', 4, 4, 20, 10), block('sku', 24, 4, 20, 10), block('origin', 70, 4, 15, 10)] };
  const moved = moveFreeSelection(group, [0, 1], 10, 5);
  assert.ok(moved);
  assert.deepEqual([moved[0].x, moved[0].y, moved[1].x, moved[1].y], [14, 9, 34, 9]);
  assert.equal(moveFreeSelection(group, [0, 1], 30, 0), null);

  // scaleFreeSelection keeps touching edges flush via endpoint rounding and rejects < 1 mm.
  const scaled = scaleFreeSelection(group, [0, 1], { x: 4, y: 4, width: 60, height: 20 });
  assert.ok(scaled);
  assert.equal(Number(scaled[0].x) + Number(scaled[0].width), Number(scaled[1].x));
  assert.equal(freeConflicts({ ...group, elements: scaled }).size, 0);
  assert.equal(scaleFreeSelection(group, [0, 1], { x: 4, y: 4, width: 1.5, height: 10 }), null);

  // fitLabelToElements wraps blocks with balanced margin clamped to 190 x 130.
  assert.deepEqual(fitLabelToElements({ ...emptyTemplate(), width: 90, height: 52, elements: [block('name', 4, 3, 100, 60)] }), { width: 107, height: 66 });
  assert.deepEqual(fitLabelToElements({ ...emptyTemplate(), width: 90, height: 52, elements: [block('name', 4, 3, 210, 150)] }), { width: 190, height: 130 });
});
