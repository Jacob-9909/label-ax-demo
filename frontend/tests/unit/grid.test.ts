import assert from 'node:assert/strict';
import { test } from 'vitest';
import { addGridAxis, createGrid, equalizeGridAxis, gridBoundarySegments, mergeGridCells, removeGridAxis, resizeGridAxis, resizeGridCellHeight, resizeGridCellWidth, resizeGridOuter, resizeGridTrack, scaleGridAxis, selectGridRange, splitGridCell } from '@/lib/grid';

const grid=createGrid(90,52);
const thirds=createGrid(90,52);
const span=mergeGridCells({...thirds,cells:thirds.cells.map((c,i)=>i===0?{...c,key:'empty' as const}:c)},[0,1,2]);

test('격자 병합, 분할, 크기와 데이터 보존 검증 통과', () => {
  assert.equal(grid.cells.length,9);
  assert.equal(mergeGridCells(grid,[2,1,0]).cells[0].key,'name');
  const blankTop={...grid,cells:grid.cells.map((c,i)=>i===0?{...c,key:'empty' as const,label:'',text:''}:c)};
  const merged=mergeGridCells(blankTop,[0,1,2]);
  assert.equal(merged.cells[0].key,'empty');
  assert.equal(merged.cells[0].col_span,3);
  assert.equal(merged.cells.length,7);
  assert.equal(splitGridCell(merged,0).cells.length,9);
  assert.throws(()=>mergeGridCells(grid,[0,2]),/사각형/);
  assert.throws(()=>mergeGridCells(grid,[3,4]),/내용/);
  const grown=addGridAxis(merged,'rows');
  assert.equal(grown.rows.length,4);
  assert.ok(Math.abs(grown.rows.reduce((a,b)=>a+b,0)-69.3)<1e-8);
  assert.deepEqual(grown.rows.slice(0,3),merged.rows);
  assert.deepEqual(addGridAxis(grid,'cols').cols,[30,30,30,30]);
  assert.equal(removeGridAxis(grown,'rows').rows.length,3);
  assert.throws(()=>removeGridAxis(grid,'rows'),/비우고/);
  const resized=resizeGridAxis(grid,'cols',0,35);
  assert.deepEqual(resized.cols,[35,30,30]);
  assert.deepEqual(resizeGridAxis(grid,'cols',1,59).cols,[30,59,30]);
  assert.deepEqual(resizeGridAxis(grid,'rows',0,1).rows,[1,33.7,17.3]);
  assert.throws(()=>resizeGridAxis(grid,'cols',1,130.1),/130mm/);
  const scaled=scaleGridAxis(grid,'rows',60);
  assert.equal(scaled.rows.reduce((a,b)=>a+b,0),60);
});

test('소수 첫째 자리와 드래그 범위 검증 통과', () => {

  assert.deepEqual(thirds.rows,[17.4,17.3,17.3]);
  assert.ok(thirds.rows.every(v=>Math.abs(v*10-Math.round(v*10))<1e-8));
  assert.deepEqual(selectGridRange(thirds,0,4),[0,1,3,4]);
  assert.deepEqual(selectGridRange(span,0,2),[0,1,2,3]);
  const precise=resizeGridAxis(thirds,'rows',0,17.5);
  assert.deepEqual(precise.rows,[17.5,17.2,17.3]);
});

test('바깥 경계와 칸 추가 검증 통과', () => {

  const extended=resizeGridOuter(grid,'cols',95.2);
  assert.deepEqual(extended.cols,[30,30,35.2]);
  assert.deepEqual(resizeGridOuter(grid,'rows',60).rows,[17.4,17.3,25.3]);
  assert.throws(()=>resizeGridOuter(grid,'cols',60.9),/1mm/);
  assert.throws(()=>resizeGridOuter(grid,'cols',191),/190/);
  assert.throws(()=>addGridAxis(createGrid(180,52),'cols'),/190/);
  const small=createGrid(30,15);
  assert.deepEqual(resizeGridOuter(small,'rows',11).rows,[5,5,1]);
  assert.deepEqual(removeGridAxis({...small,cells:small.cells.map(c=>({...c,key:'empty' as const}))},'cols').cols,[10,10]);
});

test('병합 셀 내부 경계와 내용 보존 검증 통과', () => {

  assert.deepEqual(gridBoundarySegments(span,'cols',0),[{start:1,end:2},{start:2,end:3}]);
  assert.deepEqual(gridBoundarySegments(span,'cols',1),[{start:1,end:2},{start:2,end:3}]);
  assert.deepEqual(gridBoundarySegments(span,'rows',0),[{start:0,end:3}]);
  const vertical=mergeGridCells({...grid,cells:grid.cells.map(c=>({...c,key:'empty' as const,label:'',text:''}))},[0,3]);
  assert.deepEqual(gridBoundarySegments(vertical,'rows',0),[{start:1,end:2},{start:2,end:3}]);
  const hidden=mergeGridCells({...grid,cells:grid.cells.map(c=>({...c,key:'empty' as const,label:'',text:''}))},[0,1,3,4,6,7]);
  assert.deepEqual(gridBoundarySegments(hidden,'cols',0),[]);
  assert.equal(mergeGridCells({...grid,cells:grid.cells.map((c,i)=>i===1?{...c,key:'static' as const,text:'내용'}:{...c,key:'empty' as const,label:''})},[0,1]).cells[0].text,'내용');
});

test('셀 너비는 선택한 행의 경계만 옮기고 다시 정렬할 수 있다', () => {
  const grid = createGrid(90, 52);
  const changed = resizeGridCellWidth(grid, 4, 40);
  assert.deepEqual(changed.cols, [30, 30, 10, 20]);
  assert.deepEqual(changed.cells.slice(0, 3).map(c => [c.col, c.col_span]), [[0, 1], [1, 1], [2, 2]]);
  assert.deepEqual(changed.cells.slice(3, 6).map(c => [c.col, c.col_span]), [[0, 1], [1, 2], [3, 1]]);
  assert.deepEqual(resizeGridCellWidth(changed, 4, 30), grid);
  // Each row gets its own column handle; a vertical merge keeps its rows on one handle.
  assert.deepEqual(gridBoundarySegments(grid, 'cols', 0), [{ start: 0, end: 1 }, { start: 1, end: 2 }, { start: 2, end: 3 }]);
  const tall = mergeGridCells({ ...grid, cells: grid.cells.map(c => ({ ...c, key: 'empty' as const, label: '' })) }, [0, 3]);
  assert.deepEqual(gridBoundarySegments(tall, 'cols', 0), [{ start: 0, end: 2 }, { start: 2, end: 3 }]);
  assert.throws(() => resizeGridCellWidth(changed, 4, 60), /1mm/);
});

test('셀 높이는 선택한 열의 경계만 옮기고 전체 트랙 조절 및 균등 배분이 동작한다', () => {
  const g = createGrid(90, 52);
  const changed = resizeGridCellHeight(g, 4, 24);
  assert.deepEqual(changed.rows, [17.4, 17.3, 6.7, 10.6]);
  assert.deepEqual(changed.cells.filter(c => c.col === 0).map(c => [c.row, c.row_span]), [[0, 1], [1, 1], [2, 2]]);
  assert.deepEqual(changed.cells.filter(c => c.col === 1).map(c => [c.row, c.row_span]), [[0, 1], [1, 2], [3, 1]]);
  assert.deepEqual(changed.cells.filter(c => c.col === 2).map(c => [c.row, c.row_span]), [[0, 1], [1, 1], [2, 2]]);
  assert.deepEqual(resizeGridCellHeight(changed, 4, 17.3), g);
  assert.throws(() => resizeGridCellHeight(changed, 4, 34), /1mm/);

  // Symmetric row segments per column; horizontal merge keeps its columns joined.
  assert.deepEqual(gridBoundarySegments(g, 'rows', 0), [{ start: 0, end: 1 }, { start: 1, end: 2 }, { start: 2, end: 3 }]);
  const wide = mergeGridCells({ ...g, cells: g.cells.map(c => ({ ...c, key: 'empty' as const, label: '' })) }, [0, 1]);
  assert.deepEqual(gridBoundarySegments(wide, 'rows', 0), [{ start: 0, end: 2 }, { start: 2, end: 3 }]);

  // Whole-track resize trades space with neighbour keeping total fixed.
  const colResized = resizeGridTrack(g, 'cols', 0, 40);
  assert.deepEqual(colResized.cols, [40, 20, 30]);
  assert.deepEqual(resizeGridTrack(colResized, 'cols', 2, 25).cols, [40, 25, 25]);
  assert.throws(() => resizeGridTrack(g, 'cols', 0, 60), /1mm/);
  const rowResized = resizeGridTrack(g, 'rows', 0, 20);
  assert.deepEqual(rowResized.rows, [20, 14.7, 17.3]);
  assert.throws(() => resizeGridTrack(g, 'rows', 0, 34), /1mm/);

  // Equalize preserves total size.
  assert.deepEqual(equalizeGridAxis(colResized, 'cols').cols, [30, 30, 30]);
  assert.deepEqual(equalizeGridAxis(rowResized, 'rows').rows, [17.4, 17.3, 17.3]);
});
