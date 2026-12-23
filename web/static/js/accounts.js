'use strict';
const get = selector => document.querySelector(selector);
const actions = {
  workspace:'상품 작업 저장', product_import:'상품 PDF 가져오기', table_import:'상품표 가져오기',
  design_import:'디자인 가져오기', draft:'초안 저장', print:'PDF 생성',
  template_create:'템플릿 생성', template:'템플릿 수정', template_restore:'템플릿 복원',
  template_delete:'템플릿 삭제', user_create:'계정 생성', user_disable:'계정 비활성화', user_enable:'계정 활성화'
};
const role = user => user.is_admin ? '관리자' : '일반 사용자';
let current;

async function request(url, method='GET', data){
  const headers={'Content-Type':'application/json'};
  if(current)headers['X-Label-User']=current.id;
  const response = await fetch(url, {method, headers, body:JSON.stringify(data)});
  if(response.status===204)return;
  const result = await response.json();
  if(response.status===401 && current)location.replace('/login');
  if(!response.ok)throw Error(typeof result.detail==='string'?result.detail:'아이디와 비밀번호 형식을 확인하세요.');
  return result;
}

function report(error){
  get('#error').hidden=false;
  get('#error').textContent=error.message;
}

async function run(button, action){
  button.disabled=true;
  get('#error').hidden=true;
  get('#notice').textContent='';
  try{await action();}catch(error){report(error);}
  finally{button.disabled=false;}
}

function text(tag, content){
  const element=document.createElement(tag);
  element.textContent=content;
  return element;
}

function row(list, ...children){
  const item=document.createElement('li');
  item.append(...children);
  get(list).append(item);
}

function actionButton(label, action){
  const button=text('button',label);
  button.onclick=()=>run(button,action);
  return button;
}

async function showActivity(){
  const filter=get('#filter').value;
  const events=await request('/api/activity'+(filter?'?user_id='+filter:''));
  if(filter!==get('#filter').value)return;
  get('#activity').replaceChildren();
  for(const event of events){
    const label=actions[event.kind]||event.kind;
    row('#activity',text('b',event.username||'기록 없음'),
      text('span',event.target?label+' / '+event.target:label),
      text('time',new Date(event.recorded_at).toLocaleString('ko-KR')));
  }
  if(!events.length)row('#activity','아직 작업 이력이 없습니다.');
}

async function showUsers(){
  const users=await request('/api/users');
  const filter=get('#filter');
  const selected=filter.value;
  filter.replaceChildren(new Option('전체 작업자',''));
  get('#members').replaceChildren();
  for(const user of users){
    filter.add(new Option(user.username,user.id));
    const change=user.active?'비활성화':'활성화';
    const button=actionButton(change,async()=>{
      if(user.active&&!confirm(user.username+' 계정을 비활성화하면 로그인 중인 세션도 종료됩니다. 계속할까요?'))return;
      await request('/api/users/'+user.id,'PATCH',{active:!user.active});
      await showUsers();
      await showActivity();
    });
    row('#members',text('b',user.username),text('span',role(user)+(user.active?'':' / 비활성')),
      user.id===current.id?'내 계정':button);
  }
  filter.value=selected;
}

async function showTrash(){
  const deleted=await request('/api/trash');
  get('#deleted').replaceChildren();
  for(const item of deleted){
    const button=actionButton('복원',async()=>{
      await request('/api/templates/'+item.id+'/restore?revision='+item.revision,'POST');
      get('#notice').textContent=item.name+' 템플릿을 복원했습니다.';
      await Promise.all([showTrash(),showActivity()]);
    });
    row('#deleted',text('span',item.vendor+' / '+item.name),text('time',new Date(item.deleted_at).toLocaleDateString('ko-KR')),button);
  }
  if(!deleted.length)row('#deleted','삭제한 템플릿이 없습니다.');
}

function credentials(form){
  return {username:form.elements.username.value,password:form.elements.password.value};
}

async function start(){
  const {user,setup}=await request('/api/session');
  current=user;
  if(!user){
    get('#login').hidden=false;
    if(setup){
      get('#login h1').textContent='첫 관리자 등록';
      get('#setup-info').hidden=get('.rules').hidden=false;
      get('#credentials button').textContent='관리자 계정 만들기';
      get('#credentials input[type=password]').autocomplete='new-password';
    }
    get('#credentials').onsubmit=event=>{
      event.preventDefault();
      const form=event.currentTarget;
      run(form.querySelector('button'),async()=>{
        await request(setup?'/api/setup':'/api/login','POST',credentials(form));
        location.replace('/'+location.hash);
      });
    };
    return;
  }
  if(location.pathname==='/login'){location.replace('/'+location.hash);return;}
  get('#profile').hidden=false;
  get('#identity').textContent=user.username+' / '+role(user);
  get('#logout').onclick=()=>run(get('#logout'),async()=>{
    await request('/api/logout','POST');
    location.replace('/login');
  });
  get('#trash').hidden=false;
  await showTrash();
  if(user.is_admin){
    get('#users').hidden=get('#filter').hidden=false;
    get('#filter').onchange=()=>showActivity().catch(report);
    get('#create').onsubmit=event=>{
      event.preventDefault();
      const form=event.currentTarget;
      run(form.querySelector('button'),async()=>{
        const added=await request('/api/users','POST',{...credentials(form),is_admin:form.elements.role.value==='admin'});
        form.reset();
        get('#notice').textContent=added.username+' 계정을 만들었습니다.';
        await showUsers();
        await showActivity();
      });
    };
    await showUsers();
  }
  await showActivity();
}
start().catch(report);
