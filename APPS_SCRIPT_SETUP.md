# Apps Script deployment

The local `index.html` is a preview. The hosted version uses Apps Script for Google Sheets access and does not save student records in browser storage.

## 1. Create a bound Apps Script project

1. Open the school's spreadsheet and choose **Extensions → Apps Script**.
2. Replace the generated `Code.gs` with this folder's `Code.gs`.
3. Add four HTML files named `index`, `styles`, `class-fees`, and `app`. Copy the complete `index.html` into `index`. For `styles`, put the contents of `styles.css` inside `<style>...</style>`; do the same for `class-fees` using `class-fees.css`. For `app`, put the contents of `app.js` inside `<script>...</script>`. These wrappers are required because Apps Script HTML files must contain valid HTML. Keep the `.html` extension that Apps Script adds.
4. In Project Settings, enable `appsscript.json` in the editor and replace its contents with the manifest in this folder.

## 2. Prepare the sheet and admin access

1. Run `initializePortalSheets()` from the Apps Script editor and authorize spreadsheet access. It creates or adds missing columns to `STUDENT APPLICATION`, `STUDENTS`, `PAYMENT SUBMISSION`, `PAYMENTS`, and `STATEMENT`; it does not replace existing cell data or change `FEE STRUCTURE`.
2. Confirm `FEE STRUCTURE` has one row per class and columns named `CLASS`, `Monthly Fee`, and `Yearly Fee`. The class's `Yearly Fee` is used as its admission fee; no separate `Admission Fee` column is needed. If a class appears more than once, the first row is used.
3. Run `configureAdminPassphrase()` and enter a unique passphrase of at least 12 characters in the prompt. The portal stores only its SHA-256 hash in Script Properties. The existing passphrase cannot be viewed or recovered; if it is forgotten, run this function again to replace it, then sign in with the new passphrase. Store it securely and do not put it in source files or share it.

## 3. Deploy

1. Choose **Deploy → New deployment → Web app**.
2. Select **Execute as me** so students do not need spreadsheet access. Set access according to the school's Google Workspace policy; student pages are intended to be public, while all admin operations require the passphrase.
3. Deploy, authorize, then open the web app URL. Admins sign in from **Admin view**.

The UPI address and spreadsheet ID are server-side constants in `Code.gs`. Payment submissions remain pending until an uploaded statement has the same UTR/reference, amount, and credit direction. Student approval is a separate manual admin action.

## Statement file support

CSV uploads need a transaction date and a reference/UTR column, plus either an amount and direction column or separate credit/debit columns. Text-based PDFs are read in the browser and require a recognizable date column, reference/details column, and credit/deposit amount column. Scanned/image-only PDFs and unrecognized layouts are rejected; export those statements as CSV instead. Exact reference-and-amount matches on credit transactions are verified automatically.

## Important

The portal cannot be used for real applications until the Apps Script project is deployed and the fee sheet contains real fee values. Test the deployment with test rows and a statement export before accepting real payments.
