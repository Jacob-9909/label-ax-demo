const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('../../../korean-pdf-demo/frontend/node_modules/playwright');
(async()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({hasTouch:true,viewport:{width:1280,height:1050}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('http://label.test/**',route=>{
   const url=new URL(route.request().url());
   const file=url.pathname;
   const days=Number(url.searchParams.get('days'))||30;
   if(file==='/api/admin/usage'){
    const daily=Array.from({length:days},(_,i)=>({active_users:i%5,calls:i%16,labels:i*4,day:new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10),succeeded:i*7%17,failed:i%3}));
    return route.fulfill({json:{
      label_calendar:Array.from({length:365},(_,i)=>({
        day:new Date(Date.UTC(2025,0,31+i)).toISOString().slice(0,10),labels:i%29
      })),
      last_hour:{calls:4,server_errors:1},last_pdf:null,checked_at:'2026-01-30T04:00:00Z',previous:days===90?null:{calls:200,active_users:4,labels:1000},
      hourly:[{weekday:1,hour:10,calls:80},{weekday:4,hour:17,calls:45}],
      template_usage:[{template_key:'1',name:'굿즈',vendor:'인쇄사',labels:310},{template_key:'default',labels:100}],
      untracked_labels:10,p95:230,errors:[{event:'pdf_create',status:503,username:'manager',recorded_at:'2026-01-30T01:00:00Z'}],
      range_start:daily[0].day,range_end:daily.at(-1).day,
      accounts:[{id:2,username:"editor",active:true},{id:3,username:"manager",active:true}], account_days:daily.flatMap((row,i)=>[{day:row.day,user_id:2,calls:i%5+1},{day:row.day,user_id:3,calls:i%7+1}]), recent_mix:[{event:"pdf_create",week:7,month:20},{event:"workspace_save",week:2,month:17}],enabled_accounts:8,active_users:5,calls:240,failed:14,labels:url.searchParams.has("user_id")?300:1267,templates:12,open_tickets:3,daily,
      users:[{id:2,username:'editor',imports:4,template_actions:5,pdfs:7,forecasts:1,calls:30,failed:2,last_at:'2026-01-29T12:13:09Z'}],
      features:[{event:'pdf_create',median:50,p95:230,server_errors:1,calls:72,succeeded:70,failed:2},{event:'product_import',median:10,p95:120,server_errors:0,calls:15,succeeded:12,failed:3}],
      recent:[{event:'pdf_create',username:'editor',status:200,duration_ms:278,recorded_at:'2026-01-29T12:13:09Z'}]}});
   }
   const filePath={'/admin':'web/pages/admin.html','/style.css':'web/static/css/style.css','/admin.js':'web/static/js/admin.js','/DemoHangul.woff2':'../korean-pdf-demo/assets/DemoHangul.woff2'}[file];
   const path=filePath&&require('node:path').resolve(__dirname,'..','..',filePath);
   return path&&fs.existsSync(path)?route.fulfill({path}):route.fulfill({status:404});
  });
  await page.addInitScript(()=>{
    const animate=Element.prototype.animate;
    window.chartEntrances=[];
    Element.prototype.animate=function (...args) {
      if (this.matches('path.account-mark,.account-bars,.label-calendar')) {
        window.chartEntrances.push(this.getAttribute('class'));
      }
      return animate.apply(this,args);
    };
  });
  await page.goto('http://label.test/admin');
  await page.locator('#usage-content').waitFor();
  await page.evaluate(()=>document.fonts.ready);
  assert.deepEqual(await page.evaluate(()=>window.chartEntrances),['account-mark','account-mark','account-bars']);
  assert.equal(await page.getByRole('group',{name:'조회 설정'}).locator('#usage-period').innerText(),
    '2026-01-01 ~ 2026-01-30 (한국 시간)');
  assert.equal(await page.locator('#usage-comparison').innerText(),'직전 30일 대비');
  assert.equal(await page.locator('.admin-metrics svg').count(),3);
  assert.equal(await page.locator('#usage-labels').textContent(),'1,267장');
  assert.equal(await page.locator('#usage-trend rect').count(),60);
  assert.equal(await page.locator('#usage-account-chart path.account-mark').count(),2);
  assert.match(await page.locator('#usage-account-chart path.account-mark').first().getAttribute('d'),/ C /);
  assert.equal(await page.locator('#usage-account-chart .account-area').count(),1);
  assert.deepEqual(await page.locator('#usage-pies strong > span').allTextContents(),['9건','37건']);
  assert.deepEqual(await page.locator('.usage-pie-caption b').allTextContents(),['77.8%','54.1%']);
  assert.match(await page.locator('#usage-trend .chart-headline').innerText(),/최다 요청/);
  const plot=page.locator('#usage-account-chart svg');
  const tip=page.locator('.usage-tooltip');
  await plot.hover({position:{x:55,y:70}});
  assert.match(await tip.innerText(),/2026-01-01.*총 2건/);
  assert.equal(await page.locator('.usage-plot g[visibility=visible]').count(),2);
  await plot.press('End');
  assert.match(await tip.innerText(),/2026-01-30.*총 7건/);
  await plot.press('ArrowLeft');
  assert.match(await tip.innerText(),/2026-01-29/);
  await plot.press('Escape');
  assert(await tip.isHidden());
  await page.locator('.usage-bars li').first().hover();
  assert.match(await tip.innerText(),/70건/);
  await page.locator('#usage-pies li').first().hover();
  assert.match(await tip.innerText(),/77.8%[\s\S]*54.1%/);
  assert.equal(await page.locator('.usage-pie .active').count(),2);
  await page.mouse.move(0,0);
  for(const width of [1280,390,320]){
   await page.setViewportSize({width,height:850});
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Page overflow '+width);
   const heights=await page.locator('.admin-grid > section').evaluateAll(cards=>cards.map(card=>card.offsetHeight));
   if(width===1280){assert.equal(heights[0],heights[1]);assert.equal(heights[2],heights[3]);}
   await page.locator('#usage-trend svg').scrollIntoViewIfNeeded();
   await page.locator('#usage-trend svg').tap();
   assert(await tip.isVisible());
   await page.keyboard.press('Escape');
   await page.getByText('업무 분석',{exact:true}).click();
   assert.match(await page.locator('#peak-time').innerText(),/월요일 80건/);
   await page.locator('#weekday-chart button').first().focus();
   assert.match(await page.locator('#peak-time').innerText(),/10시/);
   const dateCell=page.locator('#label-volume button').first();
   assert.match(await dateCell.getAttribute('aria-label'),/2025-01-31.*0장/);
   await dateCell.focus();
   assert.match(await page.locator('#label-peak').innerText(),/2025-01-31.*0장/);
   assert.match(await page.locator('#template-rank').innerText(),/310장/);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.locator('[aria-controls="health"]').click();
   assert.match(await page.locator('#health-summary').innerText(),/230 ms/);
   assert.match(await page.locator('#error-log').innerText(),/503/);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.getByText('사용 개요',{exact:true}).click();
  }
  assert.equal(await page.locator('.delta').nth(1).innerText(),'+20.0%');
  await page.selectOption('#usage-days','90');
  await page.locator('#usage-content').waitFor();
  assert.equal(await page.locator('.delta').count(),0);
  assert.equal(await page.locator('#usage-comparison').innerText(),'');
  assert.equal(await plot.getAttribute('aria-valuemax'),'90');
  assert.equal(await page.locator('#label-volume button').count(),365);
  assert.deepEqual(await page.locator('#calendar-key > span').allTextContents(),['0장','1~7장','8~14장','15~21장','22~28장']);
  assert.equal(await page.locator('#label-calendar-period').textContent(),'2025-01-31 ~ 2026-01-30');
  await page.selectOption('#usage-days','7');
  await page.locator('#usage-content').waitFor();
  assert.equal(await page.locator('#usage-trend rect').count(),14);
  assert.deepEqual(await page.locator('#usage-pies strong > span').allTextContents(),['9건','37건']);
  await page.getByText('계정별 수치 보기').click();
  await page.locator('#usage-users button').click();
  await page.locator('#usage-content').waitFor();
  assert.equal(await page.locator('#usage-account').inputValue(),'2');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.reload();
  await page.locator('#usage-content').waitFor();
  await page.getByText('업무 분석',{exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>window.chartEntrances),[]);
  await page.locator('.label-calendar').waitFor();
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
