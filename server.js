
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
app.use(express.static("public"));
app.get("/health", (_,res)=>res.json({ok:true,game:"Space Mystery"}));

const rooms = new Map();
const COLORS = ["#c83d4a","#304fce","#19834a","#d64ab5","#e87820","#e5d83d","#343b43","#d9e2f2","#7137b5","#765039","#22c9c2","#35cf43","#6e3348","#e8a8c8","#c2b49d","#657889"];
const SPAWNS = [{x:780,y:490},{x:830,y:490},{x:880,y:490},{x:930,y:490},{x:780,y:540},{x:830,y:540},{x:880,y:540},{x:930,y:540},{x:855,y:590},{x:905,y:590}];
const TASKS = [
 ["admin-card","관리실","카드 인증",620,230],["nav-route","항해실","항로 설정",1240,230],
 ["elec-wires","전기실","전선 연결",780,650],["elec-power","전기실","전력 분배",900,650],
 ["med-scan","의무실","신체 스캔",1260,650],["storage-fuel","창고","엔진 연료",400,650],
 ["cafe-data","식당","데이터 업로드",790,300],["engine-align","엔진실","엔진 정렬",360,930]
];
function code(){return crypto.randomBytes(3).toString("hex").toUpperCase()}
function makeRoom(id, name, settings={}) {
 return {id, name:name||"플레이어", host:null, players:{}, state:"lobby", settings:{impostors:1, speed:1, confirmEjects:true, discussion:45, voting:30, ...settings},
 round:0, tasks:{}, bodies:[], meeting:null, sabotage:null, killCooldown:{}, startedAt:0};
}
function publicRoom(r){
 return {code:r.id,state:r.state,host:r.host,settings:r.settings,players:Object.values(r.players).map(p=>({id:p.id,name:p.name,color:p.color,alive:p.alive,ready:p.ready,x:p.x,y:p.y,vented:p.vented})),
 tasksTotal:Object.values(r.tasks).reduce((n,t)=>n+t.length,0),tasksDone:Object.values(r.tasks).flat().filter(t=>t.done).length,
 meeting:r.meeting?{phase:r.meeting.phase,endsAt:r.meeting.endsAt,reporter:r.meeting.reporter,votes:r.meeting.votes}:null,
 sabotage:r.sabotage?{type:r.sabotage.type,endsAt:r.sabotage.endsAt}:null,bodies:r.bodies.map(b=>({x:b.x,y:b.y}))};
}
function emitRoom(r){io.to(r.id).emit("state",publicRoom(r))}
function sendError(s,msg){s.emit("notice",msg)}
function dist(a,b){return Math.hypot(a.x-b.x,a.y-b.y)}
function alive(r){return Object.values(r.players).filter(p=>p.alive)}
function assignTasks(r,p){r.tasks[p.id]=TASKS.slice(0,5).map(t=>({id:t[0],room:t[1],name:t[2],x:t[3],y:t[4],done:false}))}
function startRound(r){
 const ps=Object.values(r.players); if(ps.length<4)return false;
 r.round++;r.state="playing";r.bodies=[];r.meeting=null;r.sabotage=null;r.tasks={};r.killCooldown={};
 ps.forEach((p,i)=>{p.alive=true;p.vented=false;p.x=SPAWNS[i%SPAWNS.length].x;p.y=SPAWNS[i%SPAWNS.length].y;p.role="crew";p.ready=false;assignTasks(r,p)});
 const shuffled=ps.slice().sort(()=>Math.random()-.5);shuffled.slice(0,Math.min(r.settings.impostors,ps.length-1)).forEach(p=>p.role="impostor");
 r.startedAt=Date.now();return true;
}
function finish(r,winner,reason){r.state="ended";r.winner=winner;r.reason=reason;io.to(r.id).emit("ended",{winner,reason});emitRoom(r)}
function checkWin(r){
 if(r.state!=="playing")return;
 const ps=alive(r), imps=ps.filter(p=>p.role==="impostor"), crew=ps.filter(p=>p.role==="crew");
 if(imps.length===0)return finish(r,"crew","모든 임포스터가 추방되었습니다.");
 if(imps.length>=crew.length)return finish(r,"impostor","임포스터 수가 크루원과 같아졌습니다.");
 const all=Object.values(r.tasks).flat();if(all.length&&all.every(t=>t.done))return finish(r,"crew","모든 임무를 완료했습니다.");
}
function tick(){
 const now=Date.now();
 for(const r of rooms.values()){
  if(r.state==="playing"&&r.sabotage&&now>r.sabotage.endsAt){finish(r,"impostor","중요 시스템을 복구하지 못했습니다.");continue}
  if(r.meeting&&now>r.meeting.endsAt){
   if(r.meeting.phase==="discussion"){r.meeting.phase="voting";r.meeting.endsAt=now+r.settings.voting*1000;io.to(r.id).emit("notice","투표를 시작합니다.")}
   else {const counts={};Object.values(r.meeting.votes).forEach(v=>{if(v&&v!=="skip")counts[v]=(counts[v]||0)+1});
    const sorted=Object.entries(counts).sort((a,b)=>b[1]-a[1]);let ejected=null;
    if(sorted.length&&(!sorted[1]||sorted[0][1]>sorted[1][1])){ejected=r.players[sorted[0][0]];if(ejected)ejected.alive=false}
    io.to(r.id).emit("meetingResult",{ejected:ejected?{name:ejected.name,role:r.settings.confirmEjects?ejected.role:null}:null});
    r.meeting=null;r.bodies=[];emitRoom(r);checkWin(r);
   }
  }
 }
}
setInterval(tick,500);

io.on("connection",socket=>{
 socket.on("createRoom",({name,color,settings},cb={})=>{
  let id=code();while(rooms.has(id))id=code();let r=makeRoom(id,name,settings);rooms.set(id,r);
  join(r,socket,{name,color},cb);
 });
 socket.on("joinRoom",({code:roomCode,name,color},cb={})=>{
  const r=rooms.get(String(roomCode||"").toUpperCase());if(!r)return cb({ok:false,error:"방을 찾을 수 없습니다."});
  if(r.state!=="lobby"||Object.keys(r.players).length>=10)return cb({ok:false,error:"방이 시작되었거나 인원이 가득 찼습니다."});
  join(r,socket,{name,color},cb);
 });
 function join(r,s,{name,color},cb){
  const p={id:s.id,name:String(name||"Crewmate").slice(0,14),color:Math.max(0,Math.min(15,Number(color)||0)),alive:true,ready:false,x:800,y:500,role:null,vented:false};
  r.players[s.id]=p;if(!r.host)r.host=s.id;s.join(r.id);s.data.room=r.id;
  cb({ok:true,code:r.id,id:s.id});emitRoom(r);
 }
 socket.on("startGame",()=>{
  const r=rooms.get(socket.data.room);if(!r||r.host!==socket.id||r.state!=="lobby")return;
  if(!startRound(r)){sendError(socket,"게임을 시작하려면 최소 4명이 필요합니다.");return}
  io.to(r.id).emit("roundStarted",{map:"The Skeld · Space Mystery",round:r.round});emitRoom(r);
  Object.values(r.players).forEach(p=>io.to(p.id).emit("privateRole",{role:p.role,tasks:r.tasks[p.id]||[]}));
 });
 socket.on("move",({x,y})=>{
  const r=rooms.get(socket.data.room),p=r&&r.players[socket.id];if(!p||r.state!=="playing"||r.meeting||!p.alive)return;
  if(!Number.isFinite(x)||!Number.isFinite(y))return;
  p.x=Math.max(40,Math.min(1560,x));p.y=Math.max(40,Math.min(1040,y));
  socket.to(r.id).emit("playerMoved",{id:p.id,x:p.x,y:p.y,vented:p.vented});
 });
 socket.on("completeTask",({taskId})=>{
  const r=rooms.get(socket.data.room),p=r&&r.players[socket.id];if(!p||r.state!=="playing"||p.role!=="crew"||!p.alive)return;
  const t=(r.tasks[p.id]||[]).find(t=>t.id===taskId);if(!t||t.done||dist(p,t)>100)return;
  t.done=true;io.to(r.id).emit("taskProgress",{done:Object.values(r.tasks).flat().filter(t=>t.done).length,total:Object.values(r.tasks).flat().length});
  checkWin(r);
 });
 socket.on("kill",()=>{
  const r=rooms.get(socket.data.room),p=r&&r.players[socket.id];if(!p||r.state!=="playing"||p.role!=="impostor"||!p.alive||r.meeting||p.vented)return;
  if((r.killCooldown[p.id]||0)>Date.now())return sendError(socket,"처치 대기시간이 남았습니다.");
  const target=alive(r).filter(v=>v.role!=="impostor"&&v.id!==p.id&&dist(p,v)<90).sort((a,b)=>dist(p,a)-dist(p,b))[0];
  if(!target)return sendError(socket,"가까운 크루원이 없습니다.");
  target.alive=false;r.bodies.push({x:target.x,y:target.y,victim:target.id});r.killCooldown[p.id]=Date.now()+15000;
  io.to(r.id).emit("bodyAdded",{x:target.x,y:target.y});io.to(target.id).emit("youDied");emitRoom(r);checkWin(r);
 });
 socket.on("report",()=>{
  const r=rooms.get(socket.data.room),p=r&&r.players[socket.id];if(!p||r.state!=="playing"||!p.alive||r.meeting)return;
  const body=r.bodies.find(b=>dist(p,b)<110);if(!body)return sendError(socket,"신고할 시체가 가까이에 없습니다.");
  beginMeeting(r,p,"body");
 });
 socket.on("emergency",()=>{
  const r=rooms.get(socket.data.room),p=r&&r.players[socket.id];if(!p||r.state!=="playing"||!p.alive||r.meeting)return;
  if(Date.now()-(p.lastEmergency||0)<30000)return sendError(socket,"긴급회의 대기시간이 남았습니다.");
  p.lastEmergency=Date.now();beginMeeting(r,p,"emergency");
 });
 function beginMeeting(r,p,kind){
  r.meeting={phase:"discussion",endsAt:Date.now()+r.settings.discussion*1000,reporter:p.name,kind,votes:{}};
  r.bodies=[];io.to(r.id).emit("meetingStarted",{reporter:p.name,kind,phase:"discussion",endsAt:r.meeting.endsAt});emitRoom(r);
 }
 socket.on("vote",({target})=>{
  const r=rooms.get(socket.data.room),p=r&&r.players[socket.id];if(!p||!r.meeting||r.meeting.phase!=="voting"||!p.alive||r.meeting.votes[p.id])return;
  if(target!=="skip"&&!r.players[target])return;
  r.meeting.votes[p.id]=target;io.to(r.id).emit("voteUpdate",{count:Object.keys(r.meeting.votes).length,total:alive(r).length});
  if(Object.keys(r.meeting.votes).length>=alive(r).length)r.meeting.endsAt=Date.now();
 });
 socket.on("sabotage",({type})=>{
  const r=rooms.get(socket.data.room),p=r&&r.players[socket.id];if(!p||r.state!=="playing"||p.role!=="impostor"||r.sabotage)return;
  if(!["lights","oxygen","reactor"].includes(type))return;
  r.sabotage={type,endsAt:Date.now()+45000};io.to(r.id).emit("sabotageStarted",{type,endsAt:r.sabotage.endsAt});emitRoom(r);
 });
 socket.on("fixSabotage",({type})=>{
  const r=rooms.get(socket.data.room),p=r&&r.players[socket.id];if(!p||r.state!=="playing"||!p.alive||!r.sabotage||r.sabotage.type!==type)return;
  r.sabotage=null;io.to(r.id).emit("sabotageFixed",{type});emitRoom(r);
 });
 socket.on("vent",()=>{
  const r=rooms.get(socket.data.room),p=r&&r.players[socket.id];if(!p||r.state!=="playing"||p.role!=="impostor"||!p.alive)return;
  p.vented=!p.vented;socket.emit("ventState",{vented:p.vented});emitRoom(r);
 });
 socket.on("leave",()=>leave(socket));
 socket.on("disconnect",()=>leave(socket));
 function leave(s){
  const id=s.data.room,r=rooms.get(id);if(!r)return;
  delete r.players[s.id];delete r.tasks[s.id];
  if(r.host===s.id)r.host=Object.keys(r.players)[0]||null;
  if(!Object.keys(r.players).length)rooms.delete(id);else {emitRoom(r);checkWin(r)}
  s.data.room=null;
 }
});
const PORT=process.env.PORT||3000;
server.listen(PORT,()=>console.log("Space Mystery running on "+PORT));
