import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here=path.dirname(fileURLToPath(import.meta.url));
const couponFile=path.resolve(here,"../client/public/coupon-shared.js");
const source=fs.readFileSync(couponFile,"utf8");
const match=source.match(/const SECRET_B64URL = "([^"]+)"/);
if(!match) throw new Error("تعذر قراءة مفتاح توافق الكوبونات من الملف الأصلي أثناء الاختبار");
process.env.COUPON_HMAC_KEY_B64URL=match[1];
