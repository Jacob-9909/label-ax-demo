'use strict';
const GRID_MIN_MM=1;
const emptyCell=(row,col)=>({row,col,row_span:1,col_span:1,key:'empty',label:'',text:'',align:'left',font_size:null});
function resetCellFontSizes(grid) {
  return {...grid,cells:grid.cells.map(cell=>({...cell,font_size:null}))};
}
function distributeTenths(sizes,total) {
  const units=Math.round(total*10),sum=sizes.reduce((a,b)=>a+b,0);
  if(!Number.isFinite(total)||sum<=0)throw Error('크기를 확인하세요.');
  const raw=sizes.map(n=>n*units/sum),parts=raw.map(Math.floor);
  let rest=units-parts.reduce((a,b)=>a+b,0);
  const order=raw.map((n,i)=>({i,fraction:n-parts[i]})).sort((a,b)=>b.fraction-a.fraction||a.i-b.i);
  for(let j=0;j<rest;j++)parts[order[j%order.length].i]++;
  const result=parts.map(n=>n/10);
  if(result.some(n=>n<GRID_MIN_MM))throw Error(`변경한 크기에서 모든 행과 열이 ${GRID_MIN_MM}mm 이상이어야 합니다.`);
  return result;
}
function partition(total,count) { return distributeTenths(Array(count).fill(1),total); }

function createGrid(width,height) {
  // Keep a single cell for free layouts too small for the default grid.
  if(Math.min(width,height)<3*GRID_MIN_MM){
    return {rows:[Math.max(GRID_MIN_MM,height)],cols:[Math.max(GRID_MIN_MM,width)],cells:[emptyCell(0,0)]};
  }
  const cells=[];
  for(let r=0;r<3;r++)for(let c=0;c<3;c++)cells.push(emptyCell(r,c));
  for(const [index,key,label] of [[0,'name',''],[3,'origin','원산지: '],[4,'age','연령: '],[5,'price_krw',''],[6,'caution','주의: ']]) Object.assign(cells[index],{key,label});
  return {rows:partition(height,3),cols:partition(width,3),cells};
}
function mergeGridCells(grid,indices) {
  if(indices.length<2 || new Set(indices).size!==indices.length) throw Error('병합할 셀을 두 개 이상 선택하세요.');
  const selected=indices.map(i=>grid.cells[i]);
  if(selected.some(c=>!c)) throw Error('선택한 셀을 확인해 주세요.');
  const r0=Math.min(...selected.map(c=>c.row)),c0=Math.min(...selected.map(c=>c.col));
  const r1=Math.max(...selected.map(c=>c.row+c.row_span)),c1=Math.max(...selected.map(c=>c.col+c.col_span));
  const area=selected.reduce((n,c)=>n+c.row_span*c.col_span,0);
  if(area!==(r1-r0)*(c1-c0)) throw Error('병합할 셀을 빈틈없는 사각형으로 선택하세요.');
  const filled=selected.filter(c=>c.key!=='empty'||c.label||c.text);
  if(filled.length>1) throw Error('내용이 있는 셀이 여러 개입니다. 유지할 항목 하나만 남겨 주세요.');
  const source=filled[0]??selected[0];
  const merged={...source,row:r0,col:c0,row_span:r1-r0,col_span:c1-c0};
  return {...grid,cells:[...grid.cells.filter((_,i)=>!indices.includes(i)),merged].sort((a,b)=>a.row-b.row||a.col-b.col)};
}
function splitGridCell(grid,index) {
  const cell=grid.cells[index];
  if(!cell || (cell.row_span===1 && cell.col_span===1)) throw Error('병합된 셀을 선택하세요.');
  const cells=grid.cells.filter((_,i)=>i!==index);
  for(let r=cell.row;r<cell.row+cell.row_span;r++)for(let c=cell.col;c<cell.col+cell.col_span;c++)cells.push(r===cell.row&&c===cell.col?{...cell,row_span:1,col_span:1}:emptyCell(r,c));
  return {...grid,cells:cells.sort((a,b)=>a.row-b.row||a.col-b.col)};
}
function addGridAxis(grid,axis) {
  const sizes=[...grid[axis]];
  if(sizes.length>=8)throw Error('행과 열은 각각 최대 8개까지 가능합니다.');
  const total=Math.round(sizes.reduce((sum,n)=>sum+n,0)*10)/10;
  const size=sizes.at(-1), max=axis==='cols'?190:130;
  if(Math.round((total+size)*10)/10>max)throw Error(`추가하면 라벨 ${axis==='cols'?'가로':'세로'} 크기가 ${max}mm를 넘습니다. 현재 칸의 크기를 줄여 주세요.`);
  sizes.push(size);
  const cells=[...grid.cells];
  if(axis==='rows')for(let c=0;c<grid.cols.length;c++)cells.push(emptyCell(sizes.length-1,c));
  else for(let r=0;r<grid.rows.length;r++)cells.push(emptyCell(r,sizes.length-1));
  return {...grid,[axis]:sizes,cells:cells.sort((a,b)=>a.row-b.row||a.col-b.col)};
}
function removeGridAxis(grid,axis) {
  const sizes=[...grid[axis]],last=sizes.length-1;
  if(last===0)throw Error('행과 열은 하나 이상 필요합니다.');
  const start=axis==='rows'?'row':'col',span=axis==='rows'?'row_span':'col_span';
  const affected=grid.cells.filter(c=>c[start]+c[span]>last);
  if(affected.some(c=>c[start]!==last||c[span]!==1||c.key!=='empty'||c.label||c.text))throw Error('마지막 행 또는 열의 셀을 비우고 병합을 해제한 뒤 삭제하세요.');
  sizes.pop();
  return {...grid,[axis]:sizes,cells:grid.cells.filter(c=>!affected.includes(c))};
}
function resizeGridAxis(grid,axis,index,value) {
  const sizes=[...grid[axis]],other=index<sizes.length-1?index+1:index-1;
  if(other<0||!Number.isFinite(value)||value<GRID_MIN_MM)throw Error(`인접 칸과 함께 조정하며 각 칸은 ${GRID_MIN_MM}mm 이상이어야 합니다.`);
  value=Math.round(value*10)/10;
  const next=Math.round((sizes[other]+sizes[index]-value)*10)/10;
  if(next<GRID_MIN_MM)throw Error(`인접 칸은 ${GRID_MIN_MM}mm 이상이어야 합니다.`);
  sizes[index]=Math.round(value*10)/10;sizes[other]=next;return {...grid,[axis]:sizes};
}
function resizeGridOuter(grid,axis,value) {
  const sizes=[...grid[axis]],total=Math.round(sizes.reduce((a,b)=>a+b,0)*10)/10;
  const max=axis==='cols'?190:130;
  value=Math.round(value*10)/10;
  if(!Number.isFinite(value)||value>max)throw Error(`라벨 ${axis==='cols'?'가로':'세로'} 크기는 ${max}mm 이하여야 합니다.`);
  const last=Math.round((sizes.at(-1)+value-total)*10)/10;
  if(last<GRID_MIN_MM)throw Error(`마지막 행과 열은 ${GRID_MIN_MM}mm 이상이어야 합니다.`);
  sizes[sizes.length-1]=last;return {...grid,[axis]:sizes};
}
function scaleGridAxis(grid,axis,total) {
  return {...grid,[axis]:distributeTenths(grid[axis],total)};
}
// Include a merged cell in full whenever the drag range intersects it.
function selectGridRange(grid,start,end) {
  const a=grid.cells[start],b=grid.cells[end];if(!a||!b)return [];
  let top=Math.min(a.row,b.row),left=Math.min(a.col,b.col),bottom=Math.max(a.row+a.row_span,b.row+b.row_span),right=Math.max(a.col+a.col_span,b.col+b.col_span),changed=true;
  while(changed){changed=false;for(const c of grid.cells){if(c.row<bottom&&c.row+c.row_span>top&&c.col<right&&c.col+c.col_span>left){const t=Math.min(top,c.row),l=Math.min(left,c.col),bt=Math.max(bottom,c.row+c.row_span),rt=Math.max(right,c.col+c.col_span);if(t!==top||l!==left||bt!==bottom||rt!==right){top=t;left=l;bottom=bt;right=rt;changed=true;}}}}
  return grid.cells.map((c,i)=>c.row<bottom&&c.row+c.row_span>top&&c.col<right&&c.col+c.col_span>left?i:-1).filter(i=>i>=0);
}
// A shared boundary is visible only where no merged cell crosses it.
function gridBoundarySegments(grid,axis,index) {
  const vertical=axis==='cols',count=vertical?grid.rows.length:grid.cols.length,limit=(vertical?grid.cols:grid.rows).length;
  if(index<0||index>=limit-1)return [];
  const blocked=Array(count).fill(false);
  for(const c of grid.cells){
    const start=vertical?c.col:c.row,span=vertical?c.col_span:c.row_span,other=vertical?c.row:c.col,otherSpan=vertical?c.row_span:c.col_span;
    if(start<=index&&start+span>index+1)for(let i=other;i<other+otherSpan;i++)blocked[i]=true;
  }
  const segments=[];let start=null;
  for(let i=0;i<=count;i++){
    if(i<count&&!blocked[i]&&start===null)start=i;
    if((i===count||blocked[i])&&start!==null){segments.push({start,end:i});start=null;}
  }
  return segments;
}
if(typeof module!=='undefined')module.exports={createGrid,mergeGridCells,splitGridCell,addGridAxis,removeGridAxis,resizeGridAxis,resizeGridOuter,scaleGridAxis,selectGridRange,gridBoundarySegments};
