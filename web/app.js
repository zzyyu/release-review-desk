"use strict";
const view = document.querySelector("#view");
const dialog = document.querySelector("#dialog");
const message = document.querySelector("#message");
const nav = document.querySelector("#nav");
const auth = document.querySelector("#auth");
let desk = null;
let history = [];
let pageError = "";
let selected = null;
let queueFilter = "all";
let searchTerm = "";
let activeEvidence = null;
let activeItem = null;
let activeLane = "pending";
let loading = true;
let historyError = "";
const lanes = {pending:"待处理", included:"已纳入", excluded:"不纳入"};
const results = {pass:"通过",fail:"未通过",partial:"部分通过",untested:"未测"};
const releases = {draft:"待发版",approved:"已批准",paused:"已暂停",published:"已发布"};
const rules = {selection:"挑选规则",review:"审核规则",test:"测试规则",release:"发版规则"};
function el(tag, opts = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k,v] of Object.entries(opts)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2),v);
    else node.setAttribute(k,v === true ? "" : String(v));
  }
  for (const x of kids.flat(Infinity)) if (x !== null && x !== undefined && x !== false) node.append(x instanceof Node ? x : String(x));
  return node;
}
const txt = (t,c) => el("p",{class:c},t);
const btn = (label,fn,c="", extra={}) => el("button",{type:"button",class:"btn "+c,onclick:fn,...extra},label);
const badge = (label,t) => el("span",{class:"badge","data-tone":t},label);
function safeGitHub(url) {
  try { const u = new URL(url); if(u.origin === "https://github.com" && !u.username && !u.password) return u.href; } catch {}
  return null;
}
function link(label, url, cls) {
  const h = safeGitHub(url);
  return h ? el("a",{href:h,class:cls,target:"_blank",rel:"noopener noreferrer"},label) : el("span",{class:cls},label);
}
function heading(label) {return el("div",{class:"page-title"},el("h1",{},label));}
function date(value) {
  if (!value) return "—";
  let d = new Date(typeof value === "number" && value < 1e12 ? value*1000 : value);
  if(Number.isNaN(d.getTime())) return String(value);
  return new Intl.DateTimeFormat("zh-CN",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(d);
}
function toast(t="", error=false) {
  message.hidden = !t;
  message.dataset.error = String(error);
  message.textContent = t;
}
async function api(path, body) {
  const opts = {cache:"no-store",credentials:"same-origin"};
  if(body !== undefined) Object.assign(opts,{method:"POST",headers:{"Content-Type":"application/json","X-Desk-Request":"1"},body:JSON.stringify(body)});
  const response=await fetch(path,opts);
  const data=await response.json().catch(()=>null);
  if(!response.ok) throw Object.assign(new Error(data?.error || "请求失败（"+response.status+"）"),{status:response.status});
  return data || {};
}
async function refresh() {
  await Promise.all([
    api("/api/public").then(d=>{history=d.releases || [];historyError="";}).catch(e=>{historyError=e.message;}),
    api("/api/desk").then(d=>{desk=d;pageError="";}).catch(e=>{desk=null;pageError=e.status===401 || e.status===403 ? "" : e.message;})
  ]);
  loading=false;
  render();
}
function input(name, title, attrs={}) {
  return el("label",{},title,el("input",{name,...attrs}));
}
function textarea(name,title,value="",attrs={}) {
  return el("label",{},title, el("textarea",{name,...attrs},value || ""));
}
function setSelect(name,title,values,selectedVal) {
  return el("label",{},title,el("select",{name},Object.entries(values).map(([k,v])=>el("option",{value:k,selected:k===selectedVal},v))));
}
function controls(form) {
  const data=new FormData(form);
  return key=>String(data.get(key) || "");
}
function openForm(title,fields,submit,onSubmit) {
  const err=txt("","form-error");err.hidden=true;err.role="alert";
  const submitBtn=el("button",{class:"btn primary",type:"submit"},submit);
  const form=el("form",{class:"dialog-box"},el("h2",{id:"dialog-title"},title),el("div",{class:"fields"},fields),err,el("div",{class:"bar"},btn("取消",()=>dialog.close()),submitBtn));
  form.addEventListener("submit",async e=>{
    e.preventDefault();
    submitBtn.disabled=true; err.hidden=true;
    try { await onSubmit(controls(form),form); dialog.close(); }
    catch(e) {err.textContent=e.message; err.hidden=false;}
    finally {submitBtn.disabled=false;}
  });
  dialog.setAttribute("aria-labelledby","dialog-title");
  dialog.replaceChildren(form);
  dialog.showModal();
}
function login() {
  openForm("管理员登录",[input("password","密码",{type:"password",autocomplete:"current-password",required:true})],"登录",async get=>{
    await api("/api/login",{password:get("password")});
    await refresh();
    if (!desk) throw new Error("登录状态未生效。");
  });
}
function mutate(body,success,after) {
  return api("/api/action",body).then(async result=>{
    await refresh(); if(after) after(result); render(); toast(success);
  });
}
function createRelease() {
  openForm("新建版本",[
    input("version","版本号",{placeholder:"v0.2.0-rc.1",required:true,maxlength:80}),
    textarea("summary","版本说明","",{maxlength:3000,placeholder:"可选"}),
  ],"新建",get=>mutate({action:"create_release",version:get("version").trim(),summary:get("summary")},"已新建版本",()=>{ selected=desk?.releases?.find(r=>r.version===get("version").trim())?.id ?? null;}));
}
function ids(value) { return value.split(/[，,\s]+/).filter(Boolean).map(x=>{const n=Number(x); if(!Number.isSafeInteger(n)||n<=0) throw new Error("条目 ID 必须是正整数");return n;}); }
function editItem(r, item=null) {
  const title = item ? "编辑条目" : "添加 PR 或 Issue";
  const choices=(r.items || []).filter(x=>x.kind==="pr" && x.id!==item?.id && isOpen(x));
  const picker=(field,label,values)=>el("fieldset",{class:"pr-picker"},el("legend",{},label),
    choices.length ? el("div",{class:"pr-options"},choices.map(p=>el("label",{},el("input",{type:"checkbox",name:field,value:p.id,checked:values?.includes(p.id)}),el("span",{},el("strong",{},"PR #"+p.number),p.title))))
      : txt("版本里还没有可关联的 PR。","meta"));
  const targets=el("div",{},picker("deps","前置 PR",item?.depends_on),picker("resolved","修复此 Issue 的 PR",item?.resolved_by));
  const hashes=el("div",{class:"fields"},
    input("base_ref","实际 Base 分支",{value:item?.base_ref,placeholder:"后端 dev / 前端 main；叠加 PR 填实际基线",maxlength:120}),
    el("div",{class:"field-pair"},input("head","Head SHA",{value:item?.head,maxlength:40}),input("base","Base SHA",{value:item?.base,maxlength:40})));
  const chosenKind=(kind)=>{
    const resolveField=targets.querySelectorAll("fieldset")[1];
    if(resolveField) resolveField.hidden=kind!=="issue";
    if(kind!=="issue") for(const checkbox of targets.querySelectorAll("[name=resolved]")) checkbox.checked=false;
    hashes.hidden=kind==="issue";
  };
  const common=[
    setSelect("lane","归属",lanes,item?.lane || "pending"),
    textarea("summary","评审意见／摘要",item?.summary,{maxlength:3000}),
    el("details",{class:"advanced",open:(item?.depends_on || []).length>0 || (item?.resolved_by || []).length>0},el("summary",{},"关联 PR 与提交"),targets,hashes),
  ];
  const urlField=input("url","GitHub 链接",{type:"url",required:true,placeholder:"https://github.com/…/pull/9"});
  urlField.querySelector("input").addEventListener("input",e=>chosenKind(e.target.value.includes("/issues/")?"issue":"pr"));
  chosenKind(item?.kind || "pr");
  const fields=item ? [txt(item.title,"muted"),...common] : [urlField,input("title","标题",{required:true,maxlength:240}),...common];
  openForm(title,fields,"保存",(get,form)=>mutate({
    action:item?"change_item":"add_item",release_id:r.id,...(item ? {item_id:item.id} : {url:get("url").trim(),title:get("title").trim()}),
    lane:get("lane"),summary:get("summary"),depends_on:ids(new FormData(form).getAll("deps").join(",")),resolved_by:ids(new FormData(form).getAll("resolved").join(",")),
    base_ref:get("base_ref").trim(),
    ...(get("head").trim() ? {head:get("head").trim()} : {}),...(get("base").trim()?{base:get("base").trim()}:{}),
  },"已保存条目",()=>{activeLane=get("lane");activeItem=0;if(location.pathname==="/queue")withItem(null);}));
}
function fileBase64(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result).split(",")[1] || "");
    reader.onerror=()=>reject(new Error("无法读取 "+file.name));
    reader.readAsDataURL(file);
  });
}
function upload(r) {
  openForm("上传测试记录",[
    input("label","标题",{required:true,maxlength:160,placeholder:"例如：会话恢复联调"}),
    el("div",{class:"field-pair"},setSelect("status","结果",results,"untested"),setSelect("scope","范围",{item:"单项",batch:"整批"},"item")),
    textarea("summary","改前、改后和验证结果","",{maxlength:10000,required:true}),
    setSelect("item_id","关联条目（仅单项测试）",{"":"不关联",...Object.fromEntries((r.items||[]).filter(isOpen).map(x=>[x.id,refName(x)+"："+x.title]))},""),
    el("div",{class:"field-pair"},input("engine_sha","后端 dev SHA",{maxlength:40}),input("chat_sha","前端 main SHA",{maxlength:40})),
    input("files","证据（最多 8 个，单个 ≤ 5 MiB）",{type:"file",multiple:true,accept:".png,.jpg,.jpeg,.md,.txt,.log"}),
  ],"上传",async(get,form)=>{
    const files=Array.from(form.elements.files.files);
    if(files.length>8||files.some(f=>f.size>5*1024*1024)) throw new Error("最多 8 个附件，单个不能超过 5 MiB。");
    if(files.reduce((n,f)=>n+f.size,0)>8*1024*1024) throw new Error("本次附件总计不能超过 8 MiB。");
    const attachments=await Promise.all(files.map(async f=>({name:f.name,data_base64:await fileBase64(f)})));
    await mutate({action:"upload_test_record",release_id:r.id,label:get("label"),scope:get("scope"),status:get("status"),summary:get("summary"),expected_revision:r.revision,...(get("item_id")?{item_id:Number(get("item_id"))}:{}),engine_sha:get("engine_sha").trim(),chat_sha:get("chat_sha").trim(),attachments},"已上传测试记录");
  });
}
function approve(r) {
  openForm("批准 "+r.version,[
    txt("只批准当前验收批次。不会自动合并 PR、打标签或发布。","muted"),
    txt("提交前会重新核对目标分支、PR 提交和本轮验收。","meta"),
  ],"批准本批",()=>mutate({action:"approve_release",release_id:r.id,expected_revision:r.revision},"管理员已批准当前验收批次"));
}
async function verifyRelease(r) {
  try {await mutate({action:"verify_release",release_id:r.id,expected_revision:r.revision},"GitHub 核对通过，批准仍有效");}
  catch(e){await refresh();toast(e.message,true);}
}
function empty(t){return el("div",{class:"placeholder"},t);}
function isOpen(x) {
  return !["closed","merged"].includes(x.pr_state) && !["closed","merged"].includes(x.state);
}
const refName=x=>(x.kind==="pr"?"PR":"Issue")+" #"+x.number;
function prRefs(r,ids) {
  return ids.map(id=>r.items.find(x=>x.id===id)).filter(Boolean).map(x=>link(refName(x),x.url,"related-ref"));
}
function itemCard(r,item,preview=false) {
  const ref=refName(item);
  const deps=prRefs(r,item.depends_on || []), fixes=prRefs(r,item.resolved_by || []);
  return el("article",{class:"queue-row","data-selected":!preview&&item.id===activeItem?"true":null},
    el("div",{class:"row-ref"},link(ref,item.url,"ref")),
    el("div",{class:"row-story"},el("h3",{},preview?el("a",{href:where("/queue",r,item.id)},item.title):el("button",{type:"button",class:"row-open","aria-pressed":String(item.id===activeItem),onclick:()=>{activeItem=item.id;withItem(item.id);render();document.querySelector(".item-inspector h2")?.focus();}},item.title)),(preview||item.id!==activeItem)&&item.summary&&txt(item.summary,"row-note"),
      deps.length>0&&el("p",{class:"row-links"},"前置",deps),
      fixes.length>0&&el("p",{class:"row-links"},"修复",fixes),
      item.head&&el("details",{class:"row-commits"},el("summary",{},"提交"),el("code",{title:item.head},item.head.slice(0,9)),item.base&&el("code",{title:item.base},item.base.slice(0,9)),item.base_ref)),
    preview?null:btn("编辑",()=>editItem(r,item),"mini",{"aria-label":"编辑 "+ref}));
}
function queue(r,preview=false) {
  const rows=(r.items || []).filter(isOpen);
  const visibleLane=preview?"pending":activeLane;
  const visibleRows=rows.filter(x=>x.lane===visibleLane);
  const tabs=el("nav",{class:"queue-tabs","aria-label":"归属筛选"},Object.entries(lanes).map(([k,v])=>
    el("button",{type:"button","aria-pressed":String(activeLane===k),"data-lane":k,onclick:()=>{
      activeLane=k;activeItem=0;withItem(null);render();document.querySelector('[data-lane="'+k+'"]')?.focus();
    }},v,el("span",{},rows.filter(x=>x.lane===k).length))));
  const field=el("input",{name:"query","aria-label":"查找 PR 或 Issue",placeholder:"编号、标题或评审意见",type:"search",value:searchTerm});
  const filter=el("select",{"aria-label":"筛选仓库",onchange:e=>{queueFilter=e.target.value;activeItem=0;withItem(null);render();document.querySelector('[aria-label="筛选仓库"]')?.focus();}},
    [["all","全部仓库"],["engine","后端 dev"],["chat","前端 main"]].map(([k,v])=>el("option",{value:k,selected:k===queueFilter},v)));
  const search=el("form",{class:"queue-search",onsubmit:e=>{e.preventDefault();searchTerm=field.value.trim();activeItem=0;withItem(null);render();document.querySelector('input[name="query"]')?.focus();}},field,el("button",{class:"btn",type:"submit"},"查找"),filter);
  const out=visibleRows.filter(x=>preview||((queueFilter==="all"||queueFilter===x.repo)&&(!searchTerm||[x.title,x.summary,x.number,refName(x)].join(" ").toLowerCase().includes(searchTerm.toLowerCase().replace(/^#(?=\d)/,"")))));
  const first=preview?out.slice(0,6):out;
  return el("section",{class:"queue surface","aria-labelledby":"queue-heading"},
    el("div",{class:"section-head"},el("div",{},el("h2",{id:"queue-heading"},preview?"待处理变更":"变更清单"),preview&&out.length>6&&txt("显示前 6 项","meta")),
      preview?el("a",{class:"btn",href:where("/queue",r)},"进入评审"):btn("添加 PR 或 Issue",()=>editItem(r),"primary")),
    preview?null:tabs,preview?null:search,
    first.length?[["engine","后端","dev"],["chat","前端","main"]].filter(([k])=>first.some(x=>x.repo===k)).map(([repo,label,branch])=>
      el("section",{class:"repo-group"},el("header",{class:"repo-head"},el("h3",{},label),el("code",{},branch)),
        first.filter(x=>x.repo===repo).map(x=>itemCard(r,x,preview)))):empty(searchTerm&&!preview?"没有符合条件的条目":visibleLane==="pending"?"没有待处理项":"此分组没有条目"),
    preview&&out.length>6?el("a",{class:"list-more",href:where("/queue",r)},"查看全部 "+out.length+" 项"):null);
}
function readiness(r) {
  const items=(r.items||[]).filter(isOpen);
  const picked=items.filter(x=>x.lane==="included");
  const pending=items.filter(x=>x.lane==="pending").length;
  const missing=picked.filter(x=>x.kind==="issue"&&(!(x.resolved_by || []).length||!x.resolved_by.every(id=>picked.some(p=>p.id===id&&p.kind==="pr")))).length;
  const batch=[...(r.records||[])].reverse().find(t=>t.scope==="batch"&&t.revision===r.revision);
  const approved=r.status==="approved";
  const havePr=picked.some(x=>x.kind==="pr");
  const includedIssues=picked.filter(x=>x.kind==="issue").length;
  const missingDeps=picked.filter(x=>(x.depends_on||[]).some(id=>!picked.some(p=>p.id===id&&p.kind==="pr"))).length;
  const missingSha=picked.filter(x=>x.kind==="pr"&&(!x.head||!x.base)).length;
  const stateLines=[
    [pending?"待处理项 "+pending+" 条":havePr?"变更范围已列齐":"尚未纳入 PR",pending>0||!havePr],
    [missing?missing+" 个 Issue 缺修复 PR":includedIssues?"Issue 已关联修复 PR":"本批无纳入的 Issue",missing>0],
    [batch?.status==="pass"?"整批记录已提交":batch?"整批测试"+(results[batch.status]||"未测"):"缺当前整批通过记录",batch?.status!=="pass"],
  ];
  if(missingDeps)stateLines.push([missingDeps+" 项缺前置 PR",true]);
  if(missingSha)stateLines.push([missingSha+" 条 PR 缺提交记录",true]);
  const blocked=stateLines.some(([,wait])=>wait);
  return el("section",{class:"readiness surface","aria-label":"发版检查"},
    el("div",{class:"section-head"},el("h2",{},"发版检查"),badge(approved?"已批准":blocked?"未就绪":"待核对",approved?"pass":blocked?"partial":"")),
    el("ul",{class:"checks"},stateLines.map(([label,wait])=>el("li",{},el("span",{class:"check-dot", "data-wait":String(wait),"aria-hidden":"true"}),label))),
    approved ? btn("核对批准状态",()=>verifyRelease(r)) : btn("批准当前批次",()=>approve(r),blocked?"":"primary",{disabled:blocked}));
}
function attachment(a) {
  const url="/api/evidence/"+encodeURIComponent(a.id);
  if(a.mime==="image/png"||a.mime==="image/jpeg")return el("a",{class:"attachment",href:url,target:"_blank",rel:"noopener"},el("img",{src:url,alt:a.name,loading:"lazy"}),a.name);
  return el("a",{class:"attachment",href:url,download:a.name},a.name);
}
function recordHeadline(r,t) {
  return [t.scope==="batch"?"整批":"单项",r.items.find(x=>x.id===t.item_id)?.title,date(t.created_at)].filter(Boolean).join(" / ");
}
function markEvidence(t,r) {
  return [badge(results[t.status]||"未测",t.status),t.revision!==r.revision&&badge("已过期","partial")];
}
function evidence(r,preview=false) {
  const records=[...(r.records||[])].reverse();
  if(preview) {
    const t=records[0];
    return el("section",{class:"evidence-pane surface"},
      el("div",{class:"section-head"},el("h2",{},"最近的测试证据"),el("a",{href:where("/evidence",r),class:"minor-link"},"查看全部")),
      t?el("details",{class:"evidence",open:true},
        el("summary",{},t.label," ",markEvidence(t,r)),
        el("div",{class:"evidence-body"},txt(recordHeadline(r,t),"meta"),txt(t.summary,"report-excerpt"),
          t.attachments?.length>0&&txt(t.attachments.length+" 个附件","meta")))
        :empty("还没有测试记录"));
  }
  const t=records.find(x=>x.id===activeEvidence)||records[0];
  if(t) activeEvidence=t.id;
  return el("div",{class:"evidence-layout"},el("section",{class:"surface evidence-list"},
    el("div",{class:"section-head"},el("h2",{},"测试记录"),el("span",{class:"meta"},records.length+" 条")),
    records.length?records.map(x=>el("button",{class:"evidence-choice",type:"button","aria-pressed":String(t?.id===x.id),onclick:()=>{
      activeEvidence=x.id;render();document.querySelector(".report-detail h2")?.focus();
    }},el("span",{class:"label-line"},el("strong",{},x.label),markEvidence(x,r)),el("small",{class:"meta"},recordHeadline(r,x)))):empty("上传测试记录后，可以在此核对原图和报告。")),
    el("section",{class:"surface report-detail"},t?[
      el("div",{class:"section-head"},el("h2",{tabindex:"-1"},t.label),el("div",{class:"label-line"},markEvidence(t,r))),
      txt(recordHeadline(r,t)+" / 修订 "+t.revision,"meta"),
      txt(t.summary,"report-body"), renderAttachments(t.attachments||[]),
      ]:el("div",{class:"blank-report"},el("h2",{},"没有可查看的测试记录"))));
}
function renderAttachments(files) {
  const isImage=a=>a.mime==="image/png"||a.mime==="image/jpeg";
  const mark={before:/(?:before|修复前|改前)/i,after:/(?:after|修复后|改后)/i};
  const groups=new Map();
  for(const f of files.filter(isImage)){
    const name=f.name.replace(/\.[^.]+$/,"");
    const before=mark.before.test(name), after=mark.after.test(name);
    if(before===after)continue;
    const side=before?"before":"after";
    const stem=name.replace(mark[side],"").replace(/[-_\s]+/g,"").toLowerCase();
    if(!groups.has(stem))groups.set(stem,{before:[],after:[]});
    groups.get(stem)[side].push(f);
  }
  const pairs=[...groups.values()].filter(g=>g.before.length===1&&g.after.length===1);
  const paired=new Set(pairs.flatMap(g=>[g.before[0],g.after[0]]));
  const other=files.filter(x=>!paired.has(x));
  return [pairs.map(g=>el("div",{class:"comparison","aria-label":"改前改后对比"},[[g.before[0],"改前"],[g.after[0],"改后"]].map(([x,title])=>el("figure",{},el("figcaption",{},title),attachment(x))))),
    other.length>0&&el("div",{class:"attachment-grid"},other.map(attachment))];
}
const idsForRoute=()=>new URLSearchParams(location.search);
function where(path,r,item){
  const q=new URLSearchParams();
  if(r){q.set("version",r.id);if(item)q.set("item",item);}
  return q.size?path+"?"+q:path;
}
function withItem(id){const r=getRelease();window.history.replaceState(null,"",where("/queue",r,id));}
function getRelease(){
  const list=desk?.releases||[];
  const requested=idsForRoute().get("version");
  return list.find(x=>String(x.id)===String(selected??requested??sessionStorage.getItem("desk-version")))||list.at(-1);
}
function releaseHeader(r,kind) {
  const label=kind==="queue"?"变更评审":kind==="evidence"?"测试证据":r.version;
  const extra=kind==="evidence"?btn("上传测试记录",()=>upload(r),"primary"):kind==="queue"?el("a",{class:"btn",href:where("/",r)},"返回版本总览"):btn("新建版本",createRelease,"primary");
  return el("section",{class:"release-heading"},el("div",{},
    el("div",{class:"version-title"},el("h1",{},label),badge(releases[r.status]||"待发版",r.status==="approved"?"pass":"")),
    kind==="overview"&&r.summary&&txt(r.summary,"version-summary"),
    el("p",{class:"version-meta"},kind!=="overview"&&el("span",{},r.version),el("span",{},"修订 "+r.revision),r.approved_at&&el("span",{},"批准于 "+date(r.approved_at)))),
    extra);
}
function workflow(r) {
  const picked=(r.items||[]).filter(x=>x.lane==="included"&&isOpen(x)).length;
  const pending=(r.items||[]).filter(x=>x.lane==="pending"&&isOpen(x)).length;
  const batch=[...(r.records||[])].reverse().find(t=>t.scope==="batch"&&t.revision===r.revision);
  const steps=[
    ["候选范围",pending?pending+" 项待处理":picked?picked+" 项已纳入":"尚未纳入条目",pending?"wait":picked?"done":"idle",where("/queue",r)],
    ["批次验收",batch?results[batch.status]:"缺整批记录",batch?.status==="pass"?"done":"wait",where("/evidence",r)],
    ["管理员审批",r.status==="approved"?"已批准":r.status==="paused"?"已暂停":"未批准",r.status==="approved"?"done":"idle","#release-gate"],
  ];
  return el("nav",{class:"workflow","aria-label":"发版流程"},steps.map(([title,status,tone,href],i)=>
    el("a",{href,class:"workflow-step","data-state":tone},el("span",{class:"step-number"},String(i+1)),el("span",{},el("strong",{},title),el("small",{},status)))));
}
function itemInspector(r){
  const x=(r.items||[]).find(p=>isOpen(p)&&p.id===activeItem);
  return el("aside",{class:"item-inspector surface","aria-label":"条目详情"},x?[
    el("div",{class:"section-head"},link(refName(x),x.url,"ref"),badge(lanes[x.lane]||"待处理",x.lane==="pending"?"partial":"")),
    el("h2",{tabindex:"-1"},x.title),txt(x.repo==="engine"?"后端 / "+(x.base_ref||"dev"):"前端 / "+(x.base_ref||"main"),"meta"),
    el("section",{},el("h3",{},"评审意见"),x.summary?txt(x.summary,"report-body"):empty("未写评审意见")),
    (x.depends_on||[]).length?el("section",{},el("h3",{},"前置 PR"),el("p",{class:"row-links"},prRefs(r,x.depends_on))):null,
    (x.resolved_by||[]).length?el("section",{},el("h3",{},"处理 PR"),el("p",{class:"row-links"},prRefs(r,x.resolved_by))):null,
    x.head||x.base?el("details",{class:"advanced"},el("summary",{},"提交"),x.head&&txt("Head "+x.head,"meta"),x.base&&txt("Base "+x.base,"meta")):null,
    btn("编辑当前条目",()=>editItem(r,x),"primary"),
  ]:[el("h2",{},"条目详情"),txt("从清单选择一项，查看意见、关联 PR 和提交。","muted")]);
}
function buildDesk(kind="overview") {
  if (!desk) return [el("section",{class:"signin"},
    el("h1",{},"评审工作台"),el("h2",{},"管理员工作区"),
    txt(pageError || "登录后管理待发版本和验收证据。","muted"),
    el("div",{class:"bar"},btn("管理员登录",login,"primary"),el("a",{href:"/releases"},"查看发版记录")))];
  const r=getRelease();
  if(!r) return [el("section",{class:"empty-state"},el("h1",{},"没有待发版本"),txt("创建版本后，可添加待审的 PR 或 Issue。","muted"),btn("新建版本",createRelease,"primary"))];
  if(kind==="queue"){
    const fromUrl=Number(idsForRoute().get("item"));
    if(activeItem===null&&fromUrl){
      const x=r.items.find(y=>y.id===fromUrl&&isOpen(y));
      if(x){activeItem=x.id;activeLane=x.lane||"pending";}
    }
    return [releaseHeader(r,kind),el("div",{class:"platform-grid queue-layout"},queue(r),itemInspector(r))];
  }
  if(kind==="evidence")return [releaseHeader(r,kind),evidence(r)];
  return [releaseHeader(r,kind),workflow(r),el("div",{class:"platform-grid"},
    queue(r,true),el("aside",{class:"platform-inspector",id:"release-gate","aria-label":"当前版本验收"},readiness(r),evidence(r,true)))];
}
function buildHistory() {
  const head=heading("发版记录");
  if(desk){
    const sync=btn("同步 GitHub 发版记录",async()=>{
      sync.disabled=true;
      try {await mutate({action:"sync_history"},"已同步 GitHub 发版记录");}
      catch(e){toast(e.message,true);}
      finally{sync.disabled=false;}
    });
    head.append(sync);
  }
  return [head,historyError ? txt(historyError,"muted") : history.length ?
    el("div",{class:"history"},el("div",{class:"hist-row header"},["版本","最近发布时间（北京时间）","后端","前端"].map(t=>el("span",{},t))),
    history.map(h=>el("article",{class:"hist-row box"},el("strong",{class:"hist-version"},h.version),el("span",{},date(h.published_at)),
      el("span",{class:"hist-repo","data-label":"后端"},h.engine_url ? [link("GitHub 发布页",h.engine_url),h.engine_published_at&&txt(date(h.engine_published_at),"meta")] : "—"),el("span",{class:"hist-repo","data-label":"前端"},h.chat_url ? [link("GitHub 发布页",h.chat_url),h.chat_published_at&&txt(date(h.chat_published_at),"meta")] : "—"))))
    : el("section",{class:"box empty-state"},el("h2",{},"暂无已发布版本"))];
}
function buildRules() {
  const save=el("button",{type:"submit",class:"btn primary"},"保存规则");
  const form=el("form",{class:"fields"},
    el("div",{class:"rule-grid"},Object.entries(rules).map(([k,t])=>el("section",{class:"box"},textarea(k,t,desk.rules?.[k] || "",{maxlength:6000})))),
    el("div",{class:"bar"},save));
  form.addEventListener("submit",async e=>{
    e.preventDefault();save.disabled=true;
    try{ const get=controls(form);await mutate({action:"set_rules",...Object.fromEntries(Object.keys(rules).map(k=>[k,get(k)]))},"规则已保存"); }
    catch(e){toast(e.message,true);}
    finally{save.disabled=false;}
  });
  return [heading("规则"),form];
}
const pages=[
  ["overview","/","版本总览","M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z"],
  ["queue","/queue","变更评审","M8 6h13 M8 12h13 M8 18h13 M3 6h1 M3 12h1 M3 18h1"],
  ["evidence","/evidence","测试证据","M6 3h9l4 4v14H6z M14 3v5h5 M9 13h7 M9 17h7"],
  ["history","/releases","发版记录","M3 12a9 9 0 1 0 2-5 M3 4v5h5 M12 7v6l4 2"],
  ["rules","/rules","审核规则","M5 6h14 M5 12h14 M5 18h14 M9 3v6 M15 9v6 M11 15v6"],
];
function tabIcon(path) {
  const ns="http://www.w3.org/2000/svg";const icon=document.createElementNS(ns,"svg");
  for(const [k,v] of Object.entries({viewBox:"0 0 24 24",width:"17",height:"17",fill:"none",stroke:"currentColor","stroke-width":"1.65","stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true"}))icon.setAttribute(k,v);
  const part=document.createElementNS(ns,"path");part.setAttribute("d",path);icon.append(part);return icon;
}
function render() {
  let p=pages.find(x=>x[1]===location.pathname)?.[0]||"overview";
  if(p==="rules"&&!desk)p="overview";
  const r=getRelease();
  if(r)sessionStorage.setItem("desk-version",String(r.id));
  document.title=(pages.find(x=>x[0]===p)?.[2]||"工作台")+" · OpenAgent";
  view.setAttribute("aria-busy",String(loading));
  if(loading)return;
  nav.replaceChildren(...pages.filter(([key])=>desk||key==="overview"||key==="history").map(([key,path,label,icon])=>
    el("a",{href:where(path,["queue","evidence","overview"].includes(key)?r:null),"aria-current":key===p?"page":null},
      tabIcon(icon),el("span",{},label),r&&key==="queue"&&el("small",{class:"nav-count"},(r.items||[]).filter(x=>x.lane==="pending"&&isOpen(x)).length))));
  document.querySelector("#breadcrumbs").replaceChildren(el("span",{},"OpenAgent"),el("span",{class:"crumb-split","aria-hidden":"true"},"/"),el("strong",{},pages.find(x=>x[0]===p)?.[2]||"版本总览"));
  const batch=document.querySelector("#batch-switch");
  batch.replaceChildren(...(r&&["overview","queue","evidence"].includes(p)?[
    el("select",{"aria-label":"切换待发版本",onchange:e=>{
      selected=Number(e.target.value);activeItem=null;activeEvidence=null;activeLane="pending";queueFilter="all";searchTerm="";
      window.history.replaceState(null,"",where(location.pathname,getRelease()));render();document.querySelector('[aria-label="切换待发版本"]')?.focus();
    }},[...(desk.releases||[])].reverse().map(x=>el("option",{value:x.id,selected:x.id===r.id},x.version))),
  ]:[]));
  document.querySelector("#workspace-footer").replaceChildren(desk?el("span",{class:"workspace-role"},"管理员工作区"):"");
  auth.replaceChildren(desk?btn("退出",async()=>{
    try{await api("/api/logout",{});desk=null;selected=null;activeItem=null;activeEvidence=null;sessionStorage.removeItem("desk-version");if(dialog.open)dialog.close();toast();await refresh();}catch(e){toast(e.message,true);}
  }):btn("登录",login));
  view.replaceChildren(...(p==="history"?buildHistory():p==="rules"?buildRules():buildDesk(p)));
}
const menu=document.querySelector("#menu");
menu.addEventListener("click",()=>{
 const open=!document.body.classList.contains("nav-open");
 document.body.classList.toggle("nav-open",open);menu.setAttribute("aria-expanded",String(open));
 if(open)nav.querySelector("a")?.focus();
});
document.addEventListener("keydown",e=>{
 if(e.key==="Escape"&&!dialog.open&&document.body.classList.contains("nav-open")){
  document.body.classList.remove("nav-open");menu.setAttribute("aria-expanded","false");menu.focus();
 }
});
refresh();
