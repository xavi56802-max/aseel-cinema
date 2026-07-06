import crypto from "node:crypto";
import { db } from "./firebase.js";
import { cleanText, conversationId, createNotification, isBlocked, nowUtc, operationKey, profileView, requireAccount } from "./model.js";

export const GIFTS = [
  ["star","نجمة",500,"featured"],["diamond","ماسة",3000,"luxury"],["rose","وردة",500,"flowers"],["bouquet","باقة",3000,"flowers"],
  ["heart","قلب",500,"hearts"],["love","حب",3000,"hearts"],["crown","تاج",30000,"crowns"],["royal","ملكي",100000,"crowns"],
  ["car","سيارة",30000,"vehicles"],["plane","طائرة",100000,"vehicles"],["cat","قط",3000,"animals"],["lion","أسد",30000,"animals"],
  ["cake","كيكة",3000,"occasions"],["fireworks","ألعاب نارية",30000,"occasions"]
].map(([id,name,price,category])=>({id,name,price,category,image:`/gifts/${id}.svg`}));

async function relationship(uid,targetUid) {
  const [friend, sent, received, blockedByMe, blockedMe]=await Promise.all([
    db.ref(`friends/${uid}/${targetUid}`).get(),db.ref(`friendRequestsSent/${uid}/${targetUid}`).get(),db.ref(`friendRequests/${uid}/${targetUid}`).get(),db.ref(`blocks/${uid}/${targetUid}`).get(),db.ref(`blocks/${targetUid}/${uid}`).get()
  ]);
  return {friend:friend.exists(),sent:sent.exists(),received:received.exists(),blockedByMe:blockedByMe.exists(),blockedMe:blockedMe.exists()};
}
export async function findByPublicId(uid,publicId) {
  const id=String(publicId||"").replace(/\D/g,""); if(!/^\d{7}$/.test(id)) throw Object.assign(new Error("المعرف غير صحيح"),{status:400,code:"INVALID_PUBLIC_ID"});
  const target=(await db.ref(`publicIds/${id}`).get()).val(); if(!target) throw Object.assign(new Error("لم يتم العثور على المستخدم"),{status:404,code:"USER_NOT_FOUND"});
  const profile=(await db.ref(`userPublic/${target}`).get()).val(); if(!profile) throw Object.assign(new Error("لم يتم العثور على المستخدم"),{status:404,code:"USER_NOT_FOUND"}); return profileView(profile,await relationship(uid,target));
}
export async function getProfile(uid,targetUid) {
  const profile=(await db.ref(`userPublic/${targetUid}`).get()).val(); if(!profile) throw Object.assign(new Error("لم يتم العثور على المستخدم"),{status:404});
  return profileView(profile,await relationship(uid,targetUid));
}
export async function sendFriendRequest(uid,targetUid) {
  if(uid===targetUid) throw Object.assign(new Error("لا يمكن إرسال الطلب إلى حسابك"),{status:400});
  if(await isBlocked(uid,targetUid)) throw Object.assign(new Error("لا يمكن تنفيذ الطلب"),{status:403,code:"BLOCKED"});
  const [me,target,existing]=await Promise.all([requireAccount(uid),requireAccount(targetUid),db.ref(`friends/${uid}/${targetUid}`).get()]);
  if(existing.exists()) return {ok:true};
  const requestSetting=target.profile.privacy?.friendRequests||"everyone";
  if(requestSetting==="nobody") throw Object.assign(new Error("هذا المستخدم لا يستقبل طلبات صداقة"),{status:403});
  if(requestSetting==="friends") throw Object.assign(new Error("لا يمكن إرسال الطلب"),{status:403});
  const createdAt=nowUtc(); const item={from:uid,to:targetUid,createdAt,status:"pending"};
  await db.ref().update({[`friendRequests/${targetUid}/${uid}`]:item,[`friendRequestsSent/${uid}/${targetUid}`]:item});
  await createNotification(targetUid,"friend_request",{actorUid:uid,actorName:me.profile.name,actorAvatar:me.profile.avatar,actorPublicId:me.profile.publicId});
  return {ok:true};
}
export async function respondFriendRequest(uid,fromUid,action) {
  const request=(await db.ref(`friendRequests/${uid}/${fromUid}`).get()).val(); if(!request) throw Object.assign(new Error("الطلب غير موجود"),{status:404});
  const updates={[`friendRequests/${uid}/${fromUid}`]:null,[`friendRequestsSent/${fromUid}/${uid}`]:null};
  if(action==="accept") {
    const at=nowUtc(); updates[`friends/${uid}/${fromUid}`]={since:at}; updates[`friends/${fromUid}/${uid}`]={since:at};
    const [a,b]=await Promise.all([db.ref(`users/${uid}/profile/friendCount`).get(),db.ref(`users/${fromUid}/profile/friendCount`).get()]);
    updates[`users/${uid}/profile/friendCount`]=Number(a.val()||0)+1; updates[`users/${fromUid}/profile/friendCount`]=Number(b.val()||0)+1;
    updates[`userPublic/${uid}/friendCount`]=Number(a.val()||0)+1; updates[`userPublic/${fromUid}/friendCount`]=Number(b.val()||0)+1;
  }
  await db.ref().update(updates);
  const me=await requireAccount(uid); await createNotification(fromUid,action==="accept"?"friend_accepted":"friend_rejected",{actorUid:uid,actorName:me.profile.name,actorAvatar:me.profile.avatar,actorPublicId:me.profile.publicId});
  return {ok:true};
}
export async function cancelFriendRequest(uid,targetUid) { await db.ref().update({[`friendRequests/${targetUid}/${uid}`]:null,[`friendRequestsSent/${uid}/${targetUid}`]:null}); return {ok:true}; }
export async function removeFriend(uid,targetUid) {
  const existing=await db.ref(`friends/${uid}/${targetUid}`).get(); if(!existing.exists()) return {ok:true};
  const [a,b]=await Promise.all([db.ref(`users/${uid}/profile/friendCount`).get(),db.ref(`users/${targetUid}/profile/friendCount`).get()]);
  await db.ref().update({[`friends/${uid}/${targetUid}`]:null,[`friends/${targetUid}/${uid}`]:null,[`users/${uid}/profile/friendCount`]:Math.max(0,Number(a.val()||0)-1),[`users/${targetUid}/profile/friendCount`]:Math.max(0,Number(b.val()||0)-1),[`userPublic/${uid}/friendCount`]:Math.max(0,Number(a.val()||0)-1),[`userPublic/${targetUid}/friendCount`]:Math.max(0,Number(b.val()||0)-1)}); return {ok:true};
}
export async function blockUser(uid,targetUid) { if(uid===targetUid) throw Object.assign(new Error("عملية غير صالحة"),{status:400}); await removeFriend(uid,targetUid).catch(()=>{}); await db.ref().update({[`blocks/${uid}/${targetUid}`]:{createdAt:nowUtc()},[`friendRequests/${uid}/${targetUid}`]:null,[`friendRequests/${targetUid}/${uid}`]:null,[`friendRequestsSent/${uid}/${targetUid}`]:null,[`friendRequestsSent/${targetUid}/${uid}`]:null}); return {ok:true}; }
export async function unblockUser(uid,targetUid) { await db.ref(`blocks/${uid}/${targetUid}`).remove(); return {ok:true}; }
export async function reportUser(uid,targetUid,input) { const reason=["photo","name","bio","spam","fraud","abuse","other"].includes(input.reason)?input.reason:"other"; const ref=db.ref("reports").push(); await ref.set({id:ref.key,reporterUid:uid,targetUid,reason,details:cleanText(input.details,500),createdAt:nowUtc(),status:"new"}); return {ok:true}; }

export async function socialOverview(uid) {
  const [friends,received,sent,blocked]=await Promise.all([db.ref(`friends/${uid}`).get(),db.ref(`friendRequests/${uid}`).get(),db.ref(`friendRequestsSent/${uid}`).get(),db.ref(`blocks/${uid}`).get()]);
  const ids=[...new Set([...Object.keys(friends.val()||{}),...Object.keys(received.val()||{}),...Object.keys(sent.val()||{}),...Object.keys(blocked.val()||{})])];
  const profiles={}; await Promise.all(ids.map(async id=>{profiles[id]=(await db.ref(`userPublic/${id}`).get()).val();}));
  const map=(obj)=>Object.entries(obj||{}).map(([target,meta])=>({meta,profile:profileView(profiles[target]||{})}));
  return {friends:map(friends.val()),received:map(received.val()),sent:map(sent.val()),blocked:map(blocked.val())};
}

async function assertCanMessage(uid,targetUid) {
  if(await isBlocked(uid,targetUid)) throw Object.assign(new Error("لا يمكن إرسال الرسالة"),{status:403,code:"BLOCKED"});
  const target=await requireAccount(targetUid); const setting=target.profile.privacy?.messages||"friends";
  if(setting==="nobody") throw Object.assign(new Error("هذا المستخدم لا يستقبل رسائل"),{status:403});
  if(setting==="friends" && !(await db.ref(`friends/${uid}/${targetUid}`).get()).exists()) throw Object.assign(new Error("المراسلة متاحة للأصدقاء فقط"),{status:403});
  return target;
}
export async function sendMessage(uid,targetUid,input,io) {
  const target=await assertCanMessage(uid,targetUid); const me=await requireAccount(uid); const text=cleanText(input.text,2000); const kind=["text","sticker","image","gift"].includes(input.kind)?input.kind:"text";
  if(!text && kind==="text") throw Object.assign(new Error("اكتب رسالة"),{status:400});
  const cid=conversationId(uid,targetUid); const ref=db.ref(`messages/${cid}`).push(); const createdAt=nowUtc();
  const delivered=io.sockets.adapter.rooms.has(`user:${targetUid}`); const message={id:ref.key,conversationId:cid,senderUid:uid,recipientUid:targetUid,kind,text,sticker:cleanText(input.sticker,80),imageUrl:cleanText(input.imageUrl,500),replyTo:cleanText(input.replyTo,80),createdAt,updatedAt:createdAt,status:delivered?"delivered":"sent",deliveredAt:delivered?createdAt:0,deletedFor:{}};
  const meta={id:cid,members:{[uid]:true,[targetUid]:true},lastMessage:{id:message.id,text:kind==="gift"?"هدية":text.slice(0,100),kind,senderUid:uid,createdAt},updatedAt:createdAt};
  await db.ref().update({[`messages/${cid}/${message.id}`]:message,[`conversations/${cid}`]:meta,[`conversationMembers/${uid}/${cid}/updatedAt`]:createdAt,[`conversationMembers/${targetUid}/${cid}/updatedAt`]:createdAt,[`conversationMembers/${targetUid}/${cid}/unread`]:((await db.ref(`conversationMembers/${targetUid}/${cid}/unread`).get()).val()||0)+1});
  const notification=await createNotification(targetUid,"message",{actorUid:uid,actorName:me.profile.name,actorAvatar:me.profile.avatar,conversationId:cid,messageId:message.id,preview:kind==="text"?text.slice(0,100):kind});
  io.to(`user:${targetUid}`).emit("message:new",{message,conversation:meta,notification}); io.to(`user:${uid}`).emit("message:sent",message);
  return message;
}
export async function listConversations(uid) {
  const member=(await db.ref(`conversationMembers/${uid}`).get()).val()||{}; const result=[];
  for(const [cid,state] of Object.entries(member)) { const meta=(await db.ref(`conversations/${cid}`).get()).val(); if(!meta||state.archived||state.hidden) continue; const other=Object.keys(meta.members||{}).find(x=>x!==uid); const profile=(await db.ref(`userPublic/${other}`).get()).val(); result.push({id:cid,profile:profileView(profile||{}),lastMessage:meta.lastMessage,unread:Number(state.unread||0),pinned:Boolean(state.pinned),muted:Boolean(state.muted),archived:Boolean(state.archived)}); }
  return result.sort((a,b)=>(b.pinned-a.pinned)||Number(b.lastMessage?.createdAt||0)-Number(a.lastMessage?.createdAt||0));
}
export async function listMessages(uid,cid,before=Number.MAX_SAFE_INTEGER,limit=40) {
  if(!cid.split("__").includes(uid)) throw Object.assign(new Error("غير مصرح"),{status:403});
  const [snap,memberState]=await Promise.all([db.ref(`messages/${cid}`).orderByChild("createdAt").endAt(Number(before)-1).limitToLast(Math.min(80,Math.max(1,Number(limit)||40))).get(),db.ref(`conversationMembers/${uid}/${cid}`).get()]);
  const clearedAt=Number(memberState.child("clearedAt").val()||0);
  return Object.values(snap.val()||{}).filter(m=>!m.deletedFor?.[uid]&&Number(m.createdAt)>clearedAt).sort((a,b)=>a.createdAt-b.createdAt);
}
export async function markConversationRead(uid,cid,io) { if(!cid.split("__").includes(uid)) throw Object.assign(new Error("غير مصرح"),{status:403}); const now=nowUtc(); const messages=(await db.ref(`messages/${cid}`).get()).val()||{}; const updates={[`conversationMembers/${uid}/${cid}/unread`]:0,[`conversationMembers/${uid}/${cid}/lastReadAt`]:now}; for(const [id,m] of Object.entries(messages)){if(m.recipientUid===uid&&m.status!=="read"){updates[`messages/${cid}/${id}/status`]="read";updates[`messages/${cid}/${id}/readAt`]=now;}} await db.ref().update(updates); const other=cid.split("__").find(x=>x!==uid); io.to(`user:${other}`).emit("message:read",{conversationId:cid,readerUid:uid,readAt:now}); return {ok:true}; }
export async function editMessage(uid,cid,messageId,text,io) { const ref=db.ref(`messages/${cid}/${messageId}`); const message=(await ref.get()).val(); if(!message||message.senderUid!==uid) throw Object.assign(new Error("الرسالة غير موجودة"),{status:404}); if(Date.now()-message.createdAt>15*60_000) throw Object.assign(new Error("انتهت مدة تعديل الرسالة"),{status:409}); const clean=cleanText(text,2000); if(!clean) throw Object.assign(new Error("اكتب رسالة"),{status:400}); await ref.update({text:clean,updatedAt:nowUtc(),edited:true}); io.to(`conversation:${cid}`).emit("message:edited",{conversationId:cid,messageId,text:clean}); return {ok:true}; }
export async function deleteMessage(uid,cid,messageId,everyone,io) { const ref=db.ref(`messages/${cid}/${messageId}`); const message=(await ref.get()).val(); if(!message) return {ok:true}; if(everyone&&message.senderUid===uid&&Date.now()-message.createdAt<=60*60_000) await ref.update({text:"",imageUrl:"",sticker:"",deletedForEveryone:true,updatedAt:nowUtc()}); else await ref.child(`deletedFor/${uid}`).set(true); io.to(`conversation:${cid}`).emit("message:deleted",{conversationId:cid,messageId,everyone:Boolean(everyone&&message.senderUid===uid)}); return {ok:true}; }
export async function conversationAction(uid,cid,action,value=true) { if(!cid.split("__").includes(uid)) throw Object.assign(new Error("غير مصرح"),{status:403}); const key={pin:"pinned",mute:"muted",archive:"archived",hide:"hidden"}[action]; if(!key) throw Object.assign(new Error("عملية غير صحيحة"),{status:400}); await db.ref(`conversationMembers/${uid}/${cid}/${key}`).set(Boolean(value)); return {ok:true}; }
export async function clearConversation(uid,cid) { if(!cid.split("__").includes(uid)) throw Object.assign(new Error("غير مصرح"),{status:403}); await db.ref(`conversationMembers/${uid}/${cid}/clearedAt`).set(nowUtc()); return {ok:true}; }

export async function transferCoins(uid,targetUid,amount,opId,io) {
  amount=Math.floor(Number(amount));opId=operationKey(opId);
  if(!Number.isSafeInteger(amount)||amount<=0||!opId)throw Object.assign(new Error("المبلغ غير صحيح"),{status:400});
  if(uid===targetUid)throw Object.assign(new Error("لا يمكن التحويل إلى حسابك"),{status:400});
  if(await isBlocked(uid,targetUid))throw Object.assign(new Error("لا يمكن تنفيذ التحويل"),{status:403,code:"BLOCKED"});
  const recipientAccount=await requireAccount(targetUid);const coinSetting=recipientAccount.profile.privacy?.coins||"everyone";
  if(coinSetting==="nobody"||(coinSetting==="friends"&&!(await db.ref(`friends/${uid}/${targetUid}`).get()).exists()))throw Object.assign(new Error("هذا المستخدم لا يستقبل تحويلات"),{status:403});
  const notificationId=db.ref(`notifications/${targetUid}`).push().key;
  let fail="",result=null;const at=nowUtc();
  const tx=await db.ref().transaction(root=>{
    root=root||{};const sender=root.users?.[uid],recipient=root.users?.[targetUid];if(!sender||!recipient){fail="USER_NOT_FOUND";return;}
    root.operations=root.operations||{};root.operations[uid]=root.operations[uid]||{};
    if(root.operations[uid][opId]){result={...root.operations[uid][opId].result,replay:true};return root;}
    const balance=Number(sender.wallet?.balance||0);if(balance<amount){fail="INSUFFICIENT_BALANCE";return;}
    sender.wallet.balance=balance-amount;recipient.wallet.balance=Number(recipient.wallet?.balance||0)+amount;
    const notification={id:notificationId,type:"coins_received",createdAt:at,read:false,actorUid:uid,actorName:sender.profile.name,actorAvatar:sender.profile.avatar,actorPublicId:sender.profile.publicId,amount};
    root.notifications=root.notifications||{};root.notifications[targetUid]=root.notifications[targetUid]||{};root.notifications[targetUid][notificationId]=notification;
    result={amount,senderBalance:sender.wallet.balance,recipientBalance:recipient.wallet.balance,createdAt:at,targetUid,notification,replay:false};
    root.operations[uid][opId]={type:"transfer",result,createdAt:at};return root;
  },undefined,false);
  if(!tx.committed)throw Object.assign(new Error(fail==="INSUFFICIENT_BALANCE"?"الرصيد غير كافٍ":"تعذر تنفيذ التحويل"),{status:409,code:fail||"TRANSFER_FAILED"});
  if(!result.replay){io.to(`user:${targetUid}`).emit("coins:received",result);io.to(`user:${uid}`).emit("balance:update",{balance:result.senderBalance});}
  return result;
}
export async function sendGift(uid,targetUid,giftId,opId,io) {
  const gift=GIFTS.find(g=>g.id===giftId);if(!gift)throw Object.assign(new Error("الهدية غير موجودة"),{status:404});
  if(uid===targetUid)throw Object.assign(new Error("لا يمكن إرسال هدية إلى حسابك"),{status:400});
  if(await isBlocked(uid,targetUid))throw Object.assign(new Error("لا يمكن إرسال الهدية"),{status:403,code:"BLOCKED"});
  const target=await requireAccount(targetUid);const giftSetting=target.profile.privacy?.gifts||"everyone";
  if(giftSetting==="nobody"||(giftSetting==="friends"&&!(await db.ref(`friends/${uid}/${targetUid}`).get()).exists()))throw Object.assign(new Error("هذا المستخدم لا يستقبل هدايا"),{status:403});
  const key=operationKey(`gift:${opId}`);if(!key)throw Object.assign(new Error("طلب غير صالح"),{status:400});
  const cid=conversationId(uid,targetUid),messageId=db.ref(`messages/${cid}`).push().key,notificationId=db.ref(`notifications/${targetUid}`).push().key;
  const at=nowUtc(),delivered=io.sockets.adapter.rooms.has(`user:${targetUid}`);let fail="",result=null;
  const tx=await db.ref().transaction(root=>{
    root=root||{};const sender=root.users?.[uid],recipient=root.users?.[targetUid];if(!sender||!recipient){fail="ACCOUNT_INCOMPLETE";return;}
    root.operations=root.operations||{};root.operations[uid]=root.operations[uid]||{};
    if(root.operations[uid][key]){result={...root.operations[uid][key].result,replay:true};return root;}
    const current=Number(sender.wallet?.balance||0);if(current<gift.price){fail="INSUFFICIENT_BALANCE";return;}
    sender.wallet.balance=current-gift.price;
    const message={id:messageId,conversationId:cid,senderUid:uid,recipientUid:targetUid,kind:"gift",text:gift.name,sticker:gift.id,imageUrl:"",replyTo:"",createdAt:at,updatedAt:at,status:delivered?"delivered":"sent",deliveredAt:delivered?at:0,deletedFor:{}};
    const meta={id:cid,members:{[uid]:true,[targetUid]:true},lastMessage:{id:messageId,text:"هدية",kind:"gift",senderUid:uid,createdAt:at},updatedAt:at};
    root.messages=root.messages||{};root.messages[cid]=root.messages[cid]||{};root.messages[cid][messageId]=message;
    root.conversations=root.conversations||{};root.conversations[cid]=meta;
    root.conversationMembers=root.conversationMembers||{};root.conversationMembers[uid]=root.conversationMembers[uid]||{};root.conversationMembers[targetUid]=root.conversationMembers[targetUid]||{};
    root.conversationMembers[uid][cid]={...(root.conversationMembers[uid][cid]||{}),updatedAt:at};
    const recipientMember=root.conversationMembers[targetUid][cid]||{};root.conversationMembers[targetUid][cid]={...recipientMember,updatedAt:at,unread:Number(recipientMember.unread||0)+1};
    const notification={id:notificationId,type:"gift",createdAt:at,read:false,actorUid:uid,actorName:sender.profile.name,actorAvatar:sender.profile.avatar,actorPublicId:sender.profile.publicId,giftId:gift.id,giftName:gift.name,giftImage:gift.image,amount:gift.price,messageId,conversationId:cid};
    root.notifications=root.notifications||{};root.notifications[targetUid]=root.notifications[targetUid]||{};root.notifications[targetUid][notificationId]=notification;
    result={gift,message,balance:sender.wallet.balance,notification,replay:false};root.operations[uid][key]={type:"gift",result,createdAt:at};return root;
  },undefined,false);
  if(!tx.committed)throw Object.assign(new Error(fail==="INSUFFICIENT_BALANCE"?"الرصيد غير كافٍ":"تعذر إرسال الهدية"),{status:409,code:fail||"GIFT_FAILED"});
  if(!result.replay){io.to(`user:${targetUid}`).emit("message:new",{message:result.message,conversationId:cid,notification:result.notification});io.to(`user:${targetUid}`).emit("gift:received",result);io.to(`user:${uid}`).emit("balance:update",{balance:result.balance});}
  return result;
}

export async function listNotifications(uid,limit=80) { return Object.values((await db.ref(`notifications/${uid}`).limitToLast(Math.min(100,Number(limit)||80)).get()).val()||{}).sort((a,b)=>b.createdAt-a.createdAt); }
export async function notificationAction(uid,id,action) { const ref=db.ref(`notifications/${uid}/${id}`); if(action==="delete") await ref.remove(); else await ref.update({read:true,readAt:nowUtc()}); return {ok:true}; }
