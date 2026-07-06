import crypto from "node:crypto";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import compression from "compression";
import helmet from "helmet";
import cors from "cors";
import rateLimit from "express-rate-limit";
import multer from "multer";
import { Server } from "socket.io";
import { config, isProduction } from "./config.js";
import { authAdmin, bucket, db } from "./firebase.js";
import { bearerToken, requireAuth, verifyToken } from "./auth.js";
import { completeAccount, getAccount, loginByPublicId, requestResetByPublicId, savePendingAccount, updateGamePassword, updatePreferences, updateProfile } from "./account-service.js";
import { cleanText, createNotification, nowUtc, profileView, requireAccount, utcDay } from "./model.js";
import { verifyCoupon } from "./coupon.js";
import { GameEngine } from "./game-engine.js";
import { GIFTS, blockUser, cancelFriendRequest, clearConversation, conversationAction, deleteMessage, editMessage, findByPublicId, getProfile, listConversations, listMessages, listNotifications, markConversationRead, notificationAction, removeFriend, reportUser, respondFriendRequest, sendFriendRequest, sendGift, sendMessage, socialOverview, transferCoins, unblockUser } from "./social-service.js";

if(!config.couponKey) throw new Error("COUPON_HMAC_KEY_B64URL is required on the server");

const app=express();
if(config.trustProxy) app.set("trust proxy",config.trustProxy);
app.use(helmet({contentSecurityPolicy:false,crossOriginResourcePolicy:{policy:"cross-origin"}}));
app.use(compression());
app.use(cors({origin:config.clientOrigin?config.clientOrigin.split(",").map(x=>x.trim()):true,credentials:true}));
app.use(express.json({limit:"1mb"}));
app.use(express.urlencoded({extended:false,limit:"1mb"}));

const server=http.createServer(app);
const io=new Server(server,{cors:{origin:config.clientOrigin?config.clientOrigin.split(","):true,credentials:true},maxHttpBufferSize:2e6});
const game=new GameEngine(io);
const authRequired=requireAuth();
const authAny=requireAuth({requireVerified:false});
const strictLimiter=rateLimit({windowMs:60_000,limit:20,standardHeaders:true,legacyHeaders:false,message:{code:"RATE_LIMIT",message:"محاولات كثيرة، حاول لاحقًا"}});
const generalLimiter=rateLimit({windowMs:60_000,limit:180,standardHeaders:true,legacyHeaders:false,message:{code:"RATE_LIMIT",message:"طلبات كثيرة، حاول لاحقًا"}});
app.use("/api",generalLimiter);

app.get("/api/health",(req,res)=>res.json({ok:true,serverTime:Date.now(),name:"greday cat"}));
app.get("/api/time",(req,res)=>res.json({serverTime:Date.now()}));

app.post("/api/auth/id-login",strictLimiter,async(req,res,next)=>{
  const id=String(req.body.publicId||"").replace(/\D/g,""); const ref=db.ref(`security/loginAttempts/${id||"invalid"}`); const state=(await ref.get()).val()||{}; const now=Date.now();
  if(Number(state.lockedUntil||0)>now) return res.status(429).json({code:"LOGIN_LOCKED",message:"تم إيقاف المحاولات مؤقتًا"});
  try { const result=await loginByPublicId(id,req.body.password); await ref.remove(); res.json(result); }
  catch(error){ await ref.transaction(v=>{v=v||{count:0}; const count=Number(v.count||0)+1; return {count,lastAttemptAt:now,lockedUntil:count>=5?now+5*60_000:0};}); next(error); }
});
app.post("/api/auth/reset-by-id",strictLimiter,async(req,res,next)=>{try{res.json(await requestResetByPublicId(req.body.publicId));}catch(e){next(e);}});

app.post("/api/account/pending",authAny,async(req,res,next)=>{try{res.json(await savePendingAccount(req.user,req.body));}catch(e){next(e);}});
app.post("/api/account/complete",authAny,async(req,res,next)=>{try{res.json(await completeAccount(req.user,req.body));}catch(e){next(e);}});
app.get("/api/account/me",authAny,async(req,res,next)=>{try{const snap=await db.ref(`users/${req.user.uid}`).get(); if(!snap.exists()) return res.json({complete:false,emailVerified:Boolean(req.user.email_verified),provider:req.user.firebase?.sign_in_provider||""}); res.json(await getAccount(req.user.uid));}catch(e){next(e);}});

app.get("/api/account/sessions",authRequired,async(req,res,next)=>{try{const sessions=Object.values((await db.ref(`sessions/${req.user.uid}`).get()).val()||{}).sort((a,b)=>Number(b.lastSeenAt||0)-Number(a.lastSeenAt||0));res.json(sessions);}catch(e){next(e);}});
app.delete("/api/account/sessions",authRequired,strictLimiter,async(req,res,next)=>{try{await authAdmin.revokeRefreshTokens(req.user.uid);const current=String(req.headers["x-device-id"]||"");const all=(await db.ref(`sessions/${req.user.uid}`).get()).val()||{};const updates={};for(const id of Object.keys(all))if(id!==current)updates[id]=null;if(Object.keys(updates).length)await db.ref(`sessions/${req.user.uid}`).update(updates);res.json({ok:true});}catch(e){next(e);}});
app.patch("/api/account/profile",authRequired,async(req,res,next)=>{try{res.json(await updateProfile(req.user.uid,req.body));}catch(e){next(e);}});
app.patch("/api/account/preferences",authRequired,async(req,res,next)=>{try{res.json(await updatePreferences(req.user.uid,req.body));}catch(e){next(e);}});
app.post("/api/account/game-password",authRequired,strictLimiter,async(req,res,next)=>{try{res.json(await updateGamePassword(req.user,req.body.currentPassword,req.body.newPassword));}catch(e){next(e);}});
app.delete("/api/account",authRequired,strictLimiter,async(req,res,next)=>{try{if(Date.now()/1000-Number(req.user.auth_time||0)>300) throw Object.assign(new Error("أعد تسجيل الدخول ثم حاول مجددًا"),{status:401,code:"REAUTH_REQUIRED"}); const user=await requireAccount(req.user.uid); const updates={[`users/${req.user.uid}`]:null,[`userPublic/${req.user.uid}`]:null,[`publicIds/${user.profile.publicId}`]:"__retired__",[`friends/${req.user.uid}`]:null,[`blocks/${req.user.uid}`]:null,[`notifications/${req.user.uid}`]:null,[`conversationMembers/${req.user.uid}`]:null,[`game/history/${req.user.uid}`]:null,[`game/auto/${req.user.uid}`]:null}; await db.ref().update(updates); await authAdmin.deleteUser(req.user.uid); res.json({ok:true});}catch(e){next(e);}});

app.get("/api/home",authRequired,async(req,res,next)=>{try{const [account,daily,notifications,conversations,requests]=await Promise.all([getAccount(req.user.uid),game.daily(),listNotifications(req.user.uid,20),listConversations(req.user.uid),db.ref(`friendRequests/${req.user.uid}`).get()]); const rankIndex=daily.ranking.findIndex(x=>x.uid===req.user.uid); res.json({...account,todayWinner:daily.winner,dailyRank:rankIndex<0?null:{position:rankIndex+1,...daily.ranking[rankIndex]},unreadNotifications:notifications.filter(x=>!x.read).length,unreadMessages:conversations.reduce((s,x)=>s+x.unread,0),friendRequests:Object.keys(requests.val()||{}).length,importantNotifications:notifications.slice(0,5)});}catch(e){next(e);}});

app.get("/api/users/search/:publicId",authRequired,async(req,res,next)=>{try{res.json(await findByPublicId(req.user.uid,req.params.publicId));}catch(e){next(e);}});
app.get("/api/users/:uid",authRequired,async(req,res,next)=>{try{res.json(await getProfile(req.user.uid,req.params.uid));}catch(e){next(e);}});
app.get("/api/social",authRequired,async(req,res,next)=>{try{res.json(await socialOverview(req.user.uid));}catch(e){next(e);}});
app.post("/api/friends/:uid/request",authRequired,strictLimiter,async(req,res,next)=>{try{const out=await sendFriendRequest(req.user.uid,req.params.uid); io.to(`user:${req.params.uid}`).emit("social:update",{type:"friend_request",from:req.user.uid});res.json(out);}catch(e){next(e);}});
app.post("/api/friends/:uid/respond",authRequired,async(req,res,next)=>{try{const out=await respondFriendRequest(req.user.uid,req.params.uid,req.body.action);io.to(`user:${req.params.uid}`).emit("social:update",{type:req.body.action,from:req.user.uid});res.json(out);}catch(e){next(e);}});
app.delete("/api/friends/:uid/request",authRequired,async(req,res,next)=>{try{res.json(await cancelFriendRequest(req.user.uid,req.params.uid));}catch(e){next(e);}});
app.delete("/api/friends/:uid",authRequired,async(req,res,next)=>{try{res.json(await removeFriend(req.user.uid,req.params.uid));}catch(e){next(e);}});
app.post("/api/users/:uid/block",authRequired,async(req,res,next)=>{try{res.json(await blockUser(req.user.uid,req.params.uid));}catch(e){next(e);}});
app.delete("/api/users/:uid/block",authRequired,async(req,res,next)=>{try{res.json(await unblockUser(req.user.uid,req.params.uid));}catch(e){next(e);}});
app.post("/api/users/:uid/report",authRequired,strictLimiter,async(req,res,next)=>{try{res.json(await reportUser(req.user.uid,req.params.uid,req.body));}catch(e){next(e);}});

app.get("/api/conversations",authRequired,async(req,res,next)=>{try{res.json(await listConversations(req.user.uid));}catch(e){next(e);}});
app.get("/api/conversations/:id/messages",authRequired,async(req,res,next)=>{try{res.json(await listMessages(req.user.uid,req.params.id,req.query.before,req.query.limit));}catch(e){next(e);}});
app.post("/api/messages/:uid",authRequired,strictLimiter,async(req,res,next)=>{try{res.json(await sendMessage(req.user.uid,req.params.uid,req.body,io));}catch(e){next(e);}});
app.post("/api/conversations/:id/read",authRequired,async(req,res,next)=>{try{res.json(await markConversationRead(req.user.uid,req.params.id,io));}catch(e){next(e);}});
app.patch("/api/conversations/:id/messages/:messageId",authRequired,async(req,res,next)=>{try{res.json(await editMessage(req.user.uid,req.params.id,req.params.messageId,req.body.text,io));}catch(e){next(e);}});
app.delete("/api/conversations/:id/messages/:messageId",authRequired,async(req,res,next)=>{try{res.json(await deleteMessage(req.user.uid,req.params.id,req.params.messageId,req.query.everyone==="true",io));}catch(e){next(e);}});
app.post("/api/conversations/:id/action",authRequired,async(req,res,next)=>{try{res.json(await conversationAction(req.user.uid,req.params.id,req.body.action,req.body.value));}catch(e){next(e);}});
app.delete("/api/conversations/:id/clear",authRequired,async(req,res,next)=>{try{res.json(await clearConversation(req.user.uid,req.params.id));}catch(e){next(e);}});

app.post("/api/coins/transfer",authRequired,strictLimiter,async(req,res,next)=>{try{let targetUid=req.body.targetUid;if(!targetUid&&req.body.publicId) targetUid=(await db.ref(`publicIds/${String(req.body.publicId).replace(/\D/g,"")}`).get()).val();if(!targetUid)throw Object.assign(new Error("المستخدم غير موجود"),{status:404});res.json(await transferCoins(req.user.uid,targetUid,req.body.amount,req.body.operationId,io));}catch(e){next(e);}});
app.get("/api/gifts",authRequired,(req,res)=>res.json(GIFTS));
app.post("/api/gifts/send",authRequired,strictLimiter,async(req,res,next)=>{try{res.json(await sendGift(req.user.uid,req.body.targetUid,req.body.giftId,req.body.operationId,io));}catch(e){next(e);}});

app.get("/api/notifications",authRequired,async(req,res,next)=>{try{res.json(await listNotifications(req.user.uid,req.query.limit));}catch(e){next(e);}});
app.post("/api/notifications/:id/read",authRequired,async(req,res,next)=>{try{res.json(await notificationAction(req.user.uid,req.params.id,"read"));}catch(e){next(e);}});
app.delete("/api/notifications/:id",authRequired,async(req,res,next)=>{try{res.json(await notificationAction(req.user.uid,req.params.id,"delete"));}catch(e){next(e);}});

app.get("/api/game/state",authRequired,async(req,res,next)=>{try{res.json(await game.state(req.user.uid));}catch(e){next(e);}});
app.post("/api/game/bets",authRequired,strictLimiter,async(req,res,next)=>{try{res.json(await game.placeBet(req.user.uid,req.body));}catch(e){next(e);}});
app.post("/api/game/auto",authRequired,async(req,res,next)=>{try{res.json(await game.setAuto(req.user.uid,req.body));}catch(e){next(e);}});
app.post("/api/game/auto/repeat",authRequired,strictLimiter,async(req,res,next)=>{try{res.json(await game.repeatAuto(req.user.uid,req.body.operationId));}catch(e){next(e);}});
app.get("/api/game/history",authRequired,async(req,res,next)=>{try{const from=Number(req.query.from),to=Number(req.query.to);res.json(await game.history(req.user.uid,from,to));}catch(e){next(e);}});
app.get("/api/game/daily",authRequired,async(req,res,next)=>{try{const data=await game.daily();const pos=data.ranking.findIndex(x=>x.uid===req.user.uid);res.json({...data,myRank:pos<0?null:{position:pos+1,...data.ranking[pos]}});}catch(e){next(e);}});
app.post("/api/coupons/validate",authRequired,strictLimiter,(req,res)=>{const result=verifyCoupon(req.body.code);res.status(result.ok?200:400).json(result);});
app.post("/api/coupons/redeem",authRequired,strictLimiter,async(req,res,next)=>{try{const coupon=verifyCoupon(req.body.code);if(!coupon.ok)throw Object.assign(new Error(coupon.message),{status:400,code:coupon.code});const op=cleanText(req.body.operationId,120);if(!op)throw Object.assign(new Error("طلب غير صالح"),{status:400});let fail="",output;const at=Date.now();const tx=await db.ref().transaction(root=>{root=root||{};root.coupons=root.coupons||{};root.coupons[coupon.id]=root.coupons[coupon.id]||{uses:0,users:{},maxUses:coupon.maxUses,amount:coupon.amount,expiresAt:coupon.expiresAt};const c=root.coupons[coupon.id];if(c.users?.[req.user.uid]){output={alreadyApplied:true,amount:coupon.amount,balance:root.users?.[req.user.uid]?.wallet?.balance||0};return root;}if(Number(c.uses||0)>=coupon.maxUses){fail="COUPON_USED";return;}const user=root.users?.[req.user.uid];if(!user){fail="ACCOUNT_INCOMPLETE";return;}c.users=c.users||{};c.users[req.user.uid]={redeemedAt:at,operationId:op};c.uses=Number(c.uses||0)+1;user.wallet.balance=Number(user.wallet?.balance||0)+coupon.amount;output={alreadyApplied:false,amount:coupon.amount,balance:user.wallet.balance,uses:c.uses,maxUses:coupon.maxUses};return root;},undefined,false);if(!tx.committed)throw Object.assign(new Error(fail==="COUPON_USED"?"تم استهلاك عدد مرات استخدام الكوبون":"تعذر استخدام الكوبون"),{status:409,code:fail||"COUPON_FAILED"});io.to(`user:${req.user.uid}`).emit("balance:update",{balance:output.balance});res.json({ok:true,...coupon,...output});}catch(e){next(e);}});

const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024},fileFilter:(req,file,cb)=>cb(null,["image/jpeg","image/png","image/webp","image/gif"].includes(file.mimetype))});
app.post("/api/media",authRequired,upload.single("image"),async(req,res,next)=>{try{if(!req.file)throw Object.assign(new Error("اختر صورة صحيحة"),{status:400});const ext={"image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/gif":"gif"}[req.file.mimetype];const name=`chat/${req.user.uid}/${crypto.randomUUID()}.${ext}`;const token=crypto.randomUUID();const file=bucket.file(name);await file.save(req.file.buffer,{metadata:{contentType:req.file.mimetype,cacheControl:"public,max-age=31536000",metadata:{firebaseStorageDownloadTokens:token}}});res.json({url:`https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(name)}?alt=media&token=${token}`});}catch(e){next(e);}});

io.use(async(socket,next)=>{try{socket.user=await verifyToken(socket.handshake.auth?.token);next();}catch(e){next(new Error("unauthorized"));}});
io.on("connection",async socket=>{const uid=socket.user.uid;const deviceId=String(socket.handshake.auth?.deviceId||crypto.randomUUID()).replace(/[^a-zA-Z0-9-]/g,"").slice(0,80);socket.join(`user:${uid}`);await db.ref(`sessions/${uid}/${deviceId}`).set({id:deviceId,userAgent:cleanText(socket.handshake.auth?.userAgent,180),ip:cleanText(socket.handshake.address,80),createdAt:Date.now(),lastSeenAt:Date.now(),current:true}).catch(()=>{});await db.ref(`users/${uid}/profile`).update({online:true,lastSeenAt:Date.now()}).catch(()=>{});await db.ref(`userPublic/${uid}`).update({online:true,lastSeenAt:Date.now()}).catch(()=>{});socket.on("conversation:join",cid=>{if(String(cid).split("__").includes(uid))socket.join(`conversation:${cid}`);});socket.on("typing",payload=>{const cid=String(payload?.conversationId||"");if(cid.split("__").includes(uid))socket.to(`conversation:${cid}`).emit("typing",{conversationId:cid,uid,typing:Boolean(payload.typing)});});socket.on("disconnect",async()=>{const at=Date.now();await db.ref(`sessions/${uid}/${deviceId}`).update({lastSeenAt:at,current:false}).catch(()=>{});await db.ref(`users/${uid}/profile`).update({online:false,lastSeenAt:at}).catch(()=>{});await db.ref(`userPublic/${uid}`).update({online:false,lastSeenAt:at}).catch(()=>{});});});

const here=path.dirname(fileURLToPath(import.meta.url));const dist=path.resolve(here,"../../client/dist");
app.use(express.static(dist,{maxAge:isProduction?"1y":0,index:false}));
app.get(/^(?!\/api|\/socket\.io).*/,async(req,res)=>{const requested=req.path==="/game.html"?"game.html":req.path==="/reset.html"?"reset.html":"index.html";res.sendFile(path.join(dist,requested));});
app.use((error,req,res,next)=>{console.error(error);const status=Number(error.status||error.statusCode||500);res.status(status).json({code:error.code||"SERVER_ERROR",message:status>=500?"تعذر الاتصال بالخدمة":error.message||"تعذر إتمام العملية"});});

await game.start();
server.listen(config.port,()=>console.log(`greday cat server listening on ${config.port}`));
