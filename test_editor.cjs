const assert = require('node:assert/strict');
const { chromium } = require('../korean-pdf-demo/frontend/node_modules/playwright');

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
    const templates=[], checks=[], previews=[];
    rows[0].image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    rows[0].source_index=0;
    rows[0].source_page=2;
    rows[1].origin='';rows[2].origin='Vietnam';
    rows[2].label_qty='2';
    await page.route('http://label.test/**', route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === '/DemoHangul.woff2') return route.fulfill({ path: __dirname + '/../korean-pdf-demo/assets' + path });
      if (path === '/api/source.pdf') return route.fulfill({ body: '원본' });
      if (path === '/api/templates') {
        if (request.method()==='POST') {
          const template={...request.postDataJSON(),id:templates.length+1,revision:1};
          templates.push(template);
          return route.fulfill({json: template});
        }
        return route.fulfill({json:templates});
      }
      if(path==='/api/template-preview'){
        previews.push(request.postDataJSON());
        return route.fulfill({json:{image:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',warnings:[],columns:2,lines:5}});
      }
      if(path==='/api/sample.xlsx')return route.fulfill({body:'PK'});
      if(path==='/api/import-excel')return route.fulfill({json:{file:'sample_products.xlsx',sheet:'상품정보',sheets:['상품정보'],header_row:4,skipped:0,
        columns:[['품번','sku'],['상품명','name'],['판매가','price_krw'],['원산지','origin'],['KC 대상','kc_required'],['발주수량','invoice_qty'],['비고',null]].map(([header,field],index)=>({index,letter:'ABCDEFG'[index],header,field,samples:[]})),
        rows:[['X-1','엑셀 상품','12,000','한국','N','30','신규'],['','','','','','','합계']]}});
      if(path==='/api/sample-design.pdf')return route.fulfill({body:'%PDF-1.7',contentType:'application/pdf'});
      if(path==='/api/template-import'){
        const pixel='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
        const cell=(row,col,key,label='',text='',col_span=1)=>({row,col,row_span:1,col_span,key,label,text,align:'left',font_size:null});
        const items=[['윈터 베어','name',''],['원산지: 대한민국','origin','원산지: '],['제조: 굿즈컴퍼니','static','']].map(([text,field,label],id)=>({id,text,field,label,value:text,reason:'규칙',score:.9,confidence:null,x:2,y:2+id*15,w:40,h:5,size:8}));
        return route.fulfill({json:{file:{name:'vendor.ai',kind:'ai',pages:1,text_source:'텍스트 레이어'},label:{width:90,height:52},mode:'grid',items,
          steps:[{title:'파일 확인',status:'ok',detail:'AI(PDF 호환) 1쪽'}],slot_items:[0,1,2],source_image:pixel,preview:pixel,llm:{simulated:true,request:{input:[]},response:{items:[]}},
          template:{vendor:'굿즈컴퍼니',name:'vendor',layout:{width:90,height:52,font_size:8,grid:{rows:[17.4,17.3,17.3],cols:[90],cells:[cell(0,0,'name'),cell(1,0,'origin','원산지: '),cell(2,0,'static','','제조: 굿즈컴퍼니')]}}}}});
      }
      if(path==='/api/preflight'){
        const {indices}=request.postDataJSON();
        checks.push(indices);
        return route.fulfill({json:{errors:[],count:indices.length}});
      }
      if(path==='/api/import-batch')return route.fulfill({json:{rows:[],revision:2,sources:[{index:0,name:'1.pdf'},{index:1,name:'2.pdf'}],modes:['text','text']}});
      if (path === '/api/render') return route.fulfill({ body: '%PDF-1.7' });
      if (path === '/api/workspace') {
        if (request.method() === 'PUT' && fail) return route.fulfill({ status: 409, json: { detail: '저장 실패' } });
        if(request.method()==='PUT') rows.splice(0,rows.length,...request.postDataJSON().rows);
        return route.fulfill({ json: { rows, revision: 1, sources:[{index:0,name:'원본.pdf'}] } });
      }
      return route.fulfill({ path: __dirname + path });
    });
    await page.goto('http://label.test/index.html');
    for(const [i,route] of ['import','review','quantity','labels','templates'].entries()){
      await page.click(i===4?'#open-templates':`[data-step="${i}"]`);
      if(i)assert.equal(new URL(page.url()).hash,'#'+route);
      await page.reload();
      await page.waitForSelector(i===4?'#template-form':`[data-step="${i}"][aria-current="step"]`);
    }
    await page.goBack();
    await page.waitForSelector('#print');
    await page.goForward();
    await page.waitForSelector('#template-form');
    await page.click('.brand');
    await page.waitForSelector('.source-card');
    assert(await page.evaluate(async () => (await document.fonts.load('14px DemoHangul','한글')).length === 1));
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const step of [0, 1, 2]) {
        await page.click(`[data-step="${step}"]`);
        if(step===0)assert.equal(await page.locator('.origin-flag').count(),2);
        if(step===2){
          assert(await page.locator('.table-wrap .thumb').evaluate(img=>img.naturalWidth>0));
          assert.equal(await page.locator('.table-wrap .no-image').count(),2);
        }
        assert(await page.evaluate(() => {
          const table = document.querySelector('.table-wrap');
          return document.documentElement.scrollWidth <= innerWidth && table.scrollWidth <= table.clientWidth;
        }), `overflow at ${width}, step ${step}`);
      }
    }
    await page.click('[data-edit="0"]');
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
    await page.click('#preflight');
    await page.click('#dialog-confirm');
    assert.deepEqual(checks,[[0]]);
    await page.check('#pdf-pick-all');
    await page.click('[data-step="1"]');
    await page.check('#issues-only');
    assert.equal(await page.locator('.table-wrap tbody tr').count(),2);
    await page.click('.table-wrap [data-edit="1"]');
    await page.fill('#f-origin','한국');
    await page.click('#next-error');
    await page.waitForFunction(()=>document.querySelector('#f-sku')?.value==='SKU2');
    await page.click('#cancel-edit');
    await page.click('[data-step="2"]');
    await page.check('#issues-only');
    assert.equal(await page.locator('.table-wrap tbody tr').count(),1);
    await page.fill('[data-qty="label_qty"]','1');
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
    assert.deepEqual(checks,[[0],[0,1,2]]);
    await page.click('#open-templates');
    for(const width of [1280,1024,390]){
      await page.setViewportSize({width,height:900});
      assert(await page.locator('.grid-toolbar').evaluate(el=>
        el.scrollWidth<=el.clientWidth && (innerWidth<1024 || new Set([...el.children].map(button=>button.offsetTop)).size===1)
      ), `toolbar at ${width}`);
    }
    await page.fill('#tpl-vendor','거래처');
    await page.fill('#tpl-name','기본형');
    await page.click('[data-grid-cell="0"]');
    await page.click('[data-grid-cell="2"]',{modifiers:['Shift']});
    await page.click('#grid-merge');
    await page.click('.template-save button');
    await page.waitForSelector('[data-copy-template="1"]');
    assert.equal(templates[0].layout.grid.cells[0].col_span,3);
    await page.fill('#template-search','검색실패');
    assert(await page.isVisible('#no-template'));
    await page.fill('#template-search','거래처');
    await page.click('[data-copy-template="1"]');
    assert.equal(await page.inputValue('#tpl-name'),'기본형 복사본');
    await page.click('.template-save button');
    await page.waitForSelector('[data-copy-template="2"]');
    const until=async check=>{for(let n=0;n<40&&!check();n++)await page.waitForTimeout(50);assert(check());};
    await page.click('[data-grid-cell="1"]');
    await page.click('[data-palette="sku"]');
    assert.equal(await page.innerText('[data-grid-cell="1"]'),'SKU: SKU0');
    await until(()=>previews.some(p=>p.view==='label'&&p.row.sku==='SKU0'&&p.layout.grid.cells[1].key==='sku'));
    await page.keyboard.press('Control+z');
    assert.notEqual(await page.innerText('[data-grid-cell="1"]'),'SKU: SKU0');
    await page.keyboard.press('Control+Shift+z');
    assert.equal(await page.innerText('[data-grid-cell="1"]'),'SKU: SKU0');
    await page.click('.segmented.small label:nth-child(2)');
    await until(()=>previews.some(p=>p.view==='sheet'));
    await page.click('label:has(input[name="template_mode"][value="free"])');
    await page.click('#dialog-confirm');
    await page.waitForSelector('#tpl-canvas');
    const blocks=await page.locator('[data-drag-element]').count();
    await page.click('[data-palette="kc"]');
    assert.match(await page.innerText('.studio-notice'),/빈 공간이 없습니다/);
    await page.click('[data-drag-element="6"]');
    await page.keyboard.press('Delete');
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
    await page.click('[data-import-sample="grid"]');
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
    assert(toast.x+toast.width>page.viewportSize().width-30 && toast.y+toast.height>page.viewportSize().height-30);
    assert(await page.locator('#dialog-confirm').evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Enter');
    await page.waitForFunction(()=>document.querySelector('.target-details .applied-template')?.textContent.includes('복사본'));
    assert.match(await page.innerText('#batch-result'),/2개 상품에 템플릿 적용 완료/);
    assert.equal(await page.locator('#stage>.notice').count(),0);
    assert(await page.evaluate(async()=> (await document.fonts.load('17px Flaticon','\uf66a')).length===1));
    const warning=page.locator('#print-status .print-warning');
    assert.equal(await warning.count(),1);
    assert.match(await warning.innerText(),/상품 2개 보기/);
    assert.equal(await page.locator('.work-status .attention').count(),2);
    assert(await page.evaluate(()=>document.querySelector('#print').getBoundingClientRect().top < document.querySelector('.pdf-targets').getBoundingClientRect().top));
    await warning.locator('[data-affected]').click();
    assert.deepEqual(await warning.locator('[data-jump]').allTextContents(),['SKU0','SKU1']);
    await warning.locator('[data-jump="1"]').click();
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.detail),'1');
    assert.deepEqual(await page.locator('.target-columns span').allTextContents(),['상품명','SKU','수량','템플릿','파일명','편집']);
    assert.deepEqual(await page.locator('.target-details .applied-template').allTextContents(),['거래처 / 기본형 복사본','거래처 / 기본형 복사본','기본 라벨']);
    assert.equal(await page.locator('.label-card').count(),0);
    for(const width of [1280,390]){
      await page.setViewportSize({width,height:900});
      await page.click('[data-detail="0"]');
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
    await page.click('[data-step="2"]');
    await page.waitForSelector('[data-go="0"]');
    assert(!(await page.locator('#stage').innerText()).includes('수량 대조 완료'));
    await page.click('[data-go="0"]');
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
    await page.click('#excel-sample');
    await page.waitForSelector('.excel-review');
    assert.match(await page.innerText('#excel-import'),/상품 1개 가져오기/);
    await page.selectOption('[data-excel-column="0"]','');
    assert(await page.isDisabled('#excel-import'));
    await page.selectOption('[data-excel-column="0"]','sku');
    await page.click('#excel-import');
    await page.waitForSelector('.excel-review',{state:'detached'});
    assert.deepEqual([rows.length,rows[0].sku,rows[0].price_krw,rows[0].kc_required,rows[0].label_qty,rows[0].spec],[1,'X-1','12000','아니요','30','']);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})();
