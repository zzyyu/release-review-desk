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
function heading(label) {return el("div",{class:"hero"},el("div",{},txt("OPENAGENT","eyebrow"),el("h1",{},label)));}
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
  const common=[
    setSelect("lane","归属",lanes,item?.lane || "pending"),
    textarea("summary","评审意见／摘要",item?.summary,{maxlength:3000}),
    el("div",{class:"field-pair"},input("deps","前置条目 ID",{placeholder:"例如 3, 5",value:(item?.depends_on || []).join(", ")}),input("resolved","修复 PR 条目 ID",{placeholder:"例如 9",value:(item?.resolved_by || []).join(", ")})),
    input("base_ref","PR 实际基线分支",{value:item?.base_ref,placeholder:"默认后端 dev、前端 main；叠加 PR 可不同",maxlength:120}),
    el("div",{class:"field-pair"},input("head","PR Head SHA",{value:item?.head,maxlength:40}),input("base","PR Base SHA",{value:item?.base,maxlength:40})),
  ];
  const fields=item ? [txt(item.title,"muted"),...common] : [input("url","GitHub 链接",{type:"url",required:true,placeholder:"https://github.com/…/pull/9"}),input("title","标题",{required:true,maxlength:240}),...common];
  openForm(title,fields,"保存",get=>mutate({
    action:item?"change_item":"add_item",release_id:r.id,...(item ? {item_id:item.id} : {url:get("url").trim(),title:get("title").trim()}),
    lane:get("lane"),summary:get("summary"),depends_on:ids(get("deps")),resolved_by:ids(get("resolved")),
    base_ref:get("base_ref").trim(),
    ...(get("head").trim() ? {head:get("head").trim()} : {}),...(get("base").trim()?{base:get("base").trim()}:{}),
  },"已保存条目"));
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
    input("item_id","关联条目 ID（仅单项测试）",{type:"number",min:1,step:1}),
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
function itemCard(r,item) {
  const isPr=item.kind==="pr";
  const dep=(item.depends_on || []).join(" → "), resolved=(item.resolved_by || []).join(", ");
  return el("article",{class:"card"},el("div",{class:"bar"},
    link((isPr?"PR":"Issue")+" #"+item.number,item.url,"ref"),btn("编辑",()=>editItem(r,item),"mini",{"aria-label":"编辑 "+(isPr?"PR":"Issue")+" #"+item.number})),
    el("h3",{},item.title),item.summary&&txt(item.summary,"meta"),
    dep&&txt("前置 ID："+dep,"meta"),resolved&&txt("修复 PR ID："+resolved,"meta"),
    el("small",{class:"meta"}, "条目 ID "+item.id,item.head ? " · Head "+item.head.slice(0,9) : "",item.base ? " · Base "+item.base.slice(0,9) : "", item.base_ref ? " · "+item.base_ref : ""));
}
function lane(r,name,label) {
  const items=(r.items || []).filter(x=>x.lane===name && x.pr_state!=="closed" && x.pr_state!=="merged" && x.state!=="closed" && x.state!=="merged");
  return el("section",{class:"lane"},el("div",{class:"bar"},el("h2",{},label),badge(items.length)),
    [["engine","后端 · dev"],["chat","前端 · main"]].map(([repo,label])=>{
      const part=items.filter(x=>x.repo===repo);
      return el("div",{class:"repo-group"},txt(label,"repo-label"),part.length ? part.map(x=>itemCard(r,x)) : empty("—"));
    }));
}
function attachment(a) {
  const url="/api/evidence/"+encodeURIComponent(a.id);
  if(a.mime==="image/png"||a.mime==="image/jpeg")return el("a",{class:"attachment",href:url,target:"_blank",rel:"noopener"},el("img",{src:url,alt:a.name,loading:"lazy"}),a.name);
  return el("a",{class:"attachment",href:url,download:a.name},a.name);
}
function evidence(r) {
  return el("section",{class:"box section"},el("div",{class:"bar"},el("h2",{},"测试证据"),btn("上传记录",()=>upload(r))),
    (r.records || []).length ? r.records.map(t=>el("details",{class:"evidence",open:true},
      el("summary",{},t.label," ",badge(results[t.status] || "未测",t.status)," ",t.revision!==r.revision && badge("已过期","partial")),
      el("div",{class:"evidence-body"},txt((t.scope==="batch"?"整批":"单项")+(t.item_id ? " · 条目 ID "+t.item_id : "")+" · "+date(t.created_at),"meta"),t.summary&&txt(t.summary),
        t.attachments?.length ? el("div",{class:"attachment-grid"},t.attachments.map(attachment)) : null))) : empty("未上传测试证据"));
}
function buildDesk() {
  const head=heading("评审工作台");
  if (!desk) return [head,el("section",{class:"box empty-state"},el("h2",{},"管理员工作区"),
    txt(pageError || "登录后查看待发批次、测试证据和规则。","muted"),btn("管理员登录",login,"primary"),
    el("a",{href:"/releases"},"查看公开发版记录"))];
  head.append(btn("新建版本",createRelease,"primary"));
  const all=desk.releases || [];
  const r = all.find(x=>String(x.id)===String(selected)) || all[0];
  if(r) selected=r.id;
  const strip = el("aside",{class:"box sidebar","aria-label":"版本列表"},el("h2",{},"版本"),
    all.length ? all.map(x=>el("button",{class:"release-choice",type:"button","aria-pressed":String(r?.id===x.id),onclick:()=>{selected=x.id;render();}},
    el("span",{class:"release-id"},x.version),badge(releases[x.status] || x.status || "待发版"))) : empty("暂无版本"));
  const area=r ? el("div",{class:"stage"},
    el("section",{class:"banner"},el("div",{class:"bar"},txt("当前批次","eyebrow"),badge(releases[r.status] || r.status || "待发版")),
      el("h2",{},r.version),r.summary&&txt(r.summary),txt("批次修订 "+r.revision+(r.approved_at ? " · 批准于 "+date(r.approved_at):""),"meta")),
    el("div",{class:"box release-actions"},btn("添加 PR 或 Issue",()=>editItem(r),"primary"),btn("上传测试记录",()=>upload(r)),r.status==="approved" ? btn("核对批准状态",()=>verifyRelease(r)) : btn("批准当前批次",()=>approve(r))),
    el("div",{class:"groups"},Object.entries(lanes).map(([k,v])=>lane(r,k,v))),evidence(r))
    : el("section",{class:"box empty-state"},el("h2",{},"还没有待发版本"),txt("先新建版本，再添加需要评审的 PR 和 Issue。","muted"),btn("新建版本",createRelease,"primary"));
  return [head,el("div",{class:"board"},strip,area)];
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
function render() {
  let p=location.pathname==="/releases"?"history":location.pathname==="/rules"?"rules":"desk";
  if(!["desk","history","rules"].includes(p)||p==="rules"&&!desk) p="desk";
  document.querySelector("#rules-link").hidden=!desk;
  for(const a of nav.querySelectorAll("[data-page]")) {if(a.dataset.page===p)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current");}
  view.setAttribute("aria-busy",String(loading));
  if(loading) return;
  auth.replaceChildren(desk ? btn("退出",async()=>{
    try{await api("/api/logout",{});desk=null;selected=null;dialog.close();toast();await refresh();}catch(e){toast(e.message,true);}
  }) : btn("登录",login));
  view.replaceChildren(...(p==="history"?buildHistory():p==="rules"?buildRules():buildDesk()));
}
window.addEventListener("hashchange",()=>{toast();render();});
refresh();
