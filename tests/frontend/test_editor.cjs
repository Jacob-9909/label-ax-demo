const assert = require('node:assert/strict');
const path = require('node:path');
const web = path.resolve(__dirname, '../../web');
const { chromium } = require('../../../korean-pdf-demo/frontend/node_modules/playwright');

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [], files = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('download', download => files.push(download.suggestedFilename()));
    const rows = ['상품', '상품', '상품 (2)'].map((name, i) => ({
      sku: 'SKU' + i, name, price_krw: '100', spec: '면', origin: '한국',
      age: '성인', caution: '화기 주의', kc_required: '아니요', invoice_qty: '1', label_qty: '1'
    }));
    let fail = true;
    const templates=[], checks=[], previews=[], shares=[];
    rows[0].image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    rows[0].source_index=0;
    rows[0].source_page=2;
    rows[1].origin='';rows[2].origin='Vietnam';
    rows[2].label_qty='2';
    await page.route('http://label.test/**', route => {
      const request = route.request();
      const routePath = new URL(request.url()).pathname;
      if (routePath === '/DemoHangul.woff2') return route.fulfill({ path: path.resolve(__dirname, '../../../korean-pdf-demo/assets', 'DemoHangul.woff2') });
      if (routePath === '/api/session') return route.fulfill({json:{user:{id:1,username:'admin',is_admin:true}}});
      if (routePath === '/api/source.pdf') return route.fulfill({ body: '원본' });
      if (routePath === '/api/shares') return route.fulfill({json:shares});
      if (routePath === '/api/templates/1/share' && request.method()==='POST') {
        shares.push({...templates[0], user_id:1, username:'admin', expires_at:new Date().toISOString()});
        return route.fulfill({json:shares[0]});
      }
      if (routePath === '/api/draft-history') return route.fulfill({status:204});
      if (routePath === '/api/order-forecast') return route.fulfill({json:{week:'2026-03-02',results:[
        {sku:'GROUP-A',weeks:12,method:'factors',quantity:80,mae:3.5}, {sku:'GROUP-B',weeks:0,method:null,quantity:null}
      ]}});
      if (routePath.startsWith('/api/templates/') && request.method()==='DELETE') {
        const id=Number(routePath.split('/').at(-1));
        const index=templates.findIndex(t=>t.id===id);
        if(index<0)return route.fulfill({status:409});
        templates.splice(index,1);
        return route.fulfill({json:{id}});
      }
      if (routePath === '/api/templates') {
        if (request.method()==='POST') {
          const template={...request.postDataJSON(),id:templates.length+1,revision:1};
          templates.push(template);
          return route.fulfill({json: template});
        }
        return route.fulfill({json:templates});
      }
      if(routePath==='/api/template-preview'){
        const job=request.postDataJSON();
        previews.push(job);
        if(job.format==='pdf')return route.fulfill({contentType:'application/pdf',body:'%PDF-1.7'});
        return route.fulfill({json:{image:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',warnings:[],columns:2,lines:5}});
      }
      if(routePath==='/api/sample.xlsx')return route.fulfill({body:'PK'});
      if(routePath==='/api/import-table')return route.fulfill({json:{file:'sample_products.xlsx',sheet:'상품정보',sheets:['상품정보'],header_row:4,skipped:0,
        columns:[['품번','sku'],['상품명','name'],['판매가','price_krw'],['원산지','origin'],['KC 대상','kc_required'],['발주수량','invoice_qty'],['비고',null]].map(([header,field],index)=>({index,letter:'ABCDEFG'[index],header,field,samples:[]})),
        rows:[['X-1','엑셀 상품','12,000','한국','N','30','신규'],['','','','','','','합계']]}});
      if(routePath==='/api/sample-design.pdf')return route.fulfill({body:'%PDF-1.7',contentType:'application/pdf'});
      if(routePath==='/api/template-import'){
        const pixel='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
        const cell=(row,col,key,label='',text='',col_span=1)=>({row,col,row_span:1,col_span,key,label,text,align:'left',font_size:null});
        const items=[['윈터 베어','name',''],['원산지: 대한민국','origin','원산지: '],['제조: 굿즈컴퍼니','static','']].map(([text,field,label],id)=>({id,text,field,label,value:text,reason:'규칙',score:.9,confidence:null,x:2,y:2+id*15,w:40,h:5,size:8}));
        return route.fulfill({json:{file:{name:'vendor.ai',kind:'ai',pages:1,text_source:'텍스트 레이어'},label:{width:90,height:52},mode:'grid',items,
          steps:[{title:'파일 확인',status:'ok',detail:'AI(PDF 호환) 1쪽'}],slot_items:[0,1,2],source_image:pixel,preview:pixel,llm:{simulated:true,request:{input:[]},response:{items:[]}},
          template:{vendor:'굿즈컴퍼니',name:'vendor',layout:{width:90,height:52,font_size:8,grid:{rows:[17.4,17.3,17.3],cols:[90],cells:[cell(0,0,'name'),cell(1,0,'origin','원산지: '),cell(2,0,'static','','제조: 굿즈컴퍼니')]}}}}});
      }
      if(routePath==='/api/preflight'){
        const {indices,...rest}=request.postDataJSON();
        assert.deepEqual(Object.keys(rest), ['revision']);
        checks.push(indices);
        return route.fulfill({json:{errors:[],count:indices.length}});
      }
      if(routePath==='/api/import-batch')return route.fulfill({json:{rows:[],revision:2,sources:[{index:0,name:'1.pdf'},{index:1,name:'2.pdf'}],modes:['text','text']}});
      if (routePath === '/api/render') {
        assert.deepEqual(Object.keys(request.postDataJSON()).sort(), ['filename','index','revision']);
        return route.fulfill({body:'%PDF-1.7',contentType:'application/pdf'});
      }
      if (routePath === '/api/workspace') {
        if (request.method() === 'PUT' && fail) return route.fulfill({ status: 409, json: { detail: '저장 실패' } });
        if(request.method()==='PUT') rows.splice(0,rows.length,...request.postDataJSON().rows);
        return route.fulfill({ json: { rows, revision: 1, sources:[{index:0,name:'원본.pdf'}] } });
      }
      const extension = path.extname(routePath);
      const directory = {'.html':'pages', '.js':'static/js', '.css':'static/css', '.ico':'static/assets'}[extension];
      if (!directory) return route.fulfill({status:404});
      return route.fulfill({path:path.join(web, directory, path.basename(routePath))});
    });
    await page.addInitScript(()=>{
      const animate=Element.prototype.animate;
      window.resultAnimations=[];
      Element.prototype.animate=function (...args) {
        window.resultAnimations.push(this.id || this.className);
        return animate.apply(this,args);
      };
    });
    await page.goto('http://label.test/index.html');
    const topbar=page.locator('.app-header');
    const headerNav=topbar.locator('.flow');
    assert(await page.locator('.brand-mark').evaluate(el=>
      getComputedStyle(el,'::before').maskImage.includes('data:image/svg+xml')));
    const headerPositions=await topbar.locator('.brand, .flow, .top-nav').evaluateAll(elements=>
      elements.map(element=>element.getBoundingClientRect().toJSON()));
    assert.equal(await headerNav.locator('button').count(),3);
    await page.waitForSelector('.preparation-table');
    for(const [i,route] of [[3,'labels'],[4,'templates']]){
      await page.click(`[data-step="${i}"]`);
      assert.equal(new URL(page.url()).hash,'#'+route);
      await page.reload();
      await page.waitForSelector(`.flow [data-step="${i}"][aria-current="step"]`);
      if(i===4)await page.waitForSelector('#template-form');
      assert.deepEqual(await topbar.locator('.brand, .flow, .top-nav').evaluateAll(elements=>
        elements.map(element=>element.getBoundingClientRect().toJSON())),headerPositions);
    }
    await page.goBack();
    await page.waitForSelector('#print');
    await page.goForward();
    await page.waitForSelector('#template-form');
    await page.click('.brand');
    await page.waitForSelector('.preparation-table');
    assert.equal(await page.locator('.source-card').count(),0);
    assert(await page.evaluate(async () => (await document.fonts.load('14px DemoHangul','한글')).length === 1));
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.locator('.preparation-row .origin-flag').count(),2);
      assert(await page.locator('.preparation-row .thumb').evaluate(img=>img.naturalWidth>0));
      assert(await page.locator('.preparation-table').evaluate(table=>
        document.documentElement.scrollWidth <= innerWidth && table.scrollWidth <= table.clientWidth), `overflow at ${width}`);
    }
    await page.setViewportSize({width:390,height:900});
    await page.click('[data-edit="0"]');
    assert(await page.locator('.preparation-detail #edit-form').isVisible());
    assert.match(await page.getAttribute('.original-document iframe','src'),/index=0#page=2/);
    await page.fill('#f-origin', '');
    assert.equal(await page.getAttribute('#f-origin','aria-invalid'),'true');
    await page.fill('#f-origin', '한국');
    assert.equal(await page.getAttribute('#f-origin','aria-invalid'),'false');
    await page.fill('#f-name', '새 상품');
    await page.click('#edit-form .primary');
    await page.waitForSelector('text=저장 실패');
    assert.equal(await page.inputValue('#f-name'), '새 상품');
    await page.click('[data-step="3"]');
    await page.keyboard.press('Escape');
    assert.equal(await page.inputValue('#f-name'), '새 상품');
    fail = false;
    await page.click('#edit-form .primary');
    await page.waitForSelector('#edit-form', { state: 'detached' });
    await page.click('[data-step="3"]');
    assert(await page.isDisabled('#print'));
    await page.uncheck('[data-pdf-pick="1"]');
    await page.uncheck('[data-pdf-pick="2"]');
    assert(await page.isEnabled('#print'));
    assert.deepEqual(await page.evaluate(()=>window.resultAnimations),[]);
    await page.click('#preflight .ui-icon');
    await page.locator('#dialog-message').waitFor();
    assert.deepEqual(await page.evaluate(()=>window.resultAnimations),['dialog-message']);
    await page.click('#dialog-confirm');
    assert.deepEqual(checks,[[0]]);
    await page.check('#pdf-pick-all');
    await page.click('#open-preparation');
    await page.check('#issues-only');
    assert.equal(await page.locator('.preparation-row').count(),2);
    await page.click('.table-wrap [data-edit="1"]');
    await page.fill('#f-origin','CANCELLED DRAFT');
    await page.click('#cancel-edit');
    await page.click('#dialog-confirm');
    await page.waitForSelector('#edit-form',{state:'detached'});
    assert.equal(await page.evaluate(()=>draftSnapshot()), '');
    await page.click('.table-wrap [data-edit="1"]');
    await page.fill('#f-origin','한국');
    await page.click('#next-error');
    await page.waitForFunction(()=>document.querySelector('#f-sku')?.value==='SKU2');
    await page.click('#cancel-edit');
    assert.equal(await page.locator('.preparation-row').count(),1);
    await page.fill('[data-qty="label_qty"]','1');
    await page.click('[data-edit="2"]');
    await page.fill('#f-origin','일본');
    await page.click('#edit-form .primary');
    await page.waitForSelector('#edit-form',{state:'detached'});
    assert.equal(await page.inputValue('[data-qty="label_qty"]'),'1');
    assert.equal(rows[2].label_qty,'2');
    await page.click('#save-qty');
    await page.waitForSelector('.table-wrap .empty');
    await page.click('[data-step="3"]');
    await page.fill('[data-pdf-name="0"]', '상품');
    await page.click('#print');
    await page.waitForSelector('text=인쇄용 PDF 3개를 생성했습니다.');
    assert.deepEqual(files, ['상품.pdf', '상품 (2).pdf', '상품 (2) (2).pdf']);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert(await page.locator('.pdf-target').evaluateAll(rows=>rows.every((row,i)=>!i||row.offsetTop>=rows[i-1].offsetTop+rows[i-1].offsetHeight-1)));
    }
    for(const width of [1280,390,320]){
      await page.setViewportSize({width,height:900});
      const toolbar=await page.locator('.output-heading').evaluate(el=>{
        const title=el.querySelector('h2').getBoundingClientRect();
        const button=el.querySelector('#print').getBoundingClientRect();
        return {height:el.offsetHeight,aligned:button.top<title.bottom&&button.bottom>title.top,
          fits:el.scrollWidth<=el.clientWidth};
      });
      assert(toolbar.fits && toolbar.height<=(width===1280?40:73),`toolbar at ${width}px: ${JSON.stringify(toolbar)}`);
      assert.equal(toolbar.aligned,width===1280);
    }
    await page.setViewportSize({width:390,height:900});
    assert.deepEqual(checks,[[0],[0,1,2]]);
    await page.click('#open-templates');
    for(const width of [1280,1024,390]){
      await page.setViewportSize({width,height:900});
      assert(await page.locator('.grid-toolbar').evaluate(el=>
        el.scrollWidth<=el.clientWidth && (innerWidth<1024 || new Set([...el.children].map(button=>button.offsetTop)).size===1)
      ), `toolbar at ${width}`);
    }
    await page.click('#library-toggle');
    await page.click('[data-grid-cell="1"]');
    assert(await page.isHidden('#template-search'));
    await page.fill('[data-grid-axis="cols"]','1');
    await page.press('[data-grid-axis="cols"]','Enter');
    assert.equal(await page.inputValue('[data-grid-axis="cols"]'),'1.0');
    await page.keyboard.press('Control+z');
    await page.click('#library-toggle');
    await page.fill('#tpl-vendor','거래처');
    await page.fill('#tpl-name','기본형');
    await page.click('[data-grid-cell="0"]');
    await page.click('[data-grid-cell="2"]',{modifiers:['Shift']});
    assert.equal(await page.locator('.studio-tip').count(),0);
    await page.click('#grid-merge');
    await page.fill('#cell-font','13');
    await page.press('#cell-font','Enter');
    await page.fill('#tpl-font_size','7');
    await page.press('#tpl-font_size','Enter');
    const sizes=()=>page.locator('.grid-cell:not(.empty-cell)').evaluateAll(cells=>cells.map(c=>getComputedStyle(c).fontSize));
    assert.equal(new Set(await sizes()).size,1);
    assert.equal(await page.inputValue('#cell-font'),'');
    await page.click('#studio-undo');
    assert.equal(await page.inputValue('#cell-font'),'13');
    await page.click('#studio-redo');
    assert.equal(await page.inputValue('#tpl-font_size'),'7');
    const fitBoundary=page.locator('[data-grid-boundary="rows"][data-boundary-index="0"]').first();
    const firstHeight=await page.inputValue('[data-grid-axis="rows"]');
    await fitBoundary.dblclick();
    assert.notEqual(await page.inputValue('[data-grid-axis="rows"]'),firstHeight);
    await page.click('#studio-undo');
    assert.equal(await page.inputValue('[data-grid-axis="rows"]'),firstHeight);

    await page.click('.template-save button');
    await page.waitForSelector('[data-copy-template="1"]');
    assert.equal(templates[0].layout.grid.cells[0].col_span,3);
    assert.equal(templates[0].layout.font_size,7);
    await page.click('[data-share-template="1"]');
    await page.waitForSelector('#workspace-shares[open].share-updated .share-entry');
    assert.equal(await page.innerText('#share-feedback'),'공유 완료');
    assert(templates[0].layout.grid.cells.every(c=>c.font_size==null));
    await page.fill('#template-search','검색실패');
    assert(await page.isVisible('#no-template'));
    await page.fill('#template-search','거래처');
    await page.click('[data-copy-template="1"]');
    assert.equal(await page.inputValue('#tpl-name'),'기본형 복사본');
    await page.fill('#tpl-name','소형 라벨');
    await page.fill('#tpl-width','20');
    await page.press('#tpl-width','Enter');
    await page.fill('#tpl-height','10');
    await page.press('#tpl-height','Enter');
    await page.click('.template-save button');
    await page.waitForSelector('[data-copy-template="2"]');
    assert.equal(templates[0].name,'기본형');
    assert.equal(templates[1].name,'소형 라벨');
    assert.equal(templates[0].layout.width,90);
    assert.equal(templates[1].layout.width,20);
    assert.equal(templates[1].layout.height,10);
    await page.evaluate(()=>{
      const fixture=structuredClone(templates[0]);
      for(let id=101;id<=110;id++)templates.push({...fixture,id,
        vendor:'테스트용 긴 업체 이름 '.repeat(4),name:'줄바꿈 확인용 템플릿 이름 '.repeat(4)});
      render();
    });
    const selectedTemplate=page.locator('[data-edit-template="109"]');
    await selectedTemplate.scrollIntoViewIfNeeded();
    const library=page.locator('.template-items');
    const scrollBefore=await library.evaluate(el=>el.scrollTop);
    assert(scrollBefore>0);
    await selectedTemplate.click();
    assert.equal(await page.evaluate(()=>window.resultAnimations.at(-1)),'artboard');
    assert.equal(await library.evaluate(el=>el.scrollTop),scrollBefore);
    assert(await selectedTemplate.locator('.template-item-text').evaluate(el=>
      el.scrollWidth<=el.clientWidth &&
      [...el.children].every(name=>name.scrollHeight<=name.clientHeight && name.getBoundingClientRect().height>25)));
    await page.evaluate(()=>{templates=templates.filter(t=>t.id<100);render();});
    const animationsBefore=await page.evaluate(()=>window.resultAnimations.length);
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.click('[data-edit-template="1"]');
    assert.equal(await page.evaluate(()=>window.resultAnimations.length),animationsBefore);
    await page.emulateMedia({reducedMotion:'no-preference'});
    const until=async check=>{for(let n=0;n<40&&!check();n++)await page.waitForTimeout(50);assert(check());};
    await page.click('[data-grid-cell="1"]');
    await page.click('[data-palette="sku"]');
    assert.equal(await page.innerText('[data-grid-cell="1"]'),'SKU: SKU0');
    await until(()=>previews.some(p=>p.view==='label'&&p.row.sku==='SKU0'&&p.layout.grid.cells[1].key==='sku'));
    await page.keyboard.press('Control+z');
    assert.notEqual(await page.innerText('[data-grid-cell="1"]'),'SKU: SKU0');
    await page.keyboard.press('Control+Shift+z');
    assert.equal(await page.innerText('[data-grid-cell="1"]'),'SKU: SKU0');
    await page.click('[data-grid-cell="1"]');
    await page.keyboard.press('Control+c');
    await page.click('[data-grid-cell="0"]');
    await page.keyboard.press('Control+v');
    assert.equal(await page.innerText('[data-grid-cell="0"]'),'SKU: SKU0');
    assert.equal(await page.locator('[data-grid-cell="0"]').evaluate(el=>el.style.gridColumnEnd),'span 3');
    await page.keyboard.press('Control+z');
    assert.notEqual(await page.innerText('[data-grid-cell="0"]'),'SKU: SKU0');
    const dock=page.locator('.studio-right > .studio-preview:last-child');
    for(const width of [1280,390,320]){
      await page.setViewportSize({width,height:900});
      assert(await page.locator('.inspector-content').evaluate(el=>{
        const field=el.querySelector('[data-grid-field="key"]').getBoundingClientRect();
        const prefix=el.querySelector('[data-grid-field="label"]').getBoundingClientRect();
        return field.top===prefix.top && field.height===prefix.height && el.scrollWidth<=el.clientWidth;
      }),`misaligned cell fields at ${width}px`);
    }
    await page.setViewportSize({width:1280,height:900});
    if(!await dock.evaluate(el=>el.open))await dock.locator('summary').click();
    await page.waitForSelector('.preview-sheet.label');
    await page.click('.segmented.small label:nth-child(2)');
    await until(()=>previews.some(p=>p.view==='sheet'));
    await page.evaluate(()=>{
      const open=window.open;
      window.open=function(...args){
        const popup=open.apply(this,args);
        window.testPdfPopup=popup;
        return popup;
      };
      const create=URL.createObjectURL;
      URL.createObjectURL=function(blob){
        if(blob.type==='application/pdf')window.testPdfBlob=blob;
        return create.call(this,blob);
      };
    });
    await page.click('#preview-open');
    await page.waitForFunction(()=>window.testPdfPopup && window.testPdfBlob?.size>0);
    assert(previews.some(job=>job.view==='sheet'&&job.format==='pdf'));
    await page.evaluate(()=>window.testPdfPopup.close());
    await page.click('label:has(input[name="template_mode"][value="free"])');
    await page.click('#dialog-confirm');
    await page.waitForSelector('#tpl-canvas');
    const blocks=await page.locator('[data-drag-element]').count();
    await page.click('[data-palette="kc"]');
    assert.match(await page.innerText('.studio-notice'),/빈 공간이 없습니다/);
    await page.click('[data-drag-element="6"]');
    await page.keyboard.press('Delete');
    assert.equal(await page.locator('[data-drag-element]').count(),blocks-1);
    await page.click('[data-drag-element="0"]');
    const original=await page.innerText('.template-element.selected');
    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+v');
    assert.equal(await page.locator('[data-drag-element]').count(),blocks);
    assert.equal(await page.innerText('[data-drag-element="6"]'),original);
    assert(await page.isHidden('#free-conflict'));
    await page.click('#paste-item');
    assert.match(await page.innerText('.studio-notice'),/빈 공간이 없습니다/);
    assert.equal(await page.locator('[data-drag-element]').count(),blocks);
    await page.keyboard.press('Control+z');
    assert.equal(await page.locator('[data-drag-element]').count(),blocks-1);
    await page.click('[data-palette="kc"]');
    assert.equal(await page.locator('[data-drag-element]').count(),blocks);
    assert.match(await page.innerText('.template-element.selected'),/KC/);
    const before=await page.locator('.template-element.selected').getAttribute('style');
    await page.keyboard.press('ArrowLeft');
    assert.notEqual(await page.locator('.template-element.selected').getAttribute('style'),before);
    for(const width of [1280,1024,390]){
      await page.setViewportSize({width,height:900});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`studio overflow at ${width}`);
    }
    await page.setViewportSize({width:1280,height:900});
    await page.click('#new-template');
    await page.click('#dialog-confirm');
    await page.waitForSelector('.grid-preview');
    await page.click('#open-import');
    await page.setInputFiles('#design-file',{name:'vendor.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF')});
    await page.waitForSelector('.mapping-table');
    assert.equal(await page.locator('[data-import-item]').count(),3);
    await page.selectOption('[data-import-field="2"]','empty');
    assert.equal(await page.inputValue('#import-vendor'),'굿즈컴퍼니');
    await page.click('#import-apply');
    await page.waitForSelector('#template-form');
    assert.equal(await page.inputValue('#tpl-vendor'),'굿즈컴퍼니');
    assert.equal(await page.locator('[data-grid-cell]').count(),3);
    assert.match(await page.innerText('[data-grid-cell="1"]'),/^원산지: /);
    assert.equal(await page.innerText('[data-grid-cell="2"]'),'빈 셀');
    await page.click('#new-template');
    await page.click('#dialog-confirm');
    await page.waitForSelector('.grid-preview');
    await page.click('[data-step="3"]');
    await page.uncheck('[data-pdf-pick="2"]');
    assert.equal(await page.locator('#template-form').count(),0);
    await page.click('#open-studio');
    await page.waitForSelector('#template-form');
    await page.click('[data-step="3"]');
    await page.selectOption('#batch-template','2');
    await page.click('#batch-apply');
    const toast=await page.locator('#workspace-dialog').boundingBox();
    assert(Math.abs(toast.x+toast.width/2-page.viewportSize().width/2)<2);
    assert(Math.abs(toast.y+toast.height/2-page.viewportSize().height/2)<2);
    assert(await page.locator('#dialog-confirm').evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.querySelector('.target-details .applied-template option:checked')?.textContent.includes('소형 라벨'));
    assert.match(await page.innerText('#batch-result'),/2개 상품에 템플릿 적용 완료/);
    assert.equal(await page.locator('#stage>.notice').count(),0);
    assert(await page.evaluate(async()=> (await document.fonts.load('17px Flaticon','\uf66a')).length===1));
    const warning=page.locator('#print-status .print-warning');
    assert.equal(await warning.count(),1);
    assert.match(await warning.innerText(),/상품 2개 보기/);
    const metrics=await page.locator('.work-status .metric strong').allTextContents();
    assert.equal(await page.locator('.work-status .attention').count(),metrics.slice(1,3).filter(value=>parseInt(value,10)>0).length);
    assert(await page.evaluate(()=>document.querySelector('#print').getBoundingClientRect().top < document.querySelector('.pdf-targets').getBoundingClientRect().top));
    await warning.locator('[data-affected]').click();
    assert.deepEqual(await warning.locator('[data-jump]').allTextContents(),['SKU0','SKU1']);
    await warning.locator('[data-jump="1"]').click();
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.detail),'1');
    assert(await page.locator('.pdf-target.is-located [data-detail="1"]').count());
    assert.deepEqual(await page.locator('.target-columns span').allTextContents(),['상품명','SKU','수량','템플릿','파일명','편집']);
    assert.deepEqual(await page.locator('.target-details .applied-template option:checked').allTextContents(),['거래처 / 소형 라벨','거래처 / 소형 라벨','기본 라벨']);
    assert.equal(await page.locator('.label-card').count(),0);
    await page.selectOption('[data-apply-template="2"]','2');
    await page.waitForFunction(()=>document.querySelector('[data-apply-template="2"]').selectedOptions[0].textContent.includes('소형 라벨'));
    assert.equal(await page.isChecked('[data-pdf-pick="2"]'),false);
    await page.selectOption('[data-apply-template="2"]','default');
    await page.click('#dialog-confirm');
    await page.waitForFunction(()=>document.querySelector('[data-apply-template="2"]').selectedOptions[0].textContent==='기본 라벨');
    await page.click('[data-detail="0"]');
    await page.click('[data-open-applied="2"]');
    await page.waitForSelector('#template-form');
    assert.equal(await page.inputValue('#tpl-name'),'소형 라벨');
    await page.click('[data-step="3"]');
    if(await page.locator('#label-detail-0 .label-card').count())await page.click('[data-detail="0"]');
    for(const width of [1280,390]){
      await page.setViewportSize({width,height:900});
      await page.click('[data-detail="0"]');
      assert(await page.locator('.pdf-target-list').evaluate(el=>el.scrollWidth<=el.clientWidth),`출력 목록 가로 넘침 ${width}px`);
      await page.fill('[data-text="name"]','임시 수정');
      await page.click('[data-detail="1"]');
      assert.equal(await page.locator('.label-card').count(),2);
      await page.fill('#label-detail-1 [data-text="name"]','두 번째 수정');
      assert.equal(await page.locator('#close-detail').count(),0);
      assert(await page.locator('[data-detail="1"]').evaluate(b=>b.closest('.pdf-target').nextElementSibling.querySelector('.label-card')!==null));
      assert(await page.isVisible('[data-unsaved="0"]'));
      await page.click('[data-detail="0"]');
      assert(await page.isHidden('#label-detail-0'));
      assert.equal(await page.inputValue('#label-detail-1 [data-text="name"]'),'두 번째 수정');
      await page.click('[data-detail="0"]');
      assert.equal(await page.inputValue('#label-detail-0 [data-text="name"]'),'임시 수정');
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.click('[data-save-text="0"]');
      await page.waitForSelector('[data-unsaved="0"]',{state:'hidden'});
      assert.equal(await page.inputValue('#label-detail-1 [data-text="name"]'),'두 번째 수정');
      await page.click('[data-detail="1"]');
      await page.click('[data-detail="0"]');
    }
    assert.deepEqual(rows.map(r=>r.template_id),[2,2,undefined]);
    rows[0].kc_required='예';
    rows[0].kc='KC123';
    await page.reload();
    await page.waitForSelector('#print');
    assert(await page.isDisabled('#print'));
    assert.match(await page.innerText('#print-status'),/KC 번호/);
    await page.uncheck('[data-pdf-pick="0"]');
    assert(await page.isEnabled('#print'));
    await page.click('[data-detail="0"]');
    await page.selectOption('[data-apply-template="0"]','default');
    await page.click('#dialog-confirm');
    await page.waitForSelector('[data-apply-template="0"] option[value="default"]',{state:'detached'});
    assert.equal(rows[0].layout,undefined);
    await page.check('[data-pdf-pick="0"]');
    assert(await page.isEnabled('#print'));
    rows.length=0;
    await page.reload();
    await page.waitForSelector('#stage h2');
    await page.click('#open-preparation');
    await page.waitForSelector('.source-card');
    assert.equal(await page.locator('.preparation-table').count(),0);
    const drop=names=>page.locator('.source-card').evaluate((zone,names)=>{
      const dataTransfer=new DataTransfer();
      for(const name of names)dataTransfer.items.add(new File(['%PDF'],name,{type:'application/pdf'}));
      for(const type of ['dragover','drop'])zone.dispatchEvent(new DragEvent(type,{dataTransfer,bubbles:true,cancelable:true}));
    },names);
    await drop(['a.pdf','wrong.csv']);
    await page.click('#dialog-confirm');
    const uploaded=page.waitForRequest(req=>req.url().includes('/api/import-batch'));
    await drop(['1.pdf','2.pdf']);
    assert.equal((await uploaded).postDataBuffer().toString().match(/filename=/g).length,2);
    await page.waitForSelector('text=불러온 파일: 2개');
    await page.setInputFiles('#table-file',{name:'products.csv',mimeType:'text/csv',buffer:Buffer.from('SKU,상품명\nX-1,엑셀 상품')});
    await page.waitForSelector('.table-review');
    assert.match(await page.innerText('#table-import'),/상품 1개 가져오기/);
    await page.selectOption('[data-table-column="0"]','');
    assert(await page.isDisabled('#table-import'));
    await page.selectOption('[data-table-column="0"]','sku');
    await page.selectOption('[data-table-column="6"]','spec');
    await page.check('#remember-mapping');
    await page.click('#table-import');
    await page.waitForSelector('.table-review',{state:'detached'});
    assert.equal(await page.evaluate(()=>window.resultAnimations.at(-1)),'notice');
    assert.deepEqual([rows.length,rows[0].sku,rows[0].price_krw,rows[0].kc_required,rows[0].label_qty,rows[0].spec],[1,'X-1','12000','아니요','30','신규']);
    await page.click('#toggle-import');
    await page.setInputFiles('#table-file',{name:'next.csv',mimeType:'text/csv',buffer:Buffer.from('SKU,상품명')});
    await page.click('#reuse-mapping');
    assert.equal(await page.inputValue('[data-table-column="6"]'),'spec');
    await page.click('#table-cancel');
    await page.click('[data-step="4"]');
    await page.click('[data-delete-template="2"]');
    await page.click('#dialog-confirm');
    await page.waitForSelector('[data-edit-template="2"]',{state:'detached'});
    assert(templates.some(t=>t.id===1));
    const base={name:'키링',price_krw:'100',spec:'아크릴',origin:'한국',age:'성인',
      caution:'화기 주의',kc_required:'아니요',invoice_qty:'1',label_qty:'1'};
    rows.splice(0,rows.length,{...base,sku:'GROUP-A'},{...base,sku:'GROUP-B'},{...base,sku:'OTHER',origin:'일본'});
    await page.goto('http://label.test/index.html?group-fixture#quantity');
    await page.waitForSelector('.preparation-table');
    await page.click('[data-forecast="0"]');
    await page.setInputFiles('#forecast-form input',{name:'orders.csv',mimeType:'text/csv',buffer:Buffer.from('week,sku,quantity')});
    await page.click('#forecast-form button');
    await page.locator('.forecast-result').getByText(/80개.*행사 및 재고 회귀/,{exact:false}).waitFor();
    assert.equal(await page.inputValue('[data-product-index="0"] [data-qty="label_qty"]'),'1');
    await page.click('[data-forecast="1"]');
    assert.match(await page.innerText('.forecast-result'),/연속 4주 실적 필요/);
    await page.click('[data-step="3"]');
    await page.getByText('같은 라벨 양식을 쓸 상품 묶기').click();
    assert.match(await page.locator('.group-option').innerText(),/GROUP-A[\s\S]*GROUP-B/);
    assert(!await page.locator('.group-option').getByText('OTHER',{exact:false}).count());
    await page.click('[data-apply-group="0"]');
    await page.click('#dialog-confirm');
    await page.waitForFunction(()=>rows[0].template_id && rows[0].template_id===rows[1].template_id && !rows[2].template_id);
    await page.click('[data-detail="0"]');
    await page.click('[data-draft-copy="0"]');
    assert.match(await page.locator('[data-text="label_copy"]').inputValue(),/주의사항: 화기 주의/);
    await page.fill('[data-text="label_copy"]','열원에서 멀리 보관');
    await page.click('[data-save-text="0"]');
    await page.waitForFunction(()=>rows[0].label_copy==='열원에서 멀리 보관');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})();
