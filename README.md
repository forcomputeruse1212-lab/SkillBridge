# SkillBridge – Internship Skill-Gap Platform

SkillBridge is a single-page web application for B.Tech, IT, and ECE students built with **plain HTML, CSS, and vanilla ES6 JavaScript modules**—no frontend framework or build tool required. It uses **Firebase Authentication** and **Cloud Firestore** via the official gstatic CDN ES modules, **SheetJS (xlsx)** for Excel exports, **Chart.js** for admin analytics, and an optional **Google Apps Script** Web App endpoint for Google Sheets record sync.

## File Structure

- `index.html` — Single-page shell containing all hash-routed sections (`#home`, `#login`, `#register`, `#skills`, `#internships`, `#analysis`, `#roadmap`, `#admin`, `#privacy`)
- `style.css` — Responsive navy-and-blue theme with light/dark CSS variables and mobile drawer navigation
- `config.js` — Central configuration placeholders (`FIREBASE_CONFIG`, `GOOGLE_SHEET_URL`, `GOOGLE_SCRIPT_URL`, `SHEET_SECRET`)
- `script.js` — Hash router, theme persistence, UI controllers, and event wiring
- `js/firebase.js` — Firebase modular SDK loader (`gstatic` CDN v11.4.0) with `testConnection()` and structured error handler
- `js/auth.js` — Google Sign-In (`signInWithPopup`) and Email/Password authentication helpers
- `js/db.js` — Firestore CRUD for students, internships, skills, and admin catalog seeding
- `js/matcher.js` — Weighted skill-gap scoring (75% core required, 25% preferred) and week-by-week roadmap generator
- `js/sheets.js` — Google Sheets Apps Script sync helper and ready-to-paste `doPost` script
- `js/export.js` — SheetJS `.xlsx`, CSV, and JSON backup exports with formula-injection protection
- `js/admin.js` — Admin dashboard (Chart.js visualizations, student table, Internship/Skill CRUD modals)
- `js/data/catalog.js` — Default 36 B.Tech/IT/ECE skills and 12 curated internships
- `js/utils.js` — Shared validation constants, sanitization, and XSS-safe helpers
- `firestore.rules` — Hardened Cloud Firestore Security Rules

## 1. Running Standalone (Zero Build Tools)

Because ES modules require HTTP(S) rather than `file://`, serve the project root with any static server:

```bash
# Python
python3 -m http.server 8000

# or VS Code Live Server extension / Firebase Hosting / GitHub Pages
```

## 2. Configure Firebase (`config.js`)

1. Open `config.js` and replace the placeholder strings inside `FIREBASE_CONFIG` with your Firebase Web App credentials from **Firebase Console → Project settings → Your apps**.
2. In **Firebase Console → Authentication → Sign-in method**:
   - **Google** sign-in is ready out of the box when provisioned here.
   - To enable **Email/Password** login and registration, toggle **Email/Password** ON inside Firebase Console → Authentication → Sign-in method.
3. Deploy `firestore.rules` to your Firestore database (via Firebase CLI `firebase deploy --only firestore:rules` or paste inside **Firestore Database → Rules**).
4. Grant administrator access to additional accounts by creating a document in Cloud Firestore at `/admins/{USER_UID}` with:

```json
{
  "email": "coordinator@college.edu",
  "role": "admin"
}
```

> Remember to update the bootstrapped admin email in `firestore.rules` and `js/db.js` when deploying to your own Firebase project, and review all rules carefully before broad public launch.

## 3. Connect Google Sheets Sync (Optional)

1. Create a Google Sheet and paste its URL into `GOOGLE_SHEET_URL` inside `config.js`.
2. In the Sheet menu, open **Extensions → Apps Script**.
3. Copy the Apps Script template from the **Admin → Google Sheet setup** modal (or from `js/sheets.js`) into `Code.gs`.
4. Under **Project Settings → Script Properties**, add `SHEET_SECRET` with a custom secret string and enter the same string in `SHEET_SECRET` inside `config.js`.
5. Click **Deploy → New deployment → Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
6. Copy the generated Web App `/exec` URL into `GOOGLE_SCRIPT_URL` inside `config.js`.

> Note: Because this is a pure client-side app without a private server, `SHEET_SECRET` is visible to browser visitors. Treat it as a lightweight endpoint token and validate all fields inside your Apps Script `doPost()` function.
