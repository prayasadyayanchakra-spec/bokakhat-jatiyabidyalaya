const PORTAL_SPREADSHEET_ID = "1NtRel6KCt-wdNNVIgyRFSgBLJf12drymHPCpd4DGyOg";
const PORTAL_SCHOOL_UPI = "6698550886@indianbk";
const PORTAL_ADMIN_EMAIL = "bokakhatbidyalaya2004@gmail.com";
const PORTAL_YEAR_START = 2026;
const PORTAL_SHEETS = {
  applications: {
    name: "STUDENT APPLICATION",
    headers: ["Application ID", "Submitted At", "Name", "DOB", "Class", "Caste", "Gender", "Guardian", "Phone", "Address", "Admission Fee", "Reference", "Payment App", "Payment Status", "Review Status", "Student ID", "Roll Number"]
  },
  students: {
    name: "STUDENTS",
    headers: ["Student ID", "Roll Number", "Name", "Class", "Caste", "Guardian", "Phone", "DOB", "Gender", "Address", "Application ID", "Enrolled At", "Admit Card Issued", "Admit Card Issued At"]
  },
  submissions: {
    name: "PAYMENT SUBMISSION",
    headers: ["Submission ID", "Kind", "Application ID", "Student ID", "Student Name", "Class", "Roll Number", "Month Keys", "Month Label", "Amount", "Fine", "Total", "Reference", "Payment App", "Submitted At", "Status", "Verified At", "Statement Transaction ID"]
  },
  payments: {
    name: "PAYMENTS",
    headers: ["Submission ID", "Kind", "Application ID", "Student ID", "Student Name", "Class", "Roll Number", "Month Keys", "Month Label", "Amount", "Fine", "Total", "Reference", "Payment App", "Submitted At", "Verified At", "Statement Transaction ID"]
  },
  statement: {
    name: "STATEMENT",
    headers: ["Transaction ID", "Transaction Date", "Reference", "Amount", "Direction", "Imported At", "Source File", "Row Number", "Match Status", "Matched Submission ID"]
  }
};

function doGet() {
  let html = HtmlService.createHtmlOutputFromFile("index").getContent();
  html = inlineAsset_(html, 'styles.css', "styles");
  html = inlineAsset_(html, 'class-fees.css', "class-fees");
  html = inlineAsset_(html, 'app.js', "app");
  return HtmlService.createHtmlOutput(html)
    .setTitle("Bokakhat Jatiya Bidyalaya | Student Portal")
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}

function inlineAsset_(html, assetPath, gasFile) {
  const content = HtmlService.createHtmlOutputFromFile(gasFile).getContent();
  const assetPattern = '<(?:link|script)[^>]+(?:href|src)="[^"]*' + assetPath.replace(".", "\\.") + '"[^>]*>(?:\\s*</script>)?';
  const updated = html.replace(new RegExp(assetPattern), function () { return content; });
  if (updated === html) throw new Error('Could not embed required web asset "' + assetPath + '".');
  return updated;
}

function initializePortalSheets() {
  const spreadsheet = SpreadsheetApp.openById(PORTAL_SPREADSHEET_ID);
  Object.keys(PORTAL_SHEETS).forEach(function (key) {
    const config = PORTAL_SHEETS[key];
    let sheet = spreadsheet.getSheetByName(config.name);
    if (!sheet) sheet = spreadsheet.insertSheet(config.name);
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, config.headers.length).setValues([config.headers]);
      sheet.setFrozenRows(1);
    } else {
      const current = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
      const normalized = current.map(normalizeHeader_);
      config.headers.forEach(function (header) {
        if (normalized.indexOf(normalizeHeader_(header)) < 0) {
          sheet.getRange(1, sheet.getLastColumn() + 1).setValue(header);
          normalized.push(normalizeHeader_(header));
        }
      });
      sheet.setFrozenRows(1);
    }
  });
  return "Portal tabs are ready. The existing FEE STRUCTURE tab was not changed.";
}

function configureAdminPassphrase() {
  const ui = SpreadsheetApp.getUi();
  const response = ui.prompt(
    "Set admin passphrase",
    "Enter a unique passphrase of at least 12 characters. It is stored as a hash and is never logged.",
    ui.ButtonSet.OK_CANCEL
  );
  if (response.getSelectedButton() !== ui.Button.OK) return "Admin passphrase setup cancelled.";
  const passphrase = response.getResponseText();
  if (passphrase.length < 12) throw new Error("Choose a passphrase with at least 12 characters.");
  PropertiesService.getScriptProperties().setProperty("ADMIN_PASSWORD_SHA256", digest_(passphrase));
  return "Admin passphrase configured.";
}

function getPortalConfig() {
  return {
    feeStructure: getFeeStructure_(),
    schoolYear: "2026–27",
    schoolUpi: PORTAL_SCHOOL_UPI,
    schoolName: "Bokakhat Jatiya Bidyalaya"
  };
}

function getFeeStructure_() {
  const sheet = SpreadsheetApp.openById(PORTAL_SPREADSHEET_ID).getSheetByName("FEE STRUCTURE");
  if (!sheet || sheet.getLastRow() < 2) throw new Error('The "FEE STRUCTURE" tab is missing or empty.');
  const rows = sheet.getDataRange().getDisplayValues();
  const headers = rows[0].map(normalizeHeader_);
  const classIndex = headers.indexOf("class");
  const monthlyIndex = headers.indexOf("monthlyfee");
  const yearlyIndex = headers.indexOf("yearlyfee");
  if (classIndex < 0 || monthlyIndex < 0 || yearlyIndex < 0) {
    throw new Error('FEE STRUCTURE needs CLASS, Monthly Fee, and Yearly Fee columns.');
  }
  const fees = [];
  const seen = {};
  rows.slice(1).forEach(function (row) {
    const className = String(row[classIndex] || "").trim();
    const monthlyFee = parseAmount_(row[monthlyIndex]);
    const yearlyFee = parseAmount_(row[yearlyIndex]);
    const key = className.toLowerCase();
    if (!className || monthlyFee === null || yearlyFee === null || seen[key]) return;
    seen[key] = true;
    fees.push({ className: className, monthlyFee: monthlyFee, yearlyFee: yearlyFee, admissionFee: yearlyFee });
  });
  if (!fees.length) throw new Error("FEE STRUCTURE has no usable fee rows.");
  return fees;
}

function getAdminData(token) {
  requireAdmin_(token);
  const feeRows = getFeeStructure_();
  const students = readRecords_("students").map(function (student) {
    const fee = feeRows.find(function (row) { return row.className === student.className; });
    student.classMonthlyFee = fee ? fee.monthlyFee : null;
    student.classYearlyFee = fee ? fee.yearlyFee : null;
    return student;
  });
  return {
    applications: readRecords_("applications"),
    students: students,
    submissions: readRecords_("submissions"),
    payments: readRecords_("payments"),
    statementTransactions: readRecords_("statement")
  };
}

function lookupStudent(query) {
  enforceLookupRateLimit_();
  const input = query || {};
  const students = readRecords_("students");
  const dob = normalizeDate_(input.dob);
  let student;
  if (!dob) throw new Error("Enter the student's date of birth to verify this lookup.");
  if (input.mode === "roll") {
    student = students.find(function (item) {
      return String(item.className).toLowerCase() === String(input.className || "").trim().toLowerCase()
        && String(item.rollNumber) === String(input.rollNumber || "").trim()
        && normalizeDate_(item.dob) === dob;
    });
  } else {
    const studentId = String(input.studentId || "").trim().toLowerCase();
    student = students.find(function (item) {
      return String(item.studentId).toLowerCase() === studentId && normalizeDate_(item.dob) === dob;
    });
  }
  if (!student) return null;
  const accessToken = Utilities.getUuid() + Utilities.getUuid();
  CacheService.getScriptCache().put("student-token-" + digest_(accessToken), student.studentId, 1800);
  const verifiedPayments = readRecords_("payments").filter(function (payment) {
    return payment.studentId === student.studentId;
  }).map(publicPayment_);
  const pendingPayments = readRecords_("submissions").filter(function (payment) {
    return payment.studentId === student.studentId && payment.status === "pending";
  }).map(publicPayment_);
  const classFees = getFeeStructure_().find(function (row) { return row.className === student.className; });
  return {
    student: {
      studentId: student.studentId, rollNumber: student.rollNumber, name: student.name,
      className: student.className, dob: student.dob, applicationId: student.applicationId,
      classMonthlyFee: classFees ? classFees.monthlyFee : null,
      classYearlyFee: classFees ? classFees.yearlyFee : null,
      admitCardIssued: student.admitCardIssued === true || String(student.admitCardIssued).toLowerCase() === "true"
    },
    payments: verifiedPayments.concat(pendingPayments),
    accessToken: accessToken
  };
}

function submitAdmission(payload) {
  return withPortalLock_(function () { return submitAdmissionLocked_(payload); });
}

function submitAdmissionLocked_(payload) {
  enforceSubmissionRateLimit_();
  const data = payload || {};
  const fees = getFeeStructure_();
  const fee = fees.find(function (row) { return row.className === String(data.className || "").trim(); });
  if (!fee) throw new Error("Choose a class from the current FEE STRUCTURE tab.");
  if (fee.admissionFee === null) throw new Error("The class Yearly Fee is not configured in FEE STRUCTURE.");
  validateReference_(data.reference);
  if (referenceExists_(data.reference)) throw new Error("That transaction reference was already submitted.");
  ["name", "dob", "className", "guardian", "phone", "address"].forEach(function (key) {
    if (!String(data[key] || "").trim()) throw new Error("Complete all required student details.");
  });
  const applicationId = newId_("APP");
  const submissionId = newId_("PAY");
  const now = new Date();
  const application = {
    applicationId: applicationId, createdAt: now.toISOString(), name: clean_(data.name),
    dob: normalizeDate_(data.dob), className: fee.className, caste: clean_(data.caste),
    gender: clean_(data.gender), guardian: clean_(data.guardian), phone: clean_(data.phone),
    address: clean_(data.address), feeAmount: fee.admissionFee, reference: clean_(data.reference),
    paymentApp: clean_(data.paymentApp), paymentStatus: "pending", status: "pending"
  };
  appendRecord_("applications", {
    "Application ID": application.applicationId, "Submitted At": now, "Name": application.name,
    "DOB": application.dob, "Class": application.className, "Caste": application.caste,
    "Gender": application.gender, "Guardian": application.guardian, "Phone": application.phone,
    "Address": application.address, "Admission Fee": fee.admissionFee, "Reference": application.reference,
    "Payment App": application.paymentApp, "Payment Status": "pending", "Review Status": "pending",
    "Student ID": "", "Roll Number": ""
  });
  appendRecord_("submissions", {
    "Submission ID": submissionId, "Kind": "admission", "Application ID": applicationId,
    "Student ID": "", "Student Name": application.name, "Class": application.className,
    "Roll Number": "", "Month Keys": "", "Month Label": "Admission fee",
    "Amount": fee.admissionFee, "Fine": 0, "Total": fee.admissionFee,
    "Reference": application.reference, "Payment App": application.paymentApp,
    "Submitted At": now, "Status": "pending", "Verified At": "", "Statement Transaction ID": ""
  });
  return { applicationId: applicationId, amount: fee.admissionFee };
}

function submitMonthlyPayment(payload) {
  return withPortalLock_(function () { return submitMonthlyPaymentLocked_(payload); });
}

function submitMonthlyPaymentLocked_(payload) {
  enforceSubmissionRateLimit_();
  const data = payload || {};
  validateReference_(data.reference);
  if (referenceExists_(data.reference)) throw new Error("That transaction reference was already submitted.");
  const records = readRecords_("students");
  const student = records.find(function (item) { return item.studentId === String(data.studentId || ""); });
  if (!student) throw new Error("Student record not found.");
  const monthKeys = Array.isArray(data.monthKeys) ? data.monthKeys : [];
  if (!monthKeys.length || monthKeys.some(function (key) { return !/^\d{4}-\d{2}$/.test(key); })) {
    throw new Error("Select at least one valid fee month.");
  }
  if (new Set(monthKeys).size !== monthKeys.length) throw new Error("A fee month was selected more than once.");
  requireStudentAccess_(data.accessToken, student.studentId);
  const existing = readRecords_("submissions").filter(function (payment) {
    return payment.studentId === student.studentId && payment.kind === "monthly";
  }).reduce(function (set, payment) {
    String(payment.monthKeys || "").split(",").filter(Boolean).forEach(function (key) { set[key] = true; });
    return set;
  }, {});
  if (monthKeys.some(function (key) { return existing[key]; })) throw new Error("One or more selected months are already paid.");
  const fees = getFeeStructure_().find(function (row) { return row.className === student.className; });
  if (!fees) throw new Error("The student's class is missing from FEE STRUCTURE.");
  const fine = monthKeys.reduce(function (sum, key) { return sum + lateFineForMonth_(key); }, 0);
  const amount = monthKeys.length * fees.monthlyFee;
  if (Number(data.amount) !== amount) {
    throw new Error("Fee totals changed. Refresh the student account and try again.");
  }
  const now = new Date();
  const submissionId = newId_("PAY");
  appendRecord_("submissions", {
    "Submission ID": submissionId, "Kind": "monthly", "Application ID": student.applicationId,
    "Student ID": student.studentId, "Student Name": student.name, "Class": student.className,
    "Roll Number": student.rollNumber, "Month Keys": monthKeys.join(","),
    "Month Label": clean_(data.monthLabel), "Amount": amount, "Fine": fine, "Total": amount + fine,
    "Reference": clean_(data.reference), "Payment App": clean_(data.paymentApp),
    "Submitted At": now, "Status": "pending", "Verified At": "", "Statement Transaction ID": ""
  });
  return { submissionId: submissionId };
}

function importStatement(transactions, sourceFile, token) {
  return withPortalLock_(function () { return importStatementLocked_(transactions, sourceFile, token); });
}

function importStatementLocked_(transactions, sourceFile, token) {
  requireAdmin_(token);
  if (!Array.isArray(transactions) || !transactions.length) throw new Error("No statement transactions were provided.");
  const submissions = readRecords_("submissions");
  const existingRefs = readRecords_("statement").reduce(function (set, row) {
    set[normalizeReference_(row.reference)] = true;
    return set;
  }, {});
  const importedAt = new Date();
  let matched = 0;
  const imported = [];
  const statementRows = [];
  const verifiedRows = [];
  transactions.forEach(function (item, index) {
    const reference = clean_(item.reference);
    const amount = parseAmount_(item.amount);
    const date = normalizeDate_(item.date);
    if (!date || amount === null || amount <= 0) return;
    const direction = String(item.direction || "credit").toLowerCase() === "debit" ? "debit" : "credit";
    const normalized = normalizeReference_(reference);
    const duplicateKey = normalized || (date + "|" + amount + "|" + String(item.rowNumber || index));
    if (existingRefs[duplicateKey]) return;
    existingRefs[duplicateKey] = true;
    const id = newId_("STMT");
    const candidates = submissions.filter(function (payment) {
      return direction === "credit" && reference && payment.status === "pending"
        && normalizeReference_(payment.reference) === normalized
        && Number(payment.total) === amount;
    });
    let status = "unmatched";
    let matchedId = "";
    if (candidates.length === 1) {
      const submission = candidates[0];
      const verifiedAt = new Date();
      submission.status = "verified";
      submission.verifiedAt = verifiedAt.toISOString();
      submission.statementTransactionId = id;
      updateSubmission_(submission);
      verifiedRows.push(verifiedPaymentValues_(submission, verifiedAt, id));
      if (submission.kind === "admission") updateApplicationPayment_(submission.applicationId);
      status = "matched";
      matchedId = submission.submissionId;
      matched += 1;
    } else if (candidates.length > 1) {
      status = "ambiguous";
    }
    statementRows.push({
      "Transaction ID": id, "Transaction Date": date || "", "Reference": reference,
      "Amount": amount, "Direction": direction, "Imported At": importedAt, "Source File": clean_(sourceFile),
      "Row Number": Number(item.rowNumber) || index + 1, "Match Status": status,
      "Matched Submission ID": matchedId
    });
    imported.push({ id: id, date: date, reference: reference, amount: amount, matchStatus: status });
  });
  if (!imported.length) throw new Error("No unique transactions with date, reference and positive amount were found.");
  appendRecords_("statement", statementRows);
  appendRecords_("payments", verifiedRows);
  return { imported: imported.length, matched: matched, transactions: imported };
}

function approveApplication(applicationId, token) {
  return withPortalLock_(function () { return approveApplicationLocked_(applicationId, token); });
}

function approveApplicationLocked_(applicationId, token) {
  requireAdmin_(token);
  const applications = readRecords_("applications");
  const application = applications.find(function (row) { return row.applicationId === applicationId; });
  const submission = readRecords_("submissions").find(function (row) {
    return row.applicationId === applicationId && row.kind === "admission";
  });
  if (!application || !submission || submission.status !== "verified") {
    throw new Error("Admission payment must be verified before the student can be enrolled.");
  }
  if (application.status === "approved") throw new Error("This application has already been approved.");
  const students = readRecords_("students");
  const number = nextStudentNumber_(students);
  const studentId = "BJV-" + PORTAL_YEAR_START + "-" + String(number).padStart(3, "0");
  const roll = 1 + students.filter(function (student) { return student.className === application.className; })
    .reduce(function (max, student) { return Math.max(max, Number(student.rollNumber) || 0); }, 0);
  const now = new Date();
  appendRecord_("students", {
    "Student ID": studentId, "Roll Number": String(roll), "Name": application.name,
    "Class": application.className, "Caste": application.caste, "Guardian": application.guardian,
    "Phone": application.phone, "DOB": application.dob, "Gender": application.gender,
    "Address": application.address, "Application ID": applicationId, "Enrolled At": now,
    "Admit Card Issued": false, "Admit Card Issued At": ""
  });
  const applicationRow = findRow_("applications", "Application ID", applicationId);
  setCell_("applications", applicationRow, "Review Status", "approved");
  setCell_("applications", applicationRow, "Student ID", studentId);
  setCell_("applications", applicationRow, "Roll Number", String(roll));
  return { studentId: studentId, rollNumber: String(roll) };
}

function issueAdmitCard(studentId, token) {
  return withPortalLock_(function () { return issueAdmitCardLocked_(studentId, token); });
}

function issueAdmitCardLocked_(studentId, token) {
  requireAdmin_(token);
  const student = readRecords_("students").find(function (row) { return row.studentId === studentId; });
  if (!student) throw new Error("Student record not found.");
  const due = dueMonthKeys_(student);
  const paid = readRecords_("payments").filter(function (payment) {
    return payment.studentId === studentId && payment.kind === "monthly";
  }).reduce(function (set, payment) {
    String(payment.monthKeys || "").split(",").filter(Boolean).forEach(function (key) { set[key] = true; });
    return set;
  }, {});
  if (due.some(function (key) { return !paid[key]; })) throw new Error("Clear all monthly dues before issuing the admit card.");
  const row = findRow_("students", "Student ID", studentId);
  setCell_("students", row, "Admit Card Issued", true);
  setCell_("students", row, "Admit Card Issued At", new Date());
  return true;
}

function adminLogin(passphrase) {
  const props = PropertiesService.getScriptProperties();
  const expected = props.getProperty("ADMIN_PASSWORD_SHA256");
  if (!expected) throw new Error("Admin sign-in is not configured. Run configureAdminPassphrase() from the bound Apps Script editor.");
  const activeEmail = String(Session.getActiveUser().getEmail() || "").toLowerCase();
  if (activeEmail && activeEmail !== PORTAL_ADMIN_EMAIL.toLowerCase()) {
    throw new Error("This Google account is not authorized for school administration.");
  }
  const userKey = Session.getTemporaryActiveUserKey() || "anonymous";
  const cache = CacheService.getScriptCache();
  const attemptKey = "login-attempts-" + digest_(userKey);
  const attempts = Number(cache.get(attemptKey) || 0);
  if (attempts >= 5) throw new Error("Too many sign-in attempts. Try again in 15 minutes.");
  const supplied = digest_(String(passphrase || ""));
  if (!constantTimeEqual_(expected, supplied)) {
    cache.put(attemptKey, String(attempts + 1), 900);
    throw new Error("Incorrect admin passphrase.");
  }
  cache.remove(attemptKey);
  const token = Utilities.getUuid() + Utilities.getUuid();
  cache.put("admin-token-" + digest_(token), "authorized", 21600);
  return token;
}

function logoutAdmin(token) {
  if (token) CacheService.getScriptCache().remove("admin-token-" + digest_(token));
}

function requireAdmin_(token) {
  const valid = token && CacheService.getScriptCache().get("admin-token-" + digest_(token)) === "authorized";
  if (!valid) throw new Error("Admin session expired. Sign in again.");
}

function requireStudentAccess_(token, studentId) {
  const authorizedStudent = token && CacheService.getScriptCache().get("student-token-" + digest_(token));
  if (!authorizedStudent || authorizedStudent !== studentId) {
    throw new Error("Student verification expired. Search again using the date of birth.");
  }
}

function enforceLookupRateLimit_() {
  const userKey = Session.getTemporaryActiveUserKey() || "anonymous";
  const cache = CacheService.getScriptCache();
  const key = "student-lookups-" + digest_(userKey);
  const attempts = Number(cache.get(key) || 0);
  if (attempts >= 20) throw new Error("Too many lookup attempts. Please wait 15 minutes and try again.");
  cache.put(key, String(attempts + 1), 900);
}

function enforceSubmissionRateLimit_() {
  const userKey = Session.getTemporaryActiveUserKey() || "anonymous";
  const cache = CacheService.getScriptCache();
  const key = "portal-submissions-" + digest_(userKey);
  const attempts = Number(cache.get(key) || 0);
  if (attempts >= 5) throw new Error("Too many submissions. Please wait 15 minutes and try again.");
  cache.put(key, String(attempts + 1), 900);
}

function readRecords_(key) {
  const config = PORTAL_SHEETS[key];
  const sheet = SpreadsheetApp.openById(PORTAL_SPREADSHEET_ID).getSheetByName(config.name);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const data = sheet.getDataRange().getValues();
  const headers = data[0].map(normalizeHeader_);
  const positions = config.headers.map(function (header) {
    const index = headers.indexOf(normalizeHeader_(header));
    if (index < 0) throw new Error('Missing "' + header + '" column in the "' + config.name + '" tab. Run initializePortalSheets().');
    return index;
  });
  return data.slice(1).filter(function (row) { return row.some(function (value) { return value !== ""; }); })
    .map(function (row) {
      const record = {};
      config.headers.forEach(function (header, index) {
        const keyName = normalizeHeader_(header);
        const value = row[positions[index]];
        record[recordKey_(keyName)] = value instanceof Date ? value.toISOString() : value;
      });
      return normalizeRecord_(key, record);
    });
}

function normalizeRecord_(sheetKey, row) {
  const aliases = {
    applications: { "applicationid": "applicationId", "submittedat": "createdAt", "class": "className", "admissionfee": "feeAmount", "paymentstatus": "paymentStatus", "reviewstatus": "status", "studentid": "studentId", "rollnumber": "rollNumber", "paymentapp": "paymentApp" },
    students: { "studentid": "studentId", "rollnumber": "rollNumber", "class": "className", "dob": "dob", "guardian": "guardian", "phone": "phone", "applicationid": "applicationId", "admitcardissued": "admitCardIssued", "admitcardissuedat": "admitCardIssuedAt", "enrolledat": "admittedAt" },
    submissions: { "submissionid": "submissionId", "kind": "kind", "applicationid": "applicationId", "studentid": "studentId", "studentname": "studentName", "class": "className", "rollnumber": "rollNumber", "monthkeys": "monthKeys", "monthlabel": "monthLabel", "amount": "amount", "fine": "fine", "total": "total", "reference": "reference", "paymentapp": "paymentApp", "submittedat": "createdAt", "status": "status", "verifiedat": "verifiedAt", "statementtransactionid": "statementTransactionId" },
    payments: { "submissionid": "id", "kind": "kind", "applicationid": "applicationId", "studentid": "studentId", "studentname": "studentName", "class": "className", "rollnumber": "rollNumber", "monthkeys": "monthKeys", "monthlabel": "monthLabel", "amount": "amount", "fine": "fine", "total": "total", "reference": "reference", "paymentapp": "paymentApp", "submittedat": "createdAt", "verifiedat": "verifiedAt", "statementtransactionid": "statementTransactionId" },
    statement: { "transactionid": "id", "transactiondate": "date", "reference": "reference", "amount": "amount", "direction": "direction", "importedat": "importedAt", "sourcefile": "sourceFile", "rownumber": "rowNumber", "matchstatus": "matchStatus", "matchedsubmissionid": "matchedPaymentId" }
  };
  const mapped = {};
  Object.keys(row).forEach(function (key) {
    const alias = (aliases[sheetKey] || {})[normalizeHeader_(key)];
    mapped[alias || key] = row[key];
  });
  if (sheetKey === "applications") {
    mapped.paymentStatus = mapped.paymentStatus || "pending";
    mapped.status = mapped.status || "pending";
  }
  if (sheetKey === "submissions") {
    mapped.total = Number(mapped.total) || Number(mapped.amount) + Number(mapped.fine || 0);
  }
  if (sheetKey === "payments") mapped.status = "verified";
  return mapped;
}

function appendRecord_(key, values) {
  appendRecords_(key, [values]);
}

function appendRecords_(key, records) {
  if (!records.length) return;
  const config = PORTAL_SHEETS[key];
  const sheet = SpreadsheetApp.openById(PORTAL_SPREADSHEET_ID).getSheetByName(config.name);
  if (!sheet) throw new Error('Run initializePortalSheets() first; "' + config.name + '" is missing.');
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0].map(normalizeHeader_);
  const positions = config.headers.map(function (header) {
    const index = headers.indexOf(normalizeHeader_(header));
    if (index < 0) throw new Error('Missing "' + header + '" column in the "' + config.name + '" tab. Run initializePortalSheets().');
    return index;
  });
  const rows = records.map(function (values) {
    const row = new Array(headers.length).fill("");
    config.headers.forEach(function (header, index) {
      row[positions[index]] = values[header] === undefined ? "" : values[header];
    });
    return row;
  });
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, headers.length).setValues(rows);
}

function updateSubmission_(payment) {
  const row = findRow_("submissions", "Submission ID", payment.submissionId);
  [["Status", payment.status], ["Verified At", payment.verifiedAt], ["Statement Transaction ID", payment.statementTransactionId]]
    .forEach(function (entry) { setCell_("submissions", row, entry[0], entry[1]); });
}

function verifiedPaymentValues_(payment, verifiedAt, transactionId) {
  return {
    "Submission ID": payment.submissionId, "Kind": payment.kind, "Application ID": payment.applicationId,
    "Student ID": payment.studentId, "Student Name": payment.studentName, "Class": payment.className,
    "Roll Number": payment.rollNumber, "Month Keys": payment.monthKeys, "Month Label": payment.monthLabel,
    "Amount": payment.amount, "Fine": payment.fine, "Total": payment.total,
    "Reference": payment.reference, "Payment App": payment.paymentApp,
    "Submitted At": payment.createdAt, "Verified At": verifiedAt, "Statement Transaction ID": transactionId
  };
}

function updateApplicationPayment_(applicationId) {
  const row = findRow_("applications", "Application ID", applicationId);
  setCell_("applications", row, "Payment Status", "verified");
}

function findRow_(key, header, value) {
  const config = PORTAL_SHEETS[key];
  const sheet = SpreadsheetApp.openById(PORTAL_SPREADSHEET_ID).getSheetByName(config.name);
  if (!sheet) throw new Error('The "' + config.name + '" tab is missing.');
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0].map(normalizeHeader_);
  const column = headers.indexOf(normalizeHeader_(header)) + 1;
  if (!sheet || column < 1) throw new Error("Sheet lookup configuration is invalid.");
  const last = sheet.getLastRow();
  if (last < 2) throw new Error("Requested record was not found.");
  const values = sheet.getRange(2, column, last - 1, 1).getDisplayValues();
  const index = values.findIndex(function (row) { return String(row[0]) === String(value); });
  if (index < 0) throw new Error("Requested record was not found.");
  return index + 2;
}

function setCell_(key, row, header, value) {
  const config = PORTAL_SHEETS[key];
  const sheet = SpreadsheetApp.openById(PORTAL_SPREADSHEET_ID).getSheetByName(config.name);
  if (!sheet) throw new Error('The "' + config.name + '" tab is missing.');
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0].map(normalizeHeader_);
  const column = headers.indexOf(normalizeHeader_(header)) + 1;
  if (!sheet || column < 1) throw new Error("Sheet update configuration is invalid.");
  sheet.getRange(row, column).setValue(value);
}

function referenceExists_(reference) {
  const normalized = normalizeReference_(reference);
  return readRecords_("submissions").some(function (row) { return normalizeReference_(row.reference) === normalized; });
}

function validateReference_(reference) {
  const value = String(reference || "").trim();
  if (!/^[A-Za-z0-9 -]{6,40}$/.test(value)) throw new Error("Enter a valid transaction reference (6–40 letters or digits).");
}

function publicPayment_(payment) {
  return {
    id: payment.id || payment.submissionId, kind: payment.kind, monthKeys: Array.isArray(payment.monthKeys)
      ? payment.monthKeys : String(payment.monthKeys || "").split(",").filter(Boolean),
    monthLabel: payment.monthLabel, amount: Number(payment.amount), fine: Number(payment.fine || 0),
    total: Number(payment.total), reference: payment.reference, createdAt: payment.createdAt,
    status: payment.status === "pending" ? "pending" : "verified", verifiedAt: payment.verifiedAt
  };
}

function dueMonthKeys_(student) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const currentKey = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0");
  const months = [];
  for (let offset = 0; offset < 12; offset += 1) {
    const date = new Date(PORTAL_YEAR_START, 3 + offset, 1);
    const key = date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
    const due = new Date(date.getFullYear(), date.getMonth(), 10);
    if (key <= currentKey && due <= today) months.push(key);
  }
  return months;
}

function nextStudentNumber_(students) {
  return students.reduce(function (max, item) {
    const match = String(item.studentId || "").match(/-(\d+)$/);
    return Math.max(max, match ? Number(match[1]) : 0);
  }, 0) + 1;
}

function normalizeDate_(value) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(String(value));
  if (!Number.isFinite(date.getTime())) return "";
  return Utilities.formatDate(date, Session.getScriptTimeZone(), "yyyy-MM-dd");
}

function parseAmount_(value) {
  const cleaned = String(value == null ? "" : value).replace(/[₹,\s]/g, "");
  if (!cleaned) return null;
  const amount = Number(cleaned);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

function lateFineForMonth_(monthKey) {
  const match = String(monthKey).match(/^(\d{4})-(\d{2})$/);
  if (!match) throw new Error("Invalid fee month.");
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  if (month < 0 || month > 11 || year < PORTAL_YEAR_START || year > PORTAL_YEAR_START + 1) {
    throw new Error("The selected month is outside the current academic year.");
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(year, month, 10);
  return Math.max(0, Math.floor((today - due) / 86400000)) * 5;
}

function normalizeHeader_(value) {
  return String(value || "").replace(/^\uFEFF/, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function recordKey_(header) {
  return header.replace(/[^a-z0-9]/g, "");
}

function normalizeReference_(value) {
  return String(value || "").trim().replace(/\s+/g, "").toLowerCase();
}

function clean_(value) {
  return String(value == null ? "" : value).trim().slice(0, 1000);
}

function newId_(prefix) {
  return prefix + "-" + Utilities.getUuid().replace(/-/g, "").slice(0, 12).toUpperCase();
}

function digest_(value) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, String(value), Utilities.Charset.UTF_8
  )).replace(/=+$/, "");
}

function constantTimeEqual_(left, right) {
  const a = String(left || "");
  const b = String(right || "");
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let index = 0; index < a.length; index += 1) mismatch |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return mismatch === 0;
}

function withPortalLock_(callback) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error("The school sheet is busy. Please try again in a moment.");
  try {
    return callback();
  } finally {
    lock.releaseLock();
  }
}
