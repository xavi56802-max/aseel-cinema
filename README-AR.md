# greday cat — المرحلة الأولى

هذه الحزمة مستقلة خاصة بتطبيق المستخدمين واللعبة فقط. لم تُدمج معها لوحة الكوبونات ولم يُعدّل ملف المرحلة الثانية.

## محتويات الحزمة

- `client/`: واجهة عربية RTL قابلة للتثبيت PWA، وتحتوي اللعبة والملفات الاجتماعية.
- `server/`: خادم Node.js مستقل وواجهات API وSocket.IO.
- `source-preserved/v24-original/`: نسخة مرجعية من ملفات V24 الأصلية للمقارنة؛ ليست جزءًا من واجهة النشر.
- `Dockerfile`: نشر موحد للخادم والواجهة.
- `env.example`: أسماء متغيرات البيئة من دون أسرار.
- `firebase.rules.json`: يمنع وصول المتصفح المباشر إلى Realtime Database.
- `storage.rules`: يمنع وصول المتصفح المباشر إلى Storage؛ الرفع يتم عبر الخادم بعد التحقق.

## متطلبات التشغيل

- Node.js 20 أو أحدث، أو Docker.
- مشروع Firebase المعتمد `greday-cat`.
- تفعيل Email/Password وGoogle داخل Firebase Authentication.
- إضافة نطاق النشر إلى Authorized domains وضبط روابط إجراءات البريد للعودة إلى `/reset.html`.
- بيانات Firebase Admin في متغيرات البيئة على الخادم فقط.
- مفتاح توقيع الكوبونات الحالي في `COUPON_HMAC_KEY_B64URL` على الخادم فقط للمحافظة على توافق GC2 وGC3.

## التشغيل باستخدام Node.js

```bash
cp env.example .env
npm ci
npm test
npm run build
npm start
```

يعمل الخادم افتراضيًا على المنفذ `8080` ويقدم ملفات الواجهة المبنية من `client/dist`.

## التشغيل باستخدام Docker

```bash
docker build -t greday-cat-stage1 .
docker run --env-file .env -p 8080:8080 greday-cat-stage1
```

## فصل استضافة الواجهة عن الخادم

تُحدد القيمتان وقت بناء الواجهة:

```bash
VITE_API_BASE_URL=https://api.example.com
VITE_SOCKET_URL=https://api.example.com
npm run build
```

عند النشر من أصل واحد تتركان فارغتين.

## قواعد الأمان

انشر قواعد Realtime Database وStorage المرفقة بعد التأكد أن كل العمليات المطلوبة تمر عبر الخادم. لا تضع ملف Service Account أو المفتاح الخاص أو مفتاح الكوبونات في GitHub أو داخل ملفات الواجهة.
