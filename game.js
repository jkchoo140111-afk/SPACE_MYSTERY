const socket=io();const $=id=>document.getElementById(id);
const palette=["#c83d4a","#304fce","#19834a","#d64ab5","#e87820","#e5d83d","#343b43","#d9e2f2","#7137b5","#765039","#22c9c2","#35cf43","#6e3348","#e8a8c8","#c2b49d","#657889"];
let color=0,roomCode=null,myId=null,room=null,role=null,myTasks=[],players={},bodies=[],me={x:820,y:510},keys={},joy={x:0,y:0,active:false},lastMove=0,task=null,meetingOpen=false,dead=false,vented=false;
const canvas=$("world"),ctx=canvas.getContext("2d");
function resize(){canvas.width=innerWidth*devicePixelRatio;canvas.height=innerHeight*devicePixelRatio;ctx.setTransform(devicePixelRatio,0,0,devicePixelRatio,0,0)}addEventListener("resize",resize);resize();
$("colors").innerHTML=palette.map((c,i)=>`<i class="swatch ${i===0?'selected':''}" data-i="${i}" style="background:${c}"></i>`).join("");
$("colors").onclick=e=>{let n=e.target.closest("[data-i]");if(!n)return;color=+n.dataset.i;document.querySelectorAll(".swatch").forEach(x=>x.classList.toggle("selected",+x.dataset.i===color))};
function show(screen){["home","lobby","game"].forEach(id=>$(id).classList.toggle("hidden",id!==screen))}
function name(){return $("name").value.trim()||"Crewmate"}
function msg(t){$("homeMsg").textContent=t}
$("create").onclick=()=>{socket.emit("createRoom",{name:name(),color},res=>{if(!res.ok)return msg(res.error);roomCode=res.code;myId=res.id;enterLobby()})};
$("join").onclick=()=>{socket.emit("joinRoom",{code:$("roomcode").value,name:name(),color},res=>{if(!res.ok)return msg(res.error);roomCode=res.code;myId=res.id;enterLobby()})};
function enterLobby(){show("lobby");$("codeLabel").textContent=roomCode}
$("leave").onclick=()=>{socket.emit("leave");roomCode=null;show("home")};
$("start").onclick=()=>socket.emit("startGame");
socket.on("state",r=>{room=r;if(r.state==="lobby"){show("lobby");$("lobbyInfo").textContent=`${r.players.length}/10명 · 최소 4명`; $("start").disabled=r.host!==myId||r.players.length<4;$("start").textContent=r.host===myId?"게임 시작":"방장이 시작하기를 기다리는 중";$("players").innerHTML=r.players.map(p=>`<div class="player-card"><i class="dot" style="background:${palette[p.color]}"></i><span>${escapeHtml(p.name)}<small>${p.id===r.host?"방장":"플레이어"}</small></span></div>`).join("")}
if(r.state==="playing"){show("game");players={};r.players.forEach(p=>players[p.id]=p);bodies=r.bodies||[];renderTaskList();$("impostorTools").classList.toggle("hidden",role!=="impostor"||dead);if(r.meeting&&!meetingOpen)openMeeting(r.meeting.reporter,r.meeting.phase,r.meeting.endsAt);if(r.sabotage)showSabo(r.sabotage.type);else $("roundStatus").textContent="우주선을 탐험하세요.";updateProgress(r.tasksDone,r.tasksTotal)}
});
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
socket.on("privateRole",d=>{role=d.role;myTasks=d.tasks;dead=false;$("role").textContent="역할: "+(role==="crew"?"크루원":"임포스터");$("impostorTools").classList.toggle("hidden",role!=="impostor");renderTaskList();toast(role==="crew"?"임무를 완료하고 임포스터를 찾아내세요.":"임포스터입니다. 정체를 숨기세요.")});
socket.on("roundStarted",()=>{show("game");toast("게임 시작! 주변을 살펴보세요.")});
socket.on("playerMoved",p=>{if(players[p.id])Object.assign(players[p.id],p)});
socket.on("bodyAdded",b=>{bodies.push(b);toast("긴급 상황! 시체가 발견되었습니다.")});
socket.on("youDied",()=>{dead=true;$("role").textContent="유령 · 관전 중";$("impostorTools").classList.add("hidden");toast("유령이 되었습니다. 임무는 계속 도울 수 있습니다.")});
socket.on("taskProgress",p=>updateProgress(p.done,p.total));
socket.on("notice",toast);
socket.on("meetingStarted",m=>openMeeting(m.reporter,m.phase,m.endsAt));
socket.on("meetingPhase",m=>{if(meetingOpen){$("meetingText").textContent="투표 시간입니다. 가장 의심스러운 플레이어를 선택하세요."; $("voteChoices").innerHTML="";Object.values(players).filter(p=>p.alive&&p.id!==myId).forEach(p=>{let b=document.createElement("button");b.className="vote-btn";b.innerHTML=`<span>${escapeHtml(p.name)}</span><span>투표</span>`;b.onclick=()=>{socket.emit("vote",{target:p.id});b.disabled=true};$("voteChoices").appendChild(b)});let skip=document.createElement("button");skip.textContent="건너뛰기";skip.onclick=()=>socket.emit("vote",{target:"skip"});$("voteChoices").appendChild(skip);let timer=setInterval(()=>{if(!meetingOpen){clearInterval(timer);return}let left=Math.max(0,Math.ceil((m.endsAt-Date.now())/1000));$("meetingTimer").textContent=`남은 시간 ${left}초`;if(left===0)clearInterval(timer)},250)}});
socket.on("voteUpdate",v=>$("voteStatus").textContent=`투표 완료 ${v.count}/${v.total}`);
socket.on("meetingResult",r=>{if(r.ejected)toast(`${r.ejected.name} 추방 · ${r.ejected.role||"역할 비공개"}`);else toast("아무도 추방되지 않았습니다.");closeMeeting()});
socket.on("sabotageStarted",s=>showSabo(s.type));
socket.on("sabotageFixed",()=>{$("roundStatus").textContent="방해 공작이 수리되었습니다.";toast("시스템 복구 완료")});
socket.on("ended",e=>{$("endTitle").textContent=e.winner==="crew"?"크루원 승리!":"임포스터 승리!";$("endText").textContent=e.reason;$("endModal").classList.remove("hidden")});
$("backHome").onclick=()=>{socket.emit("leave");location.reload()};
function toast(t){$("toast").textContent=t}
function updateProgress(a,b){$("progress").style.width=(b?a/b*100:0)+"%"}
function renderTaskList(){$("taskList").innerHTML=role==="impostor"?"가짜 임무 수행<br>크루원인 척 행동하세요.":myTasks.map(t=>(t.done?"✓ ":"□ ")+t.name).join("<br>")}
function openMeeting(reporter,phase,endsAt){meetingOpen=true;$("meetingModal").classList.remove("hidden");$("meetingText").textContent=`${reporter} 플레이어가 회의를 소집했습니다. ${phase==="discussion"?"토론 중":"투표 중"}`;$("voteChoices").innerHTML="";if(phase==="voting"){Object.values(players).filter(p=>p.alive&&p.id!==myId).forEach(p=>{let b=document.createElement("button");b.className="vote-btn";b.innerHTML=`<span>${escapeHtml(p.name)}</span><span>투표</span>`;b.onclick=()=>{socket.emit("vote",{target:p.id});b.disabled=true};$("voteChoices").appendChild(b)});let skip=document.createElement("button");skip.textContent="건너뛰기";skip.onclick=()=>socket.emit("vote",{target:"skip"});$("voteChoices").appendChild(skip)}else $("voteChoices").textContent="서로의 알리바이를 확인하세요.";let timer=setInterval(()=>{if(!meetingOpen){clearInterval(timer);return}let left=Math.max(0,Math.ceil((endsAt-Date.now())/1000));$("meetingTimer").textContent=`남은 시간 ${left}초`;if(left===0)clearInterval(timer)},250)}
function closeMeeting(){meetingOpen=false;$("meetingModal").classList.add("hidden")}
$("report").onclick=()=>socket.emit("report");$("meeting").onclick=()=>socket.emit("emergency");
$("kill").onclick=()=>socket.emit("kill");$("vent").onclick=()=>socket.emit("vent");
$("sabotage").onclick=()=>$("saboModal").classList.remove("hidden");$("closeSabo").onclick=()=>$("saboModal").classList.add("hidden");
document.querySelectorAll("[data-sabo]").forEach(b=>b.onclick=()=>{socket.emit("sabotage",{type:b.dataset.sabo});$("saboModal").classList.add("hidden")});
function showSabo(type){$("roundStatus").textContent=({lights:"정전! 조명을 복구하세요.",oxygen:"산소 공급 장치가 위험합니다!",reactor:"원자로 위기! 양쪽 패널을 수리하세요!"})[type]||"방해 공작 발생";if(role==="crew"){let b=document.createElement("button");b.textContent="시스템 수리";b.onclick=()=>socket.emit("fixSabotage",{type});$("roundStatus").appendChild(b)}}
function nearestTask(){return myTasks.filter(t=>!t.done).map(t=>({...t,d:Math.hypot(t.x-me.x,t.y-me.y)})).sort((a,b)=>a.d-b.d)[0]}
function use(){if(!room||room.state!=="playing"||dead)return;if(vented){socket.emit("vent");return}if(role==="crew"){let t=nearestTask();if(t&&t.d<100){openTask(t);return}}if(role==="impostor")socket.emit("kill")}
$("use").onclick=use;$("closeTask").onclick=()=>{$("taskModal").classList.add("hidden");task=null};
function openTask(t){task=t;$("taskTitle").textContent=t.name;$("taskDescription").textContent=`${t.room} · ${t.name} 임무를 완료하세요.`;let area=$("taskGame");area.innerHTML="";let b=document.createElement("button");b.textContent="임무 완료";b.onclick=()=>{socket.emit("completeTask",{taskId:t.id});t.done=true;renderTaskList();$("taskModal").classList.add("hidden");task=null};area.appendChild(b);$("taskModal").classList.remove("hidden")}
addEventListener("keydown",e=>{keys[e.key.toLowerCase()]=true;if(["arrowup","arrowdown","arrowleft","arrowright"," "].includes(e.key.toLowerCase()))e.preventDefault();if(e.key.toLowerCase()==="e")use();if(e.key.toLowerCase()==="r")socket.emit("report");if(e.key.toLowerCase()==="m")socket.emit("emergency");if(e.key.toLowerCase()==="q"&&role==="impostor")socket.emit("kill")});
addEventListener("keyup",e=>keys[e.key.toLowerCase()]=false);
const joyPad=$("joystick"),joyKnob=joyPad.querySelector("i");
function joyMove(e){let r=joyPad.getBoundingClientRect(),dx=e.clientX-(r.left+r.width/2),dy=e.clientY-(r.top+r.height/2),len=Math.hypot(dx,dy),m=Math.min(40,len);joy.x=len?dx/len*m/40:0;joy.y=len?dy/len*m/40:0;joyKnob.style.transform=`translate(${joy.x*30}px,${joy.y*30}px)`}
joyPad.onpointerdown=e=>{joy.active=true;joyPad.setPointerCapture(e.pointerId);joyMove(e)};joyPad.onpointermove=e=>{if(joy.active)joyMove(e)};joyPad.onpointerup=()=>{joy.active=false;joy.x=joy.y=0;joyKnob.style.transform=""};
function roundRect(x,y,w,h,r,fill,stroke){ctx.beginPath();ctx.roundRect(x,y,w,h,r);if(fill){ctx.fillStyle=fill;ctx.fill()}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=5;ctx.stroke()}}
const rooms=[{x:80,y:80,w:500,h:330,n:"식당"},{x:640,y:80,w:340,h:300,n:"관리실"},{x:1080,y:80,w:430,h:310,n:"항해실"},{x:80,y:510,w:440,h:330,n:"창고"},{x:620,y:470,w:440,h:350,n:"전기실"},{x:1110,y:500,w:400,h:330,n:"의무실"},{x:600,y:870,w:400,h:150,n:"엔진실"}];
function drawShip(){ctx.fillStyle="#17252e";ctx.fillRect(0,0,1600,1100);ctx.strokeStyle="#526b77";ctx.lineWidth=18;ctx.strokeRect(15,15,1570,1070);rooms.forEach((r,i)=>{roundRect(r.x,r.y,r.w,r.h,20,["#4b626a","#435b69","#405765","#4e6268","#3e5965","#4e6674","#40575f"][i],"#9aadb0");ctx.fillStyle="#263d49";ctx.fillRect(r.x+15,r.y+15,r.w-30,35);ctx.fillStyle="#d4e3e9";ctx.font="bold 20px Arial";ctx.fillText(r.n,r.x+30,r.y+40);ctx.strokeStyle="#718992";ctx.lineWidth=2;for(let x=r.x+25;x<r.x+r.w-15;x+=55){ctx.beginPath();ctx.moveTo(x,r.y+65);ctx.lineTo(x,r.y+r.h-20);ctx.stroke()}});ctx.fillStyle="#213b46";[[580,180,60,60],[980,170,100,70],[520,600,100,60],[1060,610,60,70],[800,820,70,50]].forEach(a=>ctx.fillRect(...a));}
function drawCrew(p,isMe){if(!p.alive&&!isMe)return;ctx.save();ctx.translate(p.x,p.y);ctx.fillStyle=palette[p.color]||"#c83d4a";ctx.strokeStyle="#101923";ctx.lineWidth=6;ctx.beginPath();ctx.roundRect(-17,-27,36,48,15);ctx.fill();ctx.stroke();ctx.fillRect(-23,-7,9,24);ctx.beginPath();ctx.ellipse(4,-16,15,9,-.08,0,Math.PI*2);ctx.fillStyle="#b8eaff";ctx.fill();ctx.strokeStyle="#14232e";ctx.stroke();ctx.fillStyle="#ffffff88";ctx.beginPath();ctx.ellipse(8,-19,6,3,0,0,Math.PI*2);ctx.fill();if(isMe){ctx.strokeStyle="#fff";ctx.lineWidth=2;ctx.beginPath();ctx.arc(0,-5,31,0,Math.PI*2);ctx.stroke()}ctx.restore()}
function render(){requestAnimationFrame(render);if($("game").classList.contains("hidden"))return;let w=innerWidth,h=innerHeight,s=Math.min(w/1120,h/760);ctx.clearRect(0,0,w,h);let dx=(keys.d||keys.arrowright?1:0)-(keys.a||keys.arrowleft?1:0)+joy.x,dy=(keys.s||keys.arrowdown?1:0)-(keys.w||keys.arrowup?1:0)+joy.y,len=Math.hypot(dx,dy)||1;dx/=len;dy/=len;let now=Date.now();if(!dead&&!meetingOpen&&room?.state==="playing"&&(Math.abs(dx)+Math.abs(dy)>0)){me.x=Math.max(45,Math.min(1555,me.x+dx*3.3));me.y=Math.max(45,Math.min(1055,me.y+dy*3.3));if(now-lastMove>45){socket.emit("move",{x:me.x,y:me.y});lastMove=now}}
ctx.save();ctx.translate(w/2-me.x*s,h/2-me.y*s);ctx.scale(s,s);drawShip();myTasks.forEach(t=>{if(!t.done){ctx.fillStyle="#f1c75a";ctx.beginPath();ctx.arc(t.x,t.y,13,0,Math.PI*2);ctx.fill();ctx.fillStyle="#26333a";ctx.font="bold 14px Arial";ctx.fillText("!",t.x-4,t.y+5)}});bodies.forEach(b=>{ctx.fillStyle="#a62d3b";ctx.beginPath();ctx.ellipse(b.x,b.y,20,12,0,0,Math.PI*2);ctx.fill();ctx.fillStyle="#f5d8d8";ctx.fillRect(b.x-6,b.y-3,12,6)});Object.values(players).forEach(p=>{if(p.id!==myId)drawCrew(p,false)});drawCrew({x:me.x,y:me.y,color:color,alive:true},true);ctx.restore();
let current=rooms.find(r=>me.x>r.x&&me.x<r.x+r.w&&me.y>r.y&&me.y<r.y+r.h);$("roomName").textContent="위치: "+(current?current.n:"복도")}
render();
