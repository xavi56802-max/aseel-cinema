import "./app.css";
import { confirmPasswordReset, signInWithEmailAndPassword, verifyPasswordResetCode } from "firebase/auth";
import { auth } from "./firebase.js";
import { api } from "./api.js";

const root=document.querySelector("#resetRoot"),toast=document.querySelector("#toast");
const params=new URLSearchParams(location.search),code=params.get("oobCode");
let email="";
function message(text,error=false){toast.textContent=text;toast.className=`toast show ${error?"error":""}`;setTimeout(()=>toast.className="toast",2800);}
async function init(){
  if(!code){root.innerHTML=`<section class="reset-card"><h2>الرابط غير صالح</h2><a class="primary" href="/">العودة إلى التطبيق</a></section>`;return;}
  try{email=await verifyPasswordResetCode(auth,code);root.innerHTML=`<section class="reset-card"><h2>كلمة مرور جديدة</h2><form id="resetPassword" class="auth-methods"><div class="field"><label>كلمة المرور الجديدة</label><input name="password" type="password" minlength="8" required></div><div class="field"><label>تأكيدها</label><input name="confirm" type="password" minlength="8" required></div><button class="primary">حفظ كلمة المرور</button></form></section>`;}catch{root.innerHTML=`<section class="reset-card"><h2>انتهت صلاحية الرابط</h2><a class="primary" href="/">العودة إلى التطبيق</a></section>`;}}
document.addEventListener("submit",async event=>{event.preventDefault();const data=Object.fromEntries(new FormData(event.target));if(data.password!==data.confirm){message("كلمتا المرور غير متطابقتين",true);return;}const button=event.target.querySelector("button");button.disabled=true;try{await confirmPasswordReset(auth,code,data.password);await signInWithEmailAndPassword(auth,email,data.password);await api("/api/account/game-password",{method:"POST",body:{currentPassword:"",newPassword:data.password}});root.innerHTML=`<section class="reset-card"><h2>تم تغيير كلمة المرور</h2><p>يمكنك الآن الدخول بالبريد أو بالمعرف.</p><a class="primary" href="/">فتح التطبيق</a></section>`;}catch(error){message(error.message||"تعذر تغيير كلمة المرور",true);button.disabled=false;}});
init();
