import crypto from "node:crypto";
import { db } from "./firebase.js";
import { createNotification, nowUtc, operationKey, utcDay } from "./model.js";

export const ITEMS = [
  { id:"chick", name:"كتكوت", multiplier:45, weight:10, category:"meat" },
  { id:"tomato", name:"طماطم", multiplier:5, weight:90, category:"vegetable" },
  { id:"cow", name:"بقرة", multiplier:15, weight:30, category:"meat" },
  { id:"pepper", name:"فلفل", multiplier:5, weight:90, category:"vegetable" },
  { id:"fish", name:"سمكة", multiplier:25, weight:18, category:"meat" },
  { id:"carrot", name:"جزر", multiplier:5, weight:90, category:"vegetable" },
  { id:"shrimp", name:"جمبري", multiplier:10, weight:45, category:"meat" },
  { id:"corn", name:"ذرة", multiplier:5, weight:90, category:"vegetable" }
];
export const SPECIALS = {
  pizza:{ id:"pizza", name:"البيتزا", category:"meat", description:"فئة اللحوم" },
  salad:{ id:"salad", name:"السلطة", category:"vegetable", description:"فئة الخضار" }
};
export const BET_MS=13_000, SHOW_MS=5_000, RESULT_MS=5_000, CYCLE_MS=BET_MS+SHOW_MS+RESULT_MS;
const MAX_BET_ITEMS=6;
const VALID_CHIPS=new Set([500,3000,30000,100000,200000,300000]);

export function buildSpecialPlan(baseRound, randomIntFn = crypto.randomInt) {
  const early=randomIntFn(3,13);
  const late=randomIntFn(16,43);
  const pizzaFirst=randomIntFn(0,2)===0;
  return {
    baseRound,
    pizzaTarget:baseRound+(pizzaFirst?early:late),
    saladTarget:baseRound+(pizzaFirst?late:early),
    used:{pizza:false,salad:false}
  };
}

function cleanAutoTemplate(template={}) {
  const clean={};
  for (const item of ITEMS) {
    const amount=Math.max(0,Math.floor(Number(template?.[item.id]||0)));
    if (!amount) continue;
    if ((!VALID_CHIPS.has(amount) && amount%500!==0) || !Number.isSafeInteger(amount)) {
      throw Object.assign(new Error("قيمة الرهان التلقائي غير صحيحة"),{status:400,code:"INVALID_AUTO_BET"});
    }
    clean[item.id]=amount;
  }
  const entries=Object.entries(clean);
  if (!entries.length || entries.length>MAX_BET_ITEMS) throw Object.assign(new Error("اختر من عنصر إلى ستة عناصر"),{status:400,code:"INVALID_AUTO_BET"});
  return clean;
}

function roundRecord(number, startsAt) {
  const id=`${number}-${startsAt}`;
  return { id, number, startsAt, bettingClosesAt:startsAt+BET_MS, revealAt:startsAt+BET_MS+SHOW_MS, endsAt:startsAt+CYCLE_MS, status:"betting", winnerId:"", visualSeed:crypto.randomInt(1,2_147_483_647), createdAt:nowUtc() };
}
function randomWeighted() {
  const total=ITEMS.reduce((s,i)=>s+i.weight,0); let roll=crypto.randomInt(total);
  for (const item of ITEMS) { roll-=item.weight; if (roll<0) return item.id; }
  return ITEMS.at(-1).id;
}
export function calculateResult(items, winnerId) {
  let totalStake=0, winningStake=0, payout=0;
  for (const item of ITEMS) {
    const amount=Math.max(0,Number(items?.[item.id]||0)); totalStake+=amount;
    if (SPECIALS[winnerId]) {
      if (item.category===SPECIALS[winnerId].category) { winningStake+=amount; payout+=amount*item.multiplier; }
    } else if (item.id===winnerId) { winningStake+=amount; payout+=amount*item.multiplier; }
  }
  return {totalStake,winningStake,payout,status:payout>0?"win":"loss"};
}

export class GameEngine {
  constructor(io) { this.io=io; this.timer=null; this.busy=false; this.lastAutoRound=""; this.owner=`${process.pid}:${crypto.randomUUID()}`; }
  async start() { await this.ensureCurrentRound(); this.timer=setInterval(()=>this.tick().catch(console.error),500); await this.tick(); }
  stop() { clearInterval(this.timer); }
  async ensureCurrentRound() {
    const ref=db.ref("game/current");
    const initial=roundRecord(761895,Date.now()+1000);
    await ref.transaction(current=>current||initial,undefined,false);
    const current=(await ref.get()).val();
    await db.ref(`game/rounds/${current.id}/meta`).transaction(v=>v||current,undefined,false);
    return current;
  }
  async acquireLease() {
    const now=Date.now(), owner=this.owner;
    const result=await db.ref("game/schedulerLease").transaction(current=>{
      if (current?.expiresAt>now && current?.owner!==owner) return;
      return {owner,expiresAt:now+4000};
    },undefined,false);
    return result.committed;
  }
  async specialOutcome(round) {
    const day=utcDay(round.startsAt);
    const ref=db.ref(`game/specialPlans/${day}`);
    await ref.transaction(v=>v||buildSpecialPlan(round.number),undefined,false);
    const [planSnap,lastSnap]=await Promise.all([ref.get(),db.ref("game/specialLastRound").get()]);
    const plan=planSnap.val();
    const canUseSpecial=round.number>Number(lastSnap.val()||0)+1;
    const due=canUseSpecial?["pizza","salad"].filter(id=>!plan.used?.[id]&&round.number>=Number(plan[`${id}Target`])):[];
    if (!due.length) return randomWeighted();
    let picked=due[0];
    if (due.length>1) {
      const pizzaDue=Number(plan.pizzaTarget),saladDue=Number(plan.saladTarget);
      picked=pizzaDue===saladDue?due[crypto.randomInt(0,due.length)]:(pizzaDue<saladDue?"pizza":"salad");
    }
    await db.ref().update({[`game/specialPlans/${day}/used/${picked}`]:true,"game/specialLastRound":round.number});
    return picked;
  }
  async tick() {
    if (this.busy) return; this.busy=true;
    try {
      if (!await this.acquireLease()) return;
      let current=await this.ensureCurrentRound(); const now=Date.now();
      if (current.status==="betting" && now>=current.bettingClosesAt) {
        const winnerId=await this.specialOutcome(current);
        const result=await db.ref("game/current").transaction(value=>{
          if (!value || value.id!==current.id || value.status!=="betting") return;
          return {...value,status:"show",winnerId,closedAt:nowUtc()};
        },undefined,false);
        if (result.committed) {
          current=result.snapshot.val();
          await db.ref(`game/rounds/${current.id}/meta`).set(current);
          this.io.emit("round:update",{round:current,serverTime:Date.now()});
        }
      }
      if (current.status==="show" && now>=current.revealAt) {
        const result=await db.ref("game/current").transaction(value=>{
          if (!value || value.id!==current.id || value.status!=="show") return;
          return {...value,status:"result",resultAt:nowUtc()};
        },undefined,false);
        if (result.committed) {
          current=result.snapshot.val();
          await db.ref(`game/rounds/${current.id}/meta`).set(current);
          await this.settleRound(current);
          this.io.emit("round:result",{round:current,serverTime:Date.now()});
        }
      }
      if (now>=current.endsAt) {
        const cycles=Math.max(1,Math.floor((now-current.endsAt)/CYCLE_MS)+1);
        const next=roundRecord(current.number+cycles,current.endsAt+(cycles-1)*CYCLE_MS);
        const result=await db.ref("game/current").transaction(value=>value?.id===current.id?next:undefined,undefined,false);
        if (result.committed) {
          current=result.snapshot.val();
          await db.ref(`game/rounds/${current.id}/meta`).set(current);
          this.io.emit("round:update",{round:current,serverTime:Date.now()});
          await this.applyAutoBets(current);
        }
      } else if (current.status==="betting" && this.lastAutoRound!==current.id) {
        this.lastAutoRound=current.id; await this.applyAutoBets(current);
      }
    } finally { this.busy=false; }
  }
  async placeBet(uid,{roundId,itemId,amount,operationId,auto=false}) {
    amount=Number(amount); operationId=operationKey(operationId);
    if (!ITEMS.some(i=>i.id===itemId) || !VALID_CHIPS.has(amount) || !operationId) throw Object.assign(new Error("بيانات الرهان غير صحيحة"),{status:400,code:"INVALID_BET"});
    let failure=""; const timestamp=Date.now();
    const transaction=await db.ref().transaction(root=>{
      root=root||{}; root.game=root.game||{}; root.users=root.users||{}; root.operations=root.operations||{}; root.daily=root.daily||{};
      const current=root.game.current;
      if (!current || current.id!==roundId || current.status!=="betting" || timestamp>=current.bettingClosesAt) { failure="BETTING_CLOSED"; return; }
      const user=root.users[uid]; if (!user?.profile?.publicId) {failure="ACCOUNT_INCOMPLETE";return;}
      const opPath=root.operations[uid]||(root.operations[uid]={});
      if (opPath[operationId]) return root;
      const balance=Number(user.wallet?.balance||0); if (balance<amount) {failure="INSUFFICIENT_BALANCE";return;}
      root.game.rounds=root.game.rounds||{}; const round=root.game.rounds[roundId]||(root.game.rounds[roundId]={meta:current,bets:{}}); round.bets=round.bets||{};
      const bet=round.bets[uid]||(round.bets[uid]={items:{},total:0,placedAt:timestamp}); bet.items=bet.items||{};
      const selected=new Set(Object.entries(bet.items).filter(([,v])=>Number(v)>0).map(([k])=>k));
      if (!selected.has(itemId) && selected.size>=MAX_BET_ITEMS) {failure="BET_ITEM_LIMIT";return;}
      bet.items[itemId]=Number(bet.items[itemId]||0)+amount; bet.total=Number(bet.total||0)+amount; bet.updatedAt=timestamp;
      user.wallet=user.wallet||{}; user.wallet.balance=balance-amount; user.updatedAt=timestamp;
      user.profile.stats=user.profile.stats||{}; user.profile.stats.totalStake=Number(user.profile.stats.totalStake||0)+amount;
      const day=utcDay(current.startsAt); root.daily[day]=root.daily[day]||{}; root.daily[day].ranking=root.daily[day].ranking||{};
      const rank=root.daily[day].ranking[uid]||(root.daily[day].ranking[uid]={stakes:0,name:user.profile.name,avatar:user.profile.avatar,publicId:user.profile.publicId}); rank.stakes=Number(rank.stakes||0)+amount;
      opPath[operationId]={type:auto?"autoBet":"bet",roundId,itemId,amount,createdAt:timestamp};
      return root;
    },undefined,false);
    if (!transaction.committed) {
      const messages={BETTING_CLOSED:"أُغلق استقبال الرهانات",INSUFFICIENT_BALANCE:"الرصيد غير كافٍ",BET_ITEM_LIMIT:"يمكن الرهان على ستة عناصر كحد أقصى",ACCOUNT_INCOMPLETE:"الحساب غير مكتمل"};
      throw Object.assign(new Error(messages[failure]||"تعذر تسجيل الرهان"),{status:409,code:failure||"BET_FAILED"});
    }
    const root=transaction.snapshot.val(); const bet=root.game.rounds[roundId].bets[uid]; const balance=root.users[uid].wallet.balance;
    this.io.to(`user:${uid}`).emit("bet:update",{roundId,bet,balance,operationId});
    return {ok:true,bet,balance};
  }
  async placeTemplateBet(uid,round,template,operationId,{auto=true}={}) {
    const clean=cleanAutoTemplate(template);
    const total=Object.values(clean).reduce((sum,value)=>sum+value,0);
    const op=operationKey(operationId);
    if (!op) throw Object.assign(new Error("طلب غير صالح"),{status:400,code:"INVALID_OPERATION"});
    let failure="",output=null;
    const timestamp=Date.now();
    const tx=await db.ref().transaction(root=>{
      root=root||{};root.game=root.game||{};root.users=root.users||{};root.operations=root.operations||{};root.daily=root.daily||{};
      const current=root.game.current;
      if(!current||current.id!==round.id||current.status!=="betting"||timestamp>=current.bettingClosesAt){failure="BETTING_CLOSED";return;}
      const user=root.users[uid];if(!user?.profile?.publicId){failure="ACCOUNT_INCOMPLETE";return;}
      const ops=root.operations[uid]||(root.operations[uid]={});
      if(ops[op]){output={...ops[op].result,replay:true};return root;}
      const balance=Number(user.wallet?.balance||0);if(balance<total){failure="INSUFFICIENT_BALANCE";return;}
      root.game.rounds=root.game.rounds||{};const roundNode=root.game.rounds[round.id]||(root.game.rounds[round.id]={meta:current,bets:{}});roundNode.bets=roundNode.bets||{};
      const bet=roundNode.bets[uid]||(roundNode.bets[uid]={items:{},total:0,placedAt:timestamp});bet.items=bet.items||{};
      const selected=new Set(Object.entries(bet.items).filter(([,v])=>Number(v)>0).map(([key])=>key));
      for(const itemId of Object.keys(clean))selected.add(itemId);
      if(selected.size>MAX_BET_ITEMS){failure="BET_ITEM_LIMIT";return;}
      for(const [itemId,amount] of Object.entries(clean))bet.items[itemId]=Number(bet.items[itemId]||0)+amount;
      bet.total=Number(bet.total||0)+total;bet.updatedAt=timestamp;
      user.wallet=user.wallet||{};user.wallet.balance=balance-total;user.updatedAt=timestamp;
      user.profile.stats=user.profile.stats||{};user.profile.stats.totalStake=Number(user.profile.stats.totalStake||0)+total;
      const day=utcDay(current.startsAt);root.daily[day]=root.daily[day]||{};root.daily[day].ranking=root.daily[day].ranking||{};
      const rank=root.daily[day].ranking[uid]||(root.daily[day].ranking[uid]={stakes:0,name:user.profile.name,avatar:user.profile.avatar,publicId:user.profile.publicId});rank.stakes=Number(rank.stakes||0)+total;
      output={bet:JSON.parse(JSON.stringify(bet)),balance:user.wallet.balance,total,replay:false};
      ops[op]={type:auto?"autoBet":"repeatAuto",roundId:round.id,total,result:output,createdAt:timestamp};
      return root;
    },undefined,false);
    if(!tx.committed){const messages={BETTING_CLOSED:"أُغلق استقبال الرهانات",INSUFFICIENT_BALANCE:"الرصيد غير كافٍ",BET_ITEM_LIMIT:"يمكن الرهان على ستة عناصر كحد أقصى",ACCOUNT_INCOMPLETE:"الحساب غير مكتمل"};throw Object.assign(new Error(messages[failure]||"تعذر تسجيل الرهان"),{status:409,code:failure||"BET_FAILED"});}
    if(!output.replay)this.io.to(`user:${uid}`).emit("bet:update",{roundId:round.id,bet:output.bet,balance:output.balance,operationId:op});
    return output;
  }
  async advanceAuto(uid,roundId) {
    let result={enabled:false,remaining:0};
    await db.ref(`game/auto/${uid}`).transaction(current=>{
      if(!current?.enabled){result=current||result;return current;}
      if(current.lastRoundId===roundId){result=current;return current;}
      const remaining=Math.max(0,Number(current.remaining||0)-1);
      result={...current,remaining,enabled:remaining>0,lastRoundId:roundId,updatedAt:Date.now()};
      return result;
    },undefined,false);
    return result;
  }
  async settleRound(round) {
    const bets=(await db.ref(`game/rounds/${round.id}/bets`).get()).val()||{}; const day=utcDay(round.startsAt);
    for (const [uid,bet] of Object.entries(bets)) {
      const calc=calculateResult(bet.items,round.winnerId); let output=null;
      const tx=await db.ref().transaction(root=>{
        root=root||{}; root.game=root.game||{}; root.game.settlements=root.game.settlements||{}; root.game.settlements[round.id]=root.game.settlements[round.id]||{};
        if (root.game.settlements[round.id][uid]) return;
        const user=root.users?.[uid]; if (!user) return;
        user.wallet=user.wallet||{}; user.wallet.balance=Number(user.wallet.balance||0)+calc.payout;
        user.profile.stats=user.profile.stats||{}; user.profile.stats.rounds=Number(user.profile.stats.rounds||0)+1; user.profile.stats.totalPayout=Number(user.profile.stats.totalPayout||0)+calc.payout; user.profile.stats.highestPayout=Math.max(Number(user.profile.stats.highestPayout||0),calc.payout);
        root.userPublic=root.userPublic||{}; if(root.userPublic[uid]) root.userPublic[uid].stats={...user.profile.stats};
        root.game.history=root.game.history||{}; root.game.history[uid]=root.game.history[uid]||{};
        output={roundId:round.id,round:round.number,participatedAt:bet.placedAt||round.startsAt,settledAt:round.revealAt,winnerId:round.winnerId,bets:bet.items,totalStake:calc.totalStake,winningStake:calc.winningStake,payout:calc.payout,status:calc.status,balanceAfter:user.wallet.balance};
        root.game.history[uid][round.id]=output; root.game.settlements[round.id][uid]={settledAt:Date.now(),payout:calc.payout};
        root.game.rounds=root.game.rounds||{}; root.game.rounds[round.id]=root.game.rounds[round.id]||{}; root.game.rounds[round.id].results=root.game.rounds[round.id].results||{}; root.game.rounds[round.id].results[uid]=output;
        root.daily=root.daily||{}; root.daily[day]=root.daily[day]||{}; const existing=root.daily[day].winner;
        if (calc.payout>0 && (!existing || calc.payout>Number(existing.amount||0))) root.daily[day].winner={uid,name:user.profile.name,avatar:user.profile.avatar,publicId:user.profile.publicId,amount:calc.payout,round:round.number,settledAt:round.revealAt};
        return root;
      },undefined,false);
      if (tx.committed && output) {
        this.io.to(`user:${uid}`).emit("round:personal-result",output);
        this.io.to(`user:${uid}`).emit("balance:update",{balance:output.balanceAfter});
      }
    }
    await db.ref(`game/rounds/${round.id}/settled`).set(true);
  }
  async setAuto(uid,{enabled,template,rounds}) {
    if (!enabled) { await db.ref(`game/auto/${uid}`).set({enabled:false,remaining:0,updatedAt:Date.now()}); return {enabled:false,remaining:0}; }
    const current=(await db.ref("game/current").get()).val();
    const history=Object.values((await db.ref(`game/history/${uid}`).get()).val()||{}).filter(x=>Number(x.participatedAt||0)<=Number(current?.startsAt||0)).sort((a,b)=>Number(b.participatedAt||0)-Number(a.participatedAt||0));
    const clean=cleanAutoTemplate(history[0]?.bets&&Object.values(history[0].bets).some(v=>Number(v)>0)?history[0].bets:template);
    const value={enabled:true,template:clean,remaining:Math.min(9999,Math.max(1,Number(rounds)||1)),updatedAt:Date.now(),lastRoundId:""};
    await db.ref(`game/auto/${uid}`).set(value);
    if(current?.status==="betting"&&Date.now()<Number(current.bettingClosesAt)){
      try{
        const placed=await this.placeTemplateBet(uid,current,clean,`auto:${current.id}`,{auto:true});
        const autoState=await this.advanceAuto(uid,current.id);
        return {...autoState,template:clean,appliedNow:!placed.replay,bet:placed.bet,balance:placed.balance};
      }catch(error){await db.ref(`game/auto/${uid}`).set({enabled:false,remaining:0,template:clean,updatedAt:Date.now()});throw error;}
    }
    return value;
  }
  async repeatAuto(uid,operationId) {
    const [autoSnap,currentSnap]=await Promise.all([db.ref(`game/auto/${uid}`).get(),db.ref("game/current").get()]);
    const auto=autoSnap.val(),current=currentSnap.val();
    if(!auto?.enabled)throw Object.assign(new Error("فعّل وضع الرهان التلقائي أولًا"),{status:409,code:"AUTO_DISABLED"});
    const requestId=operationKey(operationId);if(!requestId)throw Object.assign(new Error("طلب غير صالح"),{status:400,code:"INVALID_OPERATION"});
    return this.placeTemplateBet(uid,current,auto.template,`repeat:${requestId}`,{auto:false});
  }
  async applyAutoBets(round) {
    const all=(await db.ref("game/auto").get()).val()||{};
    for (const [uid,auto] of Object.entries(all)) {
      if (!auto.enabled || Number(auto.remaining||0)<=0 || auto.lastRoundId===round.id) continue;
      try {
        await this.placeTemplateBet(uid,round,auto.template,`auto:${round.id}`,{auto:true});
        await this.advanceAuto(uid,round.id);
      } catch (error) {
        await db.ref(`game/auto/${uid}`).update({enabled:false,remaining:0,updatedAt:Date.now()});
        if (error.code==="INSUFFICIENT_BALANCE") await createNotification(uid,"auto_stopped",{message:"توقف الرهان التلقائي لعدم كفاية الرصيد"});
      }
    }
  }
  async state(uid) {
    const [currentSnap,userSnap,betSnap,resultSnap,historySnap,autoSnap]=await Promise.all([
      db.ref("game/current").get(),db.ref(`users/${uid}`).get(),db.ref("game/current/id").get(),Promise.resolve(null),db.ref(`game/history/${uid}`).limitToLast(30).get(),db.ref(`game/auto/${uid}`).get()
    ]);
    const current=currentSnap.val();
    const [currentBet,currentResult]=await Promise.all([db.ref(`game/rounds/${current.id}/bets/${uid}`).get(),db.ref(`game/rounds/${current.id}/results/${uid}`).get()]);
    return {serverTime:Date.now(),round:current,balance:Number(userSnap.child("wallet/balance").val()||0),bet:currentBet.val()||{items:{},total:0},result:currentResult.val()||null,history:Object.values(historySnap.val()||{}).sort((a,b)=>b.settledAt-a.settledAt),auto:autoSnap.val()||{enabled:false}};
  }
  async history(uid,fromUtc,toUtc) {
    const all=Object.values((await db.ref(`game/history/${uid}`).get()).val()||{});
    return all.filter(x=>x.participatedAt>=fromUtc&&x.participatedAt<toUtc).sort((a,b)=>b.participatedAt-a.participatedAt);
  }
  async daily() {
    const day=utcDay(); const snap=(await db.ref(`daily/${day}`).get()).val()||{};
    const ranking=Object.entries(snap.ranking||{}).map(([uid,v])=>({uid,...v})).sort((a,b)=>Number(b.stakes)-Number(a.stakes)).slice(0,100);
    return {day,winner:snap.winner||null,ranking};
  }
}
