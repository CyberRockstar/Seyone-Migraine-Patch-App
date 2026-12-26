'use strict';
const $=id=>document.getElementById(id);
const probes=[['spreader','Spreader','#08775e'],['sink','Heat sink','#c07633'],['centre','Fixture centre','#639fbd'],['edge','Fixture edge','#9778ad']];
const enabled=new Set(probes.map(p=>p[0]));
const titles={live:'Live monitor',history:'Test history',diagnostics:'Diagnostics'};
const states=['Idle','Checking airflow','Cooling','Cooling down','Fault'];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const val=(n,u='',d=1)=>Number.isFinite(n)?n.toFixed(d)+u:'—';
const clock=t=>new Date(t).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'});
const duration=ms=>Math.floor(ms/60000)+'m '+Math.floor(ms/1000%60)+'s';
function read(key,fallback){try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}}
function save(key,data){try{localStorage.setItem(key,JSON.stringify(data));return true}catch{$('notice').textContent='Browser storage is full or unavailable. Export this session as CSV before closing.';return false}}
let page='live',source='Simulator',mode='Cooling',modeAt=Date.now()-42000,simOnline=true,device=null,characteristic=null,linkEpoch=0;
let samples=[],events=[],faultLog=read('seyone.faults',[]),runs=read('seyone.runs',[]),record=null,chosen=new Set(),formAction=null;
let connection='Offline',buffer='',lastReceive=0;
function eventLog(reason,isFault=false,snapshot=samples.at(-1)){
 const item={t:Date.now(),reason,source,spreader:snapshot?.spreader,sink:snapshot?.sink};
 events.unshift(item);events.length=Math.min(150,events.length);
 if(record)record.events.push({...item});
 if(isFault){faultLog.unshift(item);faultLog=faultLog.slice(0,150);save('seyone.faults',faultLog)}
}
function accept(s){
 const prev=samples.at(-1);samples.push(s);if(samples.length>7200)samples.shift();
 if(record)record.samples.push({...s});
 if(!prev||prev.state!==s.state)eventLog(s.state,s.state==='Fault'&&!s.fault,s);
 if(s.fault&&s.fault!==prev?.fault)eventLog(s.fault,true,s);
 lastReceive=s.t;
}
function sim(t){
 let prev=samples.at(-1),age=(t-modeAt)/1000;
 if(mode==='Checking airflow'&&age>=4){mode='Cooling';modeAt=t}
 if(mode==='Cooling down'&&age>=12){mode='Idle';modeAt=t}
 const active=mode==='Cooling',fan=active||mode==='Checking airflow'||mode==='Cooling down';
 const smooth=(key,target,rate)=>(prev?.[key]??26)+(target-(prev?.[key]??26))*rate+.025*Math.sin(t/1900);
 return {t,state:mode,spreader:smooth('spreader',active?20.5:26,.047),sink:smooth('sink',active?34:26,.039),centre:smooth('centre',active?23:28,.037),edge:smooth('edge',active?24.6:28,.028),request:active?60:0,fan,rpm:fan?Math.round(3150+50*Math.sin(t/1700)):0,vibration:active&&Math.floor(t/12000)%2===0,voltage:active?3.83:3.91,current:active?.94:fan?.17:.04,charging:false,usbInterlock:false,fault:null};
}
function startDemo(){
 source='Simulator';simOnline=true;connection='Simulated';samples=[];events=[];const now=Date.now();mode='Idle';modeAt=now-65000;
 for(let i=60;i>=0;i--){let t=now-i*1000;if(i===47){mode='Checking airflow';modeAt=t}let s=sim(t);samples.push(s);if(i===60||samples.at(-2)?.state!==s.state)events.unshift({t,reason:s.state,source})}lastReceive=now;
}
const row=(a,b)=>'<div class="row"><span>'+esc(a)+'</span><strong>'+esc(b)+'</strong></div>';
function rows(list){return list.map(x=>row(...x)).join('')}
function eventList(items,full=false){return items.length?items.map(e=>'<div class="event"><span class="eventtime">'+esc(full?new Date(e.t).toLocaleString():clock(e.t))+'</span><span>'+esc(e.reason)+'</span>'+(full?'<small class="sub">'+esc(e.source)+' · Spreader '+val(e.spreader,' °C')+' · Sink '+val(e.sink,' °C')+'</small>':'')+'</div>').join(''):'<p class="empty">No events recorded.</p>'}
function navigate(n){page=n;for(let k in titles)$(k).hidden=k!==n;document.querySelectorAll('[data-page]').forEach(b=>{b.classList.toggle('selected',b.dataset.page===n);b.setAttribute('aria-current',b.dataset.page===n?'page':'false')});$('heading').textContent=$('crumb').textContent=titles[n];render()}
function render(){
 const s=samples.at(-1)??{},stale=!lastReceive||Date.now()-lastReceive>5000;
 $('sourceName').textContent=source;
 $('actions').innerHTML=page==='live'?'<button class="primary" id="recordBtn">'+(record?'■  Finish recording':'●  Record test')+'</button>':'';
 if($('recordBtn'))$('recordBtn').onclick=()=>record?finish():recordDialog();
 if(page==='live'){
 $('state').textContent=stale?'Awaiting data':s.state??'Awaiting data';$('cold').textContent=val(s.spreader,' °C');$('request').textContent=val(s.request,'%',0);
 $('fresh').textContent=(stale?'Stale reading · ':'Last sample · ')+(lastReceive?clock(lastReceive):'No sample');$('elapsed').textContent=record?'Recording · '+duration(Date.now()-record.start):'Read-only telemetry';
 const flag=v=>v===true?'On':v===false?'Off':'—';
 $('systems').innerHTML=rows([['Fan command',flag(s.fan)],['Fan feedback',val(s.rpm,' RPM',0)],['Vibration command',flag(s.vibration)],['Battery',val(s.voltage,' V',2)],['Current',val(s.current,' A',2)],['Charging',flag(s.charging)],['USB interlock',flag(s.usbInterlock)]]);
 $('events').innerHTML=eventList(events.slice(0,4));draw();
 }else if(page==='history'){renderHistory()}else{
 $('linkInfo').innerHTML=rows([['Data source',source],['Connection',connection],['Device',device?.name??(source==='Simulator'?'V3 fixture simulator':'—')],['Last sample',lastReceive?clock(lastReceive):'—'],['Telemetry',stale?'Stale':'Receiving']]);
 $('inject').disabled=source!=='Simulator'||!simOnline||mode==='Fault';$('reset').disabled=source!=='Simulator';$('faults').innerHTML=eventList(faultLog.slice(0,30),true);
 }
}
function draw(){
 const canvas=$('chart'),w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
 const dpr=window.devicePixelRatio||1;canvas.width=w*dpr;canvas.height=h*dpr;const c=canvas.getContext('2d');c.scale(dpr,dpr);
 const end=samples.at(-1)?.t??Date.now(),span=Number($('window').value)*1000,start=end-span,data=samples.filter(s=>s.t>=start);
 const keys=probes.filter(([k])=>enabled.has(k));let lo=Infinity,hi=-Infinity;for(const s of data)for(const [k] of keys)if(Number.isFinite(s[k])){lo=Math.min(lo,s[k]);hi=Math.max(hi,s[k])}
 if(!isFinite(lo)){c.fillStyle='#63736c';c.fillText('No visible temperature readings',35,85);return}
 lo=Math.floor((lo-1)/2)*2;hi=Math.ceil((hi+1)/2)*2;const x=t=>36+(t-start)/span*(w-48),y=n=>18+(hi-n)/(hi-lo)*(h-48);
 c.font='11px Segoe UI';for(let i=0;i<=4;i++){let n=lo+(hi-lo)*i/4;c.fillStyle='#667a70';c.fillText(n.toFixed(0)+'°',4,y(n)+4);c.strokeStyle='#e3e9e2';c.beginPath();c.moveTo(36,y(n));c.lineTo(w-12,y(n));c.stroke()}
 for(let i=0;i<=4;i++){c.textAlign=i===4?'right':'left';c.fillText(i===4?'Now':'−'+Math.round(span*(1-i/4)/1000)+' s',x(start+span*i/4),h-6)}c.textAlign='left';
 let lastMark=-200;for(let i=1;i<data.length;i++)if(data[i].state!==data[i-1].state){let px=x(data[i].t);c.setLineDash([3,4]);c.strokeStyle='#97aaa0';c.beginPath();c.moveTo(px,16);c.lineTo(px,h-30);c.stroke();c.setLineDash([]);if(px-lastMark>85){c.fillText(data[i].state,Math.min(px+3,w-90),12);lastMark=px}}
 for(const [k,,color] of keys){c.beginPath();c.strokeStyle=color;c.lineWidth=2.5;let prev=0;for(const s of data){if(!Number.isFinite(s[k])){prev=0;continue}if(!prev||s.t-prev>5000)c.moveTo(x(s.t),y(s[k]));else c.lineTo(x(s.t),y(s[k]));prev=s.t}c.stroke()}
}
function modal(title,fields,button,handler){$('modalTitle').textContent=title;$('fields').innerHTML=fields;$('submit').textContent=button;$('formError').textContent='';formAction=handler;$('dlg').showModal()}
const input=(id,label,value='',req=true)=>'<label>'+esc(label)+'<input id="'+id+'" maxlength="150" '+(req?'required':'')+' value="'+esc(value)+'"></label>';
function recordDialog(){
 if(!samples.length||Date.now()-lastReceive>5000){$('notice').textContent='Connect a source with fresh telemetry before recording.';return}
 modal('Record a bench test',input('rev','Mould revision','Rev A')+input('film','Carrier film','Plain contact film')+input('conditions','Test conditions','','required'),'Start recording',()=>{
 record={id:crypto.randomUUID(),source,start:Date.now(),revision:$('rev').value.trim(),film:$('film').value.trim(),conditions:$('conditions').value.trim(),samples:[],events:[]};
 if(!record.revision||!record.film||!record.conditions){record=null;throw Error('Enter a revision, film and test conditions.')}
 if(source==='Simulator'){mode='Checking airflow';modeAt=Date.now()}eventLog('Recording started');render()});
}
function finish(){if(!record)return;eventLog('Recording finished');record.end=Date.now();runs.unshift(record);record=null;save('seyone.runs',runs);if(source==='Simulator'&&mode!=='Fault'&&simOnline){mode='Cooling down';modeAt=Date.now()}render()}
function metrics(r){let min=Infinity,max=-Infinity,delta=0,n=0,energy=0,intervals=0;for(let i=0;i<r.samples.length;i++){let s=r.samples[i],p=r.samples[i-1];if(Number.isFinite(s.spreader))min=Math.min(min,s.spreader);if(Number.isFinite(s.sink))max=Math.max(max,s.sink);if(Number.isFinite(s.centre)&&Number.isFinite(s.edge)){delta+=Math.abs(s.centre-s.edge);n++}if(p&&s.t-p.t<=5000&&[s.voltage,s.current,p.voltage,p.current].every(Number.isFinite)){energy+=(p.voltage*p.current+s.voltage*s.current)/2*(s.t-p.t)/3600000;intervals++}}
 return [r.revision,r.film,r.conditions,r.source,duration(r.end-r.start),String(r.samples.length),val(min,' °C'),val(max,' °C'),val(n?delta/n:null,' °C'),val(intervals?energy:null,' Wh',4)]}
function renderHistory(){
 $('runs').innerHTML=runs.length?runs.map(r=>'<div class="run"><label><input type="checkbox" data-pick="'+esc(r.id)+'" '+(chosen.has(r.id)?'checked':'')+'> <span>'+esc(r.revision)+' · '+esc(r.film)+'<br><small class="sub">'+esc(new Date(r.start).toLocaleString())+' · '+esc(r.source)+' · '+duration(r.end-r.start)+'</small></span></label><button data-export="'+esc(r.id)+'">Export CSV ↓</button></div>').join(''):'<p class="empty">Record a bench test from Live monitor to save its readings here.</p>';
 $('compare').disabled=chosen.size!==2;
}
function compare(){let pair=runs.filter(r=>chosen.has(r.id));if(pair.length!==2)return;let [a,b]=pair.map(metrics);$('comparison').hidden=false;$('comparison').innerHTML='<h2>Run comparison</h2><div class="scroll"><table><tr><th>Measure</th><th>'+esc(clock(pair[0].start))+'</th><th>'+esc(clock(pair[1].start))+'</th></tr>'+['Mould revision','Film','Test conditions','Source','Duration','Samples','Minimum spreader','Peak heat sink','Mean centre–edge difference','Measured energy'].map((label,i)=>'<tr><td>'+label+'</td><td>'+esc(a[i])+'</td><td>'+esc(b[i])+'</td></tr>').join('')+'</table></div>'}
function csv(r){const keys=['state','spreader','sink','centre','edge','request','fan','rpm','vibration','voltage','current','charging','usbInterlock','fault'];const header=['time','source','mould_revision','carrier_film','conditions','event',...keys];let data=[...r.samples.map(s=>({t:s.t,cols:keys.map(k=>s[k])})),...r.events.map(e=>({t:e.t,event:e.reason,cols:keys.map(()=>null)}))].sort((a,b)=>a.t-b.t);let lines=[header,...data.map(x=>[new Date(x.t).toISOString(),r.source,r.revision,r.film,r.conditions,x.event,...x.cols])];const quote=v=>{let s=String(v??'');if(typeof v==='string'&&/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};const u=URL.createObjectURL(new Blob([lines.map(a=>a.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));let a=document.createElement('a');a.href=u;a.download='patch-test-'+r.start+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
const example={state:'Cooling',spreader:20.8,sink:34.2,centre:23.1,edge:24.5,request:60,fan:true,rpm:3150,vibration:false,voltage:3.83,current:.94,charging:false,usbInterlock:false,fault:null};
function setup(){
 if(record){$('notice').textContent='Finish the current recording before changing data sources.';return}
 let ids=read('seyone.uuids',{});
 modal('Data source','<label>Source<select id="sourceSelect"><option>Simulator</option><option>Bluetooth</option></select></label><div id="bleFields">'+input('service','Firmware service UUID',ids.service??'',false)+input('character','Telemetry characteristic UUID',ids.character??'',false)+'<details><summary>Firmware telemetry format</summary><p>Read-only BLE notifications. Send one UTF-8 JSON object per line, terminated by a newline. Frames may span notifications. Temperature in °C, request in %, voltage in V and current in A. Omit unavailable measurements. The device handles shutdown locally.</p><pre>'+esc(JSON.stringify(example,null,2))+'</pre><p>Supported states: '+states.join(', ')+'.</p></details><p class="sub">Bluetooth requires a compatible browser and a secure context such as localhost. Pair a patch with matching firmware.</p></div>','Apply source',async()=>{
 if($('sourceSelect').value==='Simulator'){endLink();startDemo();render();return}
 let service=$('service').value.trim().toLowerCase(),ch=$('character').value.trim().toLowerCase();
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
 if(!uuid.test(service)||!uuid.test(ch))throw Error('Enter both full 128-bit UUIDs from the firmware.');
 if(!window.isSecureContext||!navigator.bluetooth)throw Error('Open this app on localhost or HTTPS in a browser with Web Bluetooth support.');
 const candidate=await navigator.bluetooth.requestDevice({filters:[{services:[service]}]});
 endLink();source='Bluetooth';samples=[];events=[];lastReceive=0;connection='Connecting';device=candidate;let epoch=linkEpoch;
 try{const server=await candidate.gatt.connect();const svc=await server.getPrimaryService(service);characteristic=await svc.getCharacteristic(ch);
 characteristic.addEventListener('characteristicvaluechanged',receive);candidate.addEventListener('gattserverdisconnected',lost);
 await characteristic.startNotifications();if(epoch!==linkEpoch)throw Error('Connection changed.');connection='Connected';save('seyone.uuids',{service,character:ch});eventLog('Bluetooth connected');render();
 }catch(e){endLink();connection='Disconnected';render();throw e}
 });
 $('sourceSelect').value=source;const toggle=()=>{$('bleFields').hidden=$('sourceSelect').value!=='Bluetooth'};$('sourceSelect').onchange=toggle;toggle();
}
let decoder=new TextDecoder();
function endLink(){linkEpoch++;if(characteristic)characteristic.removeEventListener('characteristicvaluechanged',receive);if(device){device.removeEventListener('gattserverdisconnected',lost);if(device.gatt?.connected)device.gatt.disconnect()}device=null;characteristic=null;buffer='';decoder=new TextDecoder()}
function lost(){eventLog('Bluetooth connection lost',true);endLink();connection='Disconnected';if(record)finish();render()}
function receive(e){let bytes=e.target.value;buffer+=decoder.decode(bytes,{stream:true});let pos;
 while((pos=buffer.indexOf('\n'))!==-1){let line=buffer.slice(0,pos).trim();buffer=buffer.slice(pos+1);if(!line)continue;
 try{const raw=JSON.parse(line);if(!raw||!states.includes(raw.state))throw Error();let s={t:Date.now(),state:raw.state};for(let k of ['spreader','sink','centre','edge','request','rpm','voltage','current'])s[k]=Number.isFinite(raw[k])?raw[k]:null;
 for(let k of ['fan','vibration','charging','usbInterlock'])s[k]=typeof raw[k]==='boolean'?raw[k]:null;s.fault=typeof raw.fault==='string'?raw.fault.slice(0,150):null;accept(s)}catch{$('notice').textContent='A telemetry frame could not be read. Check the firmware format.'}}
 if(buffer.length>65536){buffer='';decoder=new TextDecoder();$('notice').textContent='Telemetry frame too large. Check the newline delimiter.'}
}
function inject(){let why=$('faultType').value;if(source!=='Simulator'||!simOnline)return;
 if(why==='Connection loss'){simOnline=false;connection='Disconnected';eventLog(why,true);if(record)finish()}
 else{mode='Fault';modeAt=Date.now();let s=sim(Date.now());s.fault=why;accept(s)}render()}
function resetSim(){if(source!=='Simulator')return;simOnline=true;connection='Simulated';mode='Idle';modeAt=Date.now();accept(sim(modeAt));eventLog('Simulator reset');render()}
document.querySelectorAll('[data-page],[data-go]').forEach(b=>b.onclick=()=>navigate(b.dataset.page??b.dataset.go));
$('sourceBtn').onclick=$('setup').onclick=setup;$('inject').onclick=inject;$('reset').onclick=resetSim;$('window').onchange=draw;$('compare').onclick=compare;
$('close').onclick=()=>$('dlg').close();$('form').onsubmit=async e=>{e.preventDefault();$('submit').disabled=true;try{await formAction();$('dlg').close()}catch(err){$('formError').textContent=err.message||'Unable to complete this action.'}finally{$('submit').disabled=false}};
$('runs').onclick=e=>{let id=e.target.dataset.export;if(id)csv(runs.find(r=>r.id===id))};
$('runs').onchange=e=>{let id=e.target.dataset.pick;if(!id)return;if(e.target.checked){if(chosen.size===2){e.target.checked=false;$('notice').textContent='Select two runs at a time.';return}chosen.add(id)}else chosen.delete(id);$('comparison').hidden=true;renderHistory()};
$('legend').innerHTML=probes.map(([k,n,c])=>'<button class="key" aria-pressed="true" data-key="'+k+'"><i style="background:'+c+'"></i>'+n+'</button>').join('');
$('legend').onclick=e=>{let b=e.target.closest('[data-key]');if(!b)return;let k=b.dataset.key;if(enabled.has(k))enabled.delete(k);else enabled.add(k);b.setAttribute('aria-pressed',String(enabled.has(k)));draw()};
window.addEventListener('resize',()=>{if(page==='live')draw()});window.addEventListener('beforeunload',e=>{if(record){e.preventDefault();e.returnValue=''}});startDemo();render();
setInterval(()=>{if(source==='Simulator'&&simOnline)accept(sim(Date.now()));if(page!=='history')render()},1000);
