import assert from "node:assert/strict";
import { test } from "node:test";
import { InputTooLargeError, MAX_REDACT_CHARS, REDACTION_LIMITS, redactForProvider } from "./redact.js";

// Every identifier below is invented. No real person or document is used.

test("emails are masked", () => {
  const r = redactForProvider("Contact: asha.synthetic@example.com for details");
  assert.ok(!r.text.includes("asha.synthetic@example.com"));
  assert.ok(r.text.includes("[EMAIL]"));
  assert.equal(r.counts.email, 1);
});

test("phone numbers are masked in common Indian formats", () => {
  for (const phone of ["+91 90000 00001", "9000000002", "90000-00003", "+919000000004"]) {
    const r = redactForProvider(`Call me on ${phone} after the session`);
    assert.ok(!r.text.includes(phone), phone);
    assert.ok(r.text.includes("[PHONE]"), phone);
  }
});

test("government-style identifiers are masked: Aadhaar format, PAN format, labelled record numbers", () => {
  const r = redactForProvider(
    ["Aadhaar: 1234 5678 9012", "PAN ABCDE1234F", "Patient ID: SYN-00042", "MRN 000123"].join("\n"),
  );
  for (const s of ["1234 5678 9012", "ABCDE1234F", "SYN-00042", "000123"]) {
    assert.ok(!r.text.includes(s), s);
  }
  assert.ok(r.counts.id >= 3);
});

test("labelled names and titled names are masked", () => {
  const r = redactForProvider("Patient name: Asha Synthetic\nSeen by Dr. Ravi Testcase today");
  assert.ok(!r.text.includes("Asha Synthetic"));
  assert.ok(!r.text.includes("Ravi Testcase"));
  assert.ok(r.text.includes("[NAME]"));
});

test("a labelled address line and a labelled date of birth are masked", () => {
  const r = redactForProvider("Address: 12 Synthetic Lane, Testville 400000\nDOB: 01 Jan 1990\nWeight: 71.8 kg");
  assert.ok(!r.text.includes("Synthetic Lane"));
  assert.ok(!r.text.includes("01 Jan 1990"));
  assert.ok(r.text.includes("[ADDRESS]"));
  assert.ok(r.text.includes("[DOB]"));
  assert.ok(r.text.includes("Weight: 71.8 kg"));
});

test("measurements and the measurement date are left alone", () => {
  const text = "Date: 14 Dec 2026\nWeight: 71.8 kg\nResting heart rate: 62 bpm\nBody fat: 19.5 %\nWaist: 82 cm";
  const r = redactForProvider(text);
  assert.equal(r.text, text);
  assert.deepEqual(r.counts, { email: 0, phone: 0, id: 0, name: 0, address: 0, dob: 0 });
});

test("a planted canary string is not masked, so later tests can trace it through logs", () => {
  const r = redactForProvider("Note: CANARY-7f3a-synthetic");
  assert.ok(r.text.includes("CANARY-7f3a-synthetic"));
});

test("no planted identifier survives in a mixed document", () => {
  const planted = ["asha.synthetic@example.com", "+91 90000 00001", "ABCDE1234F", "Asha Synthetic", "12 Synthetic Lane"];
  const doc = [
    "Name: Asha Synthetic",
    "Email: asha.synthetic@example.com",
    "Mobile: +91 90000 00001",
    "PAN: ABCDE1234F",
    "Address: 12 Synthetic Lane",
    "Weight: 71.8 kg",
  ].join("\n");
  const out = redactForProvider(doc).text;
  for (const p of planted) assert.ok(!out.includes(p), p);
  assert.ok(out.includes("Weight: 71.8 kg"));
});

// Review findings 4, 5 and 6 (14 Dec 2026).

test("measurement lines are not corrupted by name, date-of-birth or address labels", () => {
  const lines = [
    "Exercise name: Bench press 80 kg",
    "Member: since 2020, squat 100 kg",
    "Name:\nWeight 80 kg",
    "DOB:\nSquat 100 kg",
    "Address:\nWeight 80 kg",
  ];
  for (const line of lines) assert.equal(redactForProvider(line).text, line, line);
});

test("a labelled Aadhaar number is masked with any separator, and plain number runs are left alone", () => {
  for (const s of ["Aadhaar 1234-5678-9012", "Aadhaar 123456789012", "UID: 1234 5678 9012"]) {
    assert.ok(!/\d{4}/.test(redactForProvider(s).text), s);
  }
  for (const s of ["Calories 2100 2300 2500", "Years 2024 2025 2026"]) {
    assert.equal(redactForProvider(s).text, s, s);
  }
});

test("more identifier shapes are masked", () => {
  const cases: [string, string][] = [
    ["MRN is 12345", "12345"],
    ["DOB 12/03/1990", "12/03/1990"],
    ["Dr. A. Sharma", "Sharma"],
    ["Dr. Anil Kumar Sharma", "Sharma"],
    ["PAN abcde1234f", "abcde1234f"],
    ["Phone (022) 2345 6789", "2345 6789"],
    ["Call +1 415 555 0100", "555 0100"],
    ["Passport no. K1234567", "K1234567"],
    ["Voter ID: ABC1234567", "ABC1234567"],
    ["Policy number POL-998877", "POL-998877"],
  ];
  for (const [text, secret] of cases) assert.ok(!redactForProvider(text).text.includes(secret), text);
});

// Edge cases (14 Dec 2026).

test("empty text gives empty text and zero counts", () => {
  assert.deepEqual(redactForProvider(""), { text: "", counts: { email: 0, phone: 0, id: 0, name: 0, address: 0, dob: 0 } });
});

test("redacting twice gives the same text as redacting once", () => {
  const doc = "Name: Asha Synthetic\nEmail: asha.synthetic@example.com\nMobile: +91 90000 00001\nPAN: ABCDE1234F\nWeight: 71.8 kg";
  const once = redactForProvider(doc).text;
  assert.equal(redactForProvider(once).text, once);
});

test("counts match what was masked, one per match", () => {
  const r = redactForProvider("a.synthetic@example.com and b.synthetic@example.org\nMobile: 9000000001 or 9000000002");
  assert.equal(r.counts.email, 2);
  assert.equal(r.counts.phone, 2);
});

test("windows line breaks are handled: the name is masked and the measurement after it is not", () => {
  const r = redactForProvider("Name: Asha Synthetic\r\nWeight: 71.8 kg\r\n");
  assert.equal(r.text, "Name: [NAME]\r\nWeight: 71.8 kg\r\n");
});

test("upper-case labels and values are masked", () => {
  const r = redactForProvider("NAME: ASHA SYNTHETIC\nPATIENT ID: SYN-00042");
  assert.ok(!r.text.includes("ASHA"));
  assert.ok(!r.text.includes("SYN-00042"));
});

test("an explicit Name label masks the whole value up to a comma, and a bare label masks capitalised words only", () => {
  const r = redactForProvider("Name: Asha Rani Synthetic Testcase Iyer Extra\nName: Asha Synthetic, 71.8 kg");
  assert.ok(!r.text.includes("Iyer"));
  assert.ok(!r.text.includes("Extra"));
  assert.ok(r.text.includes(", 71.8 kg"));
  assert.equal(redactForProvider("Client: Asha Synthetic and her trainer").text, "Client: [NAME] and her trainer");
});

test("workout and nutrition lines with numbers, units and ranges are never changed", () => {
  const lines = [
    "Squat 3x5 100 kg, bench 80 kg, deadlift 140 kg",
    "Sleep 7 8 6 hours",
    "Reps: 8 10 12",
    "Weight 2100 2300 2500 2700",
    "Resting heart rate: 62 bpm (60-100)",
    "Target date: 12/03/2027",
    "Policy of 5 sets",
    "Protein 1.8 g/kg, carbs 4.5 g/kg",
  ];
  for (const line of lines) assert.equal(redactForProvider(line).text, line, line);
});

test("a title with no name after it is left alone", () => {
  assert.equal(redactForProvider("Dr. said to rest").text, "Dr. said to rest");
});

test("a very long line with no identifiers is returned unchanged and quickly", () => {
  const long = "Weight 71.8 kg. ".repeat(2000);
  const started = Date.now();
  assert.equal(redactForProvider(long).text, long);
  assert.ok(Date.now() - started < 1000, "redaction of 32,000 characters should take well under a second");
});

// Second review, finding 4 (14 Dec 2026).

test("identifiers written with a dash, a longer label, an ordinal date, a lowercase name or accents are masked", () => {
  const cases: [string, string][] = [
    ["MRN - 12345", "12345"],
    ["Patient ID - AB12345", "AB12345"],
    ["Aadhaar card number: 1234 5678 9012", "1234"],
    ["DOB: 12th March 1990", "1990"],
    ["Date of birth: 1990", "1990"],
    ["Born: 1990-03-12", "1990"],
    ["Born on 12 March 1990", "1990"],
    ["name: priya sharma", "priya"],
    ["Name: Priya Sharma Kumari Devi Iyer", "Iyer"],
    ["Name: Ananya Iyër", "ër"],
    ["Name: Priya (Pri) Sharma", "Sharma"],
    ["Member: Ananya Iyër", "ër"],
  ];
  for (const [text, secret] of cases) assert.ok(!redactForProvider(text).text.includes(secret), text);
});

test("the wider shapes do not touch measurement lines", () => {
  const lines = ["Born strong: squat 100 kg", "Exercise name: Bench press 80 kg", "Aadhaar steps 2100 2300 2500", "Member: since 2020, squat 100 kg"];
  for (const line of lines) assert.equal(redactForProvider(line).text, line, line);
});

// Third review, findings 2, 3 and 4 (14 Dec 2026). Every identifier is invented.

test("emails with accented or non-Latin letters are masked", () => {
  for (const s of ["Email: josé@example.com", "user@bücher.de", "प्रिया@example.com"]) {
    const out = redactForProvider(s).text;
    assert.ok(out.includes("[EMAIL]"), s);
    assert.ok(!out.includes("@"), s);
  }
});

test("a year-first date of birth is masked in full", () => {
  for (const s of ["Date of birth: 1990/03/12", "DOB: 1990.03.12", "Born: 1990-03-12"]) {
    const out = redactForProvider(s).text;
    assert.ok(!/\d/.test(out), `${s} -> ${out}`);
  }
});

test("first, last, client and customer name labels, bullets and table cells are masked", () => {
  const cases: [string, string][] = [
    ["Client name: Rahul Sharma", "Rahul"],
    ["Customer name: Rahul Sharma", "Rahul"],
    ["First name: Rahul", "Rahul"],
    ["Last name: Sharma", "Sharma"],
    ["Surname: Sharma", "Sharma"],
    ["- Name: Rahul Sharma", "Rahul"],
    ["* Patient name: Rahul Sharma", "Rahul"],
    ["| Name | Rahul Sharma | Age |", "Rahul"],
  ];
  for (const [text, secret] of cases) assert.ok(!redactForProvider(text).text.includes(secret), text);
});

test("member, insurance and account ids, and a spaced PAN, are masked", () => {
  const cases: [string, string][] = [
    ["Member ID: M12345", "M12345"],
    ["Insurance ID: INS-998877", "998877"],
    ["Account number 1234567890", "1234567890"],
    ["PAN: ABCDE 1234 F", "1234"],
  ];
  for (const [text, secret] of cases) assert.ok(!redactForProvider(text).text.includes(secret), text);
});

test("an address that continues on the next lines is masked while each line ends with a comma", () => {
  const out = redactForProvider("Address: 12 Synthetic Lane,\nTestville West,\nTestcity 400000\nWeight: 71.8 kg").text;
  for (const s of ["Synthetic Lane", "Testville", "Testcity", "400000"]) assert.ok(!out.includes(s), s);
  assert.ok(out.endsWith("\nWeight: 71.8 kg"));
});

test("spaced and hyphenated phone numbers are masked", () => {
  for (const s of ["Call 987 654 3210", "Call 555-123-4567", "Call (555) 123-4567"]) {
    const out = redactForProvider(s).text;
    assert.ok(out.includes("[PHONE]"), s);
    assert.ok(!/\d{3}/.test(out), `${s} -> ${out}`);
  }
});

test("zero-width characters, full-width digits and non-breaking spaces do not hide an identifier", () => {
  const cases: [string, string][] = [
    ["Name : Asha Synthetic", "Asha"],
    ["Mobile: 90000​00001", "90000"],
    ["Mobile: ９００００００００１", "9000"],
    ["MRN​ 000123", "000123"],
  ];
  for (const [text, secret] of cases) assert.ok(!redactForProvider(text).text.includes(secret), JSON.stringify(text));
});

test("ordinary words that look like labels are left alone: 'Epic 5x5 program', 'Card 3 of 5'", () => {
  for (const s of ["Epic 5x5 program", "Card 3 of 5", "Account for 2 rest days"]) assert.equal(redactForProvider(s).text, s, s);
});

test("input over the size cap is refused, not truncated and not scanned", () => {
  assert.ok(MAX_REDACT_CHARS >= 100_000);
  assert.throws(() => redactForProvider("a".repeat(MAX_REDACT_CHARS + 1)), InputTooLargeError);
  assert.doesNotThrow(() => redactForProvider("a".repeat(1000)));
});

test("adversarial input at the size cap is handled in well under two seconds each", () => {
  const n = MAX_REDACT_CHARS;
  const inputs: Record<string, string> = {
    "letters then @": "a".repeat(n - 1) + "@",
    "dob then letters": "DOB: 1 " + "a".repeat(n - 7),
    "label then spaces": "MRN " + " ".repeat(n - 5) + "x",
    "email-like pairs": "a@" + "b.".repeat((n - 2) / 2),
    "newlines": "\n".repeat(n),
    "commas and newlines in an address": "Address: " + "x,\n".repeat((n - 9) / 3),
    "digits": "1".repeat(n),
  };
  for (const [name, input] of Object.entries(inputs)) {
    const started = Date.now();
    redactForProvider(input);
    const took = Date.now() - started;
    assert.ok(took < 2000, `${name}: ${took} ms`);
  }
});

// Fourth review, findings 1, 2, 4, 5 and 6 (14 Dec 2026). Every identifier is invented.

test("a table-cell label followed by a very long run of spaces or tabs is handled in under one second", () => {
  const n = MAX_REDACT_CHARS;
  const inputs: Record<string, string> = {
    "| Name | then spaces": "| Name |" + " ".repeat(n - 8),
    "|Name| then spaces": "|Name|" + " ".repeat(n - 6),
    "| Patient Name | then spaces": "| Patient Name |" + " ".repeat(n - 16),
    "| Name | then tabs": "| Name |" + "\t".repeat(n - 8),
    "| Name | then spaces and a pipe": "| Name |" + " ".repeat(n - 9) + "|",
    "many cells": "| Name |".repeat(Math.floor(n / 8)),
  };
  for (const [name, input] of Object.entries(inputs)) {
    const started = Date.now();
    redactForProvider(input);
    const took = Date.now() - started;
    assert.ok(took < 1000, `${name}: ${took} ms`);
  }
});

test("units are sent to the provider as written: superscripts, micro sign, squared and degree signs are not rewritten", () => {
  for (const s of ["WBC 7.5 x10⁹/L", "Platelets 250 10³/µL", "BMI 24.1 kg/m²", "Temp 37 ℃", "Dose 22 µg/L", "Half 1½ cups"]) {
    assert.equal(redactForProvider(s).text, s, s);
  }
});

test("identifier shapes still hold when units are left alone: full-width digits, zero-width and non-breaking spaces", () => {
  const cases: [string, string][] = [
    ["Name : Asha Synthetic", "Asha"],
    ["Mobile: 90000​00001", "90000"],
    ["Mobile: ９００００００００１", "9000"],
    ["MRN​ 000123", "000123"],
  ];
  for (const [text, secret] of cases) assert.ok(!redactForProvider(text).text.includes(secret), JSON.stringify(text));
});

test("common labels with 'No', 'No.' or 'Number' and a membership id are masked", () => {
  const cases: [string, string][] = [
    ["UHID No: 12345678", "12345678"],
    ["MRN No.: 556677", "556677"],
    ["Patient ID Number: 445566", "445566"],
    ["Membership ID: GYM-55667", "55667"],
    ["Membership No: GYM-55667", "55667"],
  ];
  for (const [text, secret] of cases) assert.ok(!redactForProvider(text).text.includes(secret), text);
});

test("residential, permanent, patient and current address labels are masked", () => {
  for (const label of ["Residential Address", "Permanent Address", "Patient Address", "Current Address", "Correspondence Address"]) {
    const out = redactForProvider(`${label}: 12 Synthetic Lane, Testville`).text;
    assert.ok(!out.includes("Synthetic"), label);
    assert.ok(!out.includes("Testville"), label);
  }
});

test("a possessive name label is masked", () => {
  for (const s of ["Patient's Name: Rahul Sharma", "Patient’s Name: Rahul Sharma", "Member's name: Rahul Sharma"]) {
    assert.ok(!redactForProvider(s).text.includes("Rahul"), s);
  }
});

// Fourth review, advisory shapes (14 Dec 2026). Every identifier is invented.

test("a mobile number written with a leading 0 is masked", () => {
  const out = redactForProvider("Mobile: 09876543210").text;
  assert.ok(!/\d{4}/.test(out), out);
  assert.ok(out.includes("[PHONE]"), out);
});

test("a name after a tab instead of a colon is masked", () => {
  for (const s of ["Name\tRahul Sharma", "Patient Name\tRahul Sharma"]) {
    assert.ok(!redactForProvider(s).text.includes("Rahul"), JSON.stringify(s));
  }
});

test("an address cell in a table row is masked", () => {
  const out = redactForProvider("| Address | 12 Synthetic Road | Age |").text;
  assert.ok(!out.includes("Synthetic"), out);
  assert.ok(out.includes("| Age |"), out);
});

test("a name and an address on one line are both masked", () => {
  const out = redactForProvider("Name: Rahul Sharma, Address: 12 Synthetic Road, Testville").text;
  for (const s of ["Rahul", "Synthetic", "Testville"]) assert.ok(!out.includes(s), `${s} in ${out}`);
});

test("'Aadhaar number is' before the digits still masks them", () => {
  const out = redactForProvider("Aadhaar number is 1234 5678 9012").text;
  assert.ok(!out.includes("1234"), out);
});

test("an upper-case title and name are masked", () => {
  for (const [s, secret] of [["MR. RAHUL SHARMA 32Y/M", "RAHUL"], ["DR. ASHA SYNTHETIC", "ASHA"], ["MRS KAVYA TEST", "KAVYA"]] as const) {
    assert.ok(!redactForProvider(s).text.includes(secret), s);
  }
  assert.equal(redactForProvider("MRI scan 3 sets").text, "MRI scan 3 sets");
});

test("a sample, order or invoice number is masked as an id and never reported as a phone number", () => {
  for (const s of ["Sample ID 6234567890", "Order No: 9876543210", "Invoice No. 7000012345", "Reference Number 8123456789"]) {
    const r = redactForProvider(s);
    assert.ok(!r.text.includes("[PHONE]"), s);
    assert.ok(r.text.includes("[ID]"), s);
    assert.ok(!/\d{4}/.test(r.text), s);
    assert.equal(r.counts.phone, 0, s);
  }
});

test("realistic lab-report and diet lines are left unchanged", () => {
  const lines = [
    "Hemoglobin 13.5 g/dL (13.0 - 17.0)",
    "Glucose (fasting) 92 mg/dL",
    "WBC 7.5 x10⁹/L",
    "Collected on 14 Dec 2026",
    "Reported: 15 Dec 2026",
    "Calories 2100 2300 2500",
    "Resting heart rate: 62 bpm (60-100)",
    "Weight: 71.8 kg",
    "Body fat: 19.5 %",
    "Squat 5x5 at 100 kg",
  ];
  for (const s of lines) assert.equal(redactForProvider(s).text, s, s);
});

test("the new label rules also stay fast at the size cap", () => {
  const n = MAX_REDACT_CHARS;
  const inputs: Record<string, string> = {
    "comma then spaces": "x," + " ".repeat(n - 2),
    "many commas and spaces": ", ".repeat(n / 2),
    "title then spaces": "MR" + " ".repeat(n - 2),
    "Name then tabs": "Name" + "\t".repeat(n - 4),
    "Name then spaces and a tab": "Name" + " ".repeat(n - 5) + "\t",
    "Sample ID then spaces": "Sample ID" + " ".repeat(n - 10) + "x",
    "prefix words": "Residential ".repeat(n / 12),
    "address cells": "| Address |".repeat(n / 11),
    "short words": "a ".repeat(n / 2),
  };
  for (const [name, input] of Object.entries(inputs)) {
    const started = Date.now();
    redactForProvider(input);
    const took = Date.now() - started;
    assert.ok(took < 1000, `${name}: ${took} ms`);
  }
});

// Fifth review (14 Dec 2026): common gym-form labels, advisory shapes and over-masking. Every identifier is invented.

test("member, applicant, guardian, nominee, employee, guest and pt name labels are masked", () => {
  const cases = [
    "Member Name: Rahul Sharma",
    "Applicant Name: Rahul Sharma",
    "Guardian Name: Rahul Sharma",
    "Nominee Name: Rahul Sharma",
    "Employee Name: Rahul Sharma",
    "Guest Name: Rahul Sharma",
    "Emergency Contact Name: Rahul Sharma",
    "Pt Name: Rahul Sharma",
    "Nominee: Rahul Sharma",
    "Guardian: Rahul Sharma",
    "Emergency Contact: Rahul Sharma",
    "Contact Person: Rahul Sharma",
  ];
  for (const s of cases) assert.ok(!redactForProvider(s).text.includes("Rahul"), s);
});

test("member, client, customer, registration and MR numbers are masked", () => {
  const cases: [string, string][] = [
    ["Member No: 556677", "556677"],
    ["Member Number: 556677", "556677"],
    ["Client ID: C12345", "12345"],
    ["Customer ID: C12345", "12345"],
    ["Registration No: 778899", "778899"],
    ["Registration Number: 778899", "778899"],
    ["Reg No: 778899", "778899"],
    ["MR No: 556677", "556677"],
    ["PID: 445566", "445566"],
    ["Pt ID: 445566", "445566"],
    ["Card No: 99887766", "99887766"],
    ["IPD No: 778899", "778899"],
    ["OP No: 778899", "778899"],
    ["Passport #: K1234567", "1234567"],
  ];
  for (const [text, secret] of cases) assert.ok(!redactForProvider(text).text.includes(secret), text);
});

test("numbered address lines are masked", () => {
  const out = redactForProvider("Address Line 1: Flat 12 Sunrise\nAddress Line 2: Synthetic Lane\nAddress Line 3 - Testville\nWeight: 71.8 kg").text;
  for (const s of ["Sunrise", "Synthetic", "Testville"]) assert.ok(!out.includes(s), `${s} in ${out}`);
  assert.ok(out.endsWith("\nWeight: 71.8 kg"), out);
});

test("a dash, an em dash or an equals sign can separate a name or address label from its value", () => {
  for (const s of ["Name – Rahul Sharma", "Name — Rahul Sharma", "Name = Rahul Sharma", "Address – 12 Synthetic Road", "Address = 12 Synthetic Road"]) {
    const out = redactForProvider(s).text;
    assert.ok(!out.includes("Rahul") && !out.includes("Synthetic"), s);
  }
});

test("a name label followed by two or more spaces and no colon masks capitalised name words only", () => {
  assert.ok(!redactForProvider("Patient Name  Rahul Sharma").text.includes("Rahul"));
  assert.ok(!redactForProvider("Full Name   Rahul Sharma").text.includes("Sharma"));
  assert.equal(redactForProvider("Patient Name  Rahul Sharma    Age 32").text.endsWith("Age 32"), true);
  assert.equal(redactForProvider("Patient name  weight 70 kg").text, "Patient name  weight 70 kg");
});

test("Smt, Shri and Master titles and S/o, W/o, D/o relations are masked, but 'Master Class' is not a name", () => {
  const cases: [string, string][] = [
    ["Smt. Kavya Test", "Kavya"],
    ["Shri Rahul Sharma", "Rahul"],
    ["Master Aarav Test", "Aarav"],
    ["S/o Ramesh Sharma", "Ramesh"],
    ["W/o Meena Test", "Meena"],
    ["D/o: Meena Test", "Meena"],
    ["Name: Aarav Test S/o Ramesh Sharma", "Ramesh"],
  ];
  for (const [text, secret] of cases) assert.ok(!redactForProvider(text).text.includes(secret), text);
  for (const s of ["Master Class at 6 pm", "Master Plan for week 3"]) assert.equal(redactForProvider(s).text, s, s);
});

test("birthday labels, a spaced D O B and a date with spaces around the slashes are masked", () => {
  for (const s of ["Birthday: 12/03/1994", "D O B: 12-03-1994", "DOB: 12 / 03 / 1994", "Birthday: 12 March 1994"]) {
    const out = redactForProvider(s).text;
    assert.ok(!/\d{2}/.test(out), `${s} -> ${out}`);
    assert.ok(out.includes("[DOB]"), s);
  }
});

test("a date in brackets after an age is masked and the age is kept", () => {
  assert.equal(redactForProvider("Age: 32 (12-03-1994)").text, "Age: 32 ([DOB])");
  assert.equal(redactForProvider("Age: 32 years (12/03/1994)").text, "Age: 32 years ([DOB])");
  assert.equal(redactForProvider("Age: 32").text, "Age: 32");
});

test("a phone number written with a dot in the middle is masked", () => {
  const out = redactForProvider("Mobile 98765.43210").text;
  assert.ok(!/\d{4}/.test(out), out);
});

test("a tab can separate an address label from its value", () => {
  assert.ok(!redactForProvider("Address\t12 Synthetic Road").text.includes("Synthetic"));
});

test("a bare label does not mask a measurement name that is followed by a number", () => {
  for (const s of ["Client: Hb 13.5 g/dL", "Member: BMI 24.1 kg/m²", "Patient: WBC 7.5 x10⁹/L"]) assert.equal(redactForProvider(s).text, s, s);
  assert.ok(!redactForProvider("Client: Rahul Sharma").text.includes("Rahul"));
  assert.ok(!redactForProvider("Member: Ananya Iyer 32Y/M").text.includes("Ananya"));
  assert.ok(!redactForProvider("Patient: Raj Kumar").text.includes("Raj"));
});

test("reference and visit labels are masked only when the token looks like an id", () => {
  for (const s of ["Ref no: 10-12 reps", "Visit number 12", "Ref no: 8-10 sets"]) assert.equal(redactForProvider(s).text, s, s);
  for (const [s, secret] of [["Ref no: INV-20240", "20240"], ["Sample ID 6234567890", "6234567890"], ["Visit number V123456", "123456"]] as const) {
    assert.ok(!redactForProvider(s).text.includes(secret), s);
  }
});

test("earlier shapes still hold: the regression table", () => {
  const masked: [string, string][] = [
    ["UHID No: 12345678", "12345678"],
    ["MRN No.: 556677", "556677"],
    ["Membership ID: GYM-55667", "55667"],
    ["Residential Address: 12 Synthetic Lane", "Synthetic"],
    ["Permanent Address: 12 Synthetic Lane", "Synthetic"],
    ["Patient Address: 12 Synthetic Lane", "Synthetic"],
    ["Patient's Name: Rahul Sharma", "Rahul"],
    ["Mobile: 09876543210", "9876543210"],
    ["Name\tRahul Sharma", "Rahul"],
    ["Aadhaar number is 1234 5678 9012", "1234"],
    ["MR. RAHUL SHARMA 32Y/M", "RAHUL"],
    ["Sample ID 6234567890", "6234567890"],
    ["Date of birth: 1990/03/12", "1990"],
    ["Email: josé@example.com", "josé"],
  ];
  for (const [text, secret] of masked) assert.ok(!redactForProvider(text).text.includes(secret), text);
  for (const s of ["WBC 7.5 x10⁹/L", "Dose 22 µg/L", "BMI 24.1 kg/m²", "Temp 37 ℃", "Epic 5x5 program", "Card 3 of 5", "Squat 5x5 at 100 kg", "Exercise name: Bench press 80 kg", "Member: since 2020, squat 100 kg"]) {
    assert.equal(redactForProvider(s).text, s, s);
  }
});

test("the fifth-review label rules stay fast at the size cap", () => {
  const n = MAX_REDACT_CHARS;
  const inputs: Record<string, string> = {
    "Member Name then spaces": "Member Name" + " ".repeat(n - 12) + "x",
    "Patient Name two spaces then words": "Patient Name  " + "A ".repeat((n - 14) / 2),
    "Address Line repeated": "Address Line ".repeat(n / 13),
    "Address Line 1 then spaces": "Address Line 1" + " ".repeat(n - 15) + "x",
    "Reg No then spaces": "Reg No" + " ".repeat(n - 7) + "1",
    "Nominee then spaces": "Nominee:" + " ".repeat(n - 9) + "X",
    "S/o then spaces": "S/o" + " ".repeat(n - 4) + "X",
    "S/o repeated": "S/o ".repeat(n / 4),
    "Smt then spaces": "Smt." + " ".repeat(n - 5) + "X",
    "D O B then spaces": "D O B" + " ".repeat(n - 6) + "1",
    "D O B repeated": "D O B ".repeat(n / 6),
    "Age then brackets": "Age: 3 (".repeat(n / 8),
    "Age then spaces": "Age:" + " ".repeat(n - 5) + "3",
    "digits and dots": "98765.".repeat(n / 6),
    "Client then capitals": "Client: " + "AB ".repeat((n - 8) / 3),
    "Client then name and number": "Client: " + "Ab 1 ".repeat((n - 8) / 5),
    "Ref no then digits and dashes": "Ref no: " + "1-".repeat((n - 8) / 2),
    "Visit number then spaces": "Visit number" + " ".repeat(n - 13) + "1",
    "tab separated Address": "Address" + "\t".repeat(n - 7),
    "dash separated Name": "Name –" + " ".repeat(n - 7) + "x",
  };
  for (const [name, input] of Object.entries(inputs)) {
    const started = Date.now();
    redactForProvider(input);
    const took = Date.now() - started;
    assert.ok(took < 1000, `${name}: ${took} ms`);
  }
});

test("the limits also name identifiers split across lines or in formats not listed", () => {
  assert.ok(REDACTION_LIMITS.join(" ").toLowerCase().includes("split"));
});

test("the stated limits name scans, handwriting and unlabelled free text", () => {
  const all = REDACTION_LIMITS.join(" ").toLowerCase();
  assert.ok(REDACTION_LIMITS.length >= 3);
  assert.ok(all.includes("scan"));
  assert.ok(all.includes("handwriting"));
  assert.ok(all.includes("free"));
});
