const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {chromium}=require(process.env.DESK_PLAYWRIGHT_MODULE || 'playwright');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const cwd=path.resolve(__dirname,'..'), w=process.env.DESK_SCREENSHOTS || path.join(cwd,'test-results','platform');
fs.mkdirSync(w,{recursive:true});
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'platform-live-'));
const bind='127.0.0.1:'+(process.env.DESK_TEST_PORT || '18604');
const origin='http://'+bind, password='only-local-test-platform';
(async()=>{
 const srv=spawn(cwd+'/target/debug/release-review-desk',[],{cwd,env:{...process.env,DESK_BIND:bind,DESK_ORIGIN:origin,DESK_ADMIN_PASSWORD:password,DESK_DB:tmp+'/db.sqlite'}});
 let browser;
 try{
  let ok=false;for(let i=0;i<45;i++){try{ok=(await fetch(origin+'/healthz')).ok;if(ok)break}catch{} await new Promise(r=>setTimeout(r,100));}
  assert.ok(ok);
  browser=await chromium.launch({executablePath:process.env.DESK_CHROMIUM_BINARY,headless:true});
  const page=await browser.newPage({viewport:{width:1920,height:1080}}),errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  for (const suffix of ['/queue','/evidence','/rules']){
    await page.goto(origin+suffix); await page.getByRole('heading',{name:'管理员工作区'}).waitFor();
    assert.equal(await page.getByRole('link',{name:'测试证据',exact:true}).isVisible(),false);
  }
  await page.goto(origin+'/releases');await page.getByRole('heading',{name:'发版记录'}).waitFor();
  await page.goto(origin);await page.getByRole('button',{name:'管理员登录'}).click();
  await page.getByLabel('密码').fill('wrong-password');
  await page.getByRole('dialog').getByRole('button',{name:'登录'}).click();
  await page.getByRole('dialog').getByRole('alert').waitFor();
  await page.getByLabel('密码').fill(password);await page.getByRole('dialog').getByRole('button',{name:'登录'}).click();
  await page.getByRole('button',{name:'新建版本'}).click();
  await page.getByLabel('版本号').fill('v0.2.0-rc.1');
  await page.getByLabel('版本说明').fill('界面演示数据，不代表实际发版');
  await page.getByRole('dialog').getByRole('button',{name:'新建',exact:true}).click();
  await page.getByRole('heading',{name:'v0.2.0-rc.1'}).waitFor();
  async function action(v){const r=await page.request.post(origin+'/api/action',{data:v,headers:{'X-Desk-Request':'1'}});const x=await r.json();assert.ok(r.ok(),JSON.stringify(x));return x;}
  let d=await (await page.request.get(origin+'/api/desk')).json();const rid=d.releases[0].id;
  const rows=[
    ['OpenAgent','issues',349,'运行时隔离','核对双用户资源互不影响。'],
    ['OpenAgent','pull',359,'MinIO 部署健康检查','探测成功后，还需验证附件上传下载。'],
    ['OpenAgent.Chat','pull',3,'流式回复失败恢复','保留失败消息；刷新后不重发。'],
    ['OpenAgent.Chat','pull',4,'聊天契约与基础类型整理','移除冲突时恢复的旧字段。'],
  ];
  for (const [repo,kind,num,title,summary] of rows) await action({action:'add_item',release_id:rid,url:'https://github.com/philfanzhou/'+repo+'/'+kind+'/'+num,title,summary,lane:'pending'});
  const fixture=await browser.newPage({viewport:{width:640,height:360}});
  let files=[];
  for(const [which,label] of [['before','测试记录难以定位'],['after','已在原会话显示回执']]){
    await fixture.setContent('<body style="margin:0;background:#eff3f9;font:18px system-ui;color:#18263c"><main style="background:white;border:1px solid #bfd0e2;border-radius:10px;margin:28px;padding:23px"><small style="color:#455974">截图对比样例 · 非产品验收</small><h2>会话恢复</h2><div style="margin-top:22px;padding:16px;border:2px solid '+(which==='before'?'#a7454b':'#308162')+';border-radius:5px">'+label+'</div></main></body>');
    files.push({name:which+'-demo.png',mimeType:'image/png',buffer:await fixture.screenshot()});
  }
  await fixture.close();
  await page.reload();await page.getByText('MinIO 部署健康检查',{exact:true}).waitFor();
  await page.getByRole('link',{name:'进入评审'}).click();await page.getByRole('heading',{name:'变更评审'}).waitFor();
  await page.getByRole('searchbox',{name:'查找 PR 或 Issue'}).fill('#359');
  await page.getByRole('button',{name:'查找',exact:true}).click();
  assert.equal(await page.locator('.queue-row').count(),1);
  await page.getByRole('button',{name:'MinIO 部署健康检查',exact:true}).click();
  await page.getByRole('heading',{name:'MinIO 部署健康检查',exact:true,level:2}).waitFor();
  await page.getByText('探测成功后，还需验证附件上传下载。',{exact:true}).waitFor();
  await page.getByRole('combobox',{name:'筛选仓库'}).selectOption('chat');
  await page.getByText('没有符合条件的条目').waitFor();
  await page.getByRole('combobox',{name:'筛选仓库'}).selectOption('all');
  await page.getByRole('searchbox',{name:'查找 PR 或 Issue'}).fill('');
  await page.getByRole('button',{name:'查找',exact:true}).click();
  await page.getByRole('button',{name:'添加 PR 或 Issue'}).click();
  await page.getByLabel('GitHub 链接').fill('https://github.com/philfanzhou/OpenAgent.Chat/pull/9');
  await page.getByLabel('标题').fill('中断会话与回执');
  await page.locator('select[name=lane]').selectOption('included');
  await page.getByRole('dialog').getByRole('button',{name:'保存',exact:true}).click();
  await page.getByRole('button',{name:'中断会话与回执',exact:true}).waitFor();
  await page.locator('button[data-lane=pending]').click();
  await page.getByRole('button',{name:'编辑 Issue #349',exact:true}).click();
  await page.getByRole('dialog').getByText('关联 PR 与提交').click();
  await page.getByRole('group',{name:'修复此 Issue 的 PR'}).locator('label').filter({hasText:'PR #9'}).getByRole('checkbox').check();
  await page.getByRole('dialog').getByRole('button',{name:'保存',exact:true}).click();
  await page.getByRole('button',{name:'运行时隔离',exact:true}).click();
  const inspector=page.getByRole('complementary',{name:'条目详情'});
  await inspector.getByRole('heading',{name:'处理 PR'}).waitFor();
  assert.equal(await inspector.getByRole('link',{name:'PR #9'}).getAttribute('href'),'https://github.com/philfanzhou/OpenAgent.Chat/pull/9');
  await page.locator('button[data-lane=pending]').click();
  await page.getByRole('button',{name:'MinIO 部署健康检查',exact:true}).click();
  await page.screenshot({path:w+'/评审平台-变更评审.png'});
  await page.getByRole('link',{name:'测试证据',exact:true}).click();
  await page.getByRole('button',{name:'上传测试记录'}).click();
  await page.getByLabel('标题').fill('会话恢复 · 对比示例');
  await page.getByLabel('改前、改后和验证结果').fill('演示两张独立截图的对比与附件权限，不代表产品验收结论。');
  await page.locator('select[name=status]').selectOption('partial');
  await page.getByLabel('证据').setInputFiles([...files,{name:'smoke.md',mimeType:'text/markdown',buffer:Buffer.from('# 演示测试记录')}]);
  await page.getByRole('dialog').getByRole('button',{name:'上传',exact:true}).click();
  await page.getByLabel('改前改后对比').waitFor();
  await page.locator('.comparison img').last().evaluate(el=>el.decode());
  assert.equal(await page.locator('.comparison figure').count(),2);
  const ref=await page.getByRole('link',{name:'smoke.md'}).getAttribute('href');
  assert.equal((await fetch(origin+ref)).status,401);
  assert.equal(await (await page.request.get(origin+ref)).text(),'# 演示测试记录');
  await page.reload();await page.getByLabel('改前改后对比').waitFor();
  await page.screenshot({path:w+'/评审平台-测试证据.png'});
  await page.getByRole('link',{name:'版本总览',exact:true}).click();await page.getByRole('heading',{name:'v0.2.0-rc.1'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'批准当前批次'}).isEnabled(),false);
  await page.screenshot({path:w+'/评审平台-版本总览.png'});
  await action({action:'create_release',version:'v0.3.0-rc.1',summary:'切换测试用空版本'});
  await page.reload();await page.getByRole('combobox',{name:'切换待发版本'}).selectOption(String(rid));
  await page.getByRole('heading',{name:'v0.2.0-rc.1'}).waitFor();
  await page.getByRole('link',{name:'进入评审'}).click();assert.match(page.url(),new RegExp('version='+rid));
  await page.getByRole('link',{name:'审核规则',exact:true}).click();await page.getByLabel('审核规则').fill('先确认范围、证据与回退。');
  await page.getByRole('button',{name:'保存规则'}).click();await page.getByRole('status').getByText('规则已保存').waitFor();
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'导航',exact:true}).click();
  await page.getByRole('link',{name:'测试证据',exact:true}).click();
  assert.equal(await page.getByRole('combobox',{name:'切换待发版本'}).inputValue(),String(rid));
  await page.getByLabel('改前改后对比').waitFor();
  await page.getByText('已过期',{exact:true}).first().waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:w+'/评审平台-手机.png',fullPage:true});
  for(const width of [320,768,1280,1920]){
    await page.setViewportSize({width,height:840});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,width);
  }
    await page.getByRole('button',{name:'退出',exact:true}).click();
  await page.getByRole('heading',{name:'管理员工作区'}).waitFor();
  assert.equal(await page.getByRole('link',{name:'审核规则',exact:true}).count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS: new routes, authentication, filters, PR details, compare attachments, private access, blocked approvals, version routing, stale evidence, mobile navigation, 5 widths');
 }catch(e){console.error(e);process.exitCode=1;}finally{if(browser)await browser.close();srv.kill();fs.rmSync(tmp,{recursive:true,force:true})}
})();
