'use strict';
// Dashboard: summary tiles and four charts, drawn as SVG from the same vouchers as the register.
// Every chart has a Table button showing the same numbers, and hover/focus tooltips.
{
const $=i=>document.getElementById(i);
const NS='http://www.w3.org/2000/svg';
const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const STATUS_ORDER=[['Filed','Filed'],['Hold','Hold'],['Cancelled','Cancelled'],['','No status']];

let rows=[], companies=[], visible=false;
const peso=n=>'₱'+Number(n||0).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2});
const compact=n=>{const a=Math.abs(n);return '₱'+(a>=1e6?(n/1e6).toFixed(a>=1e7?0:1).replace(/\.0$/,'')+'M':a>=1e3?(n/1e3).toFixed(a>=1e4?0:1).replace(/\.0$/,'')+'K':String(Math.round(n)))};
const count=n=>Number(n).toLocaleString('en-PH');
const plural=(n,w)=>count(n)+' '+w+(n===1?'':'s');
const coName=id=>companies.find(c=>c.id===id)?.name||'(removed company)';
const live=r=>r.status!=='Cancelled';
const sum=l=>l.reduce((s,r)=>s+Number(r.amount||0),0);

function el(tag,attrs,parent,text){
  const e=document.createElementNS(NS,tag);
  for(const k in attrs)e.setAttribute(k,attrs[k]);
  if(text!=null)e.textContent=text;
  parent?.appendChild(e);return e;
}
// Bars: 4px rounded data-end, square at the baseline.
const topRound=(x,y,w,h,r)=>{r=Math.min(r,h,w/2);return `M${x},${y+h}V${y+r}Q${x},${y} ${x+r},${y}H${x+w-r}Q${x+w},${y} ${x+w},${y+r}V${y+h}Z`};
const rightRound=(x,y,w,h,r)=>{r=Math.min(r,w,h/2);return `M${x},${y}H${x+w-r}Q${x+w},${y} ${x+w},${y+r}V${y+h-r}Q${x+w},${y+h} ${x+w-r},${y+h}H${x}Z`};
function niceMax(v){
  if(!(v>0))return 4;
  const raw=v/4, mag=10**Math.floor(Math.log10(raw));
  const step=[1,2,2.5,5,10].map(s=>s*mag).find(s=>s>=raw);
  return step*4;
}

// ---------- filters & period ----------
const ym=d=>d.slice(0,7);
const nowYm=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')};
const addMonths=(k,n)=>{let [y,m]=k.split('-').map(Number);m+=n;y+=Math.floor((m-1)/12);m=((m-1)%12+12)%12+1;return y+'-'+String(m).padStart(2,'0')};
function period(){
  const p=$('dPer').value, cur=nowYm(), y=+cur.slice(0,4);
  if(p==='ytd')return{from:y+'-01',to:cur,label:'this year'};
  if(p==='last')return{from:(y-1)+'-01',to:(y-1)+'-12',label:'last year'};
  if(p==='all'){
    const ks=rows.map(r=>ym(r.date)).sort();
    return{from:ks[0]||cur,to:ks.length&&ks.at(-1)>cur?ks.at(-1):cur,label:'all time'};
  }
  return{from:addMonths(cur,-11),to:cur,label:'the last 12 months'};
}
function months(from,to){const o=[];for(let k=from;k<=to&&o.length<600;k=addMonths(k,1))o.push(k);return o}
function scope(){
  const co=Number($('dCo').value)||null, p=period();
  return{p,co,list:rows.filter(r=>(!co||r.company===co)&&ym(r.date)>=p.from&&ym(r.date)<=p.to)};
}

// ---------- tooltip ----------
const tip=$('dTip');
function showTip(target,title,lines){
  tip.replaceChildren();
  const b=document.createElement('b');b.textContent=title;tip.appendChild(b);
  for(const [name,val,color] of lines){
    const d=document.createElement('div'),a=document.createElement('span'),v=document.createElement('span');
    if(color){const i=document.createElement('i');i.style.background=color;a.appendChild(i)}
    a.appendChild(document.createTextNode(name));v.textContent=val;d.append(a,v);tip.appendChild(d);
  }
  tip.hidden=false;
  const host=$('dash').getBoundingClientRect(), r=target.getBoundingClientRect(), t=tip.getBoundingClientRect();
  let x=r.left-host.left+r.width/2-t.width/2+$('dash').scrollLeft, y=r.top-host.top-t.height-8+$('dash').scrollTop;
  x=Math.max(4,Math.min(x,host.width-t.width-4));
  if(r.top-t.height-8<host.top)y=r.bottom-host.top+8+$('dash').scrollTop;
  tip.style.left=x+'px';tip.style.top=y+'px';
}
const hideTip=()=>{tip.hidden=true};
function hoverable(node,label,title,lines){
  node.setAttribute('tabindex','0');node.setAttribute('role','img');node.setAttribute('aria-label',label);
  const on=()=>showTip(node,title,lines);
  node.addEventListener('pointerenter',on);node.addEventListener('focus',on);
  node.addEventListener('pointerleave',hideTip);node.addEventListener('blur',hideTip);
}

// ---------- charts ----------
// Stacked columns: JV (slot 1) at the base, CV (slot 2) on top, 2px surface gap between.
function drawMonths(box,data){
  const W=box.clientWidth, H=Math.max(box.clientHeight-4,160);
  const m={l:58,r:10,t:18,b:22}, pw=W-m.l-m.r, ph=H-m.t-m.b;
  const svg=el('svg',{width:W,height:H,role:'group','aria-label':'Amount by month, journal and check vouchers'},box);
  const max=niceMax(Math.max(0,...data.map(d=>d.JV+d.CV)));
  for(let i=0;i<=4;i++){
    const y=m.t+ph-ph*i/4;
    el('line',{x1:m.l,x2:W-m.r,y1:y,y2:y,stroke:i?'var(--grid)':'var(--axis)','stroke-width':1},svg);
    el('text',{x:m.l-6,y:y+4,'text-anchor':'end',class:'ax'},svg,compact(max*i/4));
  }
  const band=pw/data.length, bw=Math.max(2,Math.min(24,band*0.62)), base=m.t+ph;
  const every=Math.ceil(data.length/Math.max(1,Math.floor(pw/46)));
  let best=-1;data.forEach((d,i)=>{if(d.JV+d.CV>0&&(best<0||d.JV+d.CV>data[best].JV+data[best].CV))best=i});
  data.forEach((d,i)=>{
    const x=m.l+i*band+(band-bw)/2;
    const hJ=d.JV/max*ph, hC=d.CV/max*ph;
    if(hJ>0)el('path',{d:hC>0?`M${x},${base}V${base-hJ}H${x+bw}V${base}Z`:topRound(x,base-hJ,bw,hJ,4),fill:'var(--s1)'},svg);
    if(hC>0){const gap=hJ>0?2:0, h=Math.max(hC-gap,1);el('path',{d:topRound(x,base-hJ-gap-h,bw,h,4),fill:'var(--s2)'},svg)}
    if(i%every===0||i===data.length-1&&data.length<=every){
      const [y,mo]=d.key.split('-');
      el('text',{x:x+bw/2,y:H-6,'text-anchor':'middle',class:'ax'},svg,MONTHS[mo-1]+(mo==='01'||i===0?" '"+y.slice(2):''));
    }
    if(i===best)el('text',{x:x+bw/2,y:base-hJ-hC-5,'text-anchor':'middle',class:'vl'},svg,compact(d.JV+d.CV));
    const hit=el('rect',{x:m.l+i*band,y:m.t,width:band,height:ph,class:'hit'},svg);
    const [y,mo]=d.key.split('-'), name=MONTHS[mo-1]+' '+y;
    hoverable(hit,`${name}: journal ${peso(d.JV)}, check ${peso(d.CV)}, total ${peso(d.JV+d.CV)}`,name,
      [['Journal vouchers',peso(d.JV),'var(--s1)'],['Check vouchers',peso(d.CV),'var(--s2)'],['Total',peso(d.JV+d.CV)]]);
  });
}

// Horizontal bars, one series (slot 1), value at the tip.
function drawBars(box,items,fmt,ariaName){
  if(!items.length){box.innerHTML='<div class="nodata">Nothing to show for this selection.</div>';return}
  const W=box.clientWidth, rowH=30, H=items.length*rowH+6;
  const labelW=Math.min(Math.max(90,W*0.32),190), valW=92, x0=labelW+8, pw=Math.max(20,W-x0-valW);
  const svg=el('svg',{width:W,height:H,role:'group','aria-label':ariaName},box);
  const max=Math.max(...items.map(d=>d.value))||1;
  el('line',{x1:x0,x2:x0,y1:2,y2:H-2,stroke:'var(--axis)','stroke-width':1},svg);
  const maxChars=Math.floor(labelW/6.6);
  items.forEach((d,i)=>{
    const y=i*rowH+4, w=d.value/max*pw, bh=14, by=y+(rowH-bh)/2-2;
    const name=d.label.length>maxChars?d.label.slice(0,maxChars-1)+'…':d.label;
    el('text',{x:labelW,y:by+bh-2,'text-anchor':'end',class:'lb'},svg,name);
    if(w>0)el('path',{d:rightRound(x0,by,Math.max(w,2),bh,4),fill:'var(--s1)'},svg);
    el('text',{x:x0+Math.max(w,0)+6,y:by+bh-2,class:'vl'},svg,fmt(d.value));
    const hit=el('rect',{x:0,y:i*rowH+2,width:W,height:rowH,class:'hit'},svg);
    hoverable(hit,d.label+': '+d.tip.map(t=>t[0]+' '+t[1]).join(', '),d.label,d.tip);
  });
}

function drawTable(box,head,body,alignRight){
  const t=document.createElement('table');
  const tr=t.createTHead().insertRow();
  head.forEach((h,i)=>{const th=document.createElement('th');th.textContent=h;if(alignRight.includes(i))th.style.textAlign='end';tr.appendChild(th)});
  const tb=t.createTBody();
  for(const r of body){const row=tb.insertRow();r.forEach((v,i)=>{const c=row.insertCell();c.textContent=v;if(alignRight.includes(i))c.className='n'})}
  box.replaceChildren(t);
}

// ---------- assemble ----------
function render(){
  if(!visible)return;
  hideTip();
  const {p,co,list}=scope();
  const keep=$('dCo').value;
  $('dCo').innerHTML='<option value="">All companies</option>'+companies.map(c=>`<option value="${c.id}"></option>`).join('');
  [...$('dCo').options].slice(1).forEach((o,i)=>{o.textContent=companies[i].name});
  $('dCo').value=companies.some(c=>String(c.id)===keep)?keep:'';
  $('dNote').textContent=`${plural(list.length,'voucher')} in ${p.label}`;

  // tiles
  const L=list.filter(live), jv=L.filter(r=>r.type==='JV'), cv=L.filter(r=>r.type==='CV');
  const hold=list.filter(r=>r.status==='Hold'), canc=list.filter(r=>r.status==='Cancelled');
  const waiting=L.filter(r=>!r.pickup);
  const tiles=[
    ['Total amount',peso(sum(L)),plural(L.length,'voucher')+' · cancelled not counted'],
    ['Journal vouchers',count(jv.length),peso(sum(jv))],
    ['Check vouchers',count(cv.length),peso(sum(cv))],
    ['On hold',count(hold.length),peso(sum(hold))],
    ['No pickup / deposit date yet',count(waiting.length),peso(sum(waiting))],
    ['Cancelled',count(canc.length),peso(sum(canc))],
  ];
  $('dTiles').replaceChildren(...tiles.map(([l,v,s])=>{const d=document.createElement('div');d.className='tile';
    for(const [c,t] of [['l',l],['v',v],['s',s]]){const x=document.createElement('span');x.className=c;x.textContent=t;d.appendChild(x)}return d}));

  for(const card of document.querySelectorAll('#dash .card')){
    const box=card.querySelector('.cb'), table=card.querySelector('.tt').getAttribute('aria-pressed')==='true';
    box.replaceChildren();
    const kind=card.dataset.chart;
    if(kind==='month'){
      const data=months(p.from,p.to).map(k=>({key:k,JV:0,CV:0}));
      const idx=new Map(data.map((d,i)=>[d.key,i]));
      for(const r of L){const i=idx.get(ym(r.date));if(i!=null)data[i][r.type]+=Number(r.amount||0)}
      if(table)drawTable(box,['Month','Journal vouchers','Check vouchers','Total'],data.map(d=>{const [y,m]=d.key.split('-');return[MONTHS[m-1]+' '+y,peso(d.JV),peso(d.CV),peso(d.JV+d.CV)]}),[1,2,3]);
      else drawMonths(box,data);
    }
    if(kind==='who'){
      // All companies → compare companies; one company (or only one exists) → its top payees.
      const byCompany=!co&&companies.length>1;
      $('whoT').textContent=byCompany?'Amount by company':'Top payees by amount';
      $('whoH').textContent=byCompany?'Cancelled not counted':'Top 10 · cancelled not counted';
      const g=new Map();
      for(const r of L){const k=byCompany?coName(r.company):r.payee.trim();const e=g.get(k.toLowerCase())||{label:k,value:0,n:0};e.value+=Number(r.amount||0);e.n++;g.set(k.toLowerCase(),e)}
      let items=[...g.values()].sort((a,b)=>b.value-a.value);
      if(!byCompany)items=items.slice(0,10);
      items.forEach(d=>d.tip=[['Amount',peso(d.value)],['Vouchers',count(d.n)]]);
      if(table)drawTable(box,[byCompany?'Company':'Payee','Vouchers','Amount'],items.map(d=>[d.label,count(d.n),peso(d.value)]),[1,2]);
      else drawBars(box,items,compact,byCompany?'Amount by company':'Top payees by amount');
    }
    if(kind==='status'){
      const items=STATUS_ORDER.map(([k,label])=>{const s=list.filter(r=>(r.status||'')===k);return{label,value:s.length,amount:sum(s)}});
      items.forEach(d=>d.tip=[['Vouchers',count(d.value)],['Amount',peso(d.amount)]]);
      if(table)drawTable(box,['Status','Vouchers','Amount'],items.map(d=>[d.label,count(d.value),peso(d.amount)]),[1,2]);
      else drawBars(box,list.length?items:[],count,'Vouchers by status');
    }
    if(kind==='holders'){
      const g=new Map();
      for(const r of hold){const k=(r.holdBy||'').trim()||'Not assigned';const e=g.get(k.toLowerCase())||{label:k,value:0,amount:0};e.value++;e.amount+=Number(r.amount||0);g.set(k.toLowerCase(),e)}
      const items=[...g.values()].sort((a,b)=>b.value-a.value||b.amount-a.amount);
      items.forEach(d=>d.tip=[['Vouchers on hold',count(d.value)],['Amount',peso(d.amount)]]);
      if(table)drawTable(box,['Person','Vouchers on hold','Amount'],items.map(d=>[d.label,count(d.value),peso(d.amount)]),[1,2]);
      else if(!items.length)box.innerHTML='<div class="nodata">No vouchers on hold for this selection.</div>';
      else drawBars(box,items,count,'Vouchers on hold by person');
    }
  }
}

for(const b of document.querySelectorAll('#dash .tt'))b.addEventListener('click',()=>{b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true'));b.textContent=b.getAttribute('aria-pressed')==='true'?'Chart':'Table';render()});
$('dCo').addEventListener('change',render);
$('dPer').addEventListener('change',render);
window.addEventListener('vouchers:data',e=>{rows=e.detail.rows;companies=e.detail.companies;render()});
window.addEventListener('vouchers:view',e=>{visible=e.detail==='dash';if(visible)requestAnimationFrame(render);else hideTip()});
let rt=0;new ResizeObserver(()=>{cancelAnimationFrame(rt);rt=requestAnimationFrame(render)}).observe($('dash'));
$('dash').addEventListener('scroll',hideTip,true);
}
