'use strict';
{
// On narrow windows the table stacks; each cell gets its column name as a label.
new MutationObserver(()=>{for(const c of document.querySelectorAll('.stack td:not([data-l])')){let i=0,p=c;while(p=p.previousElementSibling)i+=p.colSpan;c.dataset.l=c.closest('table').rows[0].cells[i]?.textContent||''}}).observe(document.body,{childList:true,subtree:true});

const api=window.vouchers;
const $=i=>document.getElementById(i);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const peso=n=>'₱'+Number(n||0).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
const pad4=n=>String(n).padStart(4,'0'), pad3=n=>String(n).padStart(3,'0');
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
// JV period = month and year of the voucher date, e.g. 2026-12-19 -> "122026"
const per=date=>/^\d{4}-\d{2}/.test(date||'')?date.slice(5,7)+date.slice(0,4):'';
const perOf=r=>r.type==='JV'?(r.period||per(r.date)):'';
const fmt=(t,p,n)=>t==='JV'?p+'-'+pad3(n):pad4(n);
const fmtR=r=>fmt(r.type,perOf(r),r.no);
// Date added, shown in this computer's local time, e.g. "2026-12-19 11:43 PM".
const stamp=iso=>{const d=new Date(iso||'');if(isNaN(d))return'';const h=d.getHours();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')+' '+((h%12)||12)+':'+String(d.getMinutes()).padStart(2,'0')+' '+(h<12?'AM':'PM')};

let rows=[], companies=[], holders=[], start={CV:1}, editing=null, ready=false;
const dirty={rfp:false,chk:false,vno:false};
const LAST_CO='vf-company';

// Every call to the main process returns {ok, value} or {ok:false, code, message}.
async function call(p){const r=await p;if(!r||!r.ok){const e=new Error(r?.message||'Unknown error');e.code=r?.code;throw e}return r.value}
async function reload(){
  [rows,companies,holders,start.CV]=await Promise.all([call(api.list()),call(api.companies()),call(api.holders()),call(api.getStart())]);
  if(editing)editing=rows.find(r=>r.id===editing.id)||null;
  ready=true;
  $('status').textContent='Saved entries: '+rows.length+'.';
  fillCompanySelects();
  fillHolderSelect();
  coMgr.render();hoMgr.render();
  render();
  window.dispatchEvent(new CustomEvent('vouchers:data',{detail:{rows,companies}}));
}

// ---------- companies ----------
const coName=id=>companies.find(c=>c.id===id)?.name||'(removed company)';
const curCo=()=>editing?editing.company:(Number($('co').value)||null);

function fillCompanySelects(){
  const keep=Number($('co').value)||Number(localStorage.getItem(LAST_CO))||null;
  $('co').innerHTML=companies.length
    ?(companies.length>1?'<option value="">Choose a company…</option>':'')+companies.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')
    :'<option value="">No companies yet</option>';
  if(companies.some(c=>c.id===keep))$('co').value=String(keep);
  else if(companies.length===1)$('co').value=String(companies[0].id);
  if(editing)$('co').value=String(editing.company);
  const f=$('fco').value;
  $('fco').innerHTML='<option value="">All companies</option>'+companies.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('');
  if(companies.some(c=>String(c.id)===f))$('fco').value=f;
}

// ---------- people who can hold a voucher ----------
function fillHolderSelect(want){
  const cur=want??$('holdBy').value;
  const names=holders.map(h=>h.name);
  // A name on a saved voucher that is no longer listed still shows while that voucher is edited.
  if(cur&&!names.some(n=>n.toLowerCase()===cur.toLowerCase()))names.push(cur);
  $('holdBy').innerHTML='<option value="">'+(holders.length?'— None —':'— None — (add people with Holders)')+'</option>'+names.map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join('');
  $('holdBy').value=names.find(n=>n.toLowerCase()===String(cur).toLowerCase())||'';
}

// One manager drives both the Companies and the Holders windows.
function listManager(o){
  const m={
    render(){
      $(o.list).innerHTML=o.items().length?o.items().map(c=>`<li data-id="${c.id}"><span class="nm">${esc(c.name)}</span><small>${c.entries} voucher${c.entries===1?'':'s'}</small><button type="button" data-ren="${c.id}">Rename</button>${c.entries?'':`<button type="button" data-rm="${c.id}">Remove</button>`}</li>`).join('')
        :`<li class="none">${esc(o.emptyText)}</li>`;
    },
    open(){$(o.err).textContent='';m.render();$(o.dlg).showModal();$(o.input).focus()},
  };
  $(o.form).addEventListener('submit',async e=>{
    e.preventDefault();
    const name=$(o.input).value.trim();
    if(!name){$(o.err).textContent=o.needName;$(o.input).focus();return}
    try{const id=await call(o.add(name));$(o.input).value='';$(o.err).textContent='';await o.afterAdd?.(id);await reload();o.afterReload?.(id)}
    catch(x){$(o.err).textContent=x.message}
  });
  $(o.list).addEventListener('click',async e=>{
    const b=e.target.closest('button');if(!b)return;
    const li=b.closest('li'), id=Number(li.dataset.id), c=o.items().find(x=>x.id===id);if(!c)return;
    if(b.dataset.ren){
      li.innerHTML=`<input value="${esc(c.name)}" aria-label="New name for ${esc(c.name)}" maxlength="200"><button type="button" data-ok>Save</button><button type="button" data-no>Cancel</button>`;
      const inp=li.querySelector('input');inp.focus();inp.select();
      inp.addEventListener('keydown',k=>{if(k.key==='Enter'){k.preventDefault();li.querySelector('[data-ok]').click()}if(k.key==='Escape'){k.preventDefault();m.render()}});
    }
    if('ok' in b.dataset){
      try{await call(o.rename(id,li.querySelector('input').value));$(o.err).textContent='';await reload()}
      catch(x){$(o.err).textContent=x.message}
    }
    if('no' in b.dataset)m.render();
    if(b.dataset.rm){
      $('cMsg').textContent='Remove '+c.name+'?';
      $('cHint').textContent=o.removeHint;
      $('cYes').textContent='Remove';
      $('cYes').onclick=async()=>{$('cdlg').close();try{await call(o.remove(id));$(o.err).textContent='';await reload()}catch(x){$(o.err).textContent=x.message}};
      $('cdlg').showModal();
    }
  });
  $(o.close).onclick=()=>$(o.dlg).close();
  return m;
}

const coMgr=listManager({
  dlg:'coDlg',form:'coF',input:'coName',err:'coErr',list:'coList',close:'coClose',
  items:()=>companies,add:n=>api.addCompany(n),rename:(i,n)=>api.renameCompany(i,n),remove:i=>api.removeCompany(i),
  needName:'Enter the company name.',emptyText:'No companies yet.',removeHint:'Only companies with no vouchers can be removed.',
  afterAdd:id=>localStorage.setItem(LAST_CO,String(id)),
  afterReload:id=>{if(!editing){$('co').value=String(id);dirty.vno=false;syncType()}},
});
const hoMgr=listManager({
  dlg:'hoDlg',form:'hoF',input:'hoName',err:'hoErr',list:'hoList',close:'hoClose',
  items:()=>holders,add:n=>api.addHolder(n),rename:(i,n)=>api.renameHolder(i,n),remove:i=>api.removeHolder(i),
  needName:'Enter the person’s name.',emptyText:'No one yet. Add the people who can hold a voucher.',removeHint:'Only people who are not on any voucher can be removed. Renaming updates their vouchers too.',
});
$('coBtn').onclick=()=>coMgr.open();
$('hoBtn').onclick=()=>hoMgr.open();
// ---------- numbering (each company has its own series) ----------
const type=()=>$('vt').value;
const curPer=()=>per($('vdate').value)||per(today());
const series=(t,p,c=curCo())=>rows.filter(r=>r.company===c&&r.type===t&&(t==='CV'||perOf(r)===p)).sort((a,b)=>a.no-b.no);
const nextNo=(t,p,c=curCo())=>{const l=series(t,p,c);return l.length?l.at(-1).no+1:(t==='JV'?1:start.CV)};
const gaps=(t,p,c=curCo())=>{const l=series(t,p,c).map(r=>r.no);if(l.length<2)return[];const h=new Set(l),o=[];for(let i=l[0];i<l.at(-1);i++)if(!h.has(i))o.push(i);return o};
const ranges=(a,f)=>{const o=[];for(const n of a){const l=o.at(-1);l&&n===l[1]+1?l[1]=n:o.push([n,n])}return o.map(([a,b])=>a===b?f(a):f(a)+' to '+f(b)).join(', ')};
// adds 1 to the last run of digits, keeping prefix, suffix and leading zeros
const inc=s=>{const m=String(s||'').match(/^(.*?)(\d+)(\D*)$/);if(!m)return'';const d=String(BigInt(m[2])+1n).padStart(m[2].length,'0');return m[1]+d+m[3]};
const lastVal=(f,pred=()=>true)=>[...rows].filter(r=>r.company===curCo()&&pred(r)&&String(r[f]||'').trim()).sort((a,b)=>String(b.created||'').localeCompare(String(a.created||'')))[0]?.[f]||'';
const sugRfp=()=>inc(lastVal('rfp'));
const sugChk=()=>inc(lastVal('check',r=>r.type==='CV'&&/^\d+$/.test(r.check)));
const vbox=t=>$(t==='JV'?'jv':'cv');

// reads the typed voucher number; JV accepts "122026-001" or just "1"
function readNo(t){
  const raw=vbox(t).value.trim();
  if(t==='CV'){return /^\d+$/.test(raw)&&+raw>0?{p:'',n:+raw}:null}
  let m=raw.match(/^(\d{6})-(\d+)$/);if(m&&+m[2]>0)return{p:m[1],n:+m[2]};
  m=raw.match(/^\d+$/);if(m&&+raw>0)return{p:curPer(),n:+raw};
  return null;
}

function syncType(){
  const c=curCo();
  $('co').disabled=!!editing||!companies.length;
  $('coH').textContent=!ready?'':!companies.length?'No companies yet — click Companies at the top to add one.':c?'':'Choose which company this voucher is for.';
  $('save').disabled=!c;
  $('nCo').textContent=c?'for '+coName(c):'Choose a company to see its next numbers';
  if(!c){
    $('nJV').textContent=$('nCV').textContent='—';
    for(const i of['jv','cv']){$(i).value='';$(i).disabled=true;$(i).placeholder=''}
    $('vH').textContent='';$('vR').hidden=true;$('rfpR').hidden=true;$('chkR').hidden=true;$('rfpH').textContent='';$('chkH').textContent='';
    $('vt').disabled=!!editing;
    return;
  }
  const t=editing?editing.type:type(), p=t==='JV'?curPer():'';
  const exp=editing&&perOf(editing)===p?editing.no:nextNo(t,p);
  const on=vbox(t), off=vbox(t==='JV'?'CV':'JV');
  off.value='';off.disabled=true;off.placeholder='Empty for '+t;
  on.disabled=false;on.placeholder=t==='JV'?'MMYYYY-001':'0001';
  if(!dirty.vno)on.value=fmt(t,p,exp);
  const nowVal=fmt(t,p,exp);
  $('vH').textContent=dirty.vno?(editing?'Saved number is '+fmtR(editing)+'.':'Next in the series is '+nowVal+'.')
    :(editing?'You can change this number if needed.':(t==='JV'?'Month and year come from the voucher date; 001 restarts each month. ':'Next in the series. ')+'You can type a different number if needed.');
  $('vR').textContent=editing?'Use saved number':'Use next';
  $('vR').hidden=!dirty.vno||on.value.trim()===nowVal;
  if(!dirty.vno)$('brk').checked=false;

  const chk=$('chk');
  chk.required=true;chk.disabled=false;
  chk.inputMode=t==='CV'?'numeric':'text';
  chk.placeholder=t==='CV'?'Numbers only':'Letters and numbers allowed';
  const sr=sugRfp(), sc=sugChk();
  if(!editing){
    if(!dirty.rfp)$('rfp').value=sr;
    if(!dirty.chk)chk.value=t==='CV'?sc:'';
  }
  $('rfpH').textContent=editing?'Editing a saved entry — change the number if needed.':sr?(dirty.rfp?'Next on record is '+sr+'.':'Filled from this company’s last record. You can change it.'):'No earlier number for this company — type the first one.';
  $('rfpR').hidden=editing||!sr||$('rfp').value===sr;
  $('chkH').textContent=t==='JV'?'Required. Letters, numbers and symbols allowed.'
    :editing?'Numbers only. Change it if needed.':sc?(dirty.chk?'Next check number is '+sc+'.':'Next after this company’s last check number. You can change it.'):'Numbers only. No earlier check number for this company — type the first one.';
  $('chkR').hidden=t==='JV'||editing||!sc||chk.value===sc;
  if(t==='CV'&&!editing&&!dirty.vno)$('vH').textContent=series('CV','').length?'Next after this company’s last check voucher. You can type a different number if needed.':'First check voucher for this company — type your starting number (any number is accepted).';
  $('nJV').textContent=fmt('JV',per(today()),nextNo('JV',per(today())));
  $('nCV').textContent=pad4(nextNo('CV',''));
  $('vt').disabled=!!editing;
}

function allGaps(){
  const out=[];
  for(const co of companies){
    const pre=companies.length>1?co.name+': ':'';
    const mine=rows.filter(r=>r.company===co.id);
    const jp=[...new Set(mine.filter(r=>r.type==='JV').map(perOf))].sort();
    for(const p of jp){const g=gaps('JV',p,co.id);if(g.length)out.push(pre+'JV '+ranges(g,n=>fmt('JV',p,n)))}
    const g=gaps('CV','',co.id);if(g.length)out.push(pre+'CV '+ranges(g,pad4));
  }
  return out;
}
const isLatest=r=>series(r.type,perOf(r),r.company).at(-1)?.id===r.id;

function render(){
  const fc=Number($('fco').value)||null, f=$('flt').value, fs=$('fst').value, q=$('q').value.trim().toLowerCase();
  const pk=r=>{const p=perOf(r);return p.slice(2)+p.slice(0,2)};
  const list=[...rows].sort((a,b)=>coName(a.company).localeCompare(coName(b.company))||(a.type!==b.type?(a.type<b.type?-1:1):(pk(b)!==pk(a)?pk(b).localeCompare(pk(a)):b.no-a.no)))
    .filter(r=>(!fc||r.company===fc)&&(!f||r.type===f)&&(!fs||(fs==='none'?!r.status:r.status===fs))&&(!q||[coName(r.company),r.payee,r.purpose,r.rfp,r.check,r.holdBy,fmtR(r)].join(' ').toLowerCase().includes(q)));
  const scope=rows.filter(r=>!fc||r.company===fc);
  $('sJV').textContent=scope.filter(r=>r.type==='JV').length;
  $('sCV').textContent=scope.filter(r=>r.type==='CV').length;
  $('sAmt').textContent=peso(list.reduce((s,r)=>s+(r.status==='Cancelled'?0:Number(r.amount||0)),0));
  const g=allGaps();
  $('gaps').textContent=g.length?'Missing numbers: '+g.join(' · ')+'. Type a missing number in the voucher box to fill it.':'';
  syncType();
  $('tbl').innerHTML=list.length?`<div class="scroll"><table class="stack"><thead><tr><th>Company</th><th>Voucher</th><th>Status</th><th>Payee</th><th>Particular / purpose</th><th>RFP no.</th><th>Date</th><th>Check no.</th><th style="text-align:end">Amount</th><th>Pickup / deposit</th><th>Hold by</th><th>Date added</th><th></th></tr></thead><tbody>${list.map(r=>`<tr${r.status==='Cancelled'?' class="cx"':''}><td>${esc(coName(r.company))}</td><td><span class="tag ${r.type}">${r.type} ${esc(fmtR(r))}</span></td><td>${r.status?`<span class="st ${esc(r.status)}">${esc(r.status)}</span>`:''}</td><td>${esc(r.payee)}</td><td>${esc(r.purpose)}</td><td class="d">${esc(r.rfp)}</td><td class="d">${esc(r.date)}</td><td>${esc(r.check)}</td><td class="n">${peso(r.amount)}</td><td class="d">${esc(r.pickup)}</td><td>${esc(r.holdBy)}</td><td class="d">${esc(stamp(r.created))}</td><td><div class="rowb"><button data-e="${esc(r.id)}">Edit</button>${isLatest(r)?`<button data-d="${esc(r.id)}">Delete</button>`:''}</div></td></tr>`).join('')}</tbody></table></div>`
    :`<div class="empty">${rows.length?'No entries match.':companies.length?'No vouchers yet.':'Click Companies at the top to add your first company, then enter vouchers for it.'}</div>`;
}

function clearForm(){
  ['payee','purpose','rfp','chk','amt','pickup'].forEach(i=>$(i).value='');
  fillHolderSelect('');
  $('vst').value='';
  $('addedH').textContent='Date added is set when you save.';
  $('vdate').value=today();
  dirty.rfp=dirty.chk=dirty.vno=false;$('brk').checked=false;$('brkRow').hidden=true;
  editing=null;$('ftitle').textContent='New entry';$('save').textContent='Save entry';$('cancel').hidden=true;$('err').textContent='';
  fillCompanySelects();
  syncType();
}

function validate(t){
  const c=curCo();
  if(!c)return['Choose the company.','co'];
  const v={company:c,payee:$('payee').value.trim(),purpose:$('purpose').value.trim(),rfp:$('rfp').value.trim(),date:$('vdate').value,check:$('chk').value.trim(),amount:$('amt').value,pickup:$('pickup').value,holdBy:$('holdBy').value.trim(),status:$('vst').value};
  if(!v.payee)return['Enter the payee.','payee'];
  if(!v.purpose)return['Enter the particular / purpose.','purpose'];
  if(!v.date)return['Pick the voucher date.','vdate'];
  if(!v.check)return['Enter the check number.','chk'];
  if(t==='CV'&&!/^\d+$/.test(v.check))return['A check voucher’s check number must be numbers only.','chk'];
  if(t==='CV'&&rows.some(r=>r.company===c&&r.type==='CV'&&r.check===v.check&&r.id!==editing?.id))return['Check number '+v.check+' is already used on another check voucher for this company.','chk'];
  if(!(Number(v.amount)>0))return['Enter an amount greater than zero.','amt'];
  const fid=t==='JV'?'jv':'cv', x=readNo(t);
  if(!x)return[t==='JV'?'Write the journal voucher as MMYYYY-001, for example '+fmt('JV',curPer(),1)+'.':'Enter the check voucher number as a whole number, like 0012.',fid];
  const p=t==='JV'?curPer():'';
  if(t==='JV'&&x.p!==p)return['The journal voucher month ('+x.p+') must match the voucher date ('+p+'). Change one of them.',fid];
  const label=fmt(t,p,x.n);
  if(series(t,p).some(r=>r.no===x.n&&r.id!==editing?.id))return[t+' '+label+' is already used for this company. Pick another number.',fid];
  const sameSeries=editing&&perOf(editing)===p;
  const expected=sameSeries?editing.no:nextNo(t,p);
  const fillsGap=!sameSeries&&gaps(t,p).includes(x.n);
  const firstOfSeries=!editing&&series(t,p).length===0;
  if(x.n!==expected&&!fillsGap&&!firstOfSeries&&!$('brk').checked){
    $('brkT').textContent=(sameSeries?'Change '+t+' '+fmt(t,p,expected)+' to '+label:'Use '+t+' '+label+' instead of '+fmt(t,p,expected))+'. This breaks the continuous series. Tick to confirm.';
    $('brkRow').hidden=false;
    return[t+' '+label+' is not the next number in the series ('+fmt(t,p,expected)+'). Tick the box to use it anyway.','brk'];
  }
  v.no=x.n;v.period=p;
  v.amount=Math.round(Number(v.amount)*100)/100;
  return[null,null,v];
}

// ---------- entry form ----------
$('f').addEventListener('submit',async e=>{
  e.preventDefault();
  if(!ready)return;
  const t=editing?editing.type:type();
  const [msg,fld,v]=validate(t);
  if(msg){$('err').textContent=msg;$(fld).focus();return}
  $('save').disabled=true;
  const label=t+' '+fmt(t,v.period,v.no);
  try{
    if(editing)await call(api.update(editing.id,{...editing,...v,type:t}));
    else await call(api.add({type:t,...v,created:new Date().toISOString()}));
    clearForm();
    await reload();
  }catch(x){
    $('err').textContent=x.code==='taken'?label+' is already used for this company. Pick another number.':'Could not save: '+x.message;
    await reload().catch(()=>{});
  }finally{syncType()}
});

$('tbl').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.e){
    const r=rows.find(x=>x.id===b.dataset.e);if(!r)return;
    editing=r;
    $('co').value=String(r.company);
    $('vt').value=r.type;
    $('payee').value=r.payee;$('purpose').value=r.purpose;$('rfp').value=r.rfp||'';$('vdate').value=r.date;$('chk').value=r.check||'';$('amt').value=r.amount;
    $('pickup').value=r.pickup||'';fillHolderSelect(r.holdBy||'');$('vst').value=r.status||'';
    $('addedH').textContent='Added '+(stamp(r.created)||'(unknown)')+(r.updated?' · last changed '+stamp(r.updated):'');
    $('ftitle').textContent='Editing '+r.type+' '+fmtR(r);$('save').textContent='Save changes';$('cancel').hidden=false;$('err').textContent='';
    dirty.vno=false;$('brk').checked=false;$('brkRow').hidden=true;
    syncType();$('payee').focus();
  }
  if(b.dataset.d){
    const r=rows.find(x=>x.id===b.dataset.d);if(!r)return;
    $('cMsg').textContent='Delete '+r.type+' '+fmtR(r)+' ('+coName(r.company)+')?';
    $('cHint').textContent='Only the latest voucher in a series can be deleted, so the series stays continuous.';
    $('cYes').textContent='Delete';
    $('cYes').onclick=async()=>{$('cdlg').close();try{await call(api.remove(r.id));if(editing?.id===r.id)clearForm();await reload()}catch(x){$('status').textContent='Could not delete: '+x.message}};
    $('cdlg').showModal();
  }
});
$('cNo').onclick=()=>$('cdlg').close();
$('cancel').onclick=clearForm;
$('co').addEventListener('change',()=>{
  if($('co').value)localStorage.setItem(LAST_CO,$('co').value);
  $('err').textContent='';dirty.vno=dirty.rfp=dirty.chk=false;$('brkRow').hidden=true;syncType();
});
$('rfp').addEventListener('input',()=>{dirty.rfp=true;syncType()});
$('chk').addEventListener('input',()=>{dirty.chk=true;syncType()});
$('rfpR').onclick=()=>{dirty.rfp=false;syncType()};
$('chkR').onclick=()=>{dirty.chk=false;syncType()};
$('vt').addEventListener('change',()=>{$('err').textContent='';dirty.vno=false;dirty.chk=false;$('brkRow').hidden=true;syncType()});
for(const i of['jv','cv'])$(i).addEventListener('input',()=>{dirty.vno=true;$('brkRow').hidden=true;$('err').textContent='';syncType()});
for(const x of['input','change'])$('vdate').addEventListener(x,()=>{$('brkRow').hidden=true;syncType()});
$('vR').onclick=()=>{dirty.vno=false;$('brkRow').hidden=true;$('err').textContent='';syncType()};
$('fco').onchange=render;$('flt').onchange=render;$('fst').onchange=render;$('q').oninput=render;

if($('startBtn'))$('startBtn').onclick=()=>{
  $('stCV').value=start.CV;
  $('stCV').disabled=rows.some(r=>r.type==='CV');
  $('stErr').textContent=$('stCV').disabled?'Check vouchers already exist, so the start is fixed.':'';
  $('dlg').showModal();
};
$('startF').addEventListener('submit',async e=>{
  if(e.submitter?.value!=='save')return;
  e.preventDefault();
  if($('stCV').disabled){$('dlg').close();return}
  const c=parseInt($('stCV').value,10);
  if(!(c>=1)){$('stErr').textContent='Use a whole number of 1 or more.';return}
  try{await call(api.setStart(c));await reload();$('dlg').close()}
  catch(x){$('stErr').textContent='Could not save: '+x.message}
});

// ---------- export and backup ----------
const HEAD=['company','payee','particular/purpose','request for payment no#','journal voucher','check voucher','voucher date','check number','amount','pickup/deposit date','hold by','status','date added'];
function toCSV(){
  // A leading = + - @ would make Excel run the cell as a formula, so those cells get a quote mark first.
  const q=v=>{v=String(v??'');if(/^[=+\-@\t\r]/.test(v))v="'"+v;return /[",\n\r]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v};
  const fc=Number($('fco').value)||null;
  const list=rows.filter(r=>!fc||r.company===fc).sort((a,b)=>coName(a.company).localeCompare(coName(b.company))||(a.date===b.date?(a.type===b.type?a.no-b.no:(a.type<b.type?-1:1)):(a.date<b.date?-1:1)));
  return [HEAD.join(','),...list.map(r=>[coName(r.company),r.payee,r.purpose,r.rfp,r.type==='JV'?fmtR(r):'',r.type==='CV'?fmtR(r):'',r.date,r.check,Number(r.amount).toFixed(2),r.pickup,r.holdBy,r.status,stamp(r.created)].map(q).join(','))].join('\r\n');
}
$('csv').onclick=async()=>{
  try{const p=await call(api.exportCsv(toCSV()));if(p)$('status').textContent='CSV saved to '+p}
  catch(x){$('status').textContent='Could not export: '+x.message}
};
$('bak').onclick=async()=>{
  try{const p=await call(api.backup());if(p)$('status').textContent='Backup saved to '+p}
  catch(x){$('status').textContent='Could not back up: '+x.message}
};
$('showData').onclick=()=>api.showData();

$('vdate').value=today();
render();
call(api.info()).then(i=>{$('dbp').textContent='Data: '+i.dbPath;$('dbp').title=i.dbPath+'\nA copy is also saved each day in the backups folder beside it.'}).catch(()=>{});

// Companies window
// Entry / Dashboard switch
function showView(v){
  const dash=v==='dash';
  $('entryView').hidden=dash;$('dash').hidden=!dash;
  $('tabEntry').setAttribute('aria-pressed',String(!dash));$('tabDash').setAttribute('aria-pressed',String(dash));
  $('nextBox').hidden=dash;
  window.dispatchEvent(new CustomEvent('vouchers:view',{detail:v}));
}
$('tabEntry').onclick=()=>showView('entry');
$('tabDash').onclick=()=>showView('dash');

// ---------- updates ----------
let updHidden=false;
function showUpdate(s){
  if(!s)return;
  $('ver').textContent='Version '+s.current;
  const bar=$('upd'), t=$('updT'), b=$('updBtn'), x=$('updX');
  const show=(text,{button=false,disabled=false,err=false,close=false}={})=>{
    bar.hidden=false;bar.classList.toggle('err',err);t.textContent=text;t.title=text;
    b.hidden=!button;b.disabled=disabled;x.hidden=!close;
  };
  if(s.status==='available'&&!updHidden)show('Version '+s.version+' is available',{button:s.canInstall,close:true});
  else if(s.status==='downloading')show('Downloading version '+s.version+'…',{button:true,disabled:true});
  else if(s.status==='restarting')show('Restarting to finish the update…');
  else if(s.status==='checking')show('Checking for updates…');
  else if(s.status==='none'&&s.checkedManually){show('You have the latest version ('+s.current+')',{close:true});}
  else if(s.status==='error'||s.status==='disabled')show(s.message||'Update problem',{err:true,close:true,button:s.status==='error'&&!!s.version&&s.canInstall});
  else bar.hidden=true;
  if(s.status==='available'&&s.notes)$('updT').title='What’s new:\n'+s.notes;
  if(s.status==='error'&&s.version)b.textContent='Try again';else b.textContent='Update now';
}
api.onUpdate(showUpdate);
api.updateState().then(showUpdate);
$('updX').onclick=()=>{updHidden=true;$('upd').hidden=true};
$('chkUpd').onclick=()=>{updHidden=false;api.checkUpdate()};
$('updBtn').onclick=()=>{
  const typing=editing||['payee','purpose','amt'].some(i=>$(i).value.trim());
  if(!typing){api.installUpdate();return}
  $('cMsg').textContent='Update and restart now?';
  $('cHint').textContent=editing?'The changes you are making to '+editing.type+' '+fmtR(editing)+' have not been saved and will be lost.':'The voucher you are typing has not been saved and will be lost.';
  $('cYes').textContent='Update now';
  $('cYes').onclick=()=>{$('cdlg').close();api.installUpdate()};
  $('cdlg').showModal();
};

// Long hints are cut to one line; the full text shows on hover.
new MutationObserver(()=>{for(const i of['vH','rfpH','chkH'])$(i).parentElement.title=$(i).textContent}).observe($('f'),{childList:true,subtree:true,characterData:true});

reload().then(()=>{if(!companies.length)$('coBtn').click()}).catch(x=>{$('status').textContent='Could not load entries: '+x.message});
}
