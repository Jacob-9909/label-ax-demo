'use strict';

const byId = id => document.getElementById(id);
const count = value => Number(value).toLocaleString('ko-KR');
const dateTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone:'Asia/Seoul', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'
});
const names = {
  workspace_save:'작업 저장', product_import:'PDF 상품 가져오기', table_import:'엑셀 / CSV 열 분석',
  design_import:'템플릿 가져오기', template_create:'템플릿 등록', template_save:'템플릿 저장',
  template_delete:'템플릿 삭제', template_restore:'템플릿 복원', template_preview:'템플릿 미리보기',
  pdf_preview:'라벨 미리보기', pdf_create:'인쇄용 PDF 생성', pdf_preflight:'사전 검수',
  template_share:'템플릿 공유', template_share_import:'공유 템플릿 가져오기',
  api_error:'기타 API 오류', order_forecast:'발주량 예측', ticket_create:'개선 요청 등록', ticket_status_update:'개선 요청 상태 변경', ticket_delete:'개선 요청 삭제',
};
const feature = event => Object.hasOwn(names,event) ? names[event] : event;
const status = byId('usage-status');
const days = byId('usage-days');
const account = byId('usage-account');
const refresh = byId('usage-refresh');

function node(tag, text) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
}

function table(id, caption, headings, rows) {
  const container = byId(id);
  container.replaceChildren();
  if (!rows.length) {
    container.append(node('p','조회 기간에 기록된 작업이 없습니다.'));
    return;
  }
  const view = node('table');
  const title = node('caption',caption);
  title.className = 'sr-only';
  view.append(title);
  const header = view.createTHead().insertRow();
  for (const heading of headings) {
    const column = node('th',heading);
    column.scope = 'col';
    header.append(column);
  }
  const body = view.createTBody();
  for (const row of rows) {
    const line = body.insertRow();
    for (const value of row) {
      const cell = line.insertCell();
      if (value instanceof HTMLElement) cell.append(value);
      else cell.textContent = value;
    }
  }
  container.append(view);
}

const featureSeries = [
  ['succeeded','성공','teal'], ['other','기타 응답','neutral'], ['failed','오류','red']
];

function barChart(id, rows, series) {
  const container = byId(id);
  container.replaceChildren();
  if (!rows.length) {
    container.append(node('p','조회 기간에 기록된 작업이 없습니다.'));
    return;
  }
  const peak = Math.max(1,...rows.map(row=>row.total));
  const legend = node('ul');
  legend.className = 'usage-legend';
  for (const [,label,color] of series) {
    const key = node('li',label);
    key.dataset.color = color;
    legend.append(key);
  }
  const list = node('ul');
  list.className = 'usage-bars';
  for (const {label,total,values} of [...rows].sort((a,b)=>b.total-a.total)) {
    const row = node('li');
    const track = node('div');
    track.className = 'usage-track';
    const breakdown = series.map(([key,name])=>name+' '+count(values[key])+'건').join(', ');
    track.role = 'img';
    track.setAttribute('aria-label',breakdown);
    row.tabIndex=0;
    row.onpointerenter=row.onfocus=()=>{
      dismiss();
      const box=track.getBoundingClientRect();
      showTip(row,label.textContent,series.map(([key,name],i)=>({
        label:name,color:getComputedStyle(legend.children[i]).getPropertyValue('--bar'),value:count(values[key])+'건'
      })),box.left+box.width/2,box.top);
    };
    row.onpointerleave=row.onblur=hideOwnedTip;
    for (const [key,,color] of series) {
      if (!values[key]) continue;
      const segment = node('span');
      segment.dataset.color = color;
      segment.style.flexBasis = values[key]/peak*100+'%';
      track.append(segment);
    }
    row.append(label,track,node('strong',count(total)+'건'));
    list.append(row);
  }
  const scale=node('div');
  scale.className='usage-bar-scale';
  scale.setAttribute('aria-hidden','true');
  const ticks=peak%2?[0,peak]:[0,peak/2,peak];
  for (const value of ticks) scale.append(node('span',count(value)));
  container.append(legend,list);
  if (peak>1) container.append(scale);
}

function accountButton(row, selected) {
  const button = node('button',row.username);
  button.type = 'button';
  button.className = 'row-link';
  button.setAttribute('aria-pressed',String(row.id)===selected?'true':'false');
  button.onclick = ()=>{account.value=String(row.id);account.focus();loadUsage();};
  return button;
}

const chartColors = ['#009d9b','#416ada','#8052a7','#b46c18','#ad4864','#42654a','#23747d','#665846'];
const otherColor = '#748797';

function legend(items) {
  const list = node('ul');
  list.className = 'usage-legend';
  for (const {label,color} of items) {
    const li = node('li',label);
    li.style.setProperty('--bar',color);
    list.append(li);
  }
  return list;
}

const tooltip = node('div');
tooltip.className = 'usage-tooltip';
tooltip.hidden = true;
tooltip.setAttribute('aria-hidden','true');
document.body.append(tooltip);

function showTip(owner, title, items, x, y) {
  tooltip.owner = owner;
  tooltip.replaceChildren(node('b',title));
  for (const {label,color,value} of items) {
    const row = node('div');
    row.style.setProperty('--bar',color);
    row.append(node('span',label),node('b',value));
    tooltip.append(row);
  }
  tooltip.hidden = false;
  const left = x+tooltip.offsetWidth+24<innerWidth ? x+16 : x-tooltip.offsetWidth-16;
  tooltip.style.left = Math.max(8,left)+'px';
  tooltip.style.top = Math.max(8,Math.min(y-32,innerHeight-tooltip.offsetHeight-8))+'px';
}

let clearHighlight;
function hideOwnedTip(e) {
  if (tooltip.owner===e.currentTarget) dismiss();
}
function dismiss() {
  clearHighlight?.();
  clearHighlight = null;
  tooltip.owner=null;
  tooltip.hidden = true;
}
document.addEventListener('keydown',e=>{ if (e.key==='Escape') dismiss(); });
document.addEventListener('pointerdown',e=>{ if (!e.target.closest('.usage-plot,.usage-pie,[data-part],.usage-bars li')) dismiss(); });
document.addEventListener('scroll',dismiss,true);
window.addEventListener('resize',dismiss);

function smoothPath(points) {
  const [[firstX,firstY],...rest]=points;
  const slopes=rest.map(([x,y],i)=>(y-points[i][1])/(x-points[i][0]));
  const tangents=points.map((_,i)=>{
    const left=slopes[i-1];
    const right=slopes[i];
    if (left===undefined || right===undefined) return left ?? right ?? 0;
    // Flatten local extrema and keep intermediate values inside each segment.
    return left*right<=0 ? 0 : 2*left*right/(left+right);
  });
  let path=`M ${firstX} ${firstY}`;
  rest.forEach(([x,y],i)=>{
    const [previousX,previousY]=points[i];
    const dx=(x-previousX)/3;
    path+=` C ${previousX+dx} ${previousY+dx*tangents[i]}, ${x-dx} ${y-dx*tangents[i+1]}, ${x} ${y}`;
  });
  return path;
}

function accountCharts(data) {
  const dates = data.daily.map(row=>row.day);
  const names = new Map(data.accounts.map(row=>[row.id,row.username]));
  const series = new Map();
  for (const row of data.account_days) {
    if (!series.has(row.user_id)) {
      series.set(row.user_id,{label:names.get(row.user_id)??'기타 / 계정 미확인', days:new Map(),calls:0});
    }
    const item = series.get(row.user_id);
    item.days.set(row.day,row.calls);
    item.calls += row.calls;
  }
  const accounts = [...series.entries()].sort((a,b)=>
    (a[0]===null)-(b[0]===null)||b[1].calls-a[1].calls||a[0]-b[0]
  ).map(([id,item],index)=>({...item,color:id===null?otherColor:chartColors[index]}));
  const values = accounts.map(item=>dates.map(day=>item.days.get(day)??0));
  const totals = dates.map((_,index)=>values.reduce((sum,line)=>sum+line[index],0));
  const cursors = [];
  for (const [id,stacked] of [['usage-account-chart',false],['usage-trend',true]]) {
    const container = byId(id);
    container.replaceChildren();
    if (!accounts.length) {
      const empty = node('p','조회 기간에 기록된 작업이 없습니다.');
      empty.className = 'usage-empty';
      container.append(empty);
      continue;
    }
    const peak = Math.max(1,...(stacked?totals:values.flat()));
    const step = Math.ceil(peak/4);
    const max = step*4;
    const width=550, height=188, left=47, right=10, top=10, bottom=152;
    const span=width-left-right;
    const period=span/dates.length;
    const x = i=>left+(i+.5)*period;
    const y = value=>bottom-(bottom-top)*value/max;
    const svg = plotElement('svg',{viewBox:`0 0 ${width} ${height}`,class:'usage-plot',role:'slider',tabindex:0,
      'aria-label':stacked?'일별 작업량':'계정별 작업 비교','aria-valuemin':1,'aria-valuemax':dates.length});
    for(let tick=0;tick<=4;tick++) {
      const value=max*tick/4;
      svg.append(plotElement('line',{x1:left,x2:width-right,y1:y(value),y2:y(value),stroke:tick?'#eef0f5':'#dce2eb'}),
        plotElement('text',{x:left-6,y:y(value)+4,'text-anchor':'end'},count(value)));
    }
    const ticks=dates.length===7 ? 6 : Math.min(4,dates.length-1);
    for(let tick=0;tick<=ticks;tick++) {
      const i=Math.round(tick*(dates.length-1)/(ticks||1));
      svg.append(plotElement('text',{class:tick!==0&&tick!==ticks&&tick%2?'minor-date':'',x:x(i),y:bottom+24,'text-anchor':tick===0?'start':tick===ticks?'end':'middle'},dates[i].slice(5).replace('-','/')));
    }
    const cursor=plotElement('g',{visibility:'hidden','pointer-events':'none'});
    cursor.append(plotElement('line',{x1:0,x2:0,y1:top,y2:bottom,stroke:stacked?'#123752':'#567389',
      'stroke-width':stacked?period:1.2,opacity:stacked ? .09 : .85,'stroke-dasharray':stacked?'none':'4 3'}));
    const dots=[];
    const offsets=dates.map(()=>0);
    const bars=plotElement('g',{class:'account-bars'});
    accounts.forEach(({color},index)=>{
      if (stacked) {
        values[index].forEach((calls,day)=>{
          if (!calls) return;
          const barWidth=Math.min(36,period*.74);
          const rect = plotElement('rect',{x:x(day)-barWidth/2,y:y(offsets[day]+calls),
            width:barWidth,height:y(0)-y(calls),rx:Math.min(3,barWidth/4),fill:color,class:'account-mark'});
          offsets[day] += calls;
          bars.append(rect);
        });
      } else {
        const points=values[index].map((calls,day)=>[x(day),y(calls)]);
        const path=smoothPath(points);
        if (index===0 && points.length>1) {
          const gradient=plotElement('linearGradient',{id:'account-area-fill',x2:'0%',y2:'100%'});
          gradient.append(plotElement('stop',{offset:0,'stop-color':color,'stop-opacity':.21}),
            plotElement('stop',{offset:1,'stop-color':color,'stop-opacity':.015}));
          const defs=plotElement('defs',{});
          defs.append(gradient);
          svg.append(defs,plotElement('path',{
            d:path+` L ${x(points.length-1)} ${bottom} L ${x(0)} ${bottom} Z`,
            fill:'url(#account-area-fill)',class:'account-area','pointer-events':'none'
          }));
        }
        svg.append(plotElement('path',{d:path,fill:'none',stroke:color,pathLength:1,'stroke-width':2.3,
          'stroke-linecap':'round',class:'account-mark'}));
        if(dates.length===1) svg.append(plotElement('circle',{cx:x(0),cy:y(values[index][0]),r:3,fill:color,class:'account-mark'}));
        const dot=plotElement('circle',{cx:0,r:4.6,fill:color,stroke:'white','stroke-width':2});
        dots.push(dot);
        cursor.append(dot);
      }
    });
    if (stacked) svg.append(bars);
    svg.append(cursor);
    const keys=legend(accounts);
    Array.from(keys.children).forEach((key,k)=>{
      key.onpointerenter=()=>{
        for (const chart of document.querySelectorAll('.usage-plot')) {
          chart.querySelectorAll('.account-mark').forEach(mark=>{
            mark.style.opacity=(mark.getAttribute('stroke')||mark.getAttribute('fill'))===accounts[k].color?1:.14;
          });
        }
      };
      key.onpointerleave=()=>document.querySelectorAll('.usage-plot .account-mark').forEach(mark=>mark.style.opacity='');
    });
    const peakValue=Math.max(...totals);
    const peakDay=dates[totals.indexOf(peakValue)].slice(5).replace('-','/');
    const headline=node('div');
    headline.className='chart-headline';
    if (stacked) headline.append(node('span','최다 요청 '+peakDay),node('strong',count(peakValue)+'건'));
    else {
      const busiest=accounts.reduce((best,item)=>item.calls>best.calls?item:best);
      headline.append(node('span','최다 요청'),node('strong',busiest.label+' '+count(busiest.calls)+'건'));
    }
    container.append(headline,keys,svg);
    cursors.push(i=>{
      cursor.setAttribute('visibility',i===null?'hidden':'visible');
      if (i===null) return;
      cursor.setAttribute('transform',`translate(${x(i)} 0)`);
      dots.forEach((dot,k)=>dot.setAttribute('cy',y(values[k][i])));
    });
    let index=dates.length-1;
    function inspect(i,visible=true) {
      index=Math.max(0,Math.min(dates.length-1,i));
      const items=accounts.map(({label,color},k)=>({label,color,value:count(values[k][index])+'건'}));
      const title=dates[index]+'  /  총 '+count(totals[index])+'건';
      svg.setAttribute('aria-valuenow',index+1);
      svg.setAttribute('aria-valuetext',[title,...items.map(item=>item.label+' '+item.value)].join(', '));
      if (!visible) return;
      dismiss();
      cursors.forEach(update=>update(index));
      clearHighlight=()=>cursors.forEach(update=>update(null));
      const box=svg.getBoundingClientRect();
      showTip(svg,title,items,box.left+x(index)*box.width/width,box.top+box.height/2);
    }
    inspect(index,false);
    function point(e) {
      const box=svg.getBoundingClientRect();
      inspect(Math.floor(((e.clientX-box.left)*width/box.width-left)/period));
    }
    svg.onpointermove=svg.onpointerdown=point;
    svg.onpointerleave=e=>{if(e.pointerType!=='touch') dismiss();};
    svg.onfocus=()=>{if(svg.matches(':focus-visible')) inspect(index);};
    svg.onblur=hideOwnedTip;
    svg.onkeydown=e=>{
      const keys={ArrowLeft:index-1,ArrowDown:index-1,ArrowRight:index+1,ArrowUp:index+1,Home:0,End:dates.length-1};
      if(Object.hasOwn(keys,e.key)) {
        e.preventDefault();
        inspect(keys[e.key]);
      }
    };
  }
  table('usage-daily','일별 요청 건수',['날짜',...accounts.map(item=>item.label),'전체'],
    dates.map((day,index)=>[day,...values.map(line=>count(line[index])),count(totals[index])]));
}

function plotElement(tag, attributes, text) {
  const element = document.createElementNS('http://www.w3.org/2000/svg',tag);
  for (const [key,value] of Object.entries(attributes)) element.setAttribute(key,value);
  if (text!==undefined) element.textContent=text;
  return element;
}

function recentPies(rows) {
  const container = byId('usage-pies');
  container.replaceChildren();
  const featured = rows.slice(0,5).map((row,index)=>({...row,label:feature(row.event),color:chartColors[index]}));
  if (rows.length>5) featured.push({
    label:'기타 작업', color:otherColor,
    week:rows.slice(5).reduce((sum,row)=>sum+row.week,0),
    month:rows.slice(5).reduce((sum,row)=>sum+row.month,0)
  });
  const periods = [['week','최근 7일'],['month','최근 30일']].map(([key,title])=>({
    key,title,total:featured.reduce((sum,row)=>sum+row[key],0)
  }));
  const labels = legend(featured);
  function compare(item) {
    return periods.map(({key,title,total})=>({
      label:title,color:item.color,
      value:count(item[key])+'건'+(total?' ('+(item[key]/total*100).toFixed(1)+'%)':'')
    }));
  }
  function highlight(item, x, y) {
    dismiss();
    container.classList.add('comparing');
    const matches=container.querySelectorAll('[data-part="'+featured.indexOf(item)+'"]');
    matches.forEach(el=>el.classList.add('active'));
    clearHighlight=()=>{
      container.classList.remove('comparing');
      matches.forEach(el=>el.classList.remove('active'));
    };
    showTip(labels.children[featured.indexOf(item)],item.label,compare(item),x,y);
  }
  featured.forEach((item,i)=>{
    const key=labels.children[i];
    key.tabIndex=0;
    key.dataset.part=i;
    key.append(node('span',compare(item).map(row=>row.label+' '+row.value).join(', ')));
    key.lastChild.className='sr-only';
    key.onpointerenter=key.onfocus=()=>{
      const box=key.getBoundingClientRect();
      highlight(item,box.right,box.top);
    };
    key.onpointerleave=key.onblur=hideOwnedTip;
  });
  for (const {key,title,total} of periods) {
    const panel=node('section');
    const ring=node('div');
    ring.className='usage-pie';
    const svg=plotElement('svg',{viewBox:'0 0 120 120','aria-hidden':true});
    const base={cx:60,cy:60,r:47,fill:'none','stroke-width':17,pathLength:100};
    svg.append(plotElement('circle',{...base,stroke:'#eef1f6'}));
    let start=0;
    featured.forEach((item,i)=>{
      if (!item[key]) return;
      const share=item[key]/total*100;
      const arc=plotElement('circle',{...base,stroke:item.color,'data-part':i,
        'stroke-dasharray':(share===100?100:share-Math.min(1.1,share/4))+' 100','stroke-dashoffset':-start});
      arc.onpointerenter=arc.onpointerdown=e=>highlight(item,e.clientX,e.clientY);
      arc.onpointerleave=e=>{if(e.pointerType!=='touch') dismiss();};
      svg.append(arc);
      start+=share;
    });
    const center=node('strong');
    center.append(node('span',count(total)+'건'),node('small','전체 요청'));
    ring.append(svg,center);
    const top=featured.reduce((best,item)=>!best||item[key]>best[key]?item:best,null);
    const caption=node('div');
    caption.className='usage-pie-caption';
    if(total) caption.append(node('span',top.label),node('b',(100*top[key]/total).toFixed(1)+'%'));
    else caption.append(node('span','기록 없음'));
    panel.append(node('h3',title),ring,caption);
    container.append(panel);
  }
  container.append(labels);
}

const playedViews = new Set();

function playChartEntrance(view) {
  if (playedViews.has(view) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  playedViews.add(view);
  const animate = (selector, frames, duration, delay=0) => {
    view.querySelectorAll(selector).forEach(mark => mark.animate(frames, {
      duration, delay, easing:'cubic-bezier(.2,.7,.3,1)', fill:'backwards'
    }));
  };
  animate('path.account-mark', [
    {strokeDasharray:'1',strokeDashoffset:1},
    {strokeDasharray:'1',strokeDashoffset:0}
  ], 650);
  animate('.account-area', [{opacity:0},{opacity:1}], 500, 90);
  animate('.account-bars, #weekday-chart i', [{transform:'scaleY(.01)'},{transform:'scaleY(1)'}], 520);
  animate('.usage-track, #template-rank progress', [{transform:'scaleX(.02)'},{transform:'scaleX(1)'}], 480);
  animate('.usage-pie svg', [{scale:'.86',opacity:0},{scale:'1',opacity:1}], 440, 80);
  animate('.label-calendar', [{opacity:.2},{opacity:1}], 420, 80);
}

for (const button of document.querySelectorAll('.admin-views button')) {
  button.onclick=()=>{
    dismiss();
    for (const tab of button.parentElement.querySelectorAll('button')) {
      tab.setAttribute('aria-pressed',tab===button);
      byId(tab.getAttribute('aria-controls')).hidden=tab!==button;
    }
    playChartEntrance(byId(button.getAttribute('aria-controls')));
  };
}

function indicators(data) {
  for (const [id,key] of [['active-users','active_users'],['usage-calls','calls'],['usage-labels','labels']]) {
    const value=byId(id);
    const series=data.daily.map(row=>row[key]);
    const peak=Math.max(1,...series);
    const svg=plotElement('svg',{viewBox:'0 0 80 26','aria-hidden':true});
    const points=series.map((n,i)=>[1+78*i/Math.max(1,series.length-1),24-22*n/peak]);
    svg.append(plotElement('path',{d:smoothPath(points),fill:'none',stroke:'currentColor',
      'stroke-width':1.8,'stroke-linecap':'round'}));
    value.append(svg);
    value.parentElement.querySelector('.delta')?.remove();
    const change=node('span');
    change.className='delta';
    const before=data.previous?.[key];
    if (before!=null) {
      const delta=data[key]-before;
      change.textContent=before?(delta>0?'+':'')+(delta/before*100).toFixed(1)+'%':delta?'신규':'변동 없음';
      change.title='직전 '+days.value+'일 기준 '+count(before)+' → '+count(data[key]);
      value.parentElement.firstElementChild.append(change);
    }
  }
  byId('checked-at').textContent='조회 '+dateTime.format(new Date(data.checked_at))+' KST';
}

function workPatterns(data) {
  const chart=byId('weekday-chart');
  chart.replaceChildren();
  const weekdays=Array.from('월화수목금토일',(day,i)=>({day,calls:0,peak:null}));
  for (const row of data.hourly) {
    const weekday=weekdays[row.weekday-1];
    weekday.calls+=row.calls;
    if (!weekday.peak || row.calls>weekday.peak.calls ||
        (row.calls===weekday.peak.calls && row.hour<weekday.peak.hour)) weekday.peak=row;
  }
  const peak=Math.max(...weekdays.map(row=>row.calls));
  const best=weekdays.find(row=>row.calls===peak);
  const caption=byId('peak-time');
  const summary=peak?'최다 요청 '+best.day+'요일 '+count(peak)+'건':'선택 기간에 기록된 요청이 없습니다.';
  caption.textContent=summary;
  for (const row of weekdays) {
    const highlight=row.peak?' / 집중 시간 '+row.peak.hour+'시~'+(row.peak.hour+1)+'시':'';
    const description=row.day+'요일 '+count(row.calls)+'건'+highlight;
    const bar=node('button');
    bar.setAttribute('aria-label',description);
    bar.style.setProperty('--volume',100*row.calls/(peak||1)+'%');
    if (row.calls===peak && peak) bar.classList.add('peak-day');
    bar.append(node('span',count(row.calls)),node('i'),node('span',row.day));
    bar.onpointerenter=bar.onclick=bar.onfocus=()=>{caption.textContent=description;};
    bar.onpointerleave=bar.onblur=()=>{caption.textContent=summary;};
    chart.append(bar);
  }
  const rank=byId('template-rank');
  rank.replaceChildren();
  for (const [index,row] of data.template_usage.entries()) {
    const item=node('li');
    const name=row.name?row.vendor+' / '+row.name+' #'+row.template_key:
      ({default:'기본 라벨',custom:'개별 설정'}[row.template_key]||'템플릿 #'+row.template_key);
    const bar=node('progress');
    bar.max=data.template_usage[0].labels;
    bar.value=row.labels;
    bar.setAttribute('aria-label',name);
    const position=node('span',count(index+1));
    position.className='template-position';
    item.append(position,node('span',name),bar,node('b',count(row.labels)+'장'));
    rank.append(item);
  }
  byId('untracked').textContent=data.untracked_labels?'템플릿 기록 없음 '+count(data.untracked_labels)+'장':data.labels?'저장된 템플릿 이름은 현재 기준입니다.':'생성된 라벨이 없습니다.';
  const volume=byId('label-volume');
  volume.replaceChildren();
  byId('label-calendar-period').textContent=data.label_calendar[0].day+' ~ '+data.label_calendar.at(-1).day;
  const max=Math.max(...data.label_calendar.map(row=>row.labels));
  const bestDay=data.label_calendar.find(row=>row.labels===max);
  const summaryLabels=max?'최다 생성일 '+bestDay.day+'   '+count(max)+'장':'생성된 라벨이 없습니다.';
  const labelCaption=byId('label-peak');
  labelCaption.textContent=summaryLabels;
  const dayOffset=(new Date(data.label_calendar[0].day).getUTCDay()+6)%7;
  const calendarKey=byId('calendar-key');
  calendarKey.replaceChildren();
  for (let level=0;level<=4;level++) {
    const lower=Math.floor(max*(level-1)/4)+1;
    const upper=Math.floor(max*level/4);
    if (level && lower>upper) continue;
    const bucket=node('span');
    const swatch=node('i');
    swatch.dataset.level=level;
    swatch.setAttribute('aria-hidden','true');
    const range=lower===upper?count(lower):count(lower)+'~'+count(upper);
    bucket.append(swatch,node('span',level?range+'장':'0장'));
    calendarKey.append(bucket);
  }
  let month;
  data.label_calendar.forEach((row,index)=>{
    const day=dayOffset+index;
    const column=Math.floor(day/7)+2;
    const currentMonth=row.day.slice(0,7);
    if (month!==currentMonth && (index===0 || day%7===0)) {
      month=currentMonth;
      const tick=node('span',Number(month.slice(-2))+'월');
      tick.style.gridArea='1 / '+column;
      volume.append(tick);
    }
    const cell=node('button');
    const description=row.day+'  라벨 '+count(row.labels)+'장';
    cell.style.gridArea=(day%7+2)+' / '+column;
    cell.dataset.level=row.labels?Math.ceil(row.labels/max*4):0;
    if (index===data.label_calendar.length-1) cell.classList.add('calendar-today');
    cell.setAttribute('aria-label',description);
    cell.onpointerenter=cell.onclick=cell.onfocus=()=>{labelCaption.textContent=description;};
    cell.onpointerleave=cell.onblur=()=>{labelCaption.textContent=summaryLabels;};
    volume.append(cell);
  });
  ['월','수','금'].forEach((day,index)=>{
    const tick=node('span',day);
    tick.style.gridArea=(2+index*2)+' / 1';
    volume.append(tick);
  });
}

function operations(data) {
  const ms=n=>n==null?'기록 없음':count(n)+' ms';
  const server=data.features.reduce((sum,row)=>sum+row.server_errors,0);
  const success=data.features.reduce((sum,row)=>sum+row.succeeded,0);
  byId('error-count').textContent=server?'5xx '+count(server):'';
  const hour=data.last_hour;
  const check=byId('last-check');
  const recent=node('span',hour.calls?'최근 1시간 요청 '+count(hour.calls)+'건 / 서버 오류 '+count(hour.server_errors)+'건':'최근 1시간 요청 없음');
  recent.classList.toggle('warning',hour.server_errors>0);
  check.replaceChildren(node('span','조회 시점 DB 응답 확인'),recent,
    node('span','기간 내 마지막 PDF 생성   '+(data.last_pdf?dateTime.format(new Date(data.last_pdf)):'기록 없음')));
  const summary=byId('health-summary');
  summary.replaceChildren();
  for(const [name,value] of [
    ['성공률 (2xx)',data.calls?(100*success/data.calls).toFixed(1)+'%':'—'],
    ['요청 오류 (4xx)',count(data.failed-server)+'건'],
    ['서버 오류 (5xx)',count(server)+'건'],
    ['응답 시간 P95',ms(data.p95)]
  ]) {
    const item=node('div');
    item.append(node('dt',name),node('dd',value));
    summary.append(item);
  }
  const features=[...data.features].sort((a,b)=>b.p95-a.p95);
  table('latency','기능별 응답 시간',['기능','요청','중앙값','P95','5xx'],
    features.map(row=>[feature(row.event),count(row.calls),ms(row.median),ms(row.p95),count(row.server_errors)]));
  table('error-log','최근 오류',['발생 시각','계정','기능','응답'],
    data.errors.map(row=>[dateTime.format(new Date(row.recorded_at)),row.username||'미확인',feature(row.event),row.status]));
  if(!data.errors.length) byId('error-log').textContent='선택 기간에 기록된 오류가 없습니다.';
}

function renderUsage(data, selected) {
  dismiss();
  account.replaceChildren(new Option('전체 계정',''),...data.accounts.map(row=>
    new Option(row.username+(row.active?'':' (비활성)'),String(row.id))));
  account.value = selected;
  workPatterns(data);
  operations(data);
  accountCharts(data);
  recentPies(data.recent_mix);
  const period=byId('usage-period');
  period.textContent=data.range_start+' ~ '+data.range_end+' (한국 시간)';
  period.parentElement.hidden=false;
  byId('usage-comparison').textContent=data.previous?'직전 '+days.value+'일 대비':'';
  byId('active-users').textContent = count(data.active_users)+'명';
  byId('enabled-accounts').textContent = '활성화 계정 '+count(data.enabled_accounts)+'개';
  byId('usage-calls').textContent = count(data.calls)+'건';
  byId('usage-failed').textContent = '오류 '+count(data.failed)+'건';
  byId('usage-failed').toggleAttribute('data-error',data.failed>0);
  byId('usage-labels').textContent = count(data.labels)+'장';
  byId('usage-templates').textContent = count(data.templates)+'개';
  byId('usage-tickets').textContent = count(data.open_tickets)+'건';
  indicators(data);
  barChart('usage-feature-chart',data.features.map(row=>({
    label:node('span',feature(row.event)), total:row.calls,
    values:{...row,other:Math.max(0,row.calls-row.failed-row.succeeded)}
  })),featureSeries);
  table('usage-features','기능별 사용량',['기능','요청','성공','오류'],
    data.features.map(row=>[feature(row.event),count(row.calls),count(row.succeeded),count(row.failed)]));
  table('usage-users','계정별 작업 비교',['계정','가져오기 / 열 분석','템플릿','PDF 생성','발주량 예측','전체 요청','오류','마지막 작업'],
    data.users.map(row=>[accountButton(row,selected),count(row.imports),count(row.template_actions),
      count(row.pdfs),count(row.forecasts),count(row.calls),count(row.failed),dateTime.format(new Date(row.last_at))]));

  table('usage-recent','선택 기간의 최근 작업',['시간','계정','작업','응답','소요'],
    data.recent.map(row=>[dateTime.format(new Date(row.recorded_at)),row.username??'미확인',
      feature(row.event),row.status??'미기록',row.duration_ms==null?'–':count(row.duration_ms)+' ms']));
}

async function loadUsage() {
  if (refresh.disabled) return;
  const selected = account.value;
  days.disabled = account.disabled = refresh.disabled = true;
  const params = new URLSearchParams({days:days.value});
  if (selected) params.set('user_id',selected);
  byId('usage-content').hidden = true;
  byId('usage-period').parentElement.hidden = true;
  status.textContent = '사용량을 불러오는 중입니다.';
  try {
    const response = await fetch('/api/admin/usage?'+params,{cache:'no-store'});
    if (response.status===401) {location.replace('/login');return;}
    if (!response.ok) throw Error(response.status===403?'관리자만 볼 수 있습니다.':'사용량을 불러오지 못했습니다.');
    renderUsage(await response.json(),selected);
    status.textContent = '';
    byId('usage-content').hidden = false;
    playedViews.clear();
    const selectedView=document.querySelector('.admin-views button[aria-pressed="true"]');
    playChartEntrance(byId(selectedView.getAttribute('aria-controls')));
  } catch(error) {
    status.textContent = error.message;
  } finally {
    days.disabled = account.disabled = refresh.disabled = false;
  }
}
account.addEventListener('change',loadUsage);
days.addEventListener('change',loadUsage);
refresh.addEventListener('click',loadUsage);
loadUsage();
