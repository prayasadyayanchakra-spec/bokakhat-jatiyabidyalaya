(function () {
  "use strict";

  const SCHOOL_YEAR = "2026–27";
  const SCHOOL_YEAR_START = 2026;
  const fallbackFeeStructure = [
    ["ANKUR", 1, 1], ["SOPAN", 1, 1], ["KUHI", 1, 1],
    ["I", 1, 1], ["II", 1, 1], ["III", 1, 1], ["IV", 1, 1],
    ["V", 1, 1], ["VI", 1, 1], ["VII", 1, 1], ["VIII", 1, 1],
    ["IX", 1, 1], ["X", 1, 1], ["XI-SCIENCE", 1, 1], ["XI-ARTS", 1, 1],
    ["XI-COMMERCE", 1, 1], ["XI-SCIENCEI", 1, 1], ["XII-ARTS", 1, 1],
    ["XII-COMMERCE", 1, 1]
  ].map(([className]) => ({ className, monthlyFee: null, yearlyFee: null, admissionFee: null }));
  const MONTHS = [
    { name: "April", short: "Apr", month: 3, year: SCHOOL_YEAR_START },
    { name: "May", short: "May", month: 4, year: SCHOOL_YEAR_START },
    { name: "June", short: "Jun", month: 5, year: SCHOOL_YEAR_START },
    { name: "July", short: "Jul", month: 6, year: SCHOOL_YEAR_START },
    { name: "August", short: "Aug", month: 7, year: SCHOOL_YEAR_START },
    { name: "September", short: "Sep", month: 8, year: SCHOOL_YEAR_START },
    { name: "October", short: "Oct", month: 9, year: SCHOOL_YEAR_START },
    { name: "November", short: "Nov", month: 10, year: SCHOOL_YEAR_START },
    { name: "December", short: "Dec", month: 11, year: SCHOOL_YEAR_START },
    { name: "January", short: "Jan", month: 0, year: SCHOOL_YEAR_START + 1 },
    { name: "February", short: "Feb", month: 1, year: SCHOOL_YEAR_START + 1 },
    { name: "March", short: "Mar", month: 2, year: SCHOOL_YEAR_START + 1 }
  ];
  const defaults = {
    settings: { monthlyFee: null },
    applications: [],
    students: [],
    submissions: [],
    payments: [],
    statementTransactions: [],
    statementUploads: []
  };
  const isAppsScript = Boolean(window.google && window.google.script && window.google.script.run);
  let state = loadState();
  let feeStructure = fallbackFeeStructure.slice();
  let feeStructureSource = "fallback";
  let feeStructureReady = false;
  let portalConfig = null;
  let adminToken = "";
  let currentStudent = null;
  let toastTimer;

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
  const money = (amount) => "₹ " + Number(amount || 0).toLocaleString("en-IN");
  const esc = (value) => String(value == null ? "" : value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
  const id = (prefix) => prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7).toUpperCase();

  function loadState() {
    return structuredClone(defaults);
  }

  function saveState() {
    if (!isAppsScript) {
      showToast("Data can only be saved in the hosted school portal.");
      return false;
    }
    return true;
  }

  function showToast(message) {
    const toast = $("#toast");
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("show"), 3200);
  }

  function backendCall(method) {
    const args = Array.prototype.slice.call(arguments, 1);
    return new Promise((resolve, reject) => {
      const runner = google.script.run
        .withSuccessHandler(resolve)
        .withFailureHandler((error) => reject(new Error(error && error.message ? error.message : "The school server request failed.")));
      runner[method].apply(runner, args);
    });
  }

  function setView(name) {
    const admin = name === "admin";
    $$(".view").forEach((view) => view.classList.toggle("active", view.id === "view-" + name));
    $$(".nav-link").forEach((link) => link.classList.toggle("active", link.dataset.view === name));
    $("#crumb-label").textContent = ({
      home: "Overview", admission: "Admission application", fees: "Fees & payments",
      "admit-card": "Admit card", admin: "Administration"
    })[name] || "Overview";
    $("#admin-toggle").classList.toggle("enabled", admin);
    $("#admin-toggle").setAttribute("aria-pressed", String(admin));
    if (admin) renderAdmin();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function refreshFees() {
    const admissionFees = feeStructure.map((item) => item.admissionFee).filter((value) => value != null);
    const uniqueAdmissionFees = Array.from(new Set(admissionFees));
    const admission = uniqueAdmissionFees.length === 0
      ? "Set in FEE STRUCTURE"
      : uniqueAdmissionFees.length === 1 ? money(uniqueAdmissionFees[0]) : "Varies by class";
    $("#home-admission-fee").textContent = admission;
    $("#admission-amount").textContent = admission;
    $("#admission-side-fee").textContent = admission;
    $("#admission-side-total").textContent = admission;
    const monthlyFees = feeStructure.map((item) => item.monthlyFee).filter(Number.isFinite);
    const lowestMonthlyFee = monthlyFees.length ? Math.min(...monthlyFees) : null;
    $("#home-monthly-fee").innerHTML = (lowestMonthlyFee === null ? "Set in sheet" : "From " + money(lowestMonthlyFee)) + " <small>/ month</small>";
  }

  function populateClassOptions() {
    const admissionSelect = $("#admission-class");
    const lookupSelect = $("#lookup-class");
    const previousAdmissionClass = admissionSelect.value;
    const previousLookupClass = lookupSelect.value;
    admissionSelect.disabled = !feeStructureReady;
    admissionSelect.replaceChildren(new Option("Select class", ""));
    lookupSelect.replaceChildren(new Option("Select class", ""));
    feeStructure.forEach((item) => {
      admissionSelect.add(new Option(item.className, item.className));
    });
    const lookupClasses = Array.from(new Set(
      feeStructure.map((item) => item.className).concat(state.students.map((student) => student.className))
    ));
    lookupClasses.forEach((className) => lookupSelect.add(new Option(className, className)));
    if (feeStructure.some((item) => item.className === previousAdmissionClass)) admissionSelect.value = previousAdmissionClass;
    if (lookupClasses.includes(previousLookupClass)) lookupSelect.value = previousLookupClass;
    updateClassFeePreview();
  }

  function updateClassFeePreview() {
    const selectedClass = $("#admission-class").value;
    const fee = feeStructure.find((item) => item.className === selectedClass);
    const preview = $("#class-fee-preview");
    const admissionConfigured = isAppsScript && Boolean(fee && fee.admissionFee != null);
    $("#admission-pay-now").disabled = !admissionConfigured || !portalConfig || !portalConfig.schoolUpi;
    $("#admission-form").querySelector('[type="submit"]').disabled = !admissionConfigured;
    if (!fee) {
      preview.classList.add("hidden");
      preview.textContent = "";
      refreshFees();
      return;
    }
    preview.classList.remove("hidden");
    preview.innerHTML = `<span>${isAppsScript ? "Class fee from school sheet" : "Preview only"}</span><strong>Monthly ${fee.monthlyFee == null ? "Not configured" : money(fee.monthlyFee)}</strong><strong>Yearly / admission ${fee.yearlyFee == null ? "Not configured" : money(fee.yearlyFee)}</strong>`;
    if (fee.admissionFee != null) {
      $("#admission-amount").textContent = money(fee.admissionFee);
      $("#admission-side-fee").textContent = money(fee.admissionFee);
      $("#admission-side-total").textContent = money(fee.admissionFee);
    } else {
      $("#admission-amount").textContent = "Not set";
      $("#admission-side-fee").textContent = "Not set";
      $("#admission-side-total").textContent = "Not set";
    }
  }

  function findClassFee(className) {
    return feeStructure.find((item) => item.className === className);
  }

  function monthlyFeeForStudent(student) {
    const classFee = student.classMonthlyFee == null ? NaN : Number(student.classMonthlyFee);
    return Number.isFinite(classFee) && classFee >= 0 ? classFee : Number(state.settings.monthlyFee || 0);
  }

  async function loadFeeStructure() {
    const status = $("#class-fee-status");
    try {
      if (!isAppsScript) {
        feeStructure = fallbackFeeStructure.slice();
        feeStructureSource = "preview";
        feeStructureReady = true;
        populateClassOptions();
        refreshFees();
        status.textContent = "Preview only. The hosted portal loads class choices and fees from the FEE STRUCTURE tab.";
        status.classList.add("error");
        updatePaymentControls();
        return;
      }
      portalConfig = await backendCall("getPortalConfig");
      feeStructure = portalConfig.feeStructure.map((item) => ({
        className: item.className, monthlyFee: item.monthlyFee,
        yearlyFee: item.yearlyFee, admissionFee: item.admissionFee
      }));
      feeStructureSource = "sheet";
      feeStructureReady = true;
      populateClassOptions();
      refreshFees();
      status.textContent = "Class choices and fee amounts synced from the FEE STRUCTURE tab.";
      status.classList.remove("error");
      updatePaymentControls();
    } catch (error) {
      console.error("Could not load the school fee structure.", error);
      feeStructureSource = "fallback";
      feeStructureReady = true;
      populateClassOptions();
      refreshFees();
      status.textContent = "Could not load FEE STRUCTURE: " + error.message;
      status.classList.add("error");
      updatePaymentControls();
    }
  }

  function updatePaymentControls() {
    const configured = isAppsScript && portalConfig && portalConfig.schoolUpi && feeStructure.some((fee) => fee.admissionFee != null);
    const button = $("#admission-pay-now");
    if (button) {
      button.disabled = !configured;
      button.title = configured ? "" : "The hosted portal and a Yearly Fee value in FEE STRUCTURE are required.";
    }
    if (!isAppsScript) {
      $("#class-fee-status").textContent = "Preview only: open the hosted school portal to submit applications or payments.";
      $("#class-fee-status").classList.add("error");
      $("#admission-form").querySelector('[type="submit"]').disabled = true;
    }
  }

  function getMonthDues(student) {
    const now = new Date();
    const monthlyFee = monthlyFeeForStudent(student);
    const paidMonths = new Set(state.payments.filter((payment) =>
      payment.studentId === student.studentId && payment.status === "verified" && payment.kind === "monthly"
    ).reduce((keys, payment) => keys.concat(payment.monthKeys || [payment.monthKey]), []));
    const pendingMonths = new Set(state.payments.filter((payment) =>
      payment.studentId === student.studentId && payment.status === "pending" && payment.kind === "monthly"
    ).reduce((keys, payment) => keys.concat(payment.monthKeys || [payment.monthKey]), []));
    return MONTHS.map((month) => {
      const monthKey = month.year + "-" + String(month.month + 1).padStart(2, "0");
      const dueDate = new Date(month.year, month.month, 10);
      const daysLate = Math.max(0, Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - dueDate) / 86400000));
      const paid = paidMonths.has(monthKey);
      const fine = paid ? 0 : daysLate * 5;
      return { ...month, monthKey, dueDate, daysLate, paid, pending: pendingMonths.has(monthKey), fine, baseFee: monthlyFee, amount: monthlyFee + fine };
    });
  }

  function getPendingPayments(studentId) {
    return state.payments.filter((payment) => payment.studentId === studentId && payment.status === "pending");
  }

  function studentHasDues(student) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const monthlyDue = getMonthDues(student).some((month) => !month.paid && month.dueDate <= today);
    const admissionDue = !state.payments.some((payment) =>
      payment.kind === "admission" && payment.applicationId === student.applicationId && payment.status === "verified"
    );
    return monthlyDue || admissionDue;
  }

  function paidAmount(payment) {
    return Number(payment.amount) + Number(payment.fine || 0);
  }

  function renderFeeAccount(student) {
    currentStudent = student;
    $("#fees-empty").classList.add("hidden");
    $("#student-result").classList.remove("hidden");
    $("#student-result").innerHTML = `
      <div class="panel student-summary">
        <div class="student-identity"><span class="student-avatar">${esc(student.name.trim().charAt(0).toUpperCase())}</span><div><h2>${esc(student.name)}</h2><p>${esc(student.studentId)} · ${esc(student.className)} · Roll ${esc(student.rollNumber)}</p></div></div>
        <span class="status-pill">✓ Enrolled</span>
      </div>`;
    const months = getMonthDues(student);
    const outstanding = months.filter((month) => !month.paid);
    const payable = outstanding.filter((month) => !month.pending);
    const dueNow = outstanding.filter((month) => month.dueDate <= new Date()).reduce((sum, month) => sum + month.amount, 0);
    const pending = getPendingPayments(student.studentId);
    const outstandingRows = outstanding.length
      ? outstanding.map((month) => month.pending
        ? `<span class="month-chip">${month.short} ${month.year} · payment verification pending</span>`
        : `<label class="month-chip"><input type="checkbox" class="month-choice" value="${month.monthKey}" /> ${month.short} ${month.year} · ${money(month.amount)}${month.fine ? " (incl. " + money(month.fine) + " fine)" : ""}</label>`).join("")
      : '<span class="status-pill">All monthly fees paid</span>';
    const payments = state.payments.filter((payment) => payment.studentId === student.studentId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    $("#fee-account").classList.remove("hidden");
    $("#fee-account").innerHTML = `
      <div class="account-grid">
        <section class="panel balance-panel">
          <h3>Fees for ${SCHOOL_YEAR}</h3>
          <div class="balance-total">${money(dueNow)}</div><div class="balance-caption">Overdue monthly fees including late fines</div>
          <div class="due-months">${outstandingRows}</div>
          <button type="button" class="primary-button" id="open-fee-payment" ${payable.length ? "" : "disabled"}>Pay selected month(s) <span>→</span></button>
          <p class="account-note">Late fine is ₹5 per day per unpaid month after the 10th. Future months can be paid in advance.</p>
        </section>
        <section class="panel history-panel">
          <h3>Payment history</h3>
          <div class="table-wrap"><table class="history-table"><thead><tr><th>Date</th><th>For</th><th>Amount</th><th>Reference</th><th>Status</th></tr></thead><tbody>
          ${payments.length ? payments.map((payment) => `<tr><td>${esc(new Date(payment.createdAt).toLocaleDateString("en-IN"))}</td><td>${payment.kind === "admission" ? "Admission fee" : esc(payment.monthLabel)}</td><td><strong>${money(paidAmount(payment))}</strong></td><td>${esc(payment.reference)}</td><td><span class="status-pill ${payment.status === "pending" ? "pending" : ""}">${payment.status === "verified" ? "Verified" : "Awaiting match"}</span></td></tr>`).join("") : '<tr><td colspan="5" class="empty-row">No payments recorded yet.</td></tr>'}
          </tbody></table></div>
          ${pending.length ? `<p class="account-note">${pending.length} submitted payment${pending.length === 1 ? "" : "s"} awaiting bank statement verification.</p>` : ""}
        </section>
      </div>`;
    $("#open-fee-payment").addEventListener("click", () => openFeePayment(student));
  }

  function openFeePayment(student) {
    const selected = $$(".month-choice:checked").map((input) => input.value);
    if (!selected.length) {
      showToast("Select at least one unpaid month.");
      return;
    }
    const dues = getMonthDues(student);
    const chosen = dues.filter((month) => selected.includes(month.monthKey) && !month.paid);
    if (!chosen.length) {
      showToast("Those months are already paid.");
      renderFeeAccount(student);
      return;
    }
    const total = chosen.reduce((sum, month) => sum + month.amount, 0);
    $("#payment-dialog-body").innerHTML = `
      ${chosen.map((month) => `<div class="payment-dialog-detail"><span>${month.name} ${month.year}${month.fine ? " · late fine " + money(month.fine) : ""}</span><strong>${money(month.amount)}</strong></div>`).join("")}
      <div class="payment-dialog-detail"><strong>Total to pay</strong><strong>${money(total)}</strong></div>
      <p class="helper-text">After paying in your preferred app, enter the transaction reference. A matching bank statement entry is needed for automatic verification.</p>
      <form id="monthly-payment-form">
        <label class="field">Payment app<select name="paymentApp"><option>Google Pay</option><option>PhonePe</option><option>Paytm</option><option>Other UPI app</option></select></label>
        <button class="secondary-button payment-launch" id="monthly-pay-now" type="button" ${isAppsScript && portalConfig && portalConfig.schoolUpi ? "" : "disabled"}>Pay ${money(total)} via UPI <span>↗</span></button>
        <label class="field">UTR / transaction reference number<input name="reference" required placeholder="Enter UTR / reference number" /></label>
        <button class="primary-button" type="submit">Submit payment reference <span>→</span></button>
      </form>`;
    const dialog = $("#payment-dialog");
    dialog.showModal();
    $("#monthly-payment-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const formData = new FormData(event.currentTarget);
      const reference = String(formData.get("reference") || "").trim();
      if (!reference) return;
      if (isAppsScript) {
        const monthLabel = chosen.map((month) => month.name + " " + month.year).join(", ");
        backendCall("submitMonthlyPayment", {
          studentId: student.studentId,
          accessToken: student.accessToken,
          monthKeys: chosen.map((month) => month.monthKey),
          monthLabel: monthLabel,
          amount: chosen.reduce((sum, month) => sum + month.baseFee, 0),
          fine: chosen.reduce((sum, month) => sum + month.fine, 0),
          reference: reference,
          paymentApp: String(formData.get("paymentApp"))
        }).then(() => {
          dialog.close();
          return reloadStudentAccount(student);
        }).then(() => showToast("Payment submitted. The school will verify it against the bank statement."))
          .catch((error) => showToast(error.message));
        return;
      }
      if (state.payments.some((payment) => normalizeRef(payment.reference) === normalizeRef(reference))) {
        showToast("That reference number was already submitted.");
        return;
      }
      const createdAt = new Date().toISOString();
      const fine = chosen.reduce((sum, month) => sum + month.fine, 0);
      const amount = chosen.reduce((sum, month) => sum + month.baseFee, 0);
      state.payments.push({
        id: id("PAY"), kind: "monthly", studentId: student.studentId,
        monthKeys: chosen.map((month) => month.monthKey),
        monthLabel: chosen.map((month) => month.name + " " + month.year).join(", "),
        amount, fine, total: amount + fine, monthlyFee: monthlyFeeForStudent(student),
        reference, paymentApp: String(formData.get("paymentApp")), status: "pending", createdAt
      });
      if (!saveState()) return;
      dialog.close();
      renderFeeAccount(student);
      showToast("Payment reference submitted. It will be verified against the bank statement.");
    });
    $("#monthly-pay-now").addEventListener("click", () => {
      const method = $("#monthly-payment-form").elements.paymentApp.value;
      launchUpiPayment(total, method, "School fee " + chosen.map((month) => month.name).join(", "));
    });
  }

  function launchUpiPayment(amount, method, note) {
    if (!portalConfig || !portalConfig.schoolUpi) {
      showToast("School UPI details are not configured.");
      return;
    }
    const params = new URLSearchParams({
      pa: portalConfig.schoolUpi,
      pn: portalConfig.schoolName || "Bokakhat Jatiya Bidyalaya",
      am: Number(amount).toFixed(2),
      cu: "INR",
      tn: note
    });
    const packageNames = {
      "Google Pay": "com.google.android.apps.nbu.paisa.user",
      "PhonePe": "com.phonepe.app",
      "Paytm": "net.one97.paytm"
    };
    const isAndroid = /Android/i.test(navigator.userAgent);
    const packageName = packageNames[method];
    const uri = isAndroid && packageName
      ? "intent://pay?" + params.toString() + "#Intent;scheme=upi;package=" + packageName + ";end"
      : "upi://pay?" + params.toString();
    const link = document.createElement("a");
    link.href = uri;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  function submitAdmission(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget).entries());
    const reference = String(values.reference || "").trim();
    if (!feeStructureReady) {
      showToast("Wait for the school's class fee list to finish loading.");
      return;
    }
    const classFee = findClassFee(values.className);
    if (!classFee) {
      showToast("Select a class from the current school fee structure.");
      return;
    }
    if (isAppsScript) {
      if (classFee.admissionFee == null) {
        showToast("Admission fee is not configured. Check the class Yearly Fee in FEE STRUCTURE.");
        return;
      }
      const form = event.currentTarget;
      backendCall("submitAdmission", values).then(() => {
        form.reset();
        updateClassFeePreview();
        showToast("Application submitted. Payment is pending bank-statement verification and school review.");
        setView("home");
      }).catch((error) => showToast(error.message));
      return;
    }
    showToast("Applications can only be submitted through the hosted school portal.");
    return;
  }

  function normalizeRef(reference) {
    return String(reference || "").trim().replace(/\s+/g, "").toLowerCase();
  }

  function verifyPayment(payment, transaction) {
    payment.status = "verified";
    payment.verifiedAt = new Date().toISOString();
    payment.statementTransactionId = transaction.id;
    transaction.matchedPaymentId = payment.id;
    transaction.matchStatus = "matched";
  }

  function parseCSV(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < text.length; i += 1) {
      const char = text[i];
      if (quoted) {
        if (char === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
        else if (char === '"') quoted = false;
        else cell += char;
      } else if (char === '"') quoted = true;
      else if (char === ",") { row.push(cell); cell = ""; }
      else if (char === "\n" || char === "\r") {
        if (char === "\r" && text[i + 1] === "\n") i += 1;
        row.push(cell); cell = "";
        if (row.some((value) => value.trim() !== "")) rows.push(row);
        row = [];
      } else cell += char;
    }
    if (quoted) throw new Error("CSV contains an unclosed quoted field.");
    if (cell || row.length) {
      row.push(cell);
      if (row.some((value) => value.trim() !== "")) rows.push(row);
    }
    return rows;
  }

  function readStatement(file) {
    const feedback = $("#statement-feedback");
    feedback.classList.remove("error");
    if (!file) return;
    const isPdf = file.name.toLowerCase().endsWith(".pdf");
    if (isPdf) {
      readPdfStatement(file).catch((error) => {
        feedback.textContent = error.message || "Could not extract transactions from the PDF.";
        feedback.classList.add("error");
      });
      return;
    }
    if (!file.name.toLowerCase().endsWith(".csv")) {
      feedback.textContent = "Please select a CSV or PDF statement file.";
      feedback.classList.add("error");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => {
      feedback.textContent = "Could not read the selected file.";
      feedback.classList.add("error");
    };
    reader.onload = () => {
      try {
        const rows = parseCSV(String(reader.result || ""));
        if (rows.length < 2) throw new Error("The statement has no transaction rows.");
        const headers = rows[0].map((header) => header.trim().toLowerCase().replace(/[^a-z0-9]/g, ""));
        const referenceIndex = headers.findIndex((header) => ["reference", "utr", "referencenumber", "transactionreference", "transactionid"].includes(header));
        const amountIndex = headers.findIndex((header) => ["amount", "transactionamount"].includes(header));
        const creditIndex = headers.findIndex((header) => ["credit", "deposit", "depositamt", "creditamt", "depositamount", "creditamount"].includes(header));
        const debitIndex = headers.findIndex((header) => ["debit", "debitamt", "withdrawal", "withdrawalamt", "withdrawalamount", "debitamount"].includes(header));
        const dateIndex = headers.findIndex((header) => ["date", "transactiondate", "valuedate"].includes(header));
        const directionIndex = headers.findIndex((header) => ["direction", "type", "drcr"].includes(header));
        if (referenceIndex < 0 || (amountIndex < 0 && creditIndex < 0 && debitIndex < 0) || dateIndex < 0
          || (amountIndex >= 0 && directionIndex < 0 && creditIndex < 0 && debitIndex < 0)) {
          throw new Error("Include date and reference columns, plus direction with amount or separate credit/debit columns.");
        }
        const records = rows.slice(1).map((cells, index) => {
          const numericValue = (column) => column < 0 ? 0 : Number(String(cells[column] || "").replace(/[₹,\s]/g, "")) || 0;
          let amount = numericValue(amountIndex);
          let direction = directionIndex < 0 ? "credit" : normalizeDirection(cells[directionIndex]);
          if (!amount && creditIndex >= 0 && numericValue(creditIndex)) {
            amount = numericValue(creditIndex);
            direction = "credit";
          }
          if (!amount && debitIndex >= 0 && numericValue(debitIndex)) {
            amount = numericValue(debitIndex);
            direction = "debit";
          }
          const reference = String(cells[referenceIndex] || "").trim();
          const date = normalizeStatementDate(cells[dateIndex]);
          if (!date || !Number.isFinite(amount) || amount <= 0) return null;
          return { date: date, reference: reference, amount: amount, direction: direction, rowNumber: index + 2 };
        }).filter(Boolean);
        if (!records.length) throw new Error("No usable transactions with date, reference and positive amount were found.");
        importStatementRecords(records, file.name, feedback);
      } catch (error) {
        feedback.textContent = error.message || "Could not process this statement.";
        feedback.classList.add("error");
      }
    };
    reader.readAsText(file);
  }

  function normalizeStatementDate(value) {
    const text = String(value || "").trim();
    const dmy = text.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2}|\d{4})(?:\s+.*)?$/);
    if (dmy) {
      const year = dmy[3].length === 2 ? "20" + dmy[3] : dmy[3];
      return year + "-" + dmy[2].padStart(2, "0") + "-" + dmy[1].padStart(2, "0");
    }
    const date = new Date(text);
    return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : "";
  }

  function normalizeDirection(value) {
    const text = String(value || "").toLowerCase();
    return /debit|withdrawal|\bdr\b/.test(text) ? "debit" : "credit";
  }

  async function readPdfStatement(file) {
    const feedback = $("#statement-feedback");
    if (!window.pdfjsLib) throw new Error("The PDF reader could not load. Check your internet connection and try a CSV instead.");
    feedback.textContent = "Reading PDF text and locating transaction columns…";
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    const pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    const transactions = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const lines = groupPdfTextLines(content.items);
      const header = lines.find((line) => /date/.test(line.text.toLowerCase())
        && /(credit|deposit)/.test(line.text.toLowerCase())
        && /(ref|utr|narration|particular|transaction|details)/.test(line.text.toLowerCase()));
      if (!header) continue;
      const creditColumn = findPdfColumn(header.items, ["credit", "deposit"]);
      const debitColumn = findPdfColumn(header.items, ["debit", "withdrawal"]);
      if (!creditColumn) continue;
      lines.forEach((line, lineIndex) => {
        const dateItem = line.items.find((item) => normalizeStatementDate(item.str));
        const date = dateItem && normalizeStatementDate(dateItem.str);
        if (!date) return;
        const lineText = line.items.map((item) => item.str).join(" ");
        const references = lineText.match(/\b\d{12,22}\b/g);
        const reference = references ? references[0] : "";
        const credit = amountInPdfColumn(line.items, creditColumn);
        const debit = debitColumn ? amountInPdfColumn(line.items, debitColumn) : null;
        if (credit > 0) transactions.push({ date, reference, amount: credit, direction: "credit", rowNumber: pageNumber + ":" + (lineIndex + 1) });
        if (debit > 0) transactions.push({ date, reference, amount: debit, direction: "debit", rowNumber: pageNumber + ":" + (lineIndex + 1) });
      });
    }
    if (!transactions.length) {
      throw new Error("No transactions were extracted. The PDF may be scanned or use an unsupported layout; export it as CSV with date, reference, amount, and direction columns.");
    }
    if (!transactions.some((transaction) => transaction.reference)) {
      throw new Error("Transactions were found, but no reference numbers were detectable. Use a CSV export with date, reference, amount, and direction columns.");
    }
    importStatementRecords(transactions, file.name, feedback);
  }

  function groupPdfTextLines(items) {
    const rows = [];
    items.forEach((item) => {
      if (!item.str || !item.str.trim()) return;
      const y = Math.round(item.transform[5] / 2) * 2;
      let row = rows.find((entry) => Math.abs(entry.y - y) <= 2);
      if (!row) {
        row = { y, items: [] };
        rows.push(row);
      }
      row.items.push({ str: item.str.trim(), x: item.transform[4], width: item.width || 0 });
    });
    return rows.map((row) => {
      row.items.sort((a, b) => a.x - b.x);
      row.text = row.items.map((item) => item.str).join(" ");
      return row;
    }).sort((a, b) => b.y - a.y);
  }

  function findPdfColumn(items, labels) {
    const index = items.findIndex((item) => labels.some((label) => item.str.toLowerCase().includes(label)));
    if (index < 0) return null;
    const x = items[index].x;
    const previous = items.slice(0, index).reverse().find((item) => /date|ref|narration|particular|withdrawal|debit|value/.test(item.str.toLowerCase()));
    const next = items.slice(index + 1).find((item) => /balance|withdrawal|debit|credit|deposit|value/.test(item.str.toLowerCase()));
    return {
      left: previous ? (previous.x + x) / 2 : x - 45,
      right: next ? (x + next.x) / 2 : x + 110
    };
  }

  function amountInPdfColumn(items, column) {
    const values = items.filter((item) => item.x >= column.left && item.x < column.right)
      .map((item) => {
        const match = item.str.replace(/[₹\s]/g, "").match(/^\(?([\d,]+(?:\.\d{1,2})?)\)?(?:cr|dr)?$/i);
        return match ? Number(match[1].replace(/,/g, "")) : null;
      }).filter((amount) => amount != null && Number.isFinite(amount) && amount > 0);
    return values.length === 1 ? values[0] : null;
  }

  function importStatementRecords(records, sourceFile, feedback) {
    if (!isAppsScript || !adminToken) {
      feedback.textContent = "Sign in to the hosted admin portal to import bank statements.";
      feedback.classList.add("error");
      return;
    }
    feedback.textContent = "Importing transactions and matching payment references…";
    backendCall("importStatement", records, sourceFile, adminToken).then((result) => {
      feedback.textContent = `${result.imported} transactions saved to STATEMENT; ${result.matched} exact payment match${result.matched === 1 ? "" : "es"} verified.`;
      return refreshAdminData();
    }).catch((error) => {
      feedback.textContent = error.message;
      feedback.classList.add("error");
    });
  }

  function reloadStudentAccount(student) {
    return backendCall("lookupStudent", {
      mode: "id", studentId: student.studentId, dob: student.dob
    }).then((result) => {
      if (!result) throw new Error("Could not reload the student account.");
      state.payments = result.payments;
      state.submissions = result.submissions || [];
      result.student.accessToken = result.accessToken;
      renderFeeAccount(result.student);
    });
  }

  function enrollApplication(applicationId) {
    if (isAppsScript) {
      backendCall("approveApplication", applicationId, adminToken).then((student) => {
        showToast("Student enrolled as " + student.studentId + " · Roll " + student.rollNumber + ".");
        return refreshAdminData();
      }).catch((error) => showToast(error.message));
      return;
    }
    const application = state.applications.find((item) => item.applicationId === applicationId);
    const admissionPayment = state.payments.find((payment) => payment.applicationId === applicationId && payment.kind === "admission");
    if (!application || !admissionPayment || admissionPayment.status !== "verified") {
      showToast("Admission payment must match the statement before enrollment.");
      return;
    }
    const student = {
      studentId: nextStudentId(),
      rollNumber: nextRoll(application.className),
      name: application.name,
      className: application.className,
      caste: application.caste || "",
      classMonthlyFee: application.classMonthlyFee,
      classYearlyFee: application.classYearlyFee,
      guardian: application.guardian,
      phone: application.phone,
      dob: application.dob,
      gender: application.gender,
      address: application.address,
      applicationId,
      admittedAt: new Date().toISOString(),
      admitCardIssued: false
    };
    state.students.push(student);
    application.status = "approved";
    application.studentId = student.studentId;
    application.rollNumber = student.rollNumber;
    if (!saveState()) return;
    renderAdmin();
    showToast("Student enrolled as " + student.studentId + " · Roll " + student.rollNumber + ".");
  }

  function nextStudentId() {
    let number = state.students.length + 1;
    let candidate = "BJV-" + SCHOOL_YEAR_START + "-" + String(number).padStart(3, "0");
    while (state.students.some((student) => student.studentId === candidate)) {
      number += 1;
      candidate = "BJV-" + SCHOOL_YEAR_START + "-" + String(number).padStart(3, "0");
    }
    return candidate;
  }

  function nextRoll(className) {
    return String(state.students.filter((student) => student.className === className)
      .reduce((max, student) => Math.max(max, Number(student.rollNumber) || 0), 0) + 1);
  }

  function issueAdmitCard(studentId) {
    if (isAppsScript) {
      backendCall("issueAdmitCard", studentId, adminToken).then(() => {
        showToast("Admit card issued.");
        return refreshAdminData();
      }).catch((error) => showToast(error.message));
      return;
    }
    const student = state.students.find((item) => item.studentId === studentId);
    if (!student || studentHasDues(student)) {
      showToast("Clear all school dues before issuing the admit card.");
      return;
    }
    student.admitCardIssued = true;
    student.admitCardIssuedAt = new Date().toISOString();
    if (!saveState()) return;
    renderAdmin();
    showToast("Admit card issued for " + student.name + ".");
  }

  function renderAdmin() {
    if (!isAppsScript) {
      $("#admin-login-panel").classList.remove("hidden");
      $("#admin-workspace").classList.add("hidden");
      $("#admin-login-feedback").textContent = "Admin features are available only in the hosted Apps Script portal.";
      return;
    }
    if (!adminToken) {
      $("#admin-login-panel").classList.remove("hidden");
      $("#admin-workspace").classList.add("hidden");
      return;
    }
    $("#admin-login-panel").classList.add("hidden");
    $("#admin-workspace").classList.remove("hidden");
    const pendingApps = state.applications.filter((application) => application.status === "pending");
    const pendingPayments = (state.submissions || []).filter((payment) => payment.status === "pending").length;
    $("#admin-stats").innerHTML = `
      <div class="panel stat-card"><span>Applications to review</span><strong>${pendingApps.length}</strong><small>Student verification is manual</small></div>
      <div class="panel stat-card"><span>Payments to match</span><strong>${pendingPayments}</strong><small>Automatically matched from statement</small></div>
      <div class="panel stat-card"><span>Enrolled students</span><strong>${state.students.length}</strong><small>Across all classes</small></div>`;
    $("#application-count").textContent = pendingApps.length + " application" + (pendingApps.length === 1 ? "" : "s");
    $("#students-count").textContent = state.students.length + " student" + (state.students.length === 1 ? "" : "s");
    $("#applications-table").innerHTML = pendingApps.length ? `<table class="admin-table"><thead><tr><th>Student</th><th>Class</th><th>Caste</th><th>Guardian</th><th>Submitted</th><th>Payment</th><th>Action</th></tr></thead><tbody>${pendingApps.map((application) => {
      const payment = state.payments.find((item) => item.applicationId === application.applicationId && item.kind === "admission");
      const verified = payment && payment.status === "verified";
      return `<tr><td><strong>${esc(application.name)}</strong><br><span>${esc(application.applicationId)}</span></td><td>${esc(application.className)}</td><td>${esc(application.caste || "—")}</td><td>${esc(application.guardian)}<br><span>${esc(application.phone)}</span></td><td>${esc(new Date(application.createdAt).toLocaleDateString("en-IN"))}</td><td><span class="status-pill ${verified ? "" : "pending"}">${verified ? "Verified" : "Awaiting match"}</span><br><span>${money(application.feeAmount)}</span></td><td class="action-cell"><button class="small-button" data-enroll="${esc(application.applicationId)}" ${verified ? "" : "disabled title=\"Payment must be verified first\""}>Approve & enroll</button></td></tr>`;
    }).join("")}</tbody></table>` : '<div class="empty-row">No new admission applications.</div>';
    $("#students-table").innerHTML = state.students.length ? `<table class="admin-table"><thead><tr><th>Student ID</th><th>Student</th><th>Class / roll</th><th>Fee status</th><th>Admit card</th></tr></thead><tbody>${state.students.map((student) => {
      const dues = studentHasDues(student);
      const issued = student.admitCardIssued;
      return `<tr><td><strong>${esc(student.studentId)}</strong></td><td>${esc(student.name)}<br><span>${esc(student.guardian)}${student.caste ? " · " + esc(student.caste) : ""}</span></td><td>${esc(student.className)} / ${esc(student.rollNumber)}</td><td><span class="status-pill ${dues ? "unpaid" : ""}">${dues ? "Dues remaining" : "Clear"}</span></td><td>${issued ? '<span class="status-pill">Issued</span>' : `<button class="small-button" data-issue="${esc(student.studentId)}" ${dues ? "disabled title=\"Clear all dues first\"" : ""}>Issue card</button>`}</td></tr>`;
    }).join("")}</tbody></table>` : '<div class="empty-row">Verified students will appear here after enrollment.</div>';
    const recent = state.statementTransactions.slice().reverse().slice(0, 30);
    $("#statement-table").innerHTML = recent.length ? `<table class="admin-table"><thead><tr><th>Date</th><th>Reference</th><th>Amount</th><th>Direction</th><th>Match</th></tr></thead><tbody>${recent.map((item) => `<tr><td>${esc(item.date || "—")}</td><td>${esc(item.reference || "—")}</td><td>${money(item.amount)}</td><td>${esc(item.direction || "credit")}</td><td><span class="status-pill ${item.matchStatus === "matched" ? "" : "pending"}">${esc(item.matchStatus || "unmatched")}</span></td></tr>`).join("")}</tbody></table>` : '<div class="empty-row">Imported statement rows will appear here.</div>';
  }

  function refreshAdminData() {
    if (!adminToken) return Promise.resolve();
    return backendCall("getAdminData", adminToken).then((data) => {
      state.applications = data.applications || [];
      state.students = data.students || [];
      state.submissions = data.submissions || [];
      state.payments = data.payments || [];
      state.statementTransactions = data.statementTransactions || [];
      populateClassOptions();
      renderAdmin();
    });
  }

  function handleAdminLogin(event) {
    event.preventDefault();
    const feedback = $("#admin-login-feedback");
    feedback.classList.remove("error");
    feedback.textContent = "Signing in…";
    backendCall("adminLogin", $("#admin-passphrase").value).then((token) => {
      adminToken = token;
      $("#admin-passphrase").value = "";
      return refreshAdminData();
    }).then(() => {
      feedback.textContent = "";
    }).catch((error) => {
      adminToken = "";
      feedback.textContent = error.message;
      feedback.classList.add("error");
    });
  }

  function handleAdminLogout() {
    const token = adminToken;
    adminToken = "";
    state.applications = [];
    state.students = [];
    state.submissions = [];
    state.payments = [];
    state.statementTransactions = [];
    backendCall("logoutAdmin", token).catch((error) => console.error("Could not end the admin session.", error))
      .finally(() => renderAdmin());
  }

  function searchStudent(event) {
    event.preventDefault();
    const mode = $("#lookup-mode").value;
    if (isAppsScript) {
      const query = {
        mode: mode,
        studentId: $("#lookup-id").value.trim(),
        className: $("#lookup-class").value,
        rollNumber: $("#lookup-roll").value.trim(),
        dob: $("#lookup-dob").value
      };
      backendCall("lookupStudent", query).then((result) => {
        $("#fee-account").classList.add("hidden");
        if (!result) {
          $("#fees-empty").classList.remove("hidden");
          $("#student-result").classList.remove("hidden");
          $("#student-result").innerHTML = '<div class="panel prototype-note"><span>ⓘ</span><span>No enrolled student matched those details. Check the ID/class, roll number, and date of birth.</span></div>';
          currentStudent = null;
          return;
        }
        state.payments = result.payments || [];
        state.submissions = result.submissions || [];
        result.student.accessToken = result.accessToken;
        renderFeeAccount(result.student);
      }).catch((error) => showToast(error.message));
      return;
    }
    const student = mode === "id"
      ? state.students.find((item) => item.studentId.toLowerCase() === $("#lookup-id").value.trim().toLowerCase())
      : state.students.find((item) => item.className === $("#lookup-class").value && String(item.rollNumber) === $("#lookup-roll").value.trim());
    $("#fee-account").classList.add("hidden");
    if (!student) {
      $("#fees-empty").classList.remove("hidden");
      $("#student-result").classList.remove("hidden");
      $("#student-result").innerHTML = '<div class="panel prototype-note"><span>ⓘ</span><span>No enrolled student found. Check the student ID or class and roll number, or contact the school office.</span></div>';
      currentStudent = null;
      return;
    }
    renderFeeAccount(student);
  }

  function handleAdmitLookup(event) {
    event.preventDefault();
    const studentId = $("#admit-student-id").value.trim().toLowerCase();
    if (isAppsScript) {
      const result = $("#admit-result");
      backendCall("lookupStudent", { mode: "id", studentId: studentId, dob: $("#admit-student-dob").value }).then((record) => {
        if (!record) {
          result.innerHTML = '<p class="statement-feedback error">No student matched those details.</p>';
          return;
        }
        state.payments = record.payments || [];
        const student = record.student;
        student.accessToken = record.accessToken;
        if (!student.admitCardIssued) {
          result.innerHTML = '<p class="statement-feedback">Your admit card has not been issued yet. Contact the school office.</p>';
          return;
        }
        if (studentHasDues(student)) {
          result.innerHTML = '<p class="statement-feedback error">There are outstanding dues. Please contact the school office.</p>';
          return;
        }
        result.innerHTML = `<p class="statement-feedback">Admit card is ready for ${esc(student.name)}.</p><button class="primary-button" id="download-admit-card" type="button">Download admit card <span>↓</span></button>`;
        $("#download-admit-card").addEventListener("click", () => downloadAdmitCard(student));
      }).catch((error) => {
        result.innerHTML = `<p class="statement-feedback error">${esc(error.message)}</p>`;
      });
      return;
    }
    const student = state.students.find((item) => item.studentId.toLowerCase() === studentId);
    const result = $("#admit-result");
    if (!student) {
      result.innerHTML = '<p class="statement-feedback error">No student found with that ID.</p>';
      return;
    }
    if (!student.admitCardIssued) {
      result.innerHTML = '<p class="statement-feedback">Your admit card has not been issued yet. Contact the school office.</p>';
      return;
    }
    if (studentHasDues(student)) {
      result.innerHTML = '<p class="statement-feedback error">There are outstanding dues. Please contact the school office.</p>';
      return;
    }
    result.innerHTML = `<p class="statement-feedback">Admit card is ready for ${esc(student.name)}.</p><button class="primary-button" id="download-admit-card" type="button">Download admit card <span>↓</span></button>`;
    $("#download-admit-card").addEventListener("click", () => downloadAdmitCard(student));
  }

  function downloadAdmitCard(student) {
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Admit Card - ${esc(student.studentId)}</title><style>body{font:16px Arial,sans-serif;color:#24352c;padding:40px}.card{max-width:680px;margin:20px auto;border:2px solid #287458;padding:36px;text-align:center}.school{font-size:13px;letter-spacing:2px;color:#287458}.title{border-top:1px solid #ddd;border-bottom:1px solid #ddd;padding:14px;margin:24px 0}.details{text-align:left;line-height:2}.footer{margin-top:42px;display:flex;justify-content:space-between;font-size:12px}@media print{body{padding:0}}</style></head><body><main class="card"><p class="school">BOKAKHAT JATIYA BIDYALAYA · ${SCHOOL_YEAR}</p><h1>EXAMINATION ADMIT CARD</h1><div class="title">Student copy</div><div class="details"><b>Student name:</b> ${esc(student.name)}<br><b>Student ID:</b> ${esc(student.studentId)}<br><b>Class:</b> ${esc(student.className)}<br><b>Roll number:</b> ${esc(student.rollNumber)}<br><b>Academic year:</b> ${SCHOOL_YEAR}</div><div class="footer"><span>Generated ${new Date().toLocaleDateString("en-IN")}</span><span>School authority</span></div></main></body></html>`;
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "BJV-Admit-Card-" + student.studentId + ".html";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(link.href);
  }

  function handleAdminTableClick(event) {
    const enroll = event.target.closest("[data-enroll]");
    if (enroll && !enroll.disabled) enrollApplication(enroll.dataset.enroll);
    const issue = event.target.closest("[data-issue]");
    if (issue && !issue.disabled) issueAdmitCard(issue.dataset.issue);
  }

  $$(".nav-link, [data-view]").forEach((element) => {
    element.addEventListener("click", () => setView(element.dataset.view));
  });
  $("#admin-toggle").addEventListener("click", () => setView($("#admin-toggle").getAttribute("aria-pressed") === "true" ? "home" : "admin"));
  $("#admission-form").addEventListener("submit", submitAdmission);
  $("#admission-class").addEventListener("change", updateClassFeePreview);
  $("#student-lookup").addEventListener("submit", searchStudent);
  $("#lookup-mode").addEventListener("change", (event) => {
    const byRoll = event.target.value === "roll";
    $("#student-id-field").classList.toggle("hidden", byRoll);
    $("#student-roll-fields").classList.toggle("hidden", !byRoll);
  });
  $("#admit-lookup-form").addEventListener("submit", handleAdmitLookup);
  $("#admin-login-form").addEventListener("submit", handleAdminLogin);
  $("#admin-logout").addEventListener("click", handleAdminLogout);
  $("#statement-file").addEventListener("change", (event) => readStatement(event.target.files[0]));
  $("#admission-pay-now").addEventListener("click", () => {
    const fee = findClassFee($("#admission-class").value);
    if (!fee || fee.admissionFee == null) {
      showToast('Admission fee is not configured in the FEE STRUCTURE tab.');
      return;
    }
    launchUpiPayment(fee.admissionFee, $('input[name="paymentApp"]:checked').value, "Admission fee");
  });
  $("#applications-table").addEventListener("click", handleAdminTableClick);
  $("#students-table").addEventListener("click", handleAdminTableClick);
  $("#payment-dialog").addEventListener("click", (event) => {
    if (event.target === $("#payment-dialog")) $("#payment-dialog").close();
  });

  document.title = "Bokakhat Jatiya Bidyalaya | Student Portal";
  populateClassOptions();
  refreshFees();
  loadFeeStructure();
})();
