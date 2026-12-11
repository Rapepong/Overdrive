# 🪐 Antigravity (ShareFlow) - Anonymous File Sharing

**Antigravity** คือเว็บไซต์สำหรับแชร์ไฟล์และข้อความ แนวคิดคล้าย Google Drive แต่เน้นความเร็วและความสะดวก ผู้ใช้ไม่ต้อง Login ก็ดูและส่งข้อมูลได้ทันที ส่วนการลบข้อมูลสงวนไว้ให้ Admin เท่านั้น

## 📖 Concept & Purpose
* **No Login Required:** ทุกคนเข้ามาดู (View) และส่ง (Post) ข้อมูลได้ทันที ไม่ต้องลงทะเบียน
* **Instant Access:** มีแค่ URL ก็เข้าถึงได้
* **Admin Control:** การลบ (Delete) ทำได้เฉพาะ Admin ที่ Login ผ่าน Firebase Authentication

## ✨ Key Features
* **แชร์ข้อความ (Text)** ยาวได้สูงสุด 10,000 ตัวอักษร
* **แชร์ไฟล์ (PDF / รูปภาพ)** ขนาดไม่เกิน **5 MB ต่อไฟล์** มีแถบแสดงความคืบหน้าระหว่างอัปโหลด
* **Live Feed:** รายการใหม่ขึ้นทันทีแบบ real-time รูปภาพแสดงใน feed ส่วนไฟล์อื่นกดเพื่อดาวน์โหลด
* **Secure Deletion:** ปุ่มลบจะขอ Login Admin ก่อนเสมอ

## 🛠 Tech Stack
* **Frontend:** HTML, CSS, JavaScript (ES Modules, Static Website)
* **Hosting:** GitHub Pages
* **Database + File storage:** Cloud Firestore (Firebase JS SDK 9.22)
* **Authentication:** Firebase Authentication (Email/Password ใช้สำหรับ Admin ลบข้อมูลเท่านั้น)

> ⚠️ โปรเจกต์นี้ **ไม่ได้ใช้ Firebase Storage** เพราะยังไม่ได้เปิดใช้ในโปรเจกต์ และการเปิดใช้ต้องอัปเกรดเป็นแพ็กเกจ Blaze ที่ต้องผูกบัตรเครดิต ไฟล์ทั้งหมดจึงเก็บไว้ใน Firestore แทน (รายละเอียดอยู่ด้านล่าง)

## 📁 โครงสร้างไฟล์
| ไฟล์ | หน้าที่ |
|---|---|
| `index.html` | หน้าเว็บหลัก มีแท็บ File/Text, feed และหน้าต่าง Login ของ Admin |
| `style.css` | หน้าตาเว็บ (ธีม glassmorphism) |
| `app.js` | Logic ทั้งหมด ได้แก่ อัปโหลด, feed real-time, ดาวน์โหลด และลบ |
| `firestore.rules` | Firestore Security Rules ที่ต้องนำไป Publish ใน Firebase Console |

## 🗄 วิธีเก็บข้อมูลใน Firestore
ข้อมูลทั้งหมดอยู่ใน collection เดียวคือ `shares` แบ่งเป็น 3 ชนิด

**1. ข้อความ** — `shares/{autoId}`
```js
{ type: "text", content: "...", timestamp: <serverTimestamp> }
```

**2. รายการไฟล์/รูป (ที่แสดงใน feed)** — `shares/{fileId}`
```js
{ type: "image" | "file", name, mimeType, size, chunkCount,
  storage: "firestore", timestamp: <serverTimestamp> }
```

**3. ชิ้นข้อมูลไฟล์ (chunk)** — `shares/{fileId}_chunk_{index}`
```js
{ type: "chunk", parent: fileId, index, data: <Bytes ≤ 900 KB> }
```

**ทำไมต้องแบ่งเป็นชิ้น:** Firestore จำกัดขนาด document ละ 1 MiB ไฟล์จึงถูกตัดเป็นชิ้นละไม่เกิน 900 KB ไฟล์ 5 MB จะมีไม่เกิน 6 ชิ้น

**ทำไมชิ้นข้อมูลไม่โผล่ใน feed:** feed ใช้ query `orderBy("timestamp", "desc")` ซึ่ง Firestore จะข้าม document ที่ไม่มีฟิลด์ `timestamp` ชิ้นข้อมูลไม่มีฟิลด์นี้จึงไม่ถูกดึงมา

### ลำดับการทำงาน
* **อัปโหลด:** เช็คขนาด ≤ 5 MB → สร้าง `fileId` → เขียนชิ้นข้อมูลทีละชิ้น (แถบความคืบหน้าขยับตาม) → เขียนรายการไฟล์ **เป็นอันสุดท้าย** ถ้าอัปโหลดพังกลางทาง จะไม่มีรายการเสียค้างอยู่ใน feed
* **แสดงรูป / ดาวน์โหลด:** อ่านชิ้นข้อมูลทั้งหมด → ต่อกลับเป็น `Blob` → สร้าง object URL โดยจำ URL ไว้ต่อไฟล์ เพื่อไม่ให้ดึงซ้ำทุกครั้งที่ feed อัปเดต
* **ลบ (Admin):** ลบชิ้นข้อมูลทุกชิ้นก่อน แล้วค่อยลบรายการไฟล์ เพราะ Firestore ไม่ลบ document ที่เกี่ยวข้องให้อัตโนมัติ
* **รายการเก่า** ที่เคยเก็บเป็นลิงก์ URL (`content`) ยังแสดงผลได้ตามเดิม

## 🔒 Firestore Security Rules
ไฟล์ `firestore.rules` ทำให้สร้างได้เฉพาะข้อมูลรูปแบบที่แอปใช้จริง

| การกระทำ | สิทธิ์ |
|---|---|
| อ่าน feed | ✅ ทุกคน |
| สร้างข้อความ | ✅ ทุกคน ยาว ≤ 10,000 ตัวอักษร ห้ามมีฟิลด์อื่น และ `timestamp` ต้องเป็นเวลาของเซิร์ฟเวอร์ |
| สร้างชิ้นข้อมูล | ✅ ทุกคน ต้องเป็น bytes ขนาด ≤ 900 KB, index 0–5 และชื่อ doc ต้องตรงกับ `parent` + `index` |
| สร้างรายการไฟล์ | ✅ ทุกคน ขนาด ≤ 5 MB, chunkCount 1–6 และชิ้นแรกกับชิ้นสุดท้ายต้องมีอยู่จริงแล้ว |
| สร้างรายการแบบลิงก์ภายนอก | ❌ ไม่อนุญาต |
| แก้ไข / เขียนทับ | ❌ ไม่มีใครทำได้ |
| ลบ | ✅ เฉพาะ Admin (เช็คจาก UID) |
| collection อื่น / subcollection | ❌ ปิดทั้งหมด |

### วิธีนำ Rules ไปใช้
1. Firebase Console → **Authentication → Users** → คัดลอก **User UID** ของบัญชี Admin
2. แก้ `'ADMIN_UID'` ใน `firestore.rules` ให้เป็น UID นั้น
3. Firebase Console → **Firestore Database → Rules** → วางทับ แล้วกด **Publish**

> ที่ต้องเช็คด้วย UID ไม่ใช่แค่ "Login แล้ว" เพราะถ้าเปิด Email/Password provider ไว้ คนนอกสามารถสมัครบัญชีเองผ่าน API ได้

## 💰 ค่าใช้จ่ายและโควตา
ถ้าโปรเจกต์อยู่บนแพ็กเกจ **Spark (ฟรี)** จะ **ไม่มีค่าใช้จ่ายเลย** เมื่อใช้เกินโควตา Firebase จะหยุดให้บริการชั่วคราว (ตอบ error) ไม่มีการเรียกเก็บเงิน เช็คแพ็กเกจได้ที่ Firebase Console → ⚙️ → **Usage and billing**

| บริการ | โควตาฟรี (Spark) |
|---|---|
| Firestore เก็บข้อมูล | 1 GiB (ไม่รีเซ็ต ต้องลบข้อมูลออกเอง) |
| Firestore อ่าน / เขียน / ลบ | 50,000 / 20,000 / 20,000 ครั้งต่อวัน (รีเซ็ตเที่ยงคืนเวลาแปซิฟิก) |
| Firestore ส่งข้อมูลออก | 10 GiB ต่อเดือน |
| Firebase Auth (Email/Password) | ฟรี |
| GitHub Pages | ฟรีสำหรับ repo สาธารณะ |

**ข้อควรรู้**
* ไฟล์กินโควตา Firestore ทุกครั้งที่มีคนเปิดหน้าเว็บ ระบบจะอ่านรายการทั้งหมดใน feed และชิ้นข้อมูลของทุกรูป
* API key ใน `app.js` เป็นข้อมูลสาธารณะโดยธรรมชาติของ Firebase สิ่งที่ปกป้องข้อมูลคือ Security Rules
* Rules กันข้อมูลผิดรูปแบบหรือใหญ่เกินได้ แต่ **กันการ spam จำนวนมากไม่ได้** ซึ่งอาจทำให้ชนโควตาจนเว็บใช้งานไม่ได้ชั่วคราว ถ้าต้องการกันเพิ่ม แนะนำให้เปิด **Firebase App Check** (reCAPTCHA)
* ⚠️ **อย่าอัปเกรดเป็น Blaze** ถ้ายังไม่มีมาตรการกัน spam เพราะการใช้งานเกินโควตาจะกลายเป็นค่าใช้จ่ายจริง และ Budget alert มีแค่แจ้งเตือน ไม่ได้ตัดการใช้งาน

## 🚀 Run Locally
หน้าเว็บใช้ ES Modules จึงต้องเปิดผ่าน web server (เปิดแบบ `file://` ไม่ได้)
```bash
python -m http.server 5500
# แล้วเปิด http://localhost:5500
```
หรือใช้ VS Code Live Server ก็ได้ เวอร์ชันที่รันในเครื่องเชื่อมกับ Firebase โปรเจกต์จริง ข้อมูลที่ส่งจะขึ้น feed จริงด้วย

## 🚢 Deployment
1. Push ขึ้น branch `main` แล้ว GitHub Pages จะ deploy ให้อัตโนมัติ
2. ถ้าแก้ `firestore.rules` ต้องไป Publish ใน Firebase Console เองทุกครั้ง เพราะ GitHub Pages ไม่ได้ deploy Rules ให้
3. ถ้าแก้ขนาดไฟล์สูงสุดหรือขนาดชิ้นข้อมูล (`MAX_FILE_SIZE`, `CHUNK_SIZE` ใน `app.js`) ต้องแก้ค่า `maxFileBytes()`, `maxChunkBytes()` และ `maxChunks()` ใน `firestore.rules` ให้ตรงกันด้วย

## 📝 Changelog
### 2026-12-11 — แก้ปัญหาอัปโหลดไฟล์ไม่ได้
* **สาเหตุ:** Firebase Storage ยังไม่ได้เปิดใช้ในโปรเจกต์ bucket `sharefile-df9e9.firebasestorage.app` และ `sharefile-df9e9.appspot.com` ตอบ 404 ทั้งคู่ การสลับชื่อ bucket ใน config จึงแก้ไม่ได้
* **วิธีแก้:** ย้ายการเก็บไฟล์มาไว้ใน Firestore แบบแบ่งเป็นชิ้น (ตามหัวข้อด้านบน) ใช้ได้บนแพ็กเกจฟรี
* จำกัดขนาดไฟล์ 5 MB และแสดงขนาดไฟล์ใน feed
* Escape ชื่อไฟล์ใน feed เพื่อกัน XSS
* แก้บั๊กอัปโหลดไฟล์ที่สองไม่ได้ เพราะเดิมช่องเลือกไฟล์ถูกเขียนทับหลังอัปโหลดเสร็จ
* เพิ่ม `firestore.rules` ที่ตรวจรูปแบบและขนาดข้อมูล ห้ามแก้ไข และให้ลบได้เฉพาะ Admin (ทดสอบกับ Firestore Emulator ผ่าน 24/24 กรณี)

---
*Created for easy and fast file sharing.*
