import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BET_MS, SHOW_MS, RESULT_MS, CYCLE_MS, buildSpecialPlan, calculateResult } from "../src/game-engine.js";

const KEY=process.env.COUPON_HMAC_KEY_B64URL;
import { verifyCoupon } from "../src/coupon.js";
const A="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function b32(bytes){let bits=0,value=0,out="";for(const byte of bytes){value=(value<<8)|byte;bits+=8;while(bits>=5){out+=A[(value>>>(bits-5))&31];bits-=5;}}if(bits)out+=A[(value<<(5-bits))&31];return out;}
function write(bytes,offset,length,n){for(let i=offset+length-1;i>=offset;i--){bytes[i]=n%256;n=Math.floor(n/256);}}
function makeV3({amount=3000,maxUses=4,expiresAt=Date.now()+86400000}={}){const payload=Buffer.alloc(17);crypto.randomBytes(5).copy(payload);write(payload,5,6,amount);write(payload,11,2,maxUses);write(payload,13,4,Math.floor(expiresAt/1000));const key=Buffer.from(KEY.replace(/-/g,"+").replace(/_/g,"/"),"base64");const sig=crypto.createHmac("sha256",key).update(payload).digest().subarray(0,6);const raw=`GC3${b32(payload)}${b32(sig)}`;return raw.match(/.{1,5}/g).join("-");}

test("round timing preserves 13s betting, 5s spin and 5s result",()=>{assert.equal(BET_MS,13000);assert.equal(SHOW_MS,5000);assert.equal(RESULT_MS,5000);assert.equal(CYCLE_MS,23000);});
test("special order preserves the original random first special",()=>{const a=[4,20,0];const first=buildSpecialPlan(100,()=>a.shift());assert.equal(first.pizzaTarget,104);assert.equal(first.saladTarget,120);const b=[4,20,1];const second=buildSpecialPlan(100,()=>b.shift());assert.equal(second.saladTarget,104);assert.equal(second.pizzaTarget,120);});
test("normal payout uses the original multiplier",()=>{assert.deepEqual(calculateResult({fish:500,tomato:3000},"fish"),{totalStake:3500,winningStake:500,payout:12500,status:"win"});});
test("special payout covers the original category with each item multiplier",()=>{const r=calculateResult({chick:500,cow:3000,tomato:3000},"pizza");assert.equal(r.totalStake,6500);assert.equal(r.winningStake,3500);assert.equal(r.payout,500*45+3000*15);});
test("GC3 verifier remains compatible",()=>{const code=makeV3({amount:123456,maxUses:8});const result=verifyCoupon(code);assert.equal(result.ok,true);assert.equal(result.amount,123456);assert.equal(result.maxUses,8);});
test("expired GC3 coupon is rejected",()=>{const code=makeV3({expiresAt:Date.now()-60000});const result=verifyCoupon(code);assert.equal(result.ok,false);assert.equal(result.code,"COUPON_EXPIRED");});
test("the original coupon file is unchanged",()=>{const here=path.dirname(fileURLToPath(import.meta.url));const root=path.resolve(here,"../..");const original=fs.readFileSync(path.join(root,"source-preserved/v24-original/coupon-shared.js"));const active=fs.readFileSync(path.join(root,"client/public/coupon-shared.js"));assert.equal(crypto.createHash("sha256").update(original).digest("hex"),crypto.createHash("sha256").update(active).digest("hex"));});
